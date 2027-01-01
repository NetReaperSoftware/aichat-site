import { useAuth } from './AuthContext.tsx';
import { HealthNotice } from './components/HealthNotice.tsx';
import { usePage } from './navigation.ts';
import { CharacterScreen } from './screens/CharacterScreen.tsx';
import { ChatScreen } from './screens/ChatScreen.tsx';
import { DetailsScreen } from './screens/DetailsScreen.tsx';
import { HomeScreen } from './screens/HomeScreen.tsx';
import { LoginScreen } from './screens/LoginScreen.tsx';
import { isConfigured } from './supabaseClient.ts';

export function App() {
    const { session, loading } = useAuth();
    const page = usePage();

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
            {page.name === 'chat' && <ChatScreen key={page.id} chatId={page.id} />}
            {page.name === 'character' && <CharacterScreen key={page.id} userId={session.user.id} characterId={page.id} />}
            {page.name === 'details' && <DetailsScreen key={page.id} characterId={page.id} />}
            {(page.name === 'characters' || page.name === 'chats') && <HomeScreen view={page.name} userId={session.user.id} />}
        </div>
    );
}
