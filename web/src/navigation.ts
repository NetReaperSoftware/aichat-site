import { useSyncExternalStore } from 'react';

export type Page = { name: 'characters' } | { name: 'chats' } | { name: 'chat'; id: string }
    /** Without an id, for a new character. */
    | { name: 'character'; id: string | null }
    | { name: 'details'; id: string };

// Addresses after the # work on GitHub Pages, which cannot redirect other paths to the app.
function subscribe(onChange: () => void): () => void {
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
}

/** Card files can have any name. An address that was typed wrong leads to no character. */
function decodeId(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

export function usePage(): Page {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash);
    const id = /^#\/chat\/([\w-]+)$/.exec(hash)?.[1];
    if (id) return { name: 'chat', id };
    const detailsId = /^#\/about\/([^/]+)$/.exec(hash)?.[1];
    if (detailsId) return { name: 'details', id: decodeId(detailsId) };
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

export function openDetails(characterId: string): void {
    window.location.hash = `#/about/${encodeURIComponent(characterId)}`;
}

export function openHome(): void {
    window.location.hash = charactersLink;
}
