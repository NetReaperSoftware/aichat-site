import { useEffect, useRef, useState, type FormEvent } from 'react';
import { APPEARANCE_LIMIT, NAME_LIMIT, saveProfile, type Profile } from '../data.ts';

interface Props {
    userId: string;
    profile: Profile;
    onSaved: (profile: Profile) => void;
    onClose: () => void;
}

export function ProfileDialog({ userId, profile, onSaved, onClose }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [name, setName] = useState(profile.display_name);
    const [appearance, setAppearance] = useState(profile.appearance);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const element = dialog.current;
        if (element && !element.open) element.showModal();
    }, []);

    async function save(event: FormEvent) {
        event.preventDefault();
        const next = { display_name: name.trim(), appearance: appearance.trim() };
        if (!next.display_name) {
            setError('Enter a name.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            await saveProfile(userId, next);
            onSaved(next);
            dialog.current?.close();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <dialog ref={dialog} className="profile" onClose={onClose} aria-labelledby="profile-title">
            <form onSubmit={event => void save(event)}>
                <h2 id="profile-title">Your profile</h2>
                <p className="muted">Characters know this in all your chats, from their next reply.</p>
                <div className="field">
                    <label htmlFor="profile-name">Name</label>
                    <input id="profile-name" value={name} maxLength={NAME_LIMIT} required autoFocus onChange={event => setName(event.target.value)} />
                </div>
                <div className="field">
                    <label htmlFor="profile-appearance">Appearance <span className="muted">(optional)</span></label>
                    <textarea id="profile-appearance" rows={3} value={appearance} maxLength={APPEARANCE_LIMIT} aria-describedby="appearance-hint"
                        placeholder="Tall, with short red hair and glasses. Usually in a worn denim jacket."
                        onChange={event => setAppearance(event.target.value)} />
                    <p className="muted" id="appearance-hint">Describe yourself in one or two sentences. {APPEARANCE_LIMIT - appearance.length} characters left.</p>
                </div>
                {error && <p className="error" role="alert">{error}</p>}
                <div className="actions">
                    <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
                    <button className="primary" disabled={saving}>Save</button>
                </div>
            </form>
        </dialog>
    );
}
