import { useEffect, useState } from 'react';
import { createChat, getCharacters, type Character } from '../api.ts';
import { useAuth } from '../AuthContext.tsx';
import { CharacterSearch } from '../components/CharacterSearch.tsx';
import { ChatList } from '../components/ChatList.tsx';
import { Portrait } from '../components/Portrait.tsx';
import { ProfileDialog } from '../components/ProfileDialog.tsx';
import { matchesRating, RatingFilter, useRating } from '../components/RatingFilter.tsx';
import { getProfile, listChats, type Chat, type Profile } from '../data.ts';
import { charactersLink, chatsLink, openChat } from '../navigation.ts';
import { matchesSearch, tagLabel, tagsInUse, tagsOf } from '../tags.ts';

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';

export function HomeScreen({ view, userId }: { view: 'characters' | 'chats'; userId: string }) {
    const { signOut } = useAuth();
    const [characters, setCharacters] = useState<Character[] | null>(null);
    const [chats, setChats] = useState<Chat[] | null>(null);
    const [profile, setProfile] = useState<Profile | null>(null);
    const [profileOpen, setProfileOpen] = useState(false);
    const [rating, setRating] = useRating();
    const [search, setSearch] = useState('');
    const [chosenTags, setChosenTags] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [opening, setOpening] = useState(false);

    useEffect(() => {
        let current = true;
        const fail = (reason: unknown) => { if (current) setError(messageOf(reason)); };
        getCharacters().then(result => { if (current) setCharacters(result); }, fail);
        getProfile().then(result => { if (current) setProfile(result); }, fail);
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

    const rated = characters?.filter(character => matchesRating(character, rating)) ?? [];
    const visible = rated.filter(character => matchesSearch(character, search, chosenTags));
    const searching = search.trim() !== '' || chosenTags.length > 0;
    const ratingName = { all: '', sfw: 'SFW ', nsfw: 'NSFW ' }[rating];

    return (
        <main className="home">
            <header className="home-header">
                <h1>AiChat</h1>
                {profile && (
                    <button className="open-profile" onClick={() => setProfileOpen(true)}>
                        Your profile: <span className="ellipsis">{profile.display_name}</span>
                    </button>
                )}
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
                    <RatingFilter rating={rating} onChange={setRating} />
                    {characters && characters.length > 0 && (
                        <CharacterSearch search={search} onSearch={setSearch} tags={tagsInUse(rated)} chosen={chosenTags} onChoose={setChosenTags} />
                    )}
                    <p className="muted" role="status">
                        {searching && visible.length > 0 && `${visible.length} ${ratingName}${visible.length === 1 ? 'character' : 'characters'} found`}
                        {searching && visible.length === 0 && `No ${ratingName}characters match your search.`}
                        {!searching && characters && characters.length > 0 && visible.length === 0 && `There are no ${ratingName}characters yet.`}
                    </p>
                    {searching && <button onClick={() => { setSearch(''); setChosenTags([]); }}>Clear search</button>}
                    <div className="cards">
                        {visible.map(character => (
                            <button key={character.id} className="card" disabled={opening} onClick={() => void start(character)}>
                                <Portrait character={character} className="large" />
                                <span className="card-text">
                                    <strong>{character.name}{character.nsfw && <span className="badge">18+</span>}</strong>
                                    <span>{character.tagline}</span>
                                    <span className="tags">{tagsOf(character).map(tagLabel).join(' · ')}</span>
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
            {profile && profileOpen && (
                <ProfileDialog userId={userId} profile={profile} onSaved={setProfile} onClose={() => setProfileOpen(false)} />
            )}
        </main>
    );
}
