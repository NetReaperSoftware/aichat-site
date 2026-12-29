/** Allows each user a number of requests within a moving time window. Kept in memory. */
export class RateLimiter {
    readonly #limit: number;
    readonly #windowMs: number;
    readonly #requests = new Map<string, number[]>();

    constructor(limit: number, windowMs: number) {
        this.#limit = limit;
        this.#windowMs = windowMs;
    }

    take(userId: string): boolean {
        const now = Date.now();
        const recent = (this.#requests.get(userId) ?? []).filter(time => now - time < this.#windowMs);
        const allowed = recent.length < this.#limit;
        if (allowed) recent.push(now);
        this.#requests.set(userId, recent);
        return allowed;
    }
}
