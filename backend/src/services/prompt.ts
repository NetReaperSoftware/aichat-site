import type { Character } from './characters.ts';

export interface ChatTurn {
    role: 'user' | 'assistant';
    content: string;
    /** Who wrote it, for replies. */
    characterId?: string | null;
}

export interface PromptOptions {
    character: Character;
    /** False when the chat did not start with this character's opening, so another scene applies. */
    useScenario?: boolean;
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
/** Goes right before the reply. Rules that stand only at the top of a long prompt lose their hold on the length. */
const REPLY_REMINDER = '(Write {{char}}\'s reply at the full length given in the rules, in well-developed paragraphs. Do not write words, actions or thoughts for {{user}}.)';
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

export function buildSystemPrompt(character: Character, userName: string, userAppearance = '', useScenario = true): string {
    const instructions = character.systemPrompt
        ? character.systemPrompt.replace(/\{\{original\}\}/gi, () => BASE_INSTRUCTION)
        : BASE_INSTRUCTION;
    const examples = character.exampleDialogue.replace(/<START>/gi, '***').trim();
    const sections = [
        instructions,
        character.description,
        character.personality && `{{char}}'s personality: ${character.personality}`,
        useScenario && character.scenario && `Scenario: ${character.scenario}`,
        userAppearance && `{{user}}'s appearance, as {{user}} describes it: ${userAppearance}`,
        examples && `Examples of how {{char}} talks. They show the voice, not the length of a reply, and are not part of this chat:\n${examples}`,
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

export interface GroupPromptOptions {
    /** The characters in the chat now, in the order they joined. */
    members: Character[];
    speaker: Character;
    /** The name of anyone who wrote earlier, also of characters who have left. */
    nameOf: (characterId: string | null | undefined) => string;
    userName: string;
    userAppearance?: string;
    history: ChatTurn[];
    maxPromptTokens: number;
    countTokens: (text: string) => Promise<number>;
}

/** Everyone's details without their scenarios, which would contradict each other. */
export function buildGroupSystemPrompt(members: Character[], userName: string, userAppearance = ''): string {
    const names = members.map(member => member.name);
    const profiles = members.map(member => fillMacros([
        `About {{char}}:\n${member.groupDescription || member.description}`,
        member.personality && `{{char}}'s personality: ${member.personality}`,
        member.exampleDialogue && `Examples of how {{char}} talks. They show the voice, not the length of a reply, and are not part of this chat:\n${member.exampleDialogue.replace(/<START>/gi, '***').trim()}`,
    ].filter(Boolean).join('\n\n'), member.name, userName));
    return neutraliseTags([
        `This is a fictional chat between ${[userName, ...names].join(' and ')}. Every reply is written for one character, who is named before it. The messages show where they are and what is happening.`,
        ...profiles,
        userAppearance && `${userName}'s appearance, as ${userName} describes it: ${userAppearance}`,
    ].filter(Boolean).join('\n\n'));
}

/** Tells the model whose turn it is, with that character's own writing rules. */
function speakerInstruction(speaker: Character, members: Character[], userName: string): string {
    const others = [...members.filter(member => member !== speaker).map(member => member.name), userName];
    return fillMacros([
        `(Write only {{char}}'s next reply. Do not write words, actions or thoughts for ${others.join(' or ')}.`,
        speaker.systemPrompt.replace(/\{\{original\}\}/gi, '').trim(),
        speaker.postHistoryInstructions,
    ].filter(Boolean).join('\n'), speaker.name, userName) + ')';
}

/** Every message carries its writer's name, and every reply is a turn of its own. */
function formatGroupPrompt(systemPrompt: string, options: GroupPromptOptions, history: ChatTurn[]): string {
    const { members, speaker, nameOf, userName } = options;
    let prompt = `[SYSTEM_PROMPT]${systemPrompt}[/SYSTEM_PROMPT]`;
    let waiting: string[] = [];
    for (const { role, content, characterId } of history) {
        if (role === 'user') {
            waiting.push(neutraliseTags(`${userName}: ${content}`));
            continue;
        }
        const name = neutraliseTags(nameOf(characterId));
        prompt += `[INST]${waiting.join('\n\n') || `(${name} speaks next.)`}[/INST]${name}: ${neutraliseTags(content)}</s>`;
        waiting = [];
    }
    waiting.push(neutraliseTags(speakerInstruction(speaker, members, userName)));
    return `${prompt}[INST]${waiting.join('\n\n')}[/INST]${neutraliseTags(speaker.name)}:`;
}

/** Like buildPrompt, for chats in which more than one character speaks. */
export async function buildGroupPrompt(options: GroupPromptOptions): Promise<string> {
    const { members, userName, userAppearance, history, maxPromptTokens, countTokens } = options;
    if (history.length === 0) throw new Error('A chat needs a message first');
    const systemPrompt = buildGroupSystemPrompt(members, userName, userAppearance);
    return fitPrompt(start => formatGroupPrompt(systemPrompt, options, history.slice(start)), history.length, maxPromptTokens, countTokens);
}

/** Builds the prompt for a chat with one character. */
export async function buildPrompt(options: PromptOptions): Promise<string> {
    const { character, userName, userAppearance, useScenario, history, maxPromptTokens, countTokens } = options;
    if (history.at(-1)?.role !== 'user') {
        throw new Error('The last message must come from the user');
    }
    const systemPrompt = buildSystemPrompt(character, userName, userAppearance, useScenario);
    const reminder = fillMacros(REPLY_REMINDER, character.name, userName);
    const turns: ChatTurn[] = [...history, { role: 'user', content: reminder }];
    return fitPrompt(start => formatPrompt(systemPrompt, turns.slice(start)), history.length, maxPromptTokens, countTokens);
}

/** Leaves out the oldest messages when the chat no longer fits. The newest one always stays. */
async function fitPrompt(
    promptFrom: (start: number) => string,
    length: number,
    maxPromptTokens: number,
    countTokens: (text: string) => Promise<number>,
): Promise<string> {
    const fits = async (start: number) => await countTokens(promptFrom(start)) <= maxPromptTokens;

    if (await fits(0)) return promptFrom(0);

    let low = 1;
    let high = length - 1;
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
