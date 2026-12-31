/**
 * Whose full-screen box it is, and who there is, by character id (docs/claude/2026-12-27-box-and-import.md). The box's page keeps each one's half
 * line apart by these; only ids cross, never the words.
 */
import type { BoxCast } from './input-preload-api';

export interface CastStore { getActive(): { id: string }; publicState(): { cards: readonly { id: string }[] } }

/** The character the box is for: the one clicked on stage (`addressee`), else the first one; null when the host cannot say. */
export const boxWho = (addressee: string | null, store: CastStore | null): string | null => addressee ?? store?.getActive().id ?? null;

export const boxCast = (store: CastStore | null): BoxCast | null => store ? { main: store.getActive().id, ids: store.publicState().cards.map(card => card.id) } : null;
