import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const tokenEvent = (token: string) => `event: message\ndata: ${JSON.stringify({ token })}\n\n`;

/** A stand-in for KoboldCpp. The test decides what is streamed; one token is counted per four letters. */
export async function startFakeKobold(onStream: (response: ServerResponse, prompt: string) => void, port = 0) {
    const paths: string[] = [];
    const server = createServer(async (request, response) => {
        const body = Buffer.concat(await Array.fromAsync(request)).toString();
        paths.push(request.url ?? '');
        const { prompt = '' } = body ? JSON.parse(body) as { prompt?: string } : {};
        if (request.url === '/api/extra/generate/stream') onStream(response, prompt);
        else if (request.url === '/api/extra/tokencount') response.end(JSON.stringify({ value: Math.ceil(prompt.length / 4) }));
        else response.end('{"success":true}');
    });
    await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        paths,
        close: () => { server.closeAllConnections(); server.close(); },
    };
}
