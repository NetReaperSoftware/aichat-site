import { expect, test } from 'vitest';
import type { Message } from '../src/data.ts';
import { mergeNewest, splitItalics } from '../src/messages.ts';
import { readJsonLines } from '../src/stream.ts';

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
