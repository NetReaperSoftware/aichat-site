import { readJsonLines } from './stream.ts';
import { supabase } from './supabaseClient.ts';

// The parts that need the character prompts or the model go through the backend.
const backendUrl: string = (import.meta.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:3001').replace(/\/+$/, '');

export interface Character {
    id: string;
    name: string;
    tagline: string;
    tags: string[];
    nsfw: boolean;
    hasPortrait: boolean;
}

/** Matches ReplyEvent in backend/src/routes/chats.ts. */
export type ReplyEvent =
    | { type: 'saved'; messageId: string }
    | { type: 'waiting'; position: number }
    | { type: 'writing' }
    | { type: 'token'; text: string }
    | { type: 'done'; stopped: boolean }
    | { type: 'error'; message: string };

export type Health = 'ok' | 'model-off' | 'backend-off';

export const MESSAGE_LIMIT = 4000;

async function request(path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const { data } = await supabase.auth.getSession();
    let response: Response;
    try {
        response = await fetch(backendUrl + path, {
            method: body === undefined ? 'GET' : 'POST',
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

/** Characters change only when the backend restarts, so one successful answer is kept. */
export function getCharacters(): Promise<Character[]> {
    characters ??= request('/characters').then(response => response.json() as Promise<Character[]>);
    characters.catch(() => { characters = null; });
    return characters;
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

export async function createChat(characterId: string): Promise<string> {
    const response = await request('/chats', { characterId });
    return (await response.json() as { id: string }).id;
}

/** Sends a message, or without one asks for a new version of the latest reply. */
export async function* streamReply(chatId: string, content: string | null, signal: AbortSignal): AsyncGenerator<ReplyEvent> {
    const response = content === null
        ? await request(`/chats/${chatId}/regenerate`, {}, signal)
        : await request(`/chats/${chatId}/reply`, { content }, signal);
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
