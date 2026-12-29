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
    return (
        <p className="notice" role="status">
            {health === 'model-off'
                ? 'The AI model is off, so characters cannot reply yet. Start it with start-model.bat.'
                : 'The chat server is off. Start it with start-site.bat.'}
        </p>
    );
}
