import type { Character } from './characters.ts';

export interface ChatTurn {
    role: 'user' | 'assistant';
    content: string;
}

export interface PromptOptions {
    character: Character;
    userName: string;
    /** The user's short description of themselves, or empty. */
    userAppearance?: string;
    history: ChatTurn[];
    /** Largest prompt allowed, in tokens, with room for the reply already taken off. */
    maxPromptTokens: number;
    countTokens: (text: string) => Promise<number>;
}

export class PromptTooLongError extends Error {}

const BASE_INSTRUCTION = 'Write {{char}}\'s next reply in a fictional chat between {{char}} and {{user}}.';
const CONTROL_TAG = /\[(\/?[A-Z]+(?:_[A-Z]+)*)\]/g;
const SPECIAL_TOKEN = /<(\/?s|unk|pad)>/g;

/**
 * Makes model control tags harmless. Brackets are swapped, not removed, because
 * removing a tag could join the text around it into a new one.
 */
export function neutraliseTags(text: string): string {
    return text.replace(CONTROL_TAG, '($1)').replace(SPECIAL_TOKEN, '($1)');
}

export function fillMacros(text: string, characterName: string, userName: string): string {
    return text.replace(/\{\{(char|user)\}\}/gi, (_, macro: string) =>
        macro.toLowerCase() === 'char' ? characterName : userName);
}

export function buildSystemPrompt(character: Character, userName: string, userAppearance = ''): string {
    const instructions = character.systemPrompt
        ? character.systemPrompt.replace(/\{\{original\}\}/gi, () => BASE_INSTRUCTION)
        : BASE_INSTRUCTION;
    const examples = character.exampleDialogue.replace(/<START>/gi, '***').trim();
    const sections = [
        instructions,
        character.description,
        character.personality && `{{char}}'s personality: ${character.personality}`,
        character.scenario && `Scenario: ${character.scenario}`,
        userAppearance && `{{user}}'s appearance, as {{user}} describes it: ${userAppearance}`,
        examples && `Examples of how {{char}} talks. They are not part of this chat:\n${examples}`,
        character.postHistoryInstructions,
    ].filter(Boolean).join('\n\n');
    return neutraliseTags(fillMacros(sections, character.name, neutraliseTags(userName)));
}

function mergeTurns(history: ChatTurn[]): ChatTurn[] {
    const merged: ChatTurn[] = [];
    for (const turn of history) {
        const last = merged.at(-1);
        if (last?.role === turn.role) {
            last.content += `\n\n${turn.content}`;
        } else {
            merged.push({ ...turn });
        }
    }
    return merged;
}

/** Mistral V7-Tekken format. KoboldCpp adds the start-of-text token itself. */
export function formatPrompt(systemPrompt: string, history: ChatTurn[]): string {
    const turns = mergeTurns(history).map(({ role, content }) => {
        const safe = neutraliseTags(content);
        return role === 'user' ? `[INST]${safe}[/INST]` : `${safe}</s>`;
    });
    return `[SYSTEM_PROMPT]${systemPrompt}[/SYSTEM_PROMPT]${turns.join('')}`;
}

/** Builds the prompt, leaving out the oldest messages when the chat no longer fits. */
export async function buildPrompt(options: PromptOptions): Promise<string> {
    const { character, userName, userAppearance, history, maxPromptTokens, countTokens } = options;
    if (history.at(-1)?.role !== 'user') {
        throw new Error('The last message must come from the user');
    }
    const systemPrompt = buildSystemPrompt(character, userName, userAppearance);
    const promptFrom = (start: number) => formatPrompt(systemPrompt, history.slice(start));
    const fits = async (start: number) => await countTokens(promptFrom(start)) <= maxPromptTokens;

    if (await fits(0)) return promptFrom(0);

    let low = 1;
    let high = history.length - 1;
    if (low > high || !await fits(high)) {
        throw new PromptTooLongError('This message is too long for the model');
    }
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (await fits(middle)) high = middle;
        else low = middle + 1;
    }
    return promptFrom(low);
}
