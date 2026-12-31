/**
 * I-291: a held lock of her hair, for the touch input (`TouchInput`). The stage moves the hair (src/stage/hair-pinch.ts); what the hand means
 * to her goes the held cheek's road (CheekPinch.ts): the same measured sweep, one host session, one report at the release, her picked face, with
 * `part: 'hair'` on it so the words and the soft cheek know the difference. A shield over her cheek is no hold: it opens nothing and shows nothing.
 */
import type { CheekRegion } from './CheekPinch';

/** A single surface-local hair press, provisional until native capture succeeds. */
export interface HairHold {
  move(x: number, y: number): void;
  /** `heldMs`: how long the button was down by the events' own stamps; absent: the holder's own clock. */
  release(x: number, y: number, heldMs?: number): void;
  cancel(): void;
  /** How far the hand has drawn it (0–1, as a pinch's strength); absent: not measured. */
  strength?(): number;
  /** Still in the hand: false once the stage has let it go by itself (the hair switch, another model, off screen). Absent: until the hand lets go. */
  held?(): boolean;
}

/** A covered cheek may own the pointer without moving hair or opening a touch session. */
export const HAIR_SHIELD: HairHold = Object.freeze({ move() {}, release() {}, cancel() {} });

/** The press as the pinch tracker takes it: a small place around the hand, the side of her head it is on, her head's width as the unit. */
export function hairRegion(point: { x: number; y: number }, head: { x: number; radius: number; referenceWidth?: number } | null): CheekRegion[] {
  return head ? [{ side: point.x < head.x ? 'left' : 'right', x: point.x, y: point.y, axisXX: 8, axisXY: 0, axisYX: 0, axisYY: 8,
    referenceWidth: Math.max(8, head.referenceWidth ?? head.radius * 2), part: 'hair' }] : [];
}

/** What her soft cheek hears of a pinch (setPinch): a held cheek, never a held lock of hair. */
export const cheekPinchOf = <T extends { part?: 'hair' }>(pinch: T | null | undefined): T | null => pinch && !pinch.part ? pinch : null;
