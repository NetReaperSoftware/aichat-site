import { Router, type Request, type Response } from 'express';
import { contextTokens, limits } from '../config.ts';
import { describeError, HttpError } from '../errors.ts';
import { sessionOf } from '../middleware/auth.ts';
import { canShareChat, type Character } from '../services/characters.ts';
import type { KoboldClient } from '../services/kobold.ts';
import { buildGroupPrompt, buildPrompt, fillMacros, type ChatTurn } from '../services/prompt.ts';
import { ReplyQueue } from '../services/queue.ts';
import { RateLimiter } from '../services/rateLimit.ts';
import { callNames, chooseSpeaker } from '../services/speakers.ts';
import type { ChatStore, StoredChat } from '../services/store.ts';

/** Sent to the browser as one JSON object per line. */
export type ReplyEvent =
    | { type: 'saved'; messageId: string }
    | { type: 'speaker'; characterId: string }
    | { type: 'waiting'; position: number }
    | { type: 'writing' }
    | { type: 'token'; text: string }
    | { type: 'done'; stopped: boolean }
    | { type: 'error'; message: string };

interface ReplyJob {
    history: ChatTurn[];
    speaker: Character;
    save: (reply: string) => Promise<unknown>;
}

interface ReplyContext {
    chat: StoredChat;
    /** The characters in the chat now. */
    members: Character[];
    store: ChatStore;
    send: (event: ReplyEvent) => void;
}

/** Returns null when nobody is there to reply. */
type PrepareJob = (context: ReplyContext) => Promise<ReplyJob | null>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_STORED_LENGTH = 8000;
const MAX_CHARACTERS = 2;

function chatIdOf(request: Request): string {
    const id = request.params.id;
    if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(404, 'This chat does not exist.');
    return id.toLowerCase();
}

function contentOf(request: Request): string {
    const content: unknown = request.body?.content;
    // Postgres cannot store the null character.
    const text = typeof content === 'string' ? content.replaceAll('\0', '').trim() : '';
    if (!text) throw new HttpError(400, 'Write a message first.');
    if (text.length > limits.messageLength) {
        throw new HttpError(400, `Messages can have up to ${limits.messageLength} characters.`);
    }
    return text;
}

/** The title a chat gets until the user chooses one. */
function automaticTitle(members: Character[]): string {
    return members.map(member => member.name).join(' & ').slice(0, 100) || 'New chat';
}

