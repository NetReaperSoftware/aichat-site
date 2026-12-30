import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { KoboldClient, ModelError, ModelOfflineError } from '../src/services/kobold.ts';
import { ReplyQueue, UserBusyError } from '../src/services/queue.ts';

let server: Server | undefined;
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; });

async function fakeKobold(onStream: (response: ServerResponse) => void) {
    const paths: string[] = [];
    server = createServer((request, response) => {
        paths.push(request.url ?? '');
        if (request.url === '/api/extra/generate/stream') onStream(response);
        else response.end('{"success":true}');
    });
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    return { client: new KoboldClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`), paths };
}
const event = (token: string) => `event: message\ndata: ${JSON.stringify({ token })}\n\n`;
const never = new AbortController().signal;

test('reads a stream whose events and characters are split', async () => {
    const { client, paths } = await fakeKobold(async response => {
        for (const byte of Buffer.from(event('Café ') + event('☕') + event(''))) {
            response.write(Buffer.from([byte]));
            await new Promise(resolve => setImmediate(resolve));
        }
        response.end();
    });
    const pieces = await Array.fromAsync(client.streamReply('p', ['Sam'], never));
    expect(pieces.join('')).toBe('Café ☕');
    expect(paths).not.toContain('/api/extra/abort');
});

test('stopping also stops the model', async () => {
    const { client, paths } = await fakeKobold(response => { response.write(event('Hello')); });
    const controller = new AbortController();
    const received: string[] = [];
    await expect((async () => {
        for await (const token of client.streamReply('p', ['Sam'], controller.signal)) {
            received.push(token);
            controller.abort();
        }
    })()).rejects.toThrow();
    expect(received).toEqual(['Hello']);
    expect(paths).toContain('/api/extra/abort');
});

test('tells an offline model from a failing one', async () => {
    const { client } = await fakeKobold(response => { response.statusCode = 503; response.end(); });
    await expect(client.streamReply('p', ['Sam'], never).next()).rejects.toThrow(ModelError);
    const offline = new KoboldClient('http://127.0.0.1:1');
    await expect(offline.countTokens('x')).rejects.toThrow(ModelOfflineError);
    expect(await offline.isOnline()).toBe(false);
});

test('the queue runs in order, one per user, and lets people leave', async () => {
    const queue = new ReplyQueue();
    const order: string[] = [];
    const positions: number[] = [];
    const first = Promise.withResolvers<void>();
    const a = queue.run('a', never, async () => { order.push('a'); await first.promise; });
    const leaver = new AbortController();
    const b = queue.run('b', leaver.signal, async () => { order.push('b'); });
    const c = queue.run('c', never, async () => { order.push('c'); }, position => positions.push(position));
    await expect(queue.run('a', never, async () => {})).rejects.toThrow(UserBusyError);
    leaver.abort();
    await expect(b).rejects.toThrow();
    first.resolve();
    await Promise.all([a, c]);
    expect(order).toEqual(['a', 'c']);
    expect(positions).toEqual([2, 1]);
    await expect(queue.run('a', never, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await queue.run('a', never, async () => 'free again')).toBe('free again');
});
