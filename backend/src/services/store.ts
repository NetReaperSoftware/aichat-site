import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { limits, resolveSettings, type ReplySettings } from '../config.ts';
import { buildCard, parseForm, type CharacterForm } from './characterForm.ts';
import { parseCard, type Character } from './characters.ts';
import type { ChatTurn } from './prompt.ts';

export class NotFoundError extends Error {}
export class StoreOfflineError extends Error {}
export class StoreError extends Error {}
/** The characters table does not exist yet. */
export class MissingTableError extends Error {}

export interface StoredMessage extends ChatTurn {
    id: string;
}

export interface StoredChat {
    id: string;
    title: string;
    characterIds: string[];
    /** Who wrote the very first message: a character, or null for the user or an empty chat. */
    openedBy: string | null;
    settings: ReplySettings;
    messages: StoredMessage[];
}

export interface UserProfile {
    name: string;
    appearance: string;
}

export interface SupabaseSettings {
    url: string;
    key: string;
}

// More than the model's context can hold, and below Supabase's limit of 1000 rows per request.
const HISTORY_LIMIT = 500;
const REQUEST_TIMEOUT_MS = 15000;

interface Result<T> {
    data: T | null;
    error: { code?: string; message: string } | null;
    status: number;
}

function unwrap<T>({ data, error, status }: Result<T>): T {
    if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') throw new MissingTableError(error.message);
        if (error.code === 'P0002') throw new NotFoundError(error.message);
        if (status === 0 || status >= 502) throw new StoreOfflineError(error.message);
        throw new StoreError(`${error.code ?? status}: ${error.message}`);
    }
    if (data === null) throw new NotFoundError('Nothing found');
    return data;
}

function fetchWithTimeout(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

export function createAnonClient({ url, key }: SupabaseSettings, token?: string): SupabaseClient {
    return createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
            fetch: fetchWithTimeout,
            headers: token ? { Authorization: `Bearer ${token}` } : {},
        },
    });
}

/** True when nobody can create their own account. The publishable key alone would be enough to do so. */
export async function areSignUpsOff({ url, key }: SupabaseSettings): Promise<boolean> {
    const response = await fetchWithTimeout(`${url.replace(/\/+$/, '')}/auth/v1/settings`, { headers: { apikey: key } });
    if (!response.ok) throw new StoreError(`Supabase answered with status ${response.status}`);
    return (await response.json() as { disable_signup?: unknown }).disable_signup === true;
}

/** Asks Supabase who a token belongs to. Returns null when the token is not valid. */
export function createTokenChecker(settings: SupabaseSettings): (token: string) => Promise<string | null> {
    const client = createAnonClient(settings);
    return async token => {
        const { data, error } = await client.auth.getUser(token);
        if (isAuthRetryableFetchError(error)) throw new StoreOfflineError(error.message);
        return error ? null : data.user.id;
    };
}

/** Chat storage for one signed-in user. It uses their own token, so row-level security applies. */
export class ChatStore {
    readonly #client: SupabaseClient;

    constructor(settings: SupabaseSettings, token: string) {
        this.#client = createAnonClient(settings, token);
    }

    async profile(): Promise<UserProfile> {
        const result = await this.#client.from('profiles').select('*').maybeSingle();
        if (!result.error && result.data === null) return { name: 'User', appearance: '' };
        const row = unwrap<{ display_name: string; appearance?: string }>(result);
        return { name: row.display_name, appearance: row.appearance ?? '' };
    }

    async createChat(title: string, characterId: string | null, greetings: string[]): Promise<string> {
        return unwrap<string>(await this.#client.rpc('create_chat', {
            p_title: title, p_character_id: characterId, p_greetings: greetings,
        }));
    }

    async addCharacter(chatId: string, characterId: string, title: string, greetings: string[]): Promise<void> {
        const result = await this.#client.rpc('add_character', {
            p_chat_id: chatId, p_character_id: characterId, p_title: title, p_greetings: greetings,
        });
        // The function returns nothing, so only an error matters here.
        unwrap({ ...result, data: true });
    }

    async setCharacters(chatId: string, characterIds: string[], title: string): Promise<void> {
        unwrap(await this.#client.from('chats').update({ character_ids: characterIds, title }).eq('id', chatId).select('id').maybeSingle());
    }

    /** The characters this user created, the newest first. */
    async ownForms(): Promise<{ id: string; form: CharacterForm }[]> {
        const result = await this.#client.from('characters').select('id, form').order('created_at', { ascending: false }).limit(limits.ownCharacters);
        return unwrap<{ id: string; form: unknown }[]>(result).flatMap(({ id, form }) => {
            try {
                return [{ id, form: parseForm(form) }];
            } catch {
                return [];
            }
        });
    }

    async ownCharacters(): Promise<Character[]> {
        try {
            return (await this.ownForms()).map(({ id, form }) => parseCard(id, JSON.stringify(buildCard(form))));
        } catch (error) {
            // Everything else works without this table, so the site does not wait for the database update.
            if (error instanceof MissingTableError) return [];
            throw error;
        }
    }

    async createCharacter(form: CharacterForm): Promise<string> {
        return unwrap<{ id: string }>(await this.#client.from('characters').insert({ form }).select('id').single()).id;
    }

    async saveCharacter(id: string, form: CharacterForm): Promise<void> {
        unwrap(await this.#client.from('characters').update({ form, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle());
    }

    async deleteCharacter(id: string): Promise<void> {
        unwrap(await this.#client.from('characters').delete().eq('id', id).select('id').maybeSingle());
    }

    async loadChat(id: string): Promise<StoredChat> {
        const [chatResult, messagesResult, firstResult] = await Promise.all([
            this.#client.from('chats').select('*').eq('id', id).maybeSingle(),
            this.#client.from('messages')
                .select('id, role, character_id, selected_variant, message_variants(variant_index, content)')
                .eq('chat_id', id)
                .order('position', { ascending: false })
                .limit(HISTORY_LIMIT),
            this.#client.from('messages').select('character_id').eq('chat_id', id).eq('position', 0),
        ]);
        const chat = unwrap<{ id: string; title: string; character_ids: string[] } & Record<string, unknown>>(chatResult);
        const rows = unwrap<{
            id: string;
            role: ChatTurn['role'];
            character_id: string | null;
            selected_variant: number;
            message_variants: { variant_index: number; content: string }[];
        }[]>(messagesResult);
        const messages = rows.reverse().flatMap(row => {
            const variant = row.message_variants.find(item => item.variant_index === row.selected_variant);
            return variant ? [{ id: row.id, role: row.role, content: variant.content, characterId: row.character_id }] : [];
        });
        return {
            id: chat.id,
            title: chat.title,
            characterIds: chat.character_ids,
            openedBy: unwrap<{ character_id: string | null }[]>(firstResult)[0]?.character_id ?? null,
            settings: resolveSettings(chat),
            messages,
        };
    }

    /** Without a character, the message is the user's. */
    async appendMessage(chatId: string, content: string, characterId: string | null = null): Promise<string> {
        return unwrap<string>(await this.#client.rpc('append_message', {
            p_chat_id: chatId, p_role: characterId ? 'assistant' : 'user', p_content: content, p_character_id: characterId,
        }));
    }

    async addVariant(messageId: string, content: string): Promise<number> {
        return unwrap<number>(await this.#client.rpc('add_variant', { p_message_id: messageId, p_content: content }));
    }
}
