import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { config, readSupabaseSettings } from './config.ts';
import { loadCharacters } from './services/characters.ts';
import { KoboldClient } from './services/kobold.ts';
import { areSignUpsOff, type SupabaseSettings } from './services/store.ts';

let supabase: SupabaseSettings;
try {
    supabase = readSupabaseSettings();
    if (config.live) await checkReadyForLive(supabase);
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
}

const characters = await loadCharacters(config.charactersDir);
const kobold = new KoboldClient(config.koboldUrl);

const website = config.live ? { webDir: config.webDir } : { webOrigin: config.webOrigin };
createApp({ characters, kobold, supabase, ...website }).listen(config.port, config.host, error => {
    if (error) throw error;
    console.log(`Backend ready on http://${config.host}:${config.port} with ${characters.size} characters`);
});

async function checkReadyForLive(settings: SupabaseSettings): Promise<void> {
    if (!existsSync(path.join(config.webDir, 'index.html'))) throw new Error('Build the site first, with npm run build.');
    const signUpsOff = await areSignUpsOff(settings).catch(error => {
        throw new Error('Could not check with Supabase that sign-ups are off. Is the project paused, or the internet down?', { cause: error });
    });
    if (!signUpsOff) {
        throw new Error('Not going live: anyone could create an account. Turn off "Allow new users to sign up" in Supabase, under Authentication.');
    }
}
