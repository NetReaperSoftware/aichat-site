import type { Message } from './data.ts';

export interface TextPart {
    text: string;
    italic: boolean;
}

/** Splits *italic* parts from the rest. Everything stays plain text, never HTML. */
export function splitItalics(text: string): TextPart[] {
    const parts: TextPart[] = [];
    let end = 0;
    for (const match of text.matchAll(/\*([^\s*](?:[^*\n]*[^\s*])?)\*/g)) {
        if (match.index > end) parts.push({ text: text.slice(end, match.index), italic: false });
        parts.push({ text: match[1] ?? '', italic: true });
        end = match.index + match[0].length;
    }
    if (end < text.length) parts.push({ text: text.slice(end), italic: false });
    return parts;
}

/** Puts a freshly loaded newest page after the older messages that are already shown. */
export function mergeNewest(shown: Message[], newest: Message[]): Message[] {
    const start = newest[0]?.position;
    return start === undefined ? [] : [...shown.filter(message => message.position < start), ...newest];
}
