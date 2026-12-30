import { useSyncExternalStore } from 'react';

export type Page = { name: 'characters' } | { name: 'chats' } | { name: 'chat'; id: string }
    /** Without an id, for a new character. */
    | { name: 'character'; id: string | null };

// Addresses after the # work on GitHub Pages, which cannot redirect other paths to the app.
function subscribe(onChange: () => void): () => void {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
}

export function usePage(): Page {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash);
    const id = /^#\/chat\/([\w-]+)$/.exec(hash)?.[1];
    if (id) return { name: 'chat', id };
    const characterId = /^#\/character\/([\w-]+)$/.exec(hash)?.[1];
    if (characterId || hash === createCharacterLink) return { name: 'character', id: characterId ?? null };
    return { name: hash === chatsLink ? 'chats' : 'characters' };
}

export const charactersLink = '#/';
export const chatsLink = '#/chats';
export const createCharacterLink = '#/create';
export const editCharacterLink = (id: string) => `#/character/${id}`;
export const chatLink = (id: string) => `#/chat/${id}`;

export function openChat(id: string): void {
    window.location.hash = chatLink(id);
}

export function openHome(): void {
    window.location.hash = charactersLink;
}
