import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { resolveSettings, type ReplySettings } from '../config.ts';
import type { ChatTurn } from './prompt.ts';

export class NotFoundError extends Error {}
export class StoreOfflineError extends Error {}
export class StoreError extends Error {}

export interface StoredMessage extends ChatTurn {
    id: string;
}

export interface StoredChat {
    id: string;
    characterId: string;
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

    async createChat(characterId: string, title: string, greetings: string[]): Promise<string> {
        return unwrap<string>(await this.#client.rpc('create_chat', {
            p_character_id: characterId, p_title: title, p_greetings: greetings,
        }));
    }

    async loadChat(id: string): Promise<StoredChat> {
        const [chatResult, messagesResult] = await Promise.all([
            this.#client.from('chats').select('*').eq('id', id).maybeSingle(),
            this.#client.from('messages')
                .select('id, role, selected_variant, message_variants(variant_index, content)')
                .eq('chat_id', id)
                .order('position', { ascending: false })
                .limit(HISTORY_LIMIT),
        ]);
        const chat = unwrap<{ id: string; character_id: string } & Record<string, unknown>>(chatResult);
        const rows = unwrap<{
            id: string;
            role: ChatTurn['role'];
            selected_variant: number;
            message_variants: { variant_index: number; content: string }[];
        }[]>(messagesResult);
        const messages = rows.reverse().flatMap(row => {
            const variant = row.message_variants.find(item => item.variant_index === row.selected_variant);
            return variant ? [{ id: row.id, role: row.role, content: variant.content }] : [];
        });
        return { id: chat.id, characterId: chat.character_id, settings: resolveSettings(chat), messages };
    }

    async appendMessage(chatId: string, role: ChatTurn['role'], content: string): Promise<string> {
        return unwrap<string>(await this.#client.rpc('append_message', {
            p_chat_id: chatId, p_role: role, p_content: content,
        }));
    }

    async addVariant(messageId: string, content: string): Promise<number> {
        return unwrap<number>(await this.#client.rpc('add_variant', { p_message_id: messageId, p_content: content }));
    }
}
