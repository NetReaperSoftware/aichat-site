import type { Character } from './api.ts';

// The suggested tags for character cards. Other tags work too, they just have no picture.
const KNOWN_TAGS: Record<string, string> = {
    // Who they are
    'Female': '👩', 'Male': '👨', 'Non-binary': '🌈', 'Non-human': '🦄', 'Multiple': '👥', 'Original': '✏️', 'Fictional': '📚', 'Mature': '🍷',
    // What they are
    'Animals': '🐾', 'Cat': '🐱', 'Demon': '😈', 'Elf': '🧝', 'Furry': '🦊', 'Goddess': '👸', 'Monster': '👹', 'Monster Girl': '🐍',
    'Robot': '🤖', 'Cute': '😺', 'School': '🏫', 'Scalie': '🦎', 'Vampire': '🧛', 'Werewolf': '🐺',
    // What they do
    'Business': '💼', 'Detective': '🕵️', 'Hero': '🦸', 'Idol': '🎤', 'Maid': '🧹', 'Military': '🎖️', 'Royalty': '👑', 'Villain': '🦹',
    'VTuber': '💻', 'Warrior': '👊', 'Wrestler': '🤼','Dance': '🩰', 'Slow Burn': '🕯️',
    // What they are like
    'Depressed': '😔', 'Dominant': '⛓️', 'Goth': '🦇', 'Muscular': '💪', 'Nerd': '🤓', 'Nonchalant': '😐', 'Shy': '🙈', 'Submissive': '🙇', 'Tsundere': '🌸',
    // What the story is like
    'Action': '💥', 'Adventure': '⚔️', 'Comedy': '😂', 'Drama': '🎭', 'Fantasy': '🧙', 'Historical': '🏰', 'Horror': '👻', 'Magical': '🔮',
    'Mystery': '🔍', 'Religion': '⛪', 'Romance': '💖', 'Scenario': '🎬', 'Sci-Fi': '🚀', 'Slice of Life': '☕', 'Wholesome': '🌞',
    // Where they come from
    'Anime': '📺', 'Art': '🎨', 'Game': '🎮', 'Manga': '📖', 'Movies & TV': '🎥', 'Nature': '🍃', 'Non-English': '🌎', 'Science': '🔬',
};

const byLowerCase = new Map(Object.keys(KNOWN_TAGS).map(name => [name.toLowerCase(), name]));
// Short for "original character", and common on cards from elsewhere.
byLowerCase.set('oc', 'Original');

/** One spelling for each tag, so "romance" and "Romance" are the same. */
export function tagName(tag: string): string {
    return byLowerCase.get(tag.toLowerCase()) ?? tag.toLowerCase();
}

export const suggestedTags = Object.keys(KNOWN_TAGS);

export function tagLabel(name: string): string {
    const picture = KNOWN_TAGS[name];
    return picture ? `${picture} ${name}` : name;
}

/** A character's tags without repeats. "nsfw" is left out because it has its own filter and badge. */
export function tagsOf(character: Character): string[] {
    return [...new Set(character.tags.map(tagName))].filter(name => name !== 'nsfw');
}

/** Every tag in use, the most common first. */
export function tagsInUse(characters: Character[]): string[] {
    const counts = new Map<string, number>();
    for (const name of characters.flatMap(tagsOf)) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([name]) => name);
}

const simplify = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word must appear in the name, tagline or tags, and every chosen tag must be present. */
export function matchesSearch(character: Character, search: string, chosen: string[]): boolean {
    const tags = tagsOf(character);
    const text = simplify([character.name, character.tagline, ...tags, ...character.tags].join('\n'));
    return simplify(search).split(/\s+/).every(word => text.includes(word)) && chosen.every(name => tags.includes(name));
}
