import { createApp } from './app.ts';
import { config } from './config.ts';
import { loadCharacters } from './services/characters.ts';
import { KoboldClient } from './services/kobold.ts';

const characters = await loadCharacters(config.charactersDir);
const kobold = new KoboldClient(config.koboldUrl);

createApp({ characters, kobold, webOrigin: config.webOrigin }).listen(config.port, config.host, error => {
    if (error) throw error;
    console.log(`Backend ready on http://${config.host}:${config.port} with ${characters.size} characters`);
});
