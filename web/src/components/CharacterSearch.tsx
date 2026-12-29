import { useState } from 'react';
import { tagLabel } from '../tags.ts';

const FIRST_TAGS = 12;

interface Props {
    search: string;
    onSearch: (search: string) => void;
    /** Tags to offer, the most common first. */
    tags: string[];
    chosen: string[];
    onChoose: (chosen: string[]) => void;
}

export function CharacterSearch({ search, onSearch, tags, chosen, onChoose }: Props) {
    const [showAll, setShowAll] = useState(false);
    // Chosen tags always stay in view, so they can be turned off again.
    const shown = [...new Set([...(showAll ? tags : tags.slice(0, FIRST_TAGS)), ...chosen])];
    const toggle = (name: string) => onChoose(chosen.includes(name) ? chosen.filter(item => item !== name) : [...chosen, name]);

    return (
        <div role="search">
            <input type="search" aria-label="Search characters" placeholder="Search by name, description or tag" value={search} maxLength={100}
                onChange={event => onSearch(event.target.value)} />
            {shown.length > 0 && (
                <div className="filter tag-filter" role="group" aria-label="Filter by tags">
                    {shown.map(name => (
                        <button key={name} aria-pressed={chosen.includes(name)} onClick={() => toggle(name)}>{tagLabel(name)}</button>
                    ))}
                    {tags.length > FIRST_TAGS && (
                        <button className="more" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Fewer tags' : 'More tags'}</button>
                    )}
                </div>
            )}
        </div>
    );
}
