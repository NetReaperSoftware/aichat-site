import type { SettingName } from './api.ts';
import { supabase } from './supabaseClient.ts';

// The user's own chats, straight from Supabase. Row-level security limits every query to them.
export interface Chat {
    id: string;
    character_ids: string[];
    title: string;
    updated_at: string;
}

export interface Version {
    id: string;
    variant_index: number;
    content: string;
}

export interface Message {
    id: string;
    position: number;
    role: 'user' | 'assistant';
    character_id: string | null;
    selected_variant: number;
    message_variants: Version[];
}

export const PAGE_SIZE = 100;
export const STORED_LIMIT = 8000;

interface Result<T> {
    data: T;
    error: { message: string } | null;
}

function check<T>({ data, error }: Result<T>): NonNullable<T> {
    if (error) {
        console.error(error);
        throw new Error('Your saved chats cannot be reached. Try again soon.');
    }
    return data as NonNullable<T>;
}

/** Updates and deletions that match no row are not errors for the database, but they are for the user. */
function checkChanged(result: Result<unknown[] | null>): void {
    if (check(result).length === 0) throw new Error('This was already deleted.');
}

export async function listChats(): Promise<Chat[]> {
    return check(await supabase.from('chats').select('id, character_ids, title, updated_at')
        .order('updated_at', { ascending: false }).limit(200));
}

export async function getChat(id: string): Promise<Chat | null> {
    const result = await supabase.from('chats').select('id, character_ids, title, updated_at').eq('id', id).maybeSingle();
    // A malformed id in the address is simply a chat that does not exist.
    if (result.error?.code === '22P02') return null;
    return check<Chat | null>(result);
}

/** A setting that is null follows the site's default. */
export type ChatSettings = Record<SettingName, number | null>;

const SETTINGS_MIGRATION = '002_chat_settings.sql';

export async function getChatSettings(id: string): Promise<ChatSettings> {
    return checkColumns(await supabase.from('chats')
        .select('temperature, reply_tokens, min_p, repetition_penalty').eq('id', id).single(), SETTINGS_MIGRATION);
}

export async function saveChatSettings(id: string, settings: ChatSettings): Promise<void> {
    checkColumns(await supabase.from('chats').update(settings).eq('id', id).select('id').single(), SETTINGS_MIGRATION);
}

/** Explains which file to run when the database does not have the needed columns yet. */
function checkColumns<T>(result: Result<T> & { error: { code?: string } | null }, migration: string): NonNullable<T> {
    // An undefined column, or a column or function that the Supabase interface does not know.
    if (['42703', 'PGRST204', 'PGRST202'].includes(result.error?.code ?? '')) {
        throw new Error(`This needs a database update. Run supabase/migrations/${migration} in the Supabase SQL Editor.`);
    }
    return check(result);
}

export async function renameChat(id: string, title: string): Promise<void> {
    checkChanged(await supabase.from('chats').update({ title }).eq('id', id).select('id'));
}

export async function deleteChat(id: string): Promise<void> {
    check(await supabase.from('chats').delete().eq('id', id).select('id'));
}

/** The newest page of messages, or the page before a given position. Oldest first. */
export async function listMessages(chatId: string, before?: number): Promise<Message[]> {
    let query = supabase.from('messages')
        .select('id, position, role, character_id, selected_variant, message_variants(id, variant_index, content)')
        .eq('chat_id', chatId);
    if (before !== undefined) query = query.lt('position', before);
    const messages = check(await query.order('position', { ascending: false }).limit(PAGE_SIZE)) as Message[];
    for (const message of messages) message.message_variants.sort((a, b) => a.variant_index - b.variant_index);
    return messages.reverse();
}

export async function selectVersion(messageId: string, index: number): Promise<void> {
    checkChanged(await supabase.from('messages').update({ selected_variant: index }).eq('id', messageId).select('id'));
}

export async function editVersion(versionId: string, content: string): Promise<void> {
    checkChanged(await supabase.from('message_variants').update({ content }).eq('id', versionId).select('id'));
}

export async function deleteMessagesFrom(chatId: string, position: number): Promise<void> {
    check(await supabase.from('messages').delete().eq('chat_id', chatId).gte('position', position).select('id'));
}

export interface Profile {
    display_name: string;
    appearance: string;
}

/** The stars of everyone together, and the user's own. */
export interface CharacterStars {
    average: number | null;
    count: number;
    mine: number | null;
}

const RATINGS_MIGRATION = '006_character_ratings.sql';

export async function getCharacterStars(characterId: string): Promise<CharacterStars> {
    return checkColumns(await supabase.rpc('character_rating', { p_character_id: characterId }), RATINGS_MIGRATION);
}

export type Averages = Record<string, { average: number; count: number }>;

/** The average stars by character id. Characters without ratings are left out. */
export async function getAverages(characterIds: string[]): Promise<Averages> {
    return checkColumns(await supabase.rpc('character_averages', { p_character_ids: characterIds }), '007_character_averages.sql');
}

/** Saves the user's stars, or removes them with null. Returns the new totals. */
export async function rateCharacter(characterId: string, stars: number | null): Promise<CharacterStars> {
    return checkColumns(await supabase.rpc('rate_character', { p_character_id: characterId, p_stars: stars }), RATINGS_MIGRATION);
}

export const NAME_LIMIT = 40;
export const APPEARANCE_LIMIT = 300;

export async function getProfile(): Promise<Profile> {
    const row = check<Partial<Profile> | null>(await supabase.from('profiles').select('*').maybeSingle());
    return { display_name: row?.display_name ?? 'User', appearance: row?.appearance ?? '' };
}

export async function saveProfile(userId: string, profile: Profile): Promise<void> {
    checkColumns(await supabase.from('profiles').update(profile).eq('user_id', userId).select('user_id').single(),
        '003_profile_appearance.sql');
}
