import type { Character } from './api.ts';

/** The answers for a character. Matches CharacterForm in backend/src/services/characterForm.ts. */
export interface CharacterForm {
    name: string;
    tagline: string;
    age: number | null;
    about: string;
    personality: string;
    contradiction: string;
    appearance: string;
    background: string;
    likes: string;
    dislikes: string;
    laugh: string;
    scenario: string;
    firstMessage: string;
    examples: { user: string; reply: string }[];
    facts: string;
    style: 'scene' | 'talk';
    rating: 'sfw' | 'nsfw';
    tags: string[];
}

export type TextField = 'name' | 'tagline' | 'about' | 'personality' | 'contradiction' | 'appearance' | 'background'
    | 'likes' | 'dislikes' | 'laugh' | 'scenario' | 'firstMessage' | 'facts';

export const MAX_EXAMPLES = 3;
export const EXAMPLE_LENGTH = { user: 300, reply: 1000 };
export const MAX_TAGS = 10;

export const emptyForm: CharacterForm = {
    name: '', tagline: '', age: null, about: '', personality: '', contradiction: '', appearance: '', background: '',
    likes: '', dislikes: '', laugh: '', scenario: '', firstMessage: '', examples: [{ user: '', reply: '' }], facts: '',
    style: 'scene', rating: 'sfw', tags: [],
};

// A new character that is not saved yet stays in this browser, so a reload or a wrong tap does not lose it.
const draftKey = (userId: string) => `aichat-character-draft-${userId}`;

export function readDraft(userId: string): CharacterForm {
    try {
        return { ...emptyForm, ...JSON.parse(localStorage.getItem(draftKey(userId)) ?? '{}') as Partial<CharacterForm> };
    } catch {
        return emptyForm;
    }
}

export function saveDraft(userId: string, form: CharacterForm | null): void {
    if (form) localStorage.setItem(draftKey(userId), JSON.stringify(form));
    else localStorage.removeItem(draftKey(userId));
}

/** A file name that works everywhere, such as "elias-marsh.json". */
export function cardFileName(name: Character['name']): string {
    const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return `${plain.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'character'}.json`;
}
