import path from 'node:path';
import type { SupabaseSettings } from './services/store.ts';

const siteRoot = path.resolve(import.meta.dirname, '../..');

/** Live: the backend also serves the built site. It has its own port, apart from the local version. */
const live = process.argv.includes('--live');

export const config = {
    live,
    webDir: path.resolve(siteRoot, 'web/dist'),
    host: '127.0.0.1',
    port: Number(process.env.PORT ?? (live ? 3100 : 3001)),
    webOrigin: process.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173',
    koboldUrl: process.env.KOBOLD_URL ?? 'http://127.0.0.1:5001',
    // Outside the repository on purpose: the cards contain the private prompts.
    charactersDir: process.env.CHARACTERS_DIR ?? path.resolve(siteRoot, '../characters'),
};

export const contextTokens = 24576;

/** What a user may change for each chat. The names match the columns of the chats table. */
export interface ReplySettings {
    temperature: number;
    reply_tokens: number;
    min_p: number;
    repetition_penalty: number;
}

export const defaultSettings: ReplySettings = {
    temperature: 1,
    reply_tokens: 600,
    min_p: 0.05,
    repetition_penalty: 1.1,
};

/** The same limits are checked by the database, in 002_chat_settings.sql. */
export const settingLimits: Record<keyof ReplySettings, { min: number; max: number; step: number }> = {
    temperature: { min: 0.1, max: 2, step: 0.05 },
    reply_tokens: { min: 50, max: 800, step: 10 },
    min_p: { min: 0, max: 0.3, step: 0.01 },
    repetition_penalty: { min: 1, max: 1.3, step: 0.01 },
};

/** Fills in the default for every setting that is empty, missing or outside its limits. */
export function resolveSettings(saved: Record<string, unknown>): ReplySettings {
    const settings = { ...defaultSettings };
    for (const name of Object.keys(settings) as (keyof ReplySettings)[]) {
        const value = saved[name];
        const { min, max } = settingLimits[name];
        if (typeof value === 'number' && value >= min && value <= max) settings[name] = value;
    }
    return settings;
}

export const limits = {
    messageLength: 4000,
    /** How many characters a user can create. */
    ownCharacters: 50,
    repliesPerMinute: 15,
    requestsPerMinute: 120,
    /** For each address, also without a login. Higher, because people in one home share an address. */
    visitorRequestsPerMinute: 300,
};

/** Reads the Supabase settings, and refuses a missing or secret key with a clear message. */
export function readSupabaseSettings(env: NodeJS.ProcessEnv = process.env): SupabaseSettings {
    const url = env.SUPABASE_URL?.trim() ?? '';
    const key = env.SUPABASE_ANON_KEY?.trim() ?? '';
    if (!url || !key || url.includes('YOUR_PROJECT') || key.includes('YOUR_')) {
        throw new Error('Add the Supabase URL and publishable key to backend/.env first.');
    }
    if (isSecretKey(key)) {
        throw new Error('backend/.env contains a secret key. Use the publishable (or anon) key instead.');
    }
    return { url, key };
}

function isSecretKey(key: string): boolean {
    if (key.startsWith('sb_secret_')) return true;
    try {
        // Older keys are tokens that say which role they give.
        return JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()).role === 'service_role';
    } catch {
        return false;
    }
}
