import type { Character } from './characters.ts';
import type { ChatTurn } from './prompt.ts';

/** The names a character may be called by: the full name, and the first name when there is one. */
export function callNames({ name }: Character): string[] {
    const first = name.split(/\s+/)[0] ?? '';
    return first.length > 2 && first.toLowerCase() !== 'the' && first !== name ? [name, first] : [name];
}

function isMentioned(character: Character, text: string): boolean {
    return callNames(character).some(name => {
        const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'iu').test(text);
    });
}

/** Whoever the user's latest message names, or else the one who did not speak last. */
export function chooseSpeaker(members: Character[], history: ChatTurn[]): Character | undefined {
    const latest = history.at(-1);
    if (latest?.role === 'user') {
        const mentioned = members.filter(member => isMentioned(member, latest.content));
        if (mentioned.length === 1) return mentioned[0];
    }
    const lastSpeaker = history.findLast(turn => turn.role === 'assistant')?.characterId;
    return members.find(member => member.id !== lastSpeaker) ?? members[0];
}
