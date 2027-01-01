import { useEffect, useState, type FormEvent } from 'react';
import { createChat, deleteCharacter, getCard, getCharacterForm, saveCharacter } from '../api.ts';
import {
    cardFileName, emptyForm, EXAMPLE_LENGTH, MAX_EXAMPLES, MAX_TAGS, readDraft, saveDraft, type CharacterForm, type TextField,
} from '../characterForm.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { charactersLink, openChat, openHome } from '../navigation.ts';
import { suggestedTags, tagLabel } from '../tags.ts';

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';

interface TextProps {
    label: string;
    hint?: string;
    placeholder?: string;
    max: number;
    rows?: number;
    required?: boolean;
}

/** The form for a new character, or for one that the user created before. */
export function CharacterScreen({ userId, characterId }: { userId: string; characterId: string | null }) {
    const [form, setForm] = useState<CharacterForm | null>(() => characterId ? null : readDraft(userId));
    const [savedId, setSavedId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!characterId) return;
        let current = true;
        getCharacterForm(characterId).then(
            result => { if (current) setForm(result); },
            (reason: unknown) => { if (current) setError(messageOf(reason)); },
        );
        return () => { current = false; };
    }, [characterId]);

    function change(next: CharacterForm) {
        setForm(next);
        if (!characterId) saveDraft(userId, next);
    }

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError(null);
        try {
            await action();
        } catch (reason) {
            setError(messageOf(reason));
        } finally {
            setBusy(false);
        }
    }

    const save = (event: FormEvent) => {
        event.preventDefault();
        if (form) void run(async () => {
            setSavedId(await saveCharacter(form, characterId));
            if (!characterId) saveDraft(userId, null);
        });
    };

    const download = (id: string, name: string) => run(async () => {
        const url = URL.createObjectURL(await getCard(id));
        const link = document.createElement('a');
        link.href = url;
        link.download = cardFileName(name);
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

    const header = (
        <header className="home-header">
            <a className="home-link" href={charactersLink}>← Home</a>
            <h1>{characterId ? 'Edit character' : 'Create a character'}</h1>
        </header>
    );
    const problem = error && <p className="error" role="alert">{error}</p>;

    if (!form) return <main className="home character-form">{header}{problem ?? <p className="muted">Loading…</p>}</main>;

    if (savedId) {
        return (
            <main className="home character-form">
                {header}
                <section className="saved" aria-labelledby="saved-title">
                    <h2 id="saved-title" role="status">{form.name} is saved</h2>
                    <p>Only you can see this character. They are at the top of your characters{form.rating === 'nsfw' && ', under All or NSFW (18+)'}.</p>
                    {characterId && <p className="muted">Chats you already have use the changes from the next reply.</p>}
                    {problem}
                    <div className="actions">
                        <button className="primary" disabled={busy} onClick={() => void run(async () => openChat(await createChat(savedId)))}>Start a chat</button>
                        <button disabled={busy} onClick={() => void download(savedId, form.name)}>Download card</button>
                        {!characterId && <button onClick={() => { setForm(emptyForm); setSavedId(null); }}>Create another</button>}
                        <button onClick={openHome}>Done</button>
                    </div>
                </section>
            </main>
        );
    }

    /** A field for one of the text answers. A function and not a component, so typing keeps its place. */
    const text = (field: TextField, { label, hint, placeholder, max, rows, required = false }: TextProps) => {
        const value = form[field];
        const shared = {
            id: `character-${field}`, value, maxLength: max, required, placeholder,
            'aria-describedby': hint ? `character-${field}-hint` : undefined,
        };
        return (
            <div className="field">
                <label htmlFor={shared.id}>{label} {!required && <span className="muted">(optional)</span>}</label>
                {hint && <p className="muted" id={`character-${field}-hint`}>{hint}</p>}
                {rows
                    ? <textarea {...shared} rows={rows} onChange={event => change({ ...form, [field]: event.target.value })} />
                    : <input {...shared} onChange={event => change({ ...form, [field]: event.target.value })} />}
                {value.length > max * .9 && <p className="muted">{max - value.length} characters left.</p>}
            </div>
        );
    };

    const choice = <K extends 'style' | 'rating'>(field: K, title: string, options: { value: CharacterForm[K]; label: string; hint: string }[]) => (
        <fieldset className="field">
            <legend>{title}</legend>
            {options.map(({ value, label, hint }) => (
                <label key={value} className="check">
                    <input type="radio" name={field} checked={form[field] === value} onChange={() => change({ ...form, [field]: value })} />
                    <span>{label} <span className="muted">{hint}</span></span>
                </label>
            ))}
        </fieldset>
    );

    const setExample = (index: number, part: 'user' | 'reply', value: string) =>
        change({ ...form, examples: form.examples.map((item, i) => i === index ? { ...item, [part]: value } : item) });
    const toggleTag = (tag: string) =>
        change({ ...form, tags: form.tags.includes(tag) ? form.tags.filter(item => item !== tag) : [...form.tags, tag] });

    return (
        <main className="home character-form">
            {header}
            <p className="muted">
                Fill in the first two parts and you have a working character. Everything else is optional and makes them better.
                {!characterId && ' What you type is kept in this browser until you save.'}
            </p>
            <form onSubmit={save}>
                <section aria-labelledby="who-title">
                    <h2 id="who-title">1. Who are they?</h2>
                    {text('name', { label: 'Name', max: 60, required: true, placeholder: 'Elias Marsh' })}
                    <div className="field">
                        <label htmlFor="character-age">Age</label>
                        <p className="muted" id="character-age-hint">Characters must be 18 or older.</p>
                        <input id="character-age" className="short" type="number" inputMode="numeric" min={18} max={100000} step={1} required
                            aria-describedby="character-age-hint" value={form.age ?? ''}
                            onChange={event => change({ ...form, age: event.target.value === '' ? null : Number(event.target.value) })} />
                    </div>
                    {text('about', {
                        label: 'Who they are', max: 1000, rows: 3, required: true, hint: 'What they do and where they live, in a few sentences. Say whether they are a man, a woman or something else.',
                        placeholder: 'A man who keeps a small stone hut for hikers, high on a mountain pass. He lives there all year with Biscuit, an old sheepdog.',
                    })}
                    {text('personality', {
                        label: 'Personality', max: 1000, rows: 3, required: true, hint: 'Three or four traits, and how they show.',
                        placeholder: 'Calm, practical and quietly funny. Shows care by doing things, like drying your boots.',
                    })}
                    {text('contradiction', {
                        label: 'Something that does not add up', max: 400, rows: 2, hint: 'What they say about themselves, and what they really do. This makes a character interesting.',
                        placeholder: 'Says he likes the quiet, but always sets out two mugs.',
                    })}
                </section>

                <section aria-labelledby="start-title">
                    <h2 id="start-title">2. How does the chat start?</h2>
                    {text('scenario', {
                        label: 'The scene', max: 1000, rows: 3, hint: 'Where you both are, what is going on, and how well you know each other.',
                        placeholder: 'A storm has closed the pass. You have just reached the hut and are the only guest. You have not met before.',
                    })}
                    {text('firstMessage', {
                        label: 'First message', max: 3000, rows: 7, required: true,
                        hint: 'What they do and say first. Begin with something happening, and leave out what you do or feel. Its length and style set the tone for the whole chat. {{user}} becomes your name.',
                        placeholder: 'The door gives way on the second push, and the wind comes in with you.\n\n"Boots go on the rack." Elias takes your wet pack and hangs it by the stove. There are already two mugs on the table.',
                    })}
                    {choice('style', 'What should lead the chat?', [
                        { value: 'scene', label: 'The scene.', hint: 'Things happen, and you react to them.' },
                        { value: 'talk', label: 'The conversation.', hint: 'Mostly talking, with opinions and jokes.' },
                    ])}
                    {choice('rating', 'Who is this character for?', [
                        { value: 'sfw', label: 'SFW.', hint: 'Suitable for everyone.' },
                        { value: 'nsfw', label: 'NSFW (18+).', hint: 'For adults only.' },
                    ])}
                </section>

                <details open={Boolean(characterId)}>
                    <summary><h2>3. More detail (optional)</h2></summary>
                    {text('tagline', { label: 'Short introduction', max: 120, hint: 'One line under their name in your characters.', placeholder: 'Keeper of a mountain hut who claims to like the quiet' })}
                    {text('appearance', { label: 'Appearance', max: 600, rows: 2, placeholder: 'Lean and weathered, grey beard, brown eyes, a patched red sweater.' })}
                    {text('background', { label: 'Background', max: 1500, rows: 3, placeholder: 'He was a mountain rescuer for fifteen years, until a fall broke his left knee.' })}
                    {text('likes', { label: 'Likes', max: 300, placeholder: 'strong tea, maps, card games' })}
                    {text('dislikes', { label: 'Dislikes', max: 300, placeholder: 'wasted firewood, being thanked' })}
                    {text('laugh', {
                        label: 'How they laugh', max: 200, hint: 'Describe the sound or what they do, so they do not all laugh the same way.',
                        placeholder: 'A short huff through his nose. When something really gets him, a wheeze he tries to hide.',
                    })}
                    {text('facts', {
                        label: 'Facts they must get right', max: 800, rows: 3, hint: 'The AI makes up what it does not know. If it gets something wrong in a chat, add it here.',
                        placeholder: 'His left knee is the bad one. Biscuit is a female dog. His sister Nora runs a bookshop.',
                    })}
                    <fieldset className="field">
                        <legend>How they talk <span className="muted">(optional)</span></legend>
                        <p className="muted">Short examples work better than any description. End the replies on an action or a remark, not a question.</p>
                        {form.examples.map((example, index) => (
                            <div className="example" key={index}>
                                <input aria-label={`Example ${index + 1}: you say`} placeholder="You say: What happened to your knee?" maxLength={EXAMPLE_LENGTH.user}
                                    value={example.user} onChange={event => setExample(index, 'user', event.target.value)} />
                                <textarea aria-label={`Example ${index + 1}: they reply`} rows={3} maxLength={EXAMPLE_LENGTH.reply}
                                    placeholder={'They reply: "Mountain won." He lays another log in the stove and watches until it catches.'}
                                    value={example.reply} onChange={event => setExample(index, 'reply', event.target.value)} />
                            </div>
                        ))}
                        {form.examples.length < MAX_EXAMPLES && (
                            <button type="button" onClick={() => change({ ...form, examples: [...form.examples, { user: '', reply: '' }] })}>Add an example</button>
                        )}
                    </fieldset>
                    <fieldset className="field">
                        <legend>Tags <span className="muted">({form.tags.length} of {MAX_TAGS})</span></legend>
                        <div className="filter tag-filter">
                            {[...new Set([...suggestedTags, ...form.tags])].map(tag => (
                                <button type="button" key={tag} aria-pressed={form.tags.includes(tag)}
                                    disabled={!form.tags.includes(tag) && form.tags.length >= MAX_TAGS} onClick={() => toggleTag(tag)}>{tagLabel(tag)}</button>
                            ))}
                        </div>
                    </fieldset>
                </details>

                {problem}
                <div className="actions form-actions">
                    {characterId && <button type="button" className="danger" disabled={busy} onClick={() => setDeleting(true)}>Delete</button>}
                    {characterId && <button type="button" disabled={busy} onClick={() => void download(characterId, form.name)}>Download saved card</button>}
                    <button className="primary" disabled={busy}>Save character</button>
                </div>
            </form>
            {deleting && characterId && (
                <ConfirmDialog title={`Delete ${form.name || 'this character'}?`} action="Delete"
                    text="Your chats with them stay readable, but they can no longer reply. This cannot be undone."
                    onConfirm={() => void run(async () => { await deleteCharacter(characterId); openHome(); })} onClose={() => setDeleting(false)} />
            )}
        </main>
    );
}
