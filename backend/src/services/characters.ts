import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export interface Character {
    id: string;
    name: string;
    tagline: string;
    tags: string[];
    /** True for characters meant for adults only. */
    nsfw: boolean;
    /** True when the card says the character is an adult. Always true for nsfw characters. */
    adult: boolean;
    description: string;
    /** Optional shorter description for chats with two characters. */
    groupDescription: string;
    personality: string;
    scenario: string;
    exampleDialogue: string;
    systemPrompt: string;
    postHistoryInstructions: string;
    greetings: string[];
    portraitPath: string | null;
}

/** The only character fields the browser may see. */
export interface PublicCharacter {
    id: string;
    name: string;
    tagline: string;
    tags: string[];
    nsfw: boolean;
    adult: boolean;
    hasPortrait: boolean;
    /** True when the user created this character. */
    own: boolean;
}

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function textList(value: unknown): string[] {
    return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

/** Only a card that is marked as safe counts as safe, so a missing mark cannot expose an adult character. */
function isNsfw(data: Record<string, any>): boolean {
    const tagged = textList(data.tags).some(tag => tag.toLowerCase() === 'nsfw');
    return tagged || text(data.extensions?.aichat?.rating).toLowerCase() !== 'sfw';
}

export function parseCard(id: string, json: string): Character {
    const card = JSON.parse(json);
    if (card?.spec !== 'chara_card_v2' || typeof card.data !== 'object' || card.data === null) {
        throw new Error('not a Character Card V2 file');
    }
    const data = card.data;
    const name = text(data.name);
    const firstMessage = text(data.first_mes);
    if (!name || !firstMessage) {
        throw new Error('a card needs a name and a first message');
    }
    return {
        id,
        name,
        tagline: text(data.extensions?.aichat?.tagline),
        tags: textList(data.tags),
        nsfw: isNsfw(data),
        adult: isNsfw(data) || data.extensions?.aichat?.adult === true,
        description: text(data.description),
        groupDescription: text(data.extensions?.aichat?.group_description),
        personality: text(data.personality),
        scenario: text(data.scenario),
        exampleDialogue: text(data.mes_example),
        systemPrompt: text(data.system_prompt),
        postHistoryInstructions: text(data.post_history_instructions),
        greetings: [firstMessage, ...textList(data.alternate_greetings)],
        portraitPath: null,
    };
}

/** An 18+ character may only share a chat with characters whose card says they are adults. */
export function canShareChat(characters: Character[]): boolean {
    return !characters.some(character => character.nsfw) || characters.every(character => character.adult);
}

/** Loads every card in the folder. A broken card is reported and skipped, so it cannot take the site down. */
export async function loadCharacters(dir: string): Promise<Map<string, Character>> {
    const characters = new Map<string, Character>();
    const files = (await readdir(dir)).filter(file => file.endsWith('.json')).sort();
    for (const file of files) {
        const id = path.basename(file, '.json');
        try {
            const character = parseCard(id, await readFile(path.join(dir, file), 'utf8'));
            const portrait = path.join(dir, `${id}.png`);
            character.portraitPath = existsSync(portrait) ? portrait : null;
            characters.set(id, character);
        } catch (error) {
            console.error(`Skipped character file ${file}:`, error instanceof Error ? error.message : error);
        }
    }
    return characters;
}

export function toPublicCharacter(character: Character, own = false): PublicCharacter {
    return {
        id: character.id,
        name: character.name,
        tagline: character.tagline,
        tags: character.tags,
        nsfw: character.nsfw,
        adult: character.adult,
        hasPortrait: character.portraitPath !== null,
        own,
    };
}
