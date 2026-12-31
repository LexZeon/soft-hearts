/**
 * I-297 step 2:
 * several on stage, each on her own display. Pure: which display another one comes out on, and who shares a floor with whom.
 *
 * Each display is its own room: its own floor, edges and window order. Keeping apart, stepping aside, coming out clear of someone and the
 * windows' order count only the ones on the same display (stage-world.ts, stage.ts clearOf). What is not about a floor stays one for the
 * whole stage: who you are with, one voice at a time, one close moment with you at a time, hearing each other and taking turns.
 */
import type { SavedDisplay } from '../../../shared/unbound/life/place-record';
import type { Rect } from '../../../shared/unbound/world';

export interface RoomDisplay { id?: number; bounds: Rect }

/**
 * Two on stage share a floor: on the same display. A display not known (one display without ids, as before I-297) counts as the same, so
 * one display behaves exactly as it did.
 */
export function sameDisplay(a: number | undefined, b: number | undefined): boolean { return a === undefined || b === undefined || a === b; }

/** A kept display as it is now: the same id with the same size, else one with the same rectangle (ids can change after a restart); null: gone. */
export function findDisplay(displays: readonly RoomDisplay[], saved: SavedDisplay): number | null {
  const same = (r: Rect) => r.x === saved.bounds.x && r.y === saved.bounds.y && r.width === saved.bounds.width && r.height === saved.bounds.height;
  const byId = displays.find(d => d.id === saved.id && d.bounds.width === saved.bounds.width && d.bounds.height === saved.bounds.height);
  const found = byId ?? displays.find(d => typeof d.id === 'number' && same(d.bounds));
  return typeof found?.id === 'number' ? found.id : null;
}

export interface EntryDisplayFacts {
  /** Every display now (with ids); empty or absent: one display, nothing to choose. */
  displays: readonly RoomDisplay[];
  /** You just asked her out in the panel: the display the cursor was on at that click (undefined: she was not just asked, or not known). */
  invitedOn?: number;
  /** Her last place's display (her own record). */
  remembered: SavedDisplay | null;
  /** The first one's display now. */
  first?: number;
  /** The primary display. */
  primary?: number;
}

/**
 * Where another one on stage comes out:
 *  - you just asked her out: the display under the cursor when you clicked (approved point 2: newcomers appear where the mouse is);
 *  - she comes back with the standing choice (you came out again): the display her last place was on; that display gone: the primary one,
 *    where her place's share of the width keeps her fully inside (approved point 4);
 *  - nothing kept for her: the first one's display (where you are with her).
 * undefined: one display, nothing to choose.
 */
export function entryDisplayFor(facts: EntryDisplayFacts): number | undefined {
  const ids = new Set(facts.displays.flatMap(d => (typeof d.id === 'number' ? [d.id] : [])));
  if (!ids.size) return undefined;
  if (facts.invitedOn !== undefined && ids.has(facts.invitedOn)) return facts.invitedOn;
  if (facts.remembered) return findDisplay(facts.displays, facts.remembered) ?? facts.primary;
  return facts.first !== undefined && ids.has(facts.first) ? facts.first : facts.primary;
}