export function chatRoutes(siteCharacters: Map<string, Character>, kobold: KoboldClient): Router {
    const router = Router();
    const queue = new ReplyQueue();
    const replyLimiter = new RateLimiter(limits.repliesPerMinute, 60_000);
    const active = new Map<string, { chatId: string; controller: AbortController }>();

    /** Every character this user can chat with. */
    async function charactersFor(store: ChatStore): Promise<Map<string, Character>> {
        const own = await store.ownCharacters();
        return new Map([...own.map(character => [character.id, character] as const), ...siteCharacters]);
    }

    function promptFor(job: ReplyJob, characters: Map<string, Character>, members: Character[], chat: StoredChat, user: { userName: string; userAppearance: string }) {
        const { history, speaker } = job;
        const nameOf = (id: string | null | undefined) => characters.get(id ?? '')?.name ?? 'Someone';
        const shared = {
            ...user,
            history,
            maxPromptTokens: contextTokens - chat.settings.reply_tokens,
            countTokens: (text: string) => kobold.countTokens(text),
        };
        const alone = members.length === 1 && history.at(-1)?.role === 'user'
            && history.every(turn => turn.role === 'user' || turn.characterId === speaker.id);
        return alone
            ? buildPrompt({ ...shared, character: speaker, useScenario: chat.openedBy === speaker.id })
            : buildGroupPrompt({ ...shared, members, speaker, nameOf });
    }

    async function generate(request: Request, response: Response, prepare: PrepareJob): Promise<void> {
        const { userId, store } = sessionOf(response);
        const chatId = chatIdOf(request);
        if (active.has(userId)) throw new HttpError(409, 'A reply is already being written.');
        if (!replyLimiter.take(userId)) throw new HttpError(429, 'That is a lot of messages. Wait a minute, then try again.');

        const controller = new AbortController();
        const { signal } = controller;
        active.set(userId, { chatId, controller });
        response.on('close', () => controller.abort());

        const send = (event: ReplyEvent) => {
            if (response.destroyed) return;
            if (!response.headersSent) {
                response.set({
                    'Content-Type': 'application/x-ndjson; charset=utf-8',
                    'Cache-Control': 'no-store, no-transform',
                    'X-Accel-Buffering': 'no',
                });
            }
            response.write(`${JSON.stringify(event)}\n`);
        };

        let last: ReplyEvent;
        try {
            const [chat, characters] = await Promise.all([store.loadChat(chatId), charactersFor(store)]);
            const members = chat.characterIds.flatMap(id => characters.get(id) ?? []);
            if (members.length < chat.characterIds.length) throw new HttpError(410, 'A character in this chat is no longer available.');
            // Checked again here, because users can write to their own chats directly.
            if (!canShareChat(members)) throw new HttpError(400, 'These characters cannot be in the same chat.');
            const { name: userName, appearance: userAppearance } = await store.profile();
            // Checked before anything is saved, so a message is not left without a reply.
            if (members.length > 0 && !await kobold.isOnline()) throw new HttpError(503, 'The AI model is not running right now. Try again later.');
            const job = await prepare({ chat, members, store, send });

            if (job) {
                send({ type: 'speaker', characterId: job.speaker.id });
                const names = [userName, ...members.flatMap(callNames)];
                let reply = '';
                let failure: unknown;
                try {
                    await queue.run(userId, signal, async () => {
                        send({ type: 'writing' });
                        const prompt = await promptFor(job, characters, members, chat, { userName, userAppearance });
                        signal.throwIfAborted();
                        for await (const text of kobold.streamReply(prompt, names, signal, chat.settings)) {
                            reply += text;
                            send({ type: 'token', text });
                        }
                    }, position => send({ type: 'waiting', position }));
                } catch (error) {
                    if (!signal.aborted) failure = error;
                }

                // Whatever was written is kept, also after a stop or a lost connection.
                const finished = withoutOwnName(reply, job.speaker).slice(0, MAX_STORED_LENGTH);
                if (finished) await job.save(finished);
                if (failure) throw failure;
                if (!finished && !signal.aborted) throw new HttpError(502, 'The AI model wrote nothing. Try again.');
            }
            last = { type: 'done', stopped: signal.aborted };
        } catch (error) {
            if (!response.headersSent) throw error;
            last = { type: 'error', message: describeError(error).message };
        } finally {
            // Freed before the last event, so the browser may send its next message at once.
            active.delete(userId);
        }
        send(last);
        response.end();
    }

    async function characterOf(id: unknown, store: ChatStore): Promise<Character> {
        const character = typeof id === 'string' ? (await charactersFor(store)).get(id) : undefined;
        if (!character) throw new HttpError(404, 'This character does not exist.');
        return character;
    }

    /** The character the user asked for, or else whoever is next. */
    function speakerFor(request: Request, members: Character[], history: ChatTurn[]): Character | undefined {
        const id: unknown = request.body?.characterId;
        if (id === undefined) return chooseSpeaker(members, history);
        const speaker = members.find(member => member.id === id);
        if (!speaker) throw new HttpError(400, 'This character is not in the chat.');
        return speaker;
    }

    async function greetingsOf(character: Character, store: ChatStore): Promise<string[]> {
        const { name: userName } = await store.profile();
        return character.greetings.map(text => fillMacros(text, character.name, userName).slice(0, MAX_STORED_LENGTH));
    }

    /** A chat with one character and their opening, or an empty chat when no character is given. */
    router.post('/', async (request, response) => {
        const { store } = sessionOf(response);
        const id: unknown = request.body?.characterId;
        const character = id === undefined ? null : await characterOf(id, store);
        const greetings = character ? await greetingsOf(character, store) : [];
        const title = automaticTitle(character ? [character] : []);
        response.status(201).json({ id: await store.createChat(title, character?.id ?? null, greetings) });
    });

    /** Loads a chat whose characters are about to change. */
    async function chatToChange(request: Request, response: Response) {
        const { store, userId } = sessionOf(response);
        const chatId = chatIdOf(request);
        if (active.get(userId)?.chatId === chatId) throw new HttpError(409, 'Wait until the reply is finished.');
        const [chat, characters] = await Promise.all([store.loadChat(chatId), charactersFor(store)]);
        const members = chat.characterIds.flatMap(id => characters.get(id) ?? []);
        // A title the user chose is never replaced.
        const titleWith = (next: Character[]) => chat.title === automaticTitle(members) ? automaticTitle(next) : chat.title;
        return { store, chat, members, titleWith };
    }

    router.post('/:id/characters', async (request, response) => {
        const character = await characterOf(request.body?.characterId, sessionOf(response).store);
        const { store, chat, members, titleWith } = await chatToChange(request, response);
        if (chat.characterIds.includes(character.id)) throw new HttpError(409, `${character.name} is already in this chat.`);
        if (chat.characterIds.length >= MAX_CHARACTERS) throw new HttpError(409, `A chat can have up to ${MAX_CHARACTERS} characters.`);
        const next = [...members, character];
        if (!canShareChat(next)) throw new HttpError(400, 'An 18+ character can only share a chat with characters who are marked as adults.');
        // An opening sets its own scene, so it only fits when nobody is there and nothing has been said.
        const canOpen = chat.messages.length === 0 && members.length === 0;
        const greetings = request.body?.opening === true && canOpen ? await greetingsOf(character, store) : [];
        await store.addCharacter(chat.id, character.id, titleWith(next), greetings);
        response.json({ ok: true });
    });

    router.delete('/:id/characters/:characterId', async (request, response) => {
        const { store, chat, members, titleWith } = await chatToChange(request, response);
        const { characterId } = request.params;
        await store.setCharacters(chat.id, chat.characterIds.filter(id => id !== characterId),
            titleWith(members.filter(member => member.id !== characterId)));
        response.json({ ok: true });
    });

    router.post('/:id/reply', async (request, response) => {
        const content = contentOf(request);
        await generate(request, response, async ({ chat, members, store, send }) => {
            const history: ChatTurn[] = [...chat.messages, { role: 'user', content }];
            const speaker = speakerFor(request, members, history);
            send({ type: 'saved', messageId: await store.appendMessage(chat.id, content) });
            return speaker ? { history, speaker, save: reply => store.appendMessage(chat.id, reply, speaker.id) } : null;
        });
    });

    /** The next message by a character, without a new one from the user. */
    router.post('/:id/continue', async (request, response) => {
        await generate(request, response, async ({ chat, members, store }) => {
            const speaker = speakerFor(request, members, chat.messages);
            if (!speaker) throw new HttpError(400, 'Add a character first.');
            if (chat.messages.length === 0) throw new HttpError(400, 'Write a message first.');
            return { history: chat.messages, speaker, save: reply => store.appendMessage(chat.id, reply, speaker.id) };
        });
    });

    /** A new version of the latest reply, by the same character. */
    router.post('/:id/regenerate', async (request, response) => {
        await generate(request, response, async ({ chat, members, store }) => {
            const latest = chat.messages.at(-1);
            const history = chat.messages.slice(0, -1);
            // The first message is an opening from the card, not something the model wrote.
            if (latest?.role !== 'assistant' || history.length === 0) throw new HttpError(400, 'There is no reply to write again yet.');
            const speaker = members.find(member => member.id === latest.characterId);
            if (!speaker) throw new HttpError(400, 'The character who wrote this is no longer in the chat.');
            return { history, speaker, save: reply => store.addVariant(latest.id, reply) };
        });
    });

    router.post('/:id/stop', (request, response) => {
        const chatId = chatIdOf(request);
        const reply = active.get(sessionOf(response).userId);
        const stopped = reply?.chatId === chatId;
        if (stopped) reply.controller.abort();
        response.json({ stopped });
    });

    return router;
}

/** The model sometimes repeats the name that its reply already starts with. */
function withoutOwnName(reply: string, speaker: Character): string {
    const text = reply.trim();
    const name = callNames(speaker).find(item => text.startsWith(`${item}:`));
    return name ? text.slice(name.length + 1).trim() : text;
}
