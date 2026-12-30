const CLEAN_UP_SIZE = 1000;

/** Allows each user or address a number of requests within a moving time window. Kept in memory. */
export class RateLimiter {
    readonly #limit: number;
    readonly #windowMs: number;
    readonly #requests = new Map<string, number[]>();

    constructor(limit: number, windowMs: number) {
        this.#limit = limit;
        this.#windowMs = windowMs;
    }

    take(key: string): boolean {
        const now = Date.now();
        const recent = (this.#requests.get(key) ?? []).filter(time => now - time < this.#windowMs);
        const allowed = recent.length < this.#limit;
        if (allowed) recent.push(now);
        this.#requests.set(key, recent);
        if (this.#requests.size > CLEAN_UP_SIZE) this.#forgetOld(now);
        return allowed;
    }

    #forgetOld(now: number): void {
        for (const [key, times] of this.#requests) {
            if (now - (times.at(-1) ?? 0) >= this.#windowMs) this.#requests.delete(key);
        }
    }
}
