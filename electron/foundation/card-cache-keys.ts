// The names a character's caches are kept under when the file does not use her card id: two made from her card's compiled text
// (outage-lines.json, mood-word-notes.json) and one folder made from the id (voice-call-fillers/). In the foundation so that the
// stores that write them and the recycle bin that takes them (electron/memory/recycle/character-files.ts) use the same ones.
import { createHash } from 'node:crypto';

/** Bump when the prompt or the checks change (electron/brain/outage-lines.ts): every cached set is then written again, once. */
export const OUTAGE_LINES_VERSION = 1;
/** Bump when the prompt or the checks change (electron/mood/mood-word-notes.ts). */
export const MOOD_NOTES_VERSION = 1;

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
export const outageCardKey = (persona: string): string => sha(`soft-hearts-outage-lines/v${OUTAGE_LINES_VERSION}\n${persona}`).slice(0, 32);
export const moodNotesKey = (persona: string): string => sha(`soft-hearts-mood-word-notes/v${MOOD_NOTES_VERSION}\n${persona}`).slice(0, 32);
export const callFillerCharacterFolder = (characterId: string): string => sha(characterId).slice(0, 16);
