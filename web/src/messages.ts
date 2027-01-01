import type { Message } from './data.ts';

export interface TextPart {
    text: string;
    style: 'plain' | 'italic' | 'bold';
}

// In this order: a "# Heading" line, **bold** (or ***both***), *italic*.
const FORMATTED = /^#{1,6}[ \t]+(\S.*)$|(\*{2,3})([^\s*](?:[^*\n]*[^\s*])?)\2|\*([^\s*](?:[^*\n]*[^\s*])?)\*/gm;

/** Finds bold, italic and heading parts. Everything stays plain text, never HTML. */
export function splitFormatting(text: string): TextPart[] {
    const parts: TextPart[] = [];
    let end = 0;
    for (const match of text.matchAll(FORMATTED)) {
        const [whole, heading, , bold, italic] = match;
        if (match.index > end) parts.push({ text: text.slice(end, match.index), style: 'plain' });
        if (italic !== undefined) parts.push({ text: italic, style: 'italic' });
        else parts.push({ text: bold ?? heading?.replaceAll('*', '') ?? '', style: 'bold' });
        end = match.index + whole.length;
    }
    if (end < text.length) parts.push({ text: text.slice(end), style: 'plain' });
    return parts;
}

export interface ReplyPart {
    text: string;
    style: TextPart['style'];
    /** False for actions and descriptions. */
    speech: boolean;
}

// Marks without a partner: the model forgot one, or is still writing. "2 * 3" and "2*3" stay.
const STRAY_MARK = /(?<!\d)\*+(?=\S)|(?<=\S)\*+(?!\d)/g;

/**
 * Splits a character's reply into speech, which is in double quotes, and everything else.
 * A quote that is never closed ends with its line, so one mistake cannot turn the rest into speech.
 */
export function splitReply(text: string): ReplyPart[] {
    const parts: ReplyPart[] = [];
    let speech = false;
    let previous = '';
    for (const { text: raw, style } of splitFormatting(text)) {
        const content = style === 'plain' ? raw.replace(STRAY_MARK, '') : raw;
        let start = 0;
        const cut = (end: number) => {
            if (end > start) parts.push({ text: content.slice(start, end), style, speech });
            start = end;
        };
        for (let index = 0; index < content.length; index++) {
            const letter = content.charAt(index);
            if (speech && letter === '\n') {
                cut(index);
                speech = false;
            } else if (speech && (letter === '"' || letter === '”')) {
                cut(index + 1);
                speech = false;
            } else if (!speech && (letter === '“' || (letter === '"' && !/\d/.test(previous)))) {
                // After a digit it means inches.
                cut(index);
                speech = true;
            }
            previous = letter;
        }
        cut(content.length);
    }
    return parts;
}

/** Puts a freshly loaded newest page after the older messages that are already shown. */
export function mergeNewest(shown: Message[], newest: Message[]): Message[] {
    const start = newest[0]?.position;
    return start === undefined ? [] : [...shown.filter(message => message.position < start), ...newest];
}
