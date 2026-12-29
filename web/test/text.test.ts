import { expect, test } from 'vitest';
import type { Character } from '../src/api.ts';
import type { Message } from '../src/data.ts';
import { mergeNewest, splitItalics } from '../src/messages.ts';
import { readJsonLines } from '../src/stream.ts';
import { matchesSearch, tagsInUse } from '../src/tags.ts';

test('only paired asterisks around words become italic', () => {
    expect(splitItalics('*She nods.* "Hi" <b>x</b>')).toEqual([
        { text: 'She nods.', italic: true },
        { text: ' "Hi" <b>x</b>', italic: false },
    ]);
    for (const text of ['2 * 3 * 4', '*open', '**', '*one\ntwo*']) {
        expect(splitItalics(text)).toEqual([{ text, italic: false }]);
    }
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
    const person = (name: string, tagline: string, tags: string[]): Character => ({ id: name, name, tagline, tags, nsfw: false, hasPortrait: false });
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
