import type { NextFunction, Request, Response } from 'express';
import { FormError } from './services/characterForm.ts';
import { ModelError, ModelOfflineError } from './services/kobold.ts';
import { PromptTooLongError } from './services/prompt.ts';
import { UserBusyError } from './services/queue.ts';
import { MissingTableError, NotFoundError, StoreOfflineError } from './services/store.ts';

/** An error whose message is safe and useful to show to the user. */
export class HttpError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

/** Turns any error into a status and a message without internal details. */
export function describeError(error: unknown): { status: number; message: string } {
    if (error instanceof HttpError) return { status: error.status, message: error.message };
    if (error instanceof FormError) return { status: 400, message: error.message };
    if (error instanceof MissingTableError) {
        return { status: 503, message: 'This needs a database update. Run supabase/migrations/005_characters.sql in the Supabase SQL Editor.' };
    }
    if (error instanceof NotFoundError) return { status: 404, message: 'This chat or message no longer exists.' };
    if (error instanceof UserBusyError) return { status: 409, message: 'A reply is already being written.' };
    if (error instanceof PromptTooLongError) return { status: 413, message: 'This message is too long for the model.' };
    if (error instanceof ModelOfflineError) return { status: 503, message: 'The AI model is not running right now. Try again later.' };
    if (error instanceof ModelError) return { status: 502, message: 'The AI model had a problem. Try again.' };
    if (error instanceof StoreOfflineError) return { status: 503, message: 'The chat database cannot be reached. Try again soon.' };
    const status = (error as { status?: unknown } | null)?.status;
    // Express itself reports unreadable or oversized request bodies this way.
    if (status === 400 || status === 413) return { status, message: 'The request could not be read.' };
    console.error('Unexpected error:', error);
    return { status: 500, message: 'Something went wrong. Try again.' };
}

export function handleErrors(error: unknown, _request: Request, response: Response, next: NextFunction): void {
    if (response.headersSent) {
        next(error);
        return;
    }
    const { status, message } = describeError(error);
    response.status(status).json({ error: message });
}
