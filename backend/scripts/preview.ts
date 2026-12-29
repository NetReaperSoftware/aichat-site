// npm run preview: tries the site without a Supabase project.
// Accounts and chats live in memory and disappear when this stops. Replies need the real model.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { loadCharacters } from '../src/services/characters.ts';
import { KoboldClient } from '../src/services/kobold.ts';
import { startFakeSupabase } from '../test/fakeSupabase.ts';

const { settings } = await startFakeSupabase();
const app = createApp({
    characters: await loadCharacters(config.charactersDir),
    kobold: new KoboldClient(config.koboldUrl),
    supabase: settings,
    webOrigin: config.webOrigin,
});
app.listen(config.port, config.host, error => {
    if (error) throw error;
    const web = spawn(`npm run dev --workspace web -- --port ${new URL(config.webOrigin).port}`, {
        cwd: path.resolve(import.meta.dirname, '../..'),
        shell: true,
        stdio: 'inherit',
        env: {
            ...process.env,
            VITE_SUPABASE_URL: settings.url,
            VITE_SUPABASE_ANON_KEY: settings.key,
            VITE_BACKEND_URL: `http://${config.host}:${config.port}`,
        },
    });
    web.on('exit', code => process.exit(code ?? 0));
    console.log('Preview accounts: alice@example.com and bob@example.com, both with the password "password".');
});
