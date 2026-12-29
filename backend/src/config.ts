import path from 'node:path';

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
