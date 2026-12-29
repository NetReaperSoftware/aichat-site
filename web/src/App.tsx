import { useAuth } from './AuthContext.tsx';
import { HealthNotice } from './components/HealthNotice.tsx';
import { useOpenChatId } from './navigation.ts';
import { CharactersScreen } from './screens/CharactersScreen.tsx';
import { ChatScreen } from './screens/ChatScreen.tsx';
import { LoginScreen } from './screens/LoginScreen.tsx';
import { isConfigured } from './supabaseClient.ts';

export function App() {
    const { session, loading } = useAuth();
    const chatId = useOpenChatId();

    if (!isConfigured) {
        return (
            <main className="centered">
                <h1>Almost ready</h1>
                <p>Add the Supabase project URL and publishable key to <code>web/.env</code> and <code>backend/.env</code>, then restart the site.</p>
            </main>
        );
    }
    if (loading) return <main className="centered" aria-busy="true"><p className="muted">Loading…</p></main>;
    if (!session) return <LoginScreen />;
    // The keys give another chat or another account a fresh screen.
    return (
        <div className="app" key={session.user.id}>
            <HealthNotice />
            {chatId ? <ChatScreen key={chatId} chatId={chatId} /> : <CharactersScreen userId={session.user.id} />}
        </div>
    );
}
