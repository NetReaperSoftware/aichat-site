/** Reads one JSON value per line, also when a line is split over several chunks. */
export async function* readJsonLines<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = done ? '' : lines.pop() ?? '';
            for (const line of lines) {
                if (line.trim()) yield JSON.parse(line) as T;
            }
            if (done) return;
        }
    } finally {
        reader.releaseLock();
    }
}
