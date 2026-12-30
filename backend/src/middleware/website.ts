import type { RequestHandler } from 'express';

/** Tells browsers to load and contact only what the site needs, and search engines to stay away. */
export function secureWebsite(supabaseUrl: string): RequestHandler {
    const policy = [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: blob:",
        `connect-src 'self' ${new URL(supabaseUrl).origin}`,
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
    return (_request, response, next) => {
        response.set({
            'Content-Security-Policy': policy,
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'X-Robots-Tag': 'noindex, nofollow',
        });
        next();
    };
}
