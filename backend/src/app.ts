import cors from 'cors';
import express from 'express';
import { defaultSettings, limits, settingLimits } from './config.ts';
import { handleErrors, HttpError } from './errors.ts';
import { limitVisitors, requireUser } from './middleware/auth.ts';
import { chatRoutes } from './routes/chats.ts';
import { toPublicCharacter, type Character } from './services/characters.ts';
import { secureWebsite } from './middleware/website.ts';
import type { KoboldClient } from './services/kobold.ts';
import type { SupabaseSettings } from './services/store.ts';

export interface AppDependencies {
    characters: Map<string, Character>;
    kobold: KoboldClient;
    supabase: SupabaseSettings;
    /** The address of a separately served site, which may then call this backend. */
    webOrigin?: string;
    /** The built site. When given, the backend serves it too, so that there is only one address. */
    webDir?: string;
}

export function createApp({ characters, kobold, supabase, webOrigin, webDir }: AppDependencies) {
    const app = express();
    app.disable('x-powered-by');
    // The proxy in front of the live site runs on this PC, and says who the visitor is.
    app.set('trust proxy', 'loopback');
    if (webOrigin) app.use(cors({ origin: webOrigin }));
    if (webDir) app.use(secureWebsite(supabase.url), express.static(webDir));

    app.use(limitVisitors(limits.visitorRequestsPerMinute));

    app.get('/health', async (_request, response) => {
        response.json({ status: 'ok', modelOnline: await kobold.isOnline() });
    });

    // Everything below needs a login.
    app.use(requireUser(supabase, limits.requestsPerMinute));
    app.use(express.json({ limit: '64kb' }));

    app.get('/characters', (_request, response) => {
        response.json([...characters.values()].map(toPublicCharacter));
    });

    app.get('/characters/:id/portrait', (request, response) => {
        const portrait = characters.get(request.params.id)?.portraitPath;
        if (!portrait) throw new HttpError(404, 'This character has no portrait.');
        response.sendFile(portrait);
    });

    app.get('/settings', (_request, response) => {
        response.json({ defaults: defaultSettings, limits: settingLimits });
    });

    app.use('/chats', chatRoutes(characters, kobold));

    app.use(() => { throw new HttpError(404, 'Not found.'); });
    app.use(handleErrors);
    return app;
}
