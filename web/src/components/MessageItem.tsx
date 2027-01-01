import { useState } from 'react';
import type { Character } from '../api.ts';
import { STORED_LIMIT, type Message } from '../data.ts';
import { splitFormatting, splitReply } from '../messages.ts';
import { Portrait } from './Portrait.tsx';

export function MessageText({ text }: { text: string }) {
    return (
        <div className="text">
            {splitFormatting(text).map((part, index) => {
                if (part.style === 'italic') return <em key={index}>{part.text}</em>;
                if (part.style === 'bold') return <strong key={index}>{part.text}</strong>;
                return part.text;
            })}
        </div>
    );
}

/** What a character wrote: actions look different from speech. */
export function ReplyText({ text }: { text: string }) {
    return (
        <div className="text">
            {splitReply(text).map(({ text: content, style, speech }, index) => {
                if (style === 'bold') return <strong key={index}>{content}</strong>;
                if (!speech) return <i className="action" key={index}>{content}</i>;
                return style === 'italic' ? <em key={index}>{content}</em> : content;
            })}
        </div>
    );
}

/** Says who is talking, in chats with more than one character. */
export function Speaker({ character }: { character: Character }) {
    return <p className="speaker"><Portrait character={character} />{character.name}</p>;
}

interface Props {
    message: Message;
    author: string;
    /** Shown above the message when given. */
    speaker: Character | undefined;
    isLatest: boolean;
    /** True while a reply is being written or a change is being saved. */
    busy: boolean;
    /** Missing when the character has nothing to answer yet. */
    onRegenerate: (() => void) | undefined;
    onSelect: (index: number) => void;
    onEdit: (versionId: string, content: string) => Promise<boolean>;
    onDelete: () => void;
}

export function MessageItem({ message, author, speaker, isLatest, busy, onRegenerate, onSelect, onEdit, onDelete }: Props) {
    const [draft, setDraft] = useState<string | null>(null);
    const versions = message.message_variants;
    const shown = versions.findIndex(version => version.variant_index === message.selected_variant);
    const version = versions[shown];
    if (!version) return null;

    const select = (index: number) => {
        const target = versions[index];
        if (target) onSelect(target.variant_index);
    };

    const Text = message.role === 'user' ? MessageText : ReplyText;

    async function save() {
        const content = draft?.trim();
        if (content && version && await onEdit(version.id, content)) setDraft(null);
    }

    return (
        <article className={`message ${message.role}`} aria-label={`Message from ${author}`}>
            {speaker && <Speaker character={speaker} />}
            {draft === null ? <Text text={version.content} /> : (
                <div className="edit">
                    <textarea aria-label="Edit message" value={draft} maxLength={STORED_LIMIT} autoFocus
                        onChange={event => setDraft(event.target.value)}
                        onKeyDown={event => { if (event.key === 'Escape') setDraft(null); }} />
                    <div className="actions">
                        <button onClick={() => setDraft(null)}>Cancel</button>
                        <button className="primary" disabled={busy || !draft.trim()} onClick={() => void save()}>Save</button>
                    </div>
                </div>
            )}
            {draft === null && (
                <div className="tools">
                    {isLatest && versions.length > 1 && (
                        <span className="versions">
                            <button className="small" aria-label="Previous version" disabled={busy || shown === 0} onClick={() => select(shown - 1)}>‹</button>
                            <span aria-label={`Version ${shown + 1} of ${versions.length}`}>{shown + 1}/{versions.length}</span>
                            <button className="small" aria-label="Next version" disabled={busy || shown === versions.length - 1} onClick={() => select(shown + 1)}>›</button>
                        </span>
                    )}
                    {isLatest && onRegenerate && <button className="small" disabled={busy} onClick={onRegenerate}>Regenerate</button>}
                    <button className="small" disabled={busy} onClick={() => setDraft(version.content)}>Edit</button>
                    {/* Deleting a character's opening would only leave an empty chat behind. */}
                    {(message.position > 0 || message.role === 'user') && <button className="small" disabled={busy} onClick={onDelete}>Delete</button>}
                </div>
            )}
        </article>
    );
}
