import { expect, test } from 'vitest';
import type { Character } from '../src/api.ts';
import type { Message } from '../src/data.ts';
import { mergeNewest, splitFormatting, splitReply } from '../src/messages.ts';
import { readJsonLines } from '../src/stream.ts';
import { matchesSearch, tagsInUse } from '../src/tags.ts';

test('formatting needs paired marks around words, and HTML stays text', () => {
    expect(splitFormatting('*She nods.* "Hi" <b>x</b>')).toEqual([
        { text: 'She nods.', style: 'italic' },
        { text: ' "Hi" <b>x</b>', style: 'plain' },
    ]);
    for (const text of ['2 * 3 * 4', '*open', '**', '**open', '*one\ntwo*', '#1 fan', 'Room # 4']) {
        expect(splitFormatting(text)).toEqual([{ text, style: 'plain' }]);
    }
});

/** Actions in (brackets), speech in <these>. */
const marked = (text: string) => splitReply(text).map(part => part.speech ? '<' + part.text + '>' : '(' + part.text + ')').join('');

test('a reply is split into speech and actions, with or without asterisks', () => {
    const result = '(They snarl. )<"Human,">( they add: )<"What?">';
    expect(marked('They snarl. "Human," they add: "What?"')).toBe(result);
    expect(marked('*They snarl.* "Human," *they add:* "What?"').replaceAll(')(', '')).toBe(result);
    expect(marked('He nods. “Yes.” He sits.')).toBe('(He nods. )<“Yes.”>( He sits.)');
    expect(splitReply('"I *know* it."')[1]).toEqual({ text: 'know', style: 'italic', speech: true });
});

test('unfinished quotes and marks do not spill over', () => {
    expect(marked('"Wait\nShe stops.')).toBe('<"Wait>(\nShe stops.)');
    expect(marked('*She turns')).toBe('(She turns)');
    expect(marked('A 6" bolt, 2 * 3 and 2*3.')).toBe('(A 6" bolt, 2 * 3 and 2*3.)');
});

test('headings and bold labels are shown without their marks', () => {
    expect(splitFormatting('# **Cabin**\n**Door:** oak, *very* old')).toEqual([
        { text: 'Cabin', style: 'bold' },
        { text: '\n', style: 'plain' },
        { text: 'Door:', style: 'bold' },
        { text: ' oak, ', style: 'plain' },
        { text: 'very', style: 'italic' },
        { text: ' old', style: 'plain' },
    ]);
});

test('reads lines and characters that are split over chunks', async () => {
    const bytes = new TextEncoder().encode('{"text":"Café ☕"}\n{"text":"b"}');
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
            controller.close();
        },
    });
    expect(await Array.fromAsync(readJsonLines(body))).toEqual([{ text: 'Café ☕' }, { text: 'b' }]);
});

test('reloading keeps earlier messages and drops deleted ones', () => {
    const at = (...positions: number[]) => positions.map(position => ({ position }) as Message);
    expect(mergeNewest(at(1, 2, 3, 4), at(3))).toEqual(at(1, 2, 3));
    expect(mergeNewest(at(1, 2), [])).toEqual([]);
});

test('search looks at names, taglines and tags, and combines them', () => {
    const person = (name: string, tagline: string, tags: string[]): Character => ({ id: name, name, tagline, tags, nsfw: false, adult: false, hasPortrait: false, own: false });
    const zoe = person('Zoë Hale', 'Night baker', ['female', 'Comedy', 'nsfw']);
    const max = person('Max', 'Robot baker', ['ROBOT', 'comedy', 'Comedy']);
    const find = (search: string, tags: string[] = []) => [zoe, max].filter(item => matchesSearch(item, search, tags)).map(item => item.name);
    expect(find('')).toEqual(['Zoë Hale', 'Max']);
    expect(find('  ZOE ')).toEqual(['Zoë Hale']);
    expect(find('baker night')).toEqual(['Zoë Hale']);
    expect(find('baker', ['Comedy', 'Robot'])).toEqual(['Max']);
    expect(find('(.*')).toEqual([]);
    expect(tagsInUse([person('A', '', ['OC', 'original'])])).toEqual(['Original']);
    expect(tagsInUse([zoe, max])).toEqual(['Comedy', 'Female', 'Robot']);
});
