import type { CharacterForm } from './characterForm.ts';
import { readJsonLines } from './stream.ts';
import { supabase } from './supabaseClient.ts';

// The parts that need the character prompts or the model go through the backend.
// The built site is served by the backend itself, so there both have the same address.
const backendUrl: string = import.meta.env.PROD ? '' : (import.meta.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:3001').replace(/\/+$/, '');

export interface Character {
    id: string;
    name: string;
    tagline: string;
    tags: string[];
    nsfw: boolean;
    /** True when the character is marked as an adult. */
    adult: boolean;
    hasPortrait: boolean;
    /** True when this user created the character. */
    own: boolean;
}

/** Matches ReplyEvent in backend/src/routes/chats.ts. */
export type ReplyEvent =
    | { type: 'saved'; messageId: string }
    | { type: 'speaker'; characterId: string }
    | { type: 'waiting'; position: number }
    | { type: 'writing' }
    | { type: 'token'; text: string }
    | { type: 'done'; stopped: boolean }
    | { type: 'error'; message: string };

export type Health = 'ok' | 'model-off' | 'backend-off';

export const MESSAGE_LIMIT = 4000;

async function request(path: string, body?: unknown, signal?: AbortSignal, method = body === undefined ? 'GET' : 'POST'): Promise<Response> {
    const { data } = await supabase.auth.getSession();
    let response: Response;
    try {
        response = await fetch(backendUrl + path, {
            method,
            headers: {
                Authorization: `Bearer ${data.session?.access_token ?? ''}`,
                ...(body !== undefined && { 'Content-Type': 'application/json' }),
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
            ...(signal && { signal }),
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new Error('The chat server cannot be reached.', { cause: error });
    }
    if (!response.ok) {
        const answer = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(answer?.error ?? 'Something went wrong. Try again.');
    }
    return response;
}

let characters: Promise<Character[]> | null = null;

/** The site's characters change only when the backend restarts, so one successful answer is kept. */
export function getCharacters(): Promise<Character[]> {
    characters ??= request('/characters').then(response => response.json() as Promise<Character[]>);
    characters.catch(() => { characters = null; });
    return characters;
}

/** Needed after a change to the user's own characters, and when someone else logs in. */
export function forgetCharacters(): void {
    characters = null;
}

/** The message a new chat with this character starts with. */
export async function getOpening(id: string): Promise<string> {
    return (await (await request(`/characters/${encodeURIComponent(id)}/opening`)).json() as { text: string }).text;
}

/** Matches CharacterDetail in backend/src/services/characters.ts. */
export interface CharacterDetail {
    label: string;
    text: string;
}

/** What users may read about one of the site's characters. Created characters have a form instead. */
export async function getCharacterDetails(id: string): Promise<CharacterDetail[]> {
    return await (await request(`/characters/${encodeURIComponent(id)}/details`)).json() as CharacterDetail[];
}

export async function getCharacterForm(id: string): Promise<CharacterForm> {
    return await (await request(`/characters/${encodeURIComponent(id)}/form`)).json() as CharacterForm;
}

/** The character as a Character Card V2 file. */
export async function getCard(id: string): Promise<Blob> {
    const card: unknown = await (await request(`/characters/${encodeURIComponent(id)}/card`)).json();
    return new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
}

/** Saves a new character, or changes the one with the given id. Returns the id. */
export async function saveCharacter(form: CharacterForm, id: string | null): Promise<string> {
    const response = id
        ? await request(`/characters/${encodeURIComponent(id)}`, form, undefined, 'PUT')
        : await request('/characters', form);
    forgetCharacters();
    return (await response.json() as { id: string }).id;
}

export async function deleteCharacter(id: string): Promise<void> {
    await request(`/characters/${encodeURIComponent(id)}`, undefined, undefined, 'DELETE');
    forgetCharacters();
}

export type SettingName = 'temperature' | 'reply_tokens' | 'min_p' | 'repetition_penalty';

export interface SettingOptions {
    defaults: Record<SettingName, number>;
    limits: Record<SettingName, { min: number; max: number; step: number }>;
}

export async function getSettingOptions(): Promise<SettingOptions> {
    return await (await request('/settings')).json() as SettingOptions;
}

const portraits = new Map<string, Promise<string>>();

/** Portraits need a login, which a plain image address cannot send. */
export function getPortrait(id: string): Promise<string> {
    let portrait = portraits.get(id);
    if (!portrait) {
        portrait = request(`/characters/${encodeURIComponent(id)}/portrait`)
            .then(async response => URL.createObjectURL(await response.blob()));
        portrait.catch(() => portraits.delete(id));
        portraits.set(id, portrait);
    }
    return portrait;
}

/** Starts a chat with a character, or an empty one. */
export async function createChat(characterId?: string): Promise<string> {
    const response = await request('/chats', { characterId });
    return (await response.json() as { id: string }).id;
}

/** With an opening, the character starts the chat with the first message from their card. */
export async function addCharacter(chatId: string, characterId: string, opening: boolean): Promise<void> {
    await request(`/chats/${chatId}/characters`, { characterId, opening });
}

export async function removeCharacter(chatId: string, characterId: string): Promise<void> {
    await request(`/chats/${chatId}/characters/${encodeURIComponent(characterId)}`, undefined, undefined, 'DELETE');
}

export type ReplyRequest =
    | { action: 'reply'; content: string }
    /** Another message without a new one from the user, by the given character or whoever is next. */
    | { action: 'continue'; characterId?: string }
    /** Another version of the latest reply. */
    | { action: 'regenerate' };

export async function* streamReply(chatId: string, { action, ...body }: ReplyRequest, signal: AbortSignal): AsyncGenerator<ReplyEvent> {
    const response = await request(`/chats/${chatId}/${action}`, body, signal);
    if (response.body) yield* readJsonLines<ReplyEvent>(response.body);
}

export async function stopReply(chatId: string): Promise<void> {
    await request(`/chats/${chatId}/stop`, {});
}

export async function getHealth(): Promise<Health> {
    try {
        const response = await fetch(`${backendUrl}/health`, { signal: AbortSignal.timeout(8000) });
        const { modelOnline } = await response.json() as { modelOnline: boolean };
        return modelOnline ? 'ok' : 'model-off';
    } catch {
        return 'backend-off';
    }
}
