import path from 'node:path';
import type { SupabaseSettings } from './services/store.ts';

const siteRoot = path.resolve(import.meta.dirname, '../..');

export const config = {
    host: '127.0.0.1',
    port: Number(process.env.PORT ?? 3001),
    webOrigin: process.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173',
    koboldUrl: process.env.KOBOLD_URL ?? 'http://127.0.0.1:5001',
    // Outside the repository on purpose: the cards contain the private prompts.
    charactersDir: process.env.CHARACTERS_DIR ?? path.resolve(siteRoot, '../characters'),
};

export const modelSettings = {
    contextTokens: 16384,
    replyTokens: 350,
    temperature: 1,
    minP: 0.05,
    repetitionPenalty: 1.1,
};

export const limits = {
    messageLength: 4000,
    repliesPerMinute: 15,
    requestsPerMinute: 120,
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
