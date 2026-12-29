import { useEffect, useState, type FormEvent } from 'react';
import { createChat, getCharacters, type Character } from '../api.ts';
import { useAuth } from '../AuthContext.tsx';
import { ChatList } from '../components/ChatList.tsx';
import { Portrait } from '../components/Portrait.tsx';
import { getDisplayName, listChats, setDisplayName, type Chat } from '../data.ts';
import { charactersLink, chatsLink, openChat } from '../navigation.ts';

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';

export function HomeScreen({ view, userId }: { view: 'characters' | 'chats'; userId: string }) {
    const { signOut } = useAuth();
    const [characters, setCharacters] = useState<Character[] | null>(null);
    const [chats, setChats] = useState<Chat[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [opening, setOpening] = useState(false);

    useEffect(() => {
        let current = true;
        const fail = (reason: unknown) => { if (current) setError(messageOf(reason)); };
        getCharacters().then(result => { if (current) setCharacters(result); }, fail);
        listChats().then(result => { if (current) setChats(result); }, fail);
        return () => { current = false; };
    }, []);

    const reloadChats = async () => setChats(await listChats());

    async function start(character: Character) {
        setOpening(true);
        setError(null);
        try {
            openChat(await createChat(character.id));
        } catch (reason) {
            setError(messageOf(reason));
            setOpening(false);
        }
    }

    return (
        <main className="home">
            <header className="home-header">
                <h1>AiChat</h1>
                <DisplayName userId={userId} onError={setError} />
                <button onClick={() => void signOut()}>Log out</button>
            </header>
            <nav className="tabs" aria-label="Main">
                <a href={charactersLink} aria-current={view === 'characters' ? 'page' : undefined}>Characters</a>
                <a href={chatsLink} aria-current={view === 'chats' ? 'page' : undefined}>My chats{chats && chats.length > 0 && ` (${chats.length})`}</a>
            </nav>
            {error && <p className="error" role="alert">{error}</p>}

            {view === 'characters' ? (
                <section aria-labelledby="page-title">
                    <h2 id="page-title">Choose a character</h2>
                    <p className="muted">These are AI characters. What they say is made up.</p>
                    {characters?.length === 0 && <p>No characters were found on the chat server.</p>}
                    <div className="cards">
                        {characters?.map(character => (
                            <button key={character.id} className="card" disabled={opening} onClick={() => void start(character)}>
                                <Portrait character={character} className="large" />
                                <span className="card-text">
                                    <strong>{character.name}</strong>
                                    <span>{character.tagline}</span>
                                    <span className="tags">{character.tags.join(' · ')}</span>
                                </span>
                            </button>
                        ))}
                    </div>
                </section>
            ) : (
                <section aria-labelledby="page-title">
                    <h2 id="page-title">My chats</h2>
                    {!chats && !error && <p className="muted">Loading…</p>}
                    {chats?.length === 0 && <p>You have no chats yet. <a href={charactersLink}>Choose a character</a> to start one.</p>}
                    {chats && <ChatList chats={chats} characters={characters ?? []} onRenamed={reloadChats} onDeleted={reloadChats}
                        onError={reason => setError(messageOf(reason))} />}
                </section>
            )}
        </main>
    );
}

function DisplayName({ userId, onError }: { userId: string; onError: (message: string | null) => void }) {
    const [name, setName] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);

    useEffect(() => {
        let current = true;
        getDisplayName().then(result => { if (current) setName(result); }, () => {});
        return () => { current = false; };
    }, []);

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const next = String(new FormData(event.currentTarget).get('name')).trim();
        if (!next) return;
        try {
            await setDisplayName(userId, next);
            setName(next);
            setEditing(false);
            onError(null);
        } catch (reason) {
            onError(messageOf(reason));
        }
    }

    if (name === null) return <span className="display-name" />;
    if (!editing) {
        return (
            <span className="display-name">
                <span className="muted">Characters call you</span>{' '}
                <button className="link" onClick={() => setEditing(true)} aria-label={`Change your name, now ${name}`}>{name}</button>
            </span>
        );
    }
    return (
        <form className="display-name" onSubmit={save}>
            <input name="name" aria-label="Your name" defaultValue={name} maxLength={40} required autoFocus />
            <button className="primary">Save</button>
            <button type="button" onClick={() => setEditing(false)}>Cancel</button>
        </form>
    );
}
