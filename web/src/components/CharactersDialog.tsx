import { useEffect, useRef, useState } from 'react';
import { addCharacter, removeCharacter, type Character } from '../api.ts';
import { Gallery } from './Gallery.tsx';
import { Portrait } from './Portrait.tsx';

export const MAX_CHARACTERS = 2;

interface Props {
    chatId: string;
    /** Ids of the characters in the chat, also of any that are no longer available. */
    memberIds: string[];
    characters: Character[];
    /** True while nothing has been said, so a character can still open the chat. */
    isEmpty: boolean;
    onChanged: () => Promise<void>;
    onClose: () => void;
}

/** Shows who is in the chat, and lets the user add and remove characters. */
export function CharactersDialog({ chatId, memberIds, characters, isEmpty, onChanged, onClose }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [opening, setOpening] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const element = dialog.current;
        if (element && !element.open) element.showModal();
    }, []);

    async function change(action: () => Promise<void>, close: boolean) {
        setBusy(true);
        setError(null);
        try {
            await action();
            await onChanged();
            if (close) dialog.current?.close();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
        } finally {
            setBusy(false);
        }
    }

    // An opening sets its own scene, so only the first character can bring one.
    const canOpen = isEmpty && memberIds.length === 0;
    const members = characters.filter(character => memberIds.includes(character.id));
    const others = characters.filter(character => !memberIds.includes(character.id));
    // The backend checks this too: 18+ characters only share a chat with characters marked as adults.
    const available = others.filter(character => {
        const together = [...members, character];
        return !together.some(item => item.nsfw) || together.every(item => item.adult);
    });

    return (
        <dialog ref={dialog} className="characters" onClose={onClose} aria-labelledby="characters-title">
            <div className="dialog-title">
                <h2 id="characters-title">Characters in this chat</h2>
                <button autoFocus onClick={() => dialog.current?.close()}>Close</button>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            {memberIds.length === 0 && <p className="muted">Nobody yet.</p>}
            <ul className="members">
                {memberIds.map(id => {
                    const character = members.find(item => item.id === id);
                    const name = character?.name ?? 'Unavailable character';
                    return (
                        <li key={id}>
                            {character && <Portrait character={character} />}
                            <span>{name}</span>
                            <button disabled={busy} aria-label={`Remove ${name}`} onClick={() => void change(() => removeCharacter(chatId, id), false)}>Remove</button>
                        </li>
                    );
                })}
            </ul>
            {memberIds.length < MAX_CHARACTERS ? (
                <>
                    <h3>Add a character</h3>
                    {canOpen && (
                        <label className="check">
                            <input type="checkbox" checked={opening} onChange={event => setOpening(event.target.checked)} />
                            Start with their opening message
                        </label>
                    )}
                    {available.length < others.length && (
                        <p className="muted">Some characters are hidden, because 18+ characters can only share a chat with characters marked as adults.</p>
                    )}
                    <Gallery characters={available} disabled={busy}
                        onPick={character => void change(() => addCharacter(chatId, character.id, canOpen && opening), true)} />
                </>
            ) : <p className="muted">A chat can have up to {MAX_CHARACTERS} characters. Remove one to add another.</p>}
        </dialog>
    );
}
