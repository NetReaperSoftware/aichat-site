import { useEffect, useState } from 'react';
import { getCharacterStars, rateCharacter, type CharacterStars } from '../data.ts';

const STARS = [1, 2, 3, 4, 5];
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';

/** The average of everyone's stars, and buttons for the user's own. */
export function StarRating({ characterId }: { characterId: string }) {
    const [rating, setRating] = useState<CharacterStars | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let current = true;
        getCharacterStars(characterId).then(
            result => { if (current) setRating(result); },
            (reason: unknown) => { if (current) setError(messageOf(reason)); },
        );
        return () => { current = false; };
    }, [characterId]);

    async function rate(stars: number | null) {
        setSaving(true);
        setError(null);
        try {
            setRating(await rateCharacter(characterId, stars));
        } catch (reason) {
            setError(messageOf(reason));
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="rating">
            {rating && (
                <>
                    <p role="status">
                        {rating.average === null
                            ? <span className="muted">No ratings yet</span>
                            : <><span className="star" aria-hidden="true">★</span> <strong>{rating.average.toFixed(1)}</strong> <span className="muted">out of 5 ({rating.count} {rating.count === 1 ? 'rating' : 'ratings'})</span></>}
                    </p>
                    <div className="rate" role="group" aria-label="Your rating">
                        <span className="muted">Your rating:</span>
                        <span className="stars">
                            {STARS.map(stars => (
                                <button type="button" key={stars} className={stars <= (rating.mine ?? 0) ? 'on' : undefined} disabled={saving}
                                    aria-label={`${stars} ${stars === 1 ? 'star' : 'stars'}`} aria-pressed={stars === rating.mine}
                                    onClick={() => void rate(stars)}>{stars <= (rating.mine ?? 0) ? '★' : '☆'}</button>
                            ))}
                        </span>
                        {rating.mine !== null && <button type="button" className="small" disabled={saving} onClick={() => void rate(null)}>Remove</button>}
                    </div>
                </>
            )}
            {error && <p className="error" role="alert">{error}</p>}
        </div>
    );
}
