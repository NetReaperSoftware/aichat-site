import { useSyncExternalStore } from 'react';

// Addresses after the # work on GitHub Pages, which cannot redirect other paths to the app.
function subscribe(onChange: () => void): () => void {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
}

export function useOpenChatId(): string | null {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash);
    return /^#\/chat\/([\w-]+)$/.exec(hash)?.[1] ?? null;
}

export const chatLink = (id: string) => `#/chat/${id}`;
export const homeLink = '#/';

export function openChat(id: string): void {
    window.location.hash = chatLink(id);
}

export function openHome(): void {
    window.location.hash = homeLink;
}
