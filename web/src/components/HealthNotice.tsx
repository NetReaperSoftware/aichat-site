import { useEffect, useState } from 'react';
import { getHealth, type Health } from '../api.ts';

const CHECK_EVERY_MS = 15_000;

/** Says so when the backend or the model is off, and disappears by itself when it is back. */
export function HealthNotice() {
    const [health, setHealth] = useState<Health>('ok');

    useEffect(() => {
        let current = true;
        const update = async () => {
            const result = await getHealth();
            if (current) setHealth(result);
        };
        void update();
        const timer = setInterval(update, CHECK_EVERY_MS);
        return () => { current = false; clearInterval(timer); };
    }, []);

    if (health === 'ok') return null;
    // Visitors of the live site cannot start anything themselves.
    const local = import.meta.env.DEV;
    return (
        <p className="notice" role="status">
            {health === 'model-off'
                ? `The AI model is off, so characters cannot reply yet. ${local ? 'Start it with start-model.bat.' : 'Your chats are safe. Try again later.'}`
                : `The chat server cannot be reached. ${local ? 'Start it with start-site.bat.' : 'Check your connection, or try again later.'}`}
        </p>
    );
}
