/**
 * I-278: you put your pointer on her forehead and wait. Pure: the page hands in the clock, the pointer and where her forehead is on the window.
 * Only a pointer that YOU brought there counts, with no button down, and still: your hand passing over her face, patting her or pulling her is
 * something else, and so is a press (T c2749, docs/claude/2026-12-27-walk-c2749-fixes.md: a click opens the box or the panel, and the mouse is
 * simply left where it was pressed). Said once; to say it again your hand goes away and comes back. A mouse left lying is not you waiting, even when the hand on it
 * trembles: she walks under it, or she was just here and is back where she stood (before, she came again every half minute for as long as it lay there).
 */
import { FOREHEAD_KNOBS } from './knobs';

export interface WaitPointer { x: number; y: number; buttons: number; inside: boolean }
/** Her forehead on the window: its middle and how far from it still counts (px). */
export interface ForeheadPlace { x: number; y: number; r: number }

/** Once your pointer is on her forehead it stays "on" out to this many times the radius (still on her head): she sways as she stands, and that is not you leaving. */
const STAYS = 2;
/** Your pointer lies where it stayed this long (s, within waitMove); it is brought once it is this far from there (of the radius). */
const LIES_S = 1, BROUGHT = 0.5;
/** After a press your hand has gone away once it is off her forehead this long (s): a move of a second mouse, or the box coming up, is over sooner. */
const GONE_S = 0.3;

export class ForeheadWait {
  private still: { x: number; y: number; since: number } | null = null;
  private said = false;
  private wasOn = false;
  /** You pressed while it lay there: this stay is for that, not for her. */
  private used = false;
  /** Since when your hand is off her forehead (s). By where it is: a page that has no pointer for a while (another figure on its way in) says nothing about it. */
  private offSince: number | null = null;
  private place: ForeheadPlace | null = null;
  /** Where your pointer lies (it stayed there); where it is staying now and since when. */
  private lies: { x: number; y: number } | null = null;
  private stays: { x: number; y: number; since: number } | null = null;
  private away = false;
  private r = 40;

  /** One frame at `now` (s); true once, when you have waited long enough. `free`: nothing else is on (she is standing, awake, not acting). */
  frame(now: number, pointer: WaitPointer, place: ForeheadPlace | null, free: boolean): boolean {
    const brought = this.brought(now, pointer, place);
    this.place = place;
    const on = pointer.inside && this.over(pointer);
    if (place && !this.over(pointer)) this.offSince ??= now;
    if (this.offSince !== null && now - this.offSince >= GONE_S) this.used = false;
    if (this.over(pointer)) this.offSince = null;
    if (!on || !place) { this.said = false; this.wasOn = false; this.still = null; return false; }
    // Onto her forehead by your own hand (also while she is still busy with your touch, a moment before she is free), or it was there already.
    if (!this.wasOn && !brought) return false;
    this.wasOn = true;
    if (pointer.buttons !== 0) this.used = true;
    if (this.said || this.used || !free) { this.still = null; return false; }
    if (!this.still || Math.hypot(pointer.x - this.still.x, pointer.y - this.still.y) > place.r * FOREHEAD_KNOBS.waitMove) { this.still = { x: pointer.x, y: pointer.y, since: now }; return false; }
    if (now - this.still.since < FOREHEAD_KNOBS.waitS) return false;
    this.said = true; this.still = null;
    return true;
  }
  /** Your hand brought it to where it is: it has been well away from where it last lay (and has not lain anywhere since). */
  private brought(now: number, p: WaitPointer, place: ForeheadPlace | null): boolean {
    if (place) this.r = place.r;
    this.lies ??= { x: p.x, y: p.y };
    if (Math.hypot(p.x - this.lies.x, p.y - this.lies.y) >= BROUGHT * this.r) this.away = true;
    const brought = this.away;
    if (!this.stays || Math.hypot(p.x - this.stays.x, p.y - this.stays.y) > this.r * FOREHEAD_KNOBS.waitMove) this.stays = { x: p.x, y: p.y, since: now };
    else if (now - this.stays.since >= LIES_S) { this.lies = { x: this.stays.x, y: this.stays.y }; this.away = false; }
    return brought;
  }
  /** A press at (x, y), told as it happens (a quick one is over before the next frame). Beside her forehead it is no matter of hers. */
  pressed(x: number, y: number): void { if (this.over({ x, y })) this.used = true; }
  private over(p: { x: number; y: number }): boolean {
    return !!this.place && Math.hypot(p.x - this.place.x, p.y - this.place.y) <= this.place.r * (this.wasOn || this.used ? STAYS : 1);
  }
  /** It could not happen just now (she was finishing something): your hand still waits, so it may be said again after as long. */
  again(): void { this.said = false; this.still = null; }
}
/** The host's answer: she comes or looks away ('taken'); 'later': not just now, say it again. */
export type ForeheadWaitAnswer = 'taken' | 'later';

/** The page's word to the host: where on the window you wait (u across, v up; ±1 the edges). Exactly these keys. */
export interface ForeheadWaitReport { foreheadWait: { u: number; v: number } }
export function parseForeheadWait(value: unknown): ForeheadWaitReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, at = v.foreheadWait as Record<string, unknown> | null | undefined;
  if (Object.keys(v).length !== 1 || !at || typeof at !== 'object' || Object.keys(at).length !== 2) return null;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1;
  return ok(at.u) && ok(at.v) ? { foreheadWait: { u: at.u, v: at.v } } : null;
}
