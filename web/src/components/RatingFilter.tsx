import { useState } from 'react';
import type { Character } from '../api.ts';

const OPTIONS = [
    { value: 'all', label: 'All' },
    { value: 'sfw', label: 'SFW' },
    { value: 'nsfw', label: 'NSFW (18+)' },
] as const;

export type Rating = typeof OPTIONS[number]['value'];

const STORAGE_KEY = 'aichat-rating';

/** The chosen filter, remembered in this browser. Adult characters stay hidden until the user asks for them. */
export function useRating(): [Rating, (rating: Rating) => void] {
    const [rating, setRating] = useState<Rating>(() => {
        const saved = localStorage.getItem(STORAGE_KEY);
        return OPTIONS.find(option => option.value === saved)?.value ?? 'sfw';
    });
    return [rating, next => {
        localStorage.setItem(STORAGE_KEY, next);
        setRating(next);
    }];
}

export function matchesRating(character: Character, rating: Rating): boolean {
    return rating === 'all' || character.nsfw === (rating === 'nsfw');
}

export function RatingFilter({ rating, onChange }: { rating: Rating; onChange: (rating: Rating) => void }) {
    return (
        <div className="filter" role="group" aria-label="Filter characters">
            {OPTIONS.map(({ value, label }) => (
                <button key={value} aria-pressed={value === rating} onClick={() => onChange(value)}>{label}</button>
            ))}
        </div>
    );
}
