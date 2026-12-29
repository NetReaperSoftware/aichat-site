import { useState, type FormEvent } from 'react';
import { deleteChat, renameChat, type Chat } from '../data.ts';
import { chatLink, homeLink, openHome } from '../navigation.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface Props {
    chats: Chat[];
    openChatId: string;
    onChange: () => Promise<void>;
    onError: (error: unknown) => void;
    onNavigate: () => void;
}

export function Sidebar({ chats, openChatId, onChange, onError, onNavigate }: Props) {
    const [renaming, setRenaming] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<Chat | null>(null);

    async function rename(event: FormEvent<HTMLFormElement>, id: string) {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title')).trim();
        if (!title) return;
        try {
            await renameChat(id, title);
            setRenaming(null);
            await onChange();
        } catch (error) {
            onError(error);
        }
    }

    async function remove(id: string) {
        try {
            await deleteChat(id);
            if (id === openChatId) openHome();
            else await onChange();
        } catch (error) {
            onError(error);
        }
    }

    return (
        <nav className="sidebar" aria-label="Saved chats">
            <a className="new-chat" href={homeLink}>New chat</a>
            <ul>
                {chats.map(chat => (
                    <li key={chat.id} className={chat.id === openChatId ? 'open' : ''}>
                        {renaming === chat.id ? (
                            <form onSubmit={event => void rename(event, chat.id)}
                                onKeyDown={event => { if (event.key === 'Escape') setRenaming(null); }}>
                                <input name="title" aria-label="Chat title" defaultValue={chat.title} maxLength={100} required autoFocus />
                                <button>Save</button>
                            </form>
                        ) : (
                            <>
                                <a className="ellipsis" href={chatLink(chat.id)} onClick={onNavigate}
                                    aria-current={chat.id === openChatId ? 'page' : undefined}>{chat.title}</a>
                                <button className="small" aria-label={`Rename ${chat.title}`} title="Rename" onClick={() => setRenaming(chat.id)}>✎</button>
                                <button className="small" aria-label={`Delete ${chat.title}`} title="Delete" onClick={() => setDeleting(chat)}>✕</button>
                            </>
                        )}
                    </li>
                ))}
            </ul>
            {deleting && (
                <ConfirmDialog title="Delete this chat?" text={`“${deleting.title}” and all its messages will be deleted for good.`}
                    action="Delete chat" onConfirm={() => void remove(deleting.id)} onClose={() => setDeleting(null)} />
            )}
        </nav>
    );
}
