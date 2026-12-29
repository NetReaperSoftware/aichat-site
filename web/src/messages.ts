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

/** Puts a freshly loaded newest page after the older messages that are already shown. */
export function mergeNewest(shown: Message[], newest: Message[]): Message[] {
    const start = newest[0]?.position;
    return start === undefined ? [] : [...shown.filter(message => message.position < start), ...newest];
}
