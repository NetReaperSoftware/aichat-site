import { useState, type FormEvent } from 'react';
import { useAuth } from '../AuthContext.tsx';

export function LoginScreen() {
    const { signIn } = useAuth();
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        setError(null);
        setError(await signIn(String(form.get('email')).trim(), String(form.get('password'))));
        setBusy(false);
    }

    return (
        <main className="centered">
            <h1>AiChat</h1>
            <form className="login" onSubmit={submit}>
                <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
                <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
                {error && <p className="error" role="alert">{error}</p>}
                <button className="primary" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
            </form>
        </main>
    );
}
