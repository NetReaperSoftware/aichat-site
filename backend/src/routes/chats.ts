import { Router, type Request, type Response } from 'express';
import { contextTokens, limits } from '../config.ts';
import { describeError, HttpError } from '../errors.ts';
import { sessionOf } from '../middleware/auth.ts';
import type { Character } from '../services/characters.ts';
import type { KoboldClient } from '../services/kobold.ts';
import { buildPrompt, fillMacros, type ChatTurn } from '../services/prompt.ts';
import { ReplyQueue } from '../services/queue.ts';
import { RateLimiter } from '../services/rateLimit.ts';
import type { ChatStore, StoredChat } from '../services/store.ts';

/** Sent to the browser as one JSON object per line. */
export type ReplyEvent =
    | { type: 'saved'; messageId: string }
    | { type: 'waiting'; position: number }
    | { type: 'writing' }
    | { type: 'token'; text: string }
    | { type: 'done'; stopped: boolean }
    | { type: 'error'; message: string };

interface ReplyJob {
    history: ChatTurn[];
    save: (reply: string) => Promise<unknown>;
}

type PrepareJob = (chat: StoredChat, store: ChatStore, send: (event: ReplyEvent) => void) => Promise<ReplyJob>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_STORED_LENGTH = 8000;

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

export function chatRoutes(characters: Map<string, Character>, kobold: KoboldClient): Router {
    const router = Router();
    const queue = new ReplyQueue();
    const replyLimiter = new RateLimiter(limits.repliesPerMinute, 60_000);
    const active = new Map<string, { chatId: string; controller: AbortController }>();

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
            const chat = await store.loadChat(chatId);
            const character = characters.get(chat.characterId);
            if (!character) throw new HttpError(410, 'This character is no longer available.');
            const { name: userName, appearance: userAppearance } = await store.profile();
            // Checked before anything is saved, so a message is not left without a reply.
            if (!await kobold.isOnline()) throw new HttpError(503, 'The AI model is not running. Start it, then try again.');
            const job = await prepare(chat, store, send);

            let reply = '';
            let failure: unknown;
            try {
                await queue.run(userId, signal, async () => {
                    send({ type: 'writing' });
                    const prompt = await buildPrompt({
                        character,
                        userName,
                        userAppearance,
                        history: job.history,
                        maxPromptTokens: contextTokens - chat.settings.reply_tokens,
                        countTokens: text => kobold.countTokens(text),
                    });
                    signal.throwIfAborted();
                    for await (const text of kobold.streamReply(prompt, userName, signal, chat.settings)) {
                        reply += text;
                        send({ type: 'token', text });
                    }
                }, position => send({ type: 'waiting', position }));
            } catch (error) {
                if (!signal.aborted) failure = error;
            }

            // Whatever was written is kept, also after a stop or a lost connection.
            const finished = reply.trim().slice(0, MAX_STORED_LENGTH);
            if (finished) await job.save(finished);
            if (failure) throw failure;
            if (!finished && !signal.aborted) throw new HttpError(502, 'The AI model wrote nothing. Try again.');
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

    router.post('/', async (request, response) => {
        const { store } = sessionOf(response);
        const id: unknown = request.body?.characterId;
        const character = typeof id === 'string' ? characters.get(id) : undefined;
        if (!character) throw new HttpError(404, 'This character does not exist.');
        const { name: userName } = await store.profile();
        const greetings = character.greetings.map(text => fillMacros(text, character.name, userName));
        response.status(201).json({ id: await store.createChat(character.id, character.name.slice(0, 100), greetings) });
    });

    router.post('/:id/reply', async (request, response) => {
        const content = contentOf(request);
        await generate(request, response, async (chat, store, send) => {
            send({ type: 'saved', messageId: await store.appendMessage(chat.id, 'user', content) });
            return {
                history: [...chat.messages, { role: 'user', content }],
                save: reply => store.appendMessage(chat.id, 'assistant', reply),
            };
        });
    });

    /** A new version of the latest reply, or the missing reply when the user spoke last. */
    router.post('/:id/regenerate', async (request, response) => {
        await generate(request, response, async (chat, store) => {
            const latest = chat.messages.at(-1);
            if (latest?.role === 'user') {
                return { history: chat.messages, save: reply => store.appendMessage(chat.id, 'assistant', reply) };
            }
            const history = chat.messages.slice(0, -1);
            if (!latest || history.at(-1)?.role !== 'user') {
                throw new HttpError(400, 'There is no reply to write again yet.');
            }
            return { history, save: reply => store.addVariant(latest.id, reply) };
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
