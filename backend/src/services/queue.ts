export class UserBusyError extends Error {}

interface Waiting {
    start: () => void;
    onPosition: (position: number) => void;
}

/** Runs one reply at a time, because the model cannot write two at once. */
export class ReplyQueue {
    #running = false;
    #waiting: Waiting[] = [];
    #activeUsers = new Set<string>();

    async run<T>(
        userId: string,
        signal: AbortSignal,
        task: () => Promise<T>,
        onPosition: (position: number) => void = () => {},
    ): Promise<T> {
        if (this.#activeUsers.has(userId)) {
            throw new UserBusyError('A reply is already being written for this user');
        }
        this.#activeUsers.add(userId);
        try {
            await this.#takeTurn(signal, onPosition);
            try {
                return await task();
            } finally {
                this.#next();
            }
        } finally {
            this.#activeUsers.delete(userId);
        }
    }

    #takeTurn(signal: AbortSignal, onPosition: (position: number) => void): Promise<void> {
        signal.throwIfAborted();
        if (!this.#running) {
            this.#running = true;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const leave = () => {
                this.#waiting = this.#waiting.filter(item => item !== entry);
                this.#announce();
                reject(signal.reason);
            };
            const entry: Waiting = {
                onPosition,
                start: () => {
                    signal.removeEventListener('abort', leave);
                    resolve();
                },
            };
            signal.addEventListener('abort', leave, { once: true });
            this.#waiting.push(entry);
            onPosition(this.#waiting.length);
        });
    }

    #next(): void {
        const next = this.#waiting.shift();
        if (!next) {
            this.#running = false;
            return;
        }
        next.start();
        this.#announce();
    }

    #announce(): void {
        this.#waiting.forEach((item, index) => item.onPosition(index + 1));
    }
}
