import { useState } from 'react';
import type { Character } from '../api.ts';
import { editCharacterLink } from '../navigation.ts';
import { matchesSearch, tagsInUse, tagsOf } from '../tags.ts';
import { CharacterSearch } from './CharacterSearch.tsx';
import { Portrait } from './Portrait.tsx';
import { matchesRating, RatingFilter, useRating } from './RatingFilter.tsx';

interface Props {
    characters: Character[];
    disabled: boolean;
    /** Shows an Edit link with the characters that the user created. */
    canEdit?: boolean;
    onPick: (character: Character) => void;
}

/** Character cards with the rating filter, search and tags. */
export function Gallery({ characters, disabled, canEdit = false, onPick }: Props) {
    const [rating, setRating] = useRating();
    const [search, setSearch] = useState('');
    const [chosenTags, setChosenTags] = useState<string[]>([]);

    const rated = characters.filter(character => matchesRating(character, rating));
    const visible = rated.filter(character => matchesSearch(character, search, chosenTags));
    const searching = search.trim() !== '' || chosenTags.length > 0;
    const ratingName = { all: '', sfw: 'SFW ', nsfw: 'NSFW ' }[rating];

    return (
        <>
            <RatingFilter rating={rating} onChange={setRating} />
            <CharacterSearch search={search} onSearch={setSearch} tags={tagsInUse(rated)} chosen={chosenTags} onChoose={setChosenTags} />
            <p className="muted" role="status">
                {searching && visible.length > 0 && `${visible.length} ${ratingName}${visible.length === 1 ? 'character' : 'characters'} found`}
                {searching && visible.length === 0 && `No ${ratingName}characters match your search.`}
                {!searching && visible.length === 0 && `There are no ${ratingName}characters to choose from.`}
            </p>
            {searching && <button type="button" onClick={() => { setSearch(''); setChosenTags([]); }}>Clear search</button>}
            <div className="cards">
                {visible.map(character => (
                    <div key={character.id} className="card-slot">
                        <button type="button" className="card" disabled={disabled} onClick={() => onPick(character)}>
                            <Portrait character={character} className="large" />
                            <span className="card-text">
                                <strong>
                                    {character.name}
                                    {character.nsfw && <span className="badge">18+</span>}
                                    {character.own && <span className="badge own">Yours</span>}
                                </strong>
                                <span>{character.tagline}</span>
                                <span className="tags">{tagsOf(character).join(' · ')}</span>
                            </span>
                        </button>
                        {canEdit && character.own && <a className="button edit-character" href={editCharacterLink(character.id)} aria-label={`Edit ${character.name}`}>Edit</a>}
                    </div>
                ))}
            </div>
        </>
    );
}
