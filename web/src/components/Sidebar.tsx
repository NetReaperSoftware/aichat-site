import type { Chat } from '../data.ts';
import { charactersLink, openHome } from '../navigation.ts';
import { ChatList } from './ChatList.tsx';

interface Props {
    chats: Chat[];
    openChatId: string;
    onChange: () => Promise<void>;
    onError: (error: unknown) => void;
    onNavigate: () => void;
}

export function Sidebar({ chats, openChatId, onChange, onError, onNavigate }: Props) {
    return (
        <nav className="sidebar" aria-label="Saved chats">
            <a className="new-chat" href={charactersLink}>New chat</a>
            <ChatList chats={chats} openChatId={openChatId} onRenamed={onChange} onError={onError} onNavigate={onNavigate}
                onDeleted={id => id === openChatId ? openHome() : onChange()} />
        </nav>
    );
}
