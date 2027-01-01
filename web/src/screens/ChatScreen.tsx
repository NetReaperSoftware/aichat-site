import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { getCharacters, MESSAGE_LIMIT, stopReply, streamReply, type Character, type ReplyRequest } from '../api.ts';
import { CharactersDialog } from '../components/CharactersDialog.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { MessageItem, MessageText, ReplyText, Speaker } from '../components/MessageItem.tsx';
import { Portraits } from '../components/Portrait.tsx';
import { SettingsDialog } from '../components/SettingsDialog.tsx';
import { Sidebar } from '../components/Sidebar.tsx';
import {
    deleteMessagesFrom, editVersion, getChat, listChats, listMessages, PAGE_SIZE, selectVersion, type Chat, type Message,
} from '../data.ts';
import { mergeNewest } from '../messages.ts';
import { charactersLink } from '../navigation.ts';

interface LiveReply {
    /** The user's message while it is being saved. */
    sending: string | null;
    /** True when a new version replaces the latest reply on screen. */
    replaces: boolean;
    speakerId: string | null;
    status: string;
    text: string;
}

const hasTouchKeyboard = window.matchMedia('(pointer: coarse)').matches;

export function ChatScreen({ chatId }: { chatId: string }) {
    const [chat, setChat] = useState<Chat | null | undefined>(undefined);
    const [characters, setCharacters] = useState<Character[]>([]);
    const [chats, setChats] = useState<Chat[]>([]);
    const [messages, setMessages] = useState<Message[]>([]);
    const [live, setLive] = useState<LiveReply | null>(null);
    const [draft, setDraft] = useState('');
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState<Message | null>(null);
    const [charactersOpen, setCharactersOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const connection = useRef<AbortController | null>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const scroller = useRef<HTMLDivElement>(null);

    const showError = useCallback((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
    }, []);
    const reloadChats = useCallback(async () => setChats(await listChats()), []);
    const reloadMessages = useCallback(async () => {
        const newest = await listMessages(chatId);
        setMessages(shown => mergeNewest(shown, newest));
    }, [chatId]);

    useEffect(() => {
        let current = true;
        void (async () => {
            try {
                const [found, newest, all, available] = await Promise.all([
                    getChat(chatId), listMessages(chatId).catch(() => null), listChats(), getCharacters().catch(() => []),
                ]);
                if (!current) return;
                setChat(found);
                setChats(all);
                setCharacters(available);
                if (newest) setMessages(newest);
                else if (found) setError('The messages could not be loaded. Refresh the page to try again.');
            } catch (reason) {
                if (current) showError(reason);
            }
        })();
        return () => {
            current = false;
            // Leaving the chat ends the reply. The backend keeps what was written.
            connection.current?.abort();
        };
    }, [chatId, showError]);

    async function generate(reply: ReplyRequest) {
        const content = reply.action === 'reply' ? reply.content : null;
        const controller = new AbortController();
        connection.current = controller;
        setError(null);
        setLive({ sending: content, replaces: reply.action === 'regenerate', speakerId: null, status: 'Sending…', text: '' });
        scroller.current?.scrollTo({ top: 0 });
        let saved = false;
        let ended = false;
        const update = (change: (reply: LiveReply) => LiveReply) => setLive(reply => reply && change(reply));
        try {
            for await (const event of streamReply(chatId, reply, controller.signal)) {
                if (event.type === 'saved') saved = true;
                else if (event.type === 'speaker') update(current => ({ ...current, speakerId: event.characterId }));
                else if (event.type === 'waiting') update(reply => ({ ...reply, status: `Waiting for the model, place ${event.position} in line…` }));
                else if (event.type === 'writing') update(reply => ({ ...reply, status: 'Writing…' }));
                else if (event.type === 'token') update(reply => ({ ...reply, text: reply.text + event.text }));
                else {
                    ended = true;
                    if (event.type === 'error') setError(event.message);
                }
            }
            if (!ended) throw new Error('The connection to the chat server was lost.');
        } catch (reason) {
            if (controller.signal.aborted) return;
            showError(reason);
        }
        // The user's text goes back into the box when it was never saved.
        if (content !== null && !saved) setDraft(current => current || content);
        try {
            await Promise.all([reloadMessages(), reloadChats()]);
        } catch (reason) {
            if (!controller.signal.aborted) showError(reason);
        }
        if (!controller.signal.aborted) setLive(null);
    }

    function send() {
        const content = draft.trim();
        if (!content || busy || !canWrite) return;
        setDraft('');
        void generate({ action: 'reply', content });
    }

    function onComposerKey(event: KeyboardEvent) {
        // On touch keyboards Enter makes a new line, because Shift+Enter is hard to type there.
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !hasTouchKeyboard) {
            event.preventDefault();
            send();
        }
    }

    /** Saves a change and shows the result. Returns whether it worked. */
    async function change(action: () => Promise<void>): Promise<boolean> {
        setSaving(true);
        setError(null);
        try {
            await action();
            await reloadMessages();
            return true;
        } catch (reason) {
            showError(reason);
            return false;
        } finally {
            setSaving(false);
        }
    }

    async function showEarlier() {
        setSaving(true);
        try {
            const earlier = await listMessages(chatId, messages[0]?.position);
            setMessages(shown => [...earlier, ...shown]);
        } catch (reason) {
            showError(reason);
        } finally {
            setSaving(false);
        }
    }

    if (chat === null) {
        return (
            <main className="centered">
                <h1>Chat not found</h1>
                <p>It may have been deleted. <a href={charactersLink}>Go to your characters</a></p>
            </main>
        );
    }

    const busy = live !== null || saving;
    const find = (id: string | null) => characters.find(character => character.id === id);
    const memberIds = chat?.character_ids ?? [];
    const members = memberIds.flatMap(id => find(id) ?? []);
    const canWrite = chat !== undefined && members.length === memberIds.length;
    const names = members.map(member => member.name).join(' & ');
    // Names are only needed when more than one character is in the chat, or was.
    const speakerIds = new Set([...memberIds, ...messages.flatMap(message => message.character_id ?? [])]);
    const speakerOf = (id: string | null) => speakerIds.size > 1 ? find(id) : undefined;
    const latest = messages.at(-1);
    const visible = live?.replaces ? messages.slice(0, -1) : messages;
    const canRegenerate = latest?.role === 'assistant' && latest.position > 0 && members.some(member => member.id === latest.character_id);

    return (
        <div className={`chat-layout ${drawerOpen ? 'drawer-open' : ''}`}
            onKeyDown={event => { if (event.key === 'Escape') setDrawerOpen(false); }}>
            <Sidebar chats={chats} openChatId={chatId} onChange={reloadChats} onError={showError} onNavigate={() => setDrawerOpen(false)} />
            <button className="backdrop" aria-label="Close saved chats" onClick={() => setDrawerOpen(false)} />
            <main className="chat">
                <header className="chat-header">
                    <a className="home-link" href={charactersLink} aria-label="Home">←<span> Home</span></a>
                    <button className="menu" aria-label="Saved chats" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(open => !open)}>☰</button>
                    {members.length > 0 && <Portraits characters={members} />}
                    <div className="chat-title">
                        <h1 className="ellipsis">{names || chat?.title}</h1>
                        <p className="muted">{members.length > 1 ? 'AI characters. Everything they say is made up.' : 'AI character. Everything it says is made up.'}</p>
                    </div>
                    {chat && (
                        <div className="chat-actions">
                            <button disabled={busy} onClick={() => setCharactersOpen(true)}>Characters</button>
                            <button onClick={() => setSettingsOpen(true)}>Settings</button>
                        </div>
                    )}
                </header>

                <div className="scroller" ref={scroller} tabIndex={0} role="region" aria-label="Messages">
                    <div className="messages">
                        {(messages[0]?.position ?? 0) > 0 && messages.length >= PAGE_SIZE && (
                            <button className="earlier" disabled={busy} onClick={() => void showEarlier()}>Show earlier messages</button>
                        )}
                        {chat === undefined && !error && <p className="muted">Loading…</p>}
                        {chat && memberIds.length === 0 && (
                            <div className="nobody">
                                <p>No characters are here yet. Add one, or first write a message to set the scene.</p>
                                <button className="primary" disabled={busy} onClick={() => setCharactersOpen(true)}>Add a character</button>
                            </div>
                        )}
                        {visible.map(message => (
                            <MessageItem key={message.id} message={message} busy={busy}
                                author={message.role === 'user' ? 'you' : find(message.character_id)?.name ?? 'a character'}
                                speaker={speakerOf(message.character_id)}
                                isLatest={message === latest}
                                onRegenerate={canRegenerate ? () => void generate({ action: 'regenerate' }) : undefined}
                                onSelect={index => void change(() => selectVersion(message.id, index))}
                                onEdit={(versionId, content) => change(() => editVersion(versionId, content))}
                                onDelete={() => setDeleting(message)} />
                        ))}
                        {live?.sending && <article className="message user"><MessageText text={live.sending} /></article>}
                        {live && memberIds.length > 0 && (
                            <article className="message assistant" aria-label={`${find(live.speakerId)?.name ?? names} is replying`}>
                                {speakerOf(live.speakerId) && <Speaker character={speakerOf(live.speakerId)!} />}
                                {live.text ? <ReplyText text={live.text} /> : <p className="muted" role="status">{live.status}</p>}
                            </article>
                        )}
                        {!live && canWrite && members.length === 1 && latest?.role === 'user' && (
                            <button className="earlier" disabled={busy} onClick={() => void generate({ action: 'continue' })}>Get a reply</button>
                        )}
                        {!live && canWrite && members.length > 1 && latest && (
                            <div className="next-speaker" role="group" aria-label="Who speaks next">
                                <span className="muted">Speak next:</span>
                                {members.map(member => (
                                    <button key={member.id} disabled={busy} onClick={() => void generate({ action: 'continue', characterId: member.id })}>{member.name}</button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                <footer>
                    {chat && !canWrite && <p className="error" role="alert">A character in this chat is not available right now. Remove them under Characters to continue.</p>}
                    {error && <p className="error" role="alert">{error}</p>}
                    <form className="composer" onSubmit={event => { event.preventDefault(); send(); }}>
                        <textarea ref={input} aria-label="Message" placeholder={names ? `Message ${names}` : 'Set the scene'} rows={1}
                            value={draft} maxLength={MESSAGE_LIMIT} autoFocus={!hasTouchKeyboard}
                            onChange={event => setDraft(event.target.value)} onKeyDown={onComposerKey} />
                        {live
                            ? <button type="button" onClick={() => { stopReply(chatId).catch(showError); input.current?.focus(); }}>Stop</button>
                            : <button className="primary" disabled={busy || !canWrite || !draft.trim()}>Send</button>}
                    </form>
                    {draft.length > MESSAGE_LIMIT - 200 && <p className="muted count">{MESSAGE_LIMIT - draft.length} characters left</p>}
                </footer>
            </main>

            {charactersOpen && (
                <CharactersDialog chatId={chatId} memberIds={memberIds} characters={characters} isEmpty={messages.length === 0}
                    onChanged={async () => {
                        const [changed] = await Promise.all([getChat(chatId), reloadMessages(), reloadChats()]);
                        setChat(changed);
                    }}
                    onClose={() => setCharactersOpen(false)} />
            )}
            {settingsOpen && <SettingsDialog chatId={chatId} onClose={() => setSettingsOpen(false)} />}
            {deleting && (
                <ConfirmDialog title="Delete from here?" text="This message and everything after it will be deleted for good."
                    action="Delete" onClose={() => setDeleting(null)}
                    onConfirm={() => void change(() => deleteMessagesFrom(chatId, deleting.position))} />
            )}
        </div>
    );
}
