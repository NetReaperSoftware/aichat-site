import cors from 'cors';
import express from 'express';
import { toPublicCharacter, type Character } from './services/characters.ts';
import type { KoboldClient } from './services/kobold.ts';

export interface AppDependencies {
    characters: Map<string, Character>;
    kobold: KoboldClient;
    webOrigin: string;
}

export function createApp({ characters, kobold, webOrigin }: AppDependencies) {
    const app = express();
    app.disable('x-powered-by');
    app.use(cors({ origin: webOrigin }));
    app.use(express.json({ limit: '64kb' }));

    app.get('/health', async (_request, response) => {
        response.json({ status: 'ok', modelOnline: await kobold.isOnline() });
    });

    app.get('/characters', (_request, response) => {
        response.json([...characters.values()].map(toPublicCharacter));
    });

    return app;
}
