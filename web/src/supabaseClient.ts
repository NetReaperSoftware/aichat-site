import { createClient } from '@supabase/supabase-js';

const url: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const key: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export const isConfigured = Boolean(url && key) && !url.includes('YOUR_PROJECT') && !key.includes('YOUR_');

export const supabase = createClient(
    isConfigured ? url : 'http://127.0.0.1',
    isConfigured ? key : 'not-configured',
);
