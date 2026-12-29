import { useEffect, useRef } from 'react';

interface Props {
    title: string;
    text: string;
    action: string;
    onConfirm: () => void;
    onClose: () => void;
}

export function ConfirmDialog({ title, text, action, onConfirm, onClose }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const element = dialog.current;
        if (element && !element.open) element.showModal();
    }, []);

    return (
        <dialog ref={dialog} onClose={onClose} aria-labelledby="confirm-title">
            <h2 id="confirm-title">{title}</h2>
            <p>{text}</p>
            <div className="actions">
                <button autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
                <button className="danger" onClick={() => { onConfirm(); dialog.current?.close(); }}>{action}</button>
            </div>
        </dialog>
    );
}
