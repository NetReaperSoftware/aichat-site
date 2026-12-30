import { useState, type FormEvent } from 'react';
import type { Character } from '../api.ts';
import { deleteChat, renameChat, type Chat } from '../data.ts';
import { chatLink } from '../navigation.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Portraits } from './Portrait.tsx';

interface Props {
    chats: Chat[];
    openChatId?: string;
    /** When given, each chat also shows its character and date. */
    characters?: Character[];
    onRenamed: () => Promise<void>;
    onDeleted: (id: string) => void | Promise<void>;
    onError: (error: unknown) => void;
    onNavigate?: () => void;
}

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function ChatList({ chats, openChatId, characters, onRenamed, onDeleted, onError, onNavigate }: Props) {
    const [renaming, setRenaming] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<Chat | null>(null);

    async function rename(event: FormEvent<HTMLFormElement>, id: string) {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title')).trim();
        if (!title) return;
        try {
            await renameChat(id, title);
            setRenaming(null);
            await onRenamed();
        } catch (error) {
            onError(error);
        }
    }

    async function remove(id: string) {
        try {
            await deleteChat(id);
            await onDeleted(id);
        } catch (error) {
            onError(error);
        }
    }

    return (
        <>
            <ul className={`chat-list ${characters ? 'detailed' : ''}`}>
                {chats.map(chat => {
                    const members = chat.character_ids.flatMap(id => characters?.find(item => item.id === id) ?? []);
                    return (
                        <li key={chat.id} className={chat.id === openChatId ? 'open' : ''}>
                            {renaming === chat.id ? (
                                <form onSubmit={event => void rename(event, chat.id)}
                                    onKeyDown={event => { if (event.key === 'Escape') setRenaming(null); }}>
                                    <input name="title" aria-label="Chat title" defaultValue={chat.title} maxLength={100} required autoFocus />
                                    <button>Save</button>
                                </form>
                            ) : (
                                <>
                                    <a href={chatLink(chat.id)} onClick={onNavigate} aria-current={chat.id === openChatId ? 'page' : undefined}>
                                        {members.length > 0 && <Portraits characters={members} />}
                                        <span className="chat-name">
                                            <span className="ellipsis">{chat.title}</span>
                                            {characters && (
                                                <span className="muted ellipsis">
                                                    {members.map(member => member.name).join(' & ') || 'No characters'} · <time dateTime={chat.updated_at}>{day.format(new Date(chat.updated_at))}</time>
                                                </span>
                                            )}
                                        </span>
                                    </a>
                                    <button className="small" aria-label={`Rename ${chat.title}`} title="Rename" onClick={() => setRenaming(chat.id)}>✎</button>
                                    <button className="small" aria-label={`Delete ${chat.title}`} title="Delete" onClick={() => setDeleting(chat)}>✕</button>
                                </>
                            )}
                        </li>
                    );
                })}
            </ul>
            {deleting && (
                <ConfirmDialog title="Delete this chat?" text={`“${deleting.title}” and all its messages will be deleted for good.`}
                    action="Delete chat" onConfirm={() => void remove(deleting.id)} onClose={() => setDeleting(null)} />
            )}
        </>
    );
}
