import type { RequestHandler, Response } from 'express';
import { HttpError } from '../errors.ts';
import { RateLimiter } from '../services/rateLimit.ts';
import { ChatStore, createTokenChecker, type SupabaseSettings } from '../services/store.ts';

export interface Session {
    userId: string;
    store: ChatStore;
}

/** Limits each address, so that visitors without a login cannot keep the server busy. */
export function limitVisitors(requestsPerMinute: number): RequestHandler {
    const limiter = new RateLimiter(requestsPerMinute, 60_000);
    return (request, _response, next) => {
        if (!limiter.take(request.ip ?? '')) throw new HttpError(429, 'Too many requests. Wait a minute, then try again.');
        next();
    };
}

/** Lets only signed-in users through, and gives the routes a store that acts as that user. */
export function requireUser(supabase: SupabaseSettings, requestsPerMinute: number): RequestHandler {
    const checkToken = createTokenChecker(supabase);
    const limiter = new RateLimiter(requestsPerMinute, 60_000);
    return async (request, response, next) => {
        const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
        const userId = token ? await checkToken(token) : null;
        if (!token || !userId) throw new HttpError(401, 'Please log in again.');
        if (!limiter.take(userId)) throw new HttpError(429, 'Too many requests. Wait a minute, then try again.');
        response.locals.session = { userId, store: new ChatStore(supabase, token) } satisfies Session;
        next();
    };
}

export function sessionOf(response: Response): Session {
    return response.locals.session as Session;
}
