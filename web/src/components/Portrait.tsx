import { useEffect, useState } from 'react';
import { getPortrait, type Character } from '../api.ts';

function hueOf(id: string): number {
    let hash = 0;
    for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) % 360;
    return hash;
}

/** The character's picture, or a coloured initial. Decorative: the name is always next to it. */
export function Portrait({ character, className = '' }: { character: Character; className?: string }) {
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        let current = true;
        if (character.hasPortrait) {
            getPortrait(character.id).then(result => { if (current) setUrl(result); }, () => {});
        }
        return () => { current = false; };
    }, [character]);

    return url
        ? <img className={`portrait ${className}`} src={url} alt="" />
        : <span className={`portrait ${className}`} style={{ '--hue': hueOf(character.id) }} aria-hidden="true">{character.name[0]}</span>;
}
