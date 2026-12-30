import { randomUUID } from 'node:crypto';
import { contextTokens, defaultSettings, type ReplySettings } from '../config.ts';

export class ModelOfflineError extends Error {}
export class ModelError extends Error {}

const STATUS_TIMEOUT_MS = 3000;
const TOKEN_COUNT_TIMEOUT_MS = 15000;

export class KoboldClient {
    readonly #url: string;

    constructor(url: string) {
        this.#url = url.replace(/\/+$/, '');
    }

    async #request(path: string, init: RequestInit): Promise<Response> {
        let response: Response;
        try {
            response = await fetch(this.#url + path, init);
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') throw error;
            throw new ModelOfflineError('The AI model is not running', { cause: error });
        }
        if (!response.ok) {
            await response.body?.cancel();
            throw new ModelError(`The AI model answered with status ${response.status}`);
        }
        return response;
    }

    #post(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
        return this.#request(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal,
        });
    }

    async isOnline(): Promise<boolean> {
        try {
            const response = await this.#request('/api/v1/model', { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
            await response.body?.cancel();
            return true;
        } catch {
            return false;
        }
    }

    async countTokens(text: string): Promise<number> {
        const response = await this.#post('/api/extra/tokencount', { prompt: text }, AbortSignal.timeout(TOKEN_COUNT_TIMEOUT_MS));
        const { value } = await response.json() as { value?: unknown };
        if (typeof value !== 'number') throw new ModelError('The AI model did not return a token count');
        return value;
    }

    /** Yields the reply piece by piece. Aborting also stops the model, not only the connection. */
    async *streamReply(
        prompt: string,
        /** Everyone in the chat. The reply ends where the model starts to speak for one of them. */
        names: string[],
        signal: AbortSignal,
        settings: ReplySettings = defaultSettings,
    ): AsyncGenerator<string> {
        const genkey = `aichat-${randomUUID()}`;
        let finished = false;
        try {
            const response = await this.#post('/api/extra/generate/stream', {
                prompt,
                genkey,
                max_context_length: contextTokens,
                max_length: settings.reply_tokens,
                temperature: settings.temperature,
                min_p: settings.min_p,
                rep_pen: settings.repetition_penalty,
                top_p: 1,
                top_k: 0,
                stop_sequence: ['</s>', '[INST]', ...names.map(name => `\n${name}:`)],
                trim_stop: true,
            }, signal);
            if (!response.body) throw new ModelError('The AI model sent an empty answer');
            for await (const data of readEvents(response.body)) {
                const { token } = JSON.parse(data) as { token?: string };
                if (token) yield token;
            }
            finished = true;
        } finally {
            if (!finished) await this.#stopModel(genkey);
        }
    }

    async #stopModel(genkey: string): Promise<void> {
        try {
            const response = await this.#post('/api/extra/abort', { genkey }, AbortSignal.timeout(STATUS_TIMEOUT_MS));
            await response.body?.cancel();
        } catch (error) {
            console.error('Could not tell the model to stop:', error instanceof Error ? error.message : error);
        }
    }
}

/** Reads the data of each server-sent event, also when an event is split over several chunks. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of body) {
        buffer += decoder.decode(chunk, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';
        for (const event of events) {
            const data = event.split(/\r?\n/)
                .filter(line => line.startsWith('data:'))
                .map(line => line.slice(5).trimStart())
                .join('\n');
            if (data) yield data;
        }
    }
}
