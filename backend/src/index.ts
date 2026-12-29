import { createApp } from './app.ts';
import { config, readSupabaseSettings } from './config.ts';
import { loadCharacters } from './services/characters.ts';
import { KoboldClient } from './services/kobold.ts';
import type { SupabaseSettings } from './services/store.ts';

let supabase: SupabaseSettings;
try {
    supabase = readSupabaseSettings();
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
}

const characters = await loadCharacters(config.charactersDir);
const kobold = new KoboldClient(config.koboldUrl);

createApp({ characters, kobold, supabase, webOrigin: config.webOrigin }).listen(config.port, config.host, error => {
    if (error) throw error;
    console.log(`Backend ready on http://${config.host}:${config.port} with ${characters.size} characters`);
});
