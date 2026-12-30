import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { forgetCharacters } from './api.ts';
import { supabase } from './supabaseClient.ts';

interface Auth {
    session: Session | null;
    loading: boolean;
    /** Returns a message for the user when logging in fails. */
    signIn: (email: string, password: string) => Promise<string | null>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
    const auth = useContext(AuthContext);
    if (!auth) throw new Error('useAuth must be used inside AuthProvider');
    return auth;
}

async function signIn(email: string, password: string): Promise<string | null> {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (!error) return null;
    if (error.code === 'invalid_credentials') return 'The email or password is not correct.';
    if (error.status === 429) return 'Too many attempts. Wait a few minutes, then try again.';
    if (!error.status) return 'The login service cannot be reached. Check your connection.';
    return error.message;
}

async function signOut(): Promise<void> {
    // Only this browser is logged out, not the user's other devices.
    await supabase.auth.signOut({ scope: 'local' });
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Also reports the saved session once, right after subscribing.
        let userId: string | undefined;
        const { data } = supabase.auth.onAuthStateChange((_event, current) => {
            // The list contains the user's own characters, so the next user must not get it.
            if (current?.user.id !== userId) forgetCharacters();
            userId = current?.user.id;
            setSession(current);
            setLoading(false);
        });
        return () => data.subscription.unsubscribe();
    }, []);

    return <AuthContext value={{ session, loading, signIn, signOut }}>{children}</AuthContext>;
}
