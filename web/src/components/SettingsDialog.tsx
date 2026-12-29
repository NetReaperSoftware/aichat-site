import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getSettingOptions, type SettingName, type SettingOptions } from '../api.ts';
import { getChatSettings, saveChatSettings, type ChatSettings } from '../data.ts';

const FIELDS: { name: SettingName; label: string; hint: string }[] = [
    { name: 'temperature', label: 'Temperature', hint: 'Lower is steadier and stays closer to the character. Higher is more surprising, and can stop making sense.' },
    { name: 'reply_tokens', label: 'Longest reply (tokens)', hint: '100 tokens are about 75 words. This is only an upper limit: a low number can cut a reply off in the middle of a sentence.' },
    { name: 'repetition_penalty', label: 'Repetition penalty', hint: 'Higher avoids repeated words and phrases. Too high makes the writing odd.' },
    { name: 'min_p', label: 'Min P', hint: 'Higher leaves out more of the unlikely words. This keeps a high temperature readable.' },
];

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';

export function SettingsDialog({ chatId, onClose }: { chatId: string; onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [options, setOptions] = useState<SettingOptions | null>(null);
    const [values, setValues] = useState<ChatSettings | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const element = dialog.current;
        if (element && !element.open) element.showModal();
        let current = true;
        Promise.all([getSettingOptions(), getChatSettings(chatId)]).then(([allowed, saved]) => {
            if (!current) return;
            setOptions(allowed);
            setValues(saved);
        }, reason => { if (current) setError(messageOf(reason)); });
        return () => { current = false; };
    }, [chatId]);

    async function save(event: FormEvent) {
        event.preventDefault();
        if (!values) return;
        setSaving(true);
        setError(null);
        try {
            await saveChatSettings(chatId, values);
            dialog.current?.close();
        } catch (reason) {
            setError(messageOf(reason));
        } finally {
            setSaving(false);
        }
    }

    return (
        <dialog ref={dialog} className="settings" onClose={onClose} aria-labelledby="settings-title">
            <form onSubmit={event => void save(event)}>
                <h2 id="settings-title">Reply settings for this chat</h2>
                <p className="muted">They apply from the next reply. Your other chats keep their own.</p>
                {!options && !error && <p className="muted">Loading…</p>}
                {options && values && FIELDS.map(({ name, label, hint }) => {
                    const fallback = options.defaults[name];
                    const value = values[name] ?? fallback;
                    return (
                        <div className="setting" key={name}>
                            <label htmlFor={`setting-${name}`}>{label}</label>
                            <output htmlFor={`setting-${name}`}>{value}{value === fallback && ' (default)'}</output>
                            <input id={`setting-${name}`} type="range" {...options.limits[name]} value={value}
                                aria-describedby={`hint-${name}`}
                                onChange={event => {
                                    const next = event.target.valueAsNumber;
                                    // Empty for the default, so the chat follows it if it ever changes.
                                    setValues({ ...values, [name]: next === fallback ? null : next });
                                }} />
                            <p className="muted" id={`hint-${name}`}>{hint}</p>
                        </div>
                    );
                })}
                {error && <p className="error" role="alert">{error}</p>}
                <div className="actions">
                    {values && (
                        <button type="button" className="reset"
                            onClick={() => setValues({ temperature: null, reply_tokens: null, min_p: null, repetition_penalty: null })}>
                            Use defaults
                        </button>
                    )}
                    <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
                    <button className="primary" disabled={!values || saving}>Save</button>
                </div>
            </form>
        </dialog>
    );
}
