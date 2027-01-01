import { Router, type Request, type Response } from 'express';
import { limits } from '../config.ts';
import { HttpError } from '../errors.ts';
import { sessionOf } from '../middleware/auth.ts';
import { buildCard, parseForm, type CharacterForm } from '../services/characterForm.ts';
import { characterDetails, toPublicCharacter, type Character } from '../services/characters.ts';
import { fillMacros } from '../services/prompt.ts';

/** The site's characters, and the ones that the user created. */
export function characterRoutes(characters: Map<string, Character>): Router {
    const router = Router();

    router.get('/', async (_request, response) => {
        const own = await sessionOf(response).store.ownCharacters();
        response.json([
            ...own.map(character => toPublicCharacter(character, true)),
            ...[...characters.values()].map(character => toPublicCharacter(character)),
        ]);
    });

    router.get('/:id/portrait', (request, response) => {
        const portrait = characters.get(request.params.id)?.portraitPath;
        if (!portrait) throw new HttpError(404, 'This character has no portrait.');
        response.sendFile(portrait);
    });

    /** The first message, which every new chat shows anyway. */
    router.get('/:id/opening', async (request, response) => {
        const { store } = sessionOf(response);
        const { id } = request.params;
        const character = characters.get(id) ?? (await store.ownCharacters()).find(item => item.id === id);
        if (!character) throw new HttpError(404, 'This character does not exist.');
        response.json({ text: fillMacros(character.greetings[0]!, character.name, (await store.profile()).name) });
    });

    /** What users may read about one of the site's characters. The prompts in the card stay private. */
    router.get('/:id/details', async (request, response) => {
        const character = characters.get(request.params.id);
        if (!character) throw new HttpError(404, 'This character does not exist.');
        const { name } = await sessionOf(response).store.profile();
        response.json(characterDetails(character).map(({ label, text }) => ({
            label: fillMacros(label, character.name, name),
            text: fillMacros(text, character.name, name),
        })));
    });

    /** The answers of a character that the user created. The site's own cards have none. */
    async function ownForm(request: Request, response: Response): Promise<{ id: string; form: CharacterForm }> {
        const { id } = request.params;
        const saved = (await sessionOf(response).store.ownForms()).find(item => item.id === id);
        if (!saved) throw new HttpError(404, 'This character does not exist, or is not yours.');
        return saved;
    }

    router.get('/:id/form', async (request, response) => {
        response.json((await ownForm(request, response)).form);
    });

    router.get('/:id/card', async (request, response) => {
        response.json(buildCard((await ownForm(request, response)).form));
    });

    router.post('/', async (request, response) => {
        const { store } = sessionOf(response);
        const form = parseForm(request.body);
        if ((await store.ownForms()).length >= limits.ownCharacters) {
            throw new HttpError(409, `You can have up to ${limits.ownCharacters} characters. Delete one first.`);
        }
        response.status(201).json({ id: await store.createCharacter(form) });
    });

    router.put('/:id', async (request, response) => {
        const { id } = await ownForm(request, response);
        await sessionOf(response).store.saveCharacter(id, parseForm(request.body));
        response.json({ id });
    });

    router.delete('/:id', async (request, response) => {
        const { id } = await ownForm(request, response);
        await sessionOf(response).store.deleteCharacter(id);
        response.json({ ok: true });
    });

    return router;
}
