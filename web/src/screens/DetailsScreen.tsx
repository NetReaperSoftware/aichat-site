import { useEffect, useState } from 'react';
import { createChat, getCharacterDetails, getCharacterForm, getCharacters, getOpening, type Character, type CharacterDetail } from '../api.ts';
import type { CharacterForm } from '../characterForm.ts';
import { MessageText } from '../components/MessageItem.tsx';
import { Portrait } from '../components/Portrait.tsx';
import { StarRating } from '../components/StarRating.tsx';
import { charactersLink, editCharacterLink, openChat } from '../navigation.ts';
import { tagLabel, tagsOf } from '../tags.ts';

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';

/** The answers that say something about a created character, in the order they are shown. */
const ANSWERS = [
    ['about', 'Who they are'], ['personality', 'Personality'], ['contradiction', 'Something that does not add up'], ['appearance', 'Appearance'],
    ['background', 'Background'], ['likes', 'Likes'], ['dislikes', 'Dislikes'], ['laugh', 'How they laugh'], ['scenario', 'The scene'],
] as const satisfies (readonly [keyof CharacterForm, string])[];

const detailsOf = (form: CharacterForm): CharacterDetail[] => [
    { label: 'Age', text: String(form.age ?? '') },
    ...ANSWERS.map(([field, label]) => ({ label, text: form[field] })),
].filter(detail => detail.text);

/** Everything the user may know about a character before starting a chat. */
export function DetailsScreen({ characterId }: { characterId: string }) {
    const [character, setCharacter] = useState<Character | null | undefined>(undefined);
    const [opening, setOpening] = useState<string | null>(null);
    const [details, setDetails] = useState<CharacterDetail[]>([]);
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let current = true;
        const fail = (reason: unknown) => { if (current) setError(messageOf(reason)); };
        getCharacters().then(all => {
            if (!current) return;
            const found = all.find(item => item.id === characterId) ?? null;
            setCharacter(found);
            if (!found) return;
            getOpening(characterId).then(text => { if (current) setOpening(text); }, fail);
            const loading = found.own ? getCharacterForm(characterId).then(detailsOf) : getCharacterDetails(characterId);
            loading.then(result => { if (current) setDetails(result); }, fail);
        }, fail);
        return () => { current = false; };
    }, [characterId]);

    async function start() {
        setStarting(true);
        setError(null);
        try {
            openChat(await createChat(characterId));
        } catch (reason) {
            setError(messageOf(reason));
            setStarting(false);
        }
    }

    const tags = character ? tagsOf(character) : [];
    return (
        <main className="home details">
            <header className="home-header"><a className="home-link" href={charactersLink}>← Home</a></header>
            {character === undefined && !error && <p className="muted">Loading…</p>}
            {character === null && <p>This character does not exist, or is no longer available.</p>}
            {character && (
                <div className="details-top">
                    <Portrait character={character} className="large" />
                    <div className="details-intro">
                        <h1>
                            {character.name}
                            {character.nsfw && <span className="badge">18+</span>}
                            {character.own && <span className="badge own">Yours</span>}
                        </h1>
                        {character.tagline && <p>{character.tagline}</p>}
                        <StarRating characterId={character.id} />
                        {tags.length > 0 && <ul className="tag-list" aria-label="Tags">{tags.map(tag => <li key={tag}>{tagLabel(tag)}</li>)}</ul>}
                        <div className="actions">
                            <button className="primary" disabled={starting} onClick={() => void start()}>Start a chat</button>
                            {character.own && <a className="button" href={editCharacterLink(character.id)}>Edit</a>}
                        </div>
                    </div>
                </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            {character && details.length > 0 && (
                // Nothing is a spoiler for the user who wrote it.
                <details className="about" open={character.own}>
                    <summary>
                        <h2>About {character.name}</h2>
                        {!character.own && <span className="muted">Contains spoilers. You may prefer to find these things out in a chat.</span>}
                    </summary>
                    <dl>
                        {details.map(({ label, text }, index) => <div key={index}><dt>{label}</dt><dd>{text}</dd></div>)}
                    </dl>
                </details>
            )}
            {opening && (
                <section aria-labelledby="opening-title">
                    <h2 id="opening-title">How the chat starts</h2>
                    <div className="message opening"><MessageText text={opening} /></div>
                </section>
            )}
        </main>
    );
}
