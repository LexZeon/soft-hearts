/**
 * I-312 (shared/foundation/mood-wants.ts): the two things her wish needs from the rest of the app, asked when something happens: whether
 * 更真实的情绪 is on for this character (then it is bigger and lasts longer), and whether there is a danger sign (then there is none of it at all:
 * what she had is put away, what she would say of it is not taken).
 */
import type { MoodEvent, MoodState } from '../../shared/foundation/mood';
import { WANTS_KNOBS, wantsGiveWay, wantsYouOn, withoutWants } from '../../shared/foundation/mood-wants';
import { keepLast } from '../../shared/safety';
import { judgedLow, saysLow, type TouchedHow } from '../../shared/behaviors/wants-you';
import { knowsOthersOn } from '../../shared/brain';
import { pinchReason } from './pinch-step';

export interface WantsSources { realer(characterId: string): boolean; danger(): boolean }
let realer: WantsSources['realer'] = () => false;
let touched: ((characterId: string, how: TouchedHow) => void) | null = null;
/** Who is told that a hand was on someone (electron/wiring/wants-you-wiring.ts); every character's touches pass through the mood host. */
export function onTouched(listener: typeof touched): void { touched = listener; }
export function handOn(characterId: string, how: TouchedHow): void { if (wantsYouOn()) try { touched?.(characterId, how); } catch { /* a fact less */ } }

export function wantsYouSources(sources: WantsSources): void { realer = sources.realer; wantsGiveWay(() => sources.danger() || low?.now === true); }
let low: UserLow | null = null;
wantsGiveWay(() => low?.now === true);

/** Whether anyone asks how the user is: what she wants for herself, or being told whom else they talked with (each has a switch of its own). */
const asked = (): boolean => wantsYouOn() || knowsOthersOn();
/** How the user is, as her read of them says it (shared/senses/user-state.ts): these are not the time for what she wants. */
const LOW_STATES: ReadonlySet<string> = new Set(['low', 'annoyed', 'tired']), GLAD_STATES: ReadonlySet<string> = new Set(['happy', 'excited']);
/**
 * The user is low: said in their own words (read as the message comes in, before she answers), or her quick read of that message worries for them (a second
 * or two later, while she may be answering), or as her read of them says after a reply. What anyone here wanted for herself is put away at once, not kept for later, and none is taken for a while; a read of them as glad ends that.
 */
export class UserLow {
  private until = 0;
  /** The messages heard as the user's own, by id (no words): her quick read counts for these only, so a guest's never does. */
  private readonly own = new Set<string>();
  /** Read as a worry before anybody knew who said it (a message with a photo): only that, by id. Counts as soon as the message is the user's; a guest's stays here until it is pushed out. */
  private readonly early = new Set<string>();
  /** Counted once by her quick read: more of the same message (a call, electron/safety/whole-again.ts) is no second time. */
  private readonly counted = new Set<string>();
  /** Told each time it is heard: what she is saying right now loses what it had of her wish (electron/wiring/wants-you-wiring.ts). */
  began?: () => void;
  constructor(private readonly clock: () => number, private readonly here: () => Iterable<{ state: MoodState }>, private readonly changed: () => void) { low = this; }
  get now(): boolean { const now = this.clock(); return now < this.until && this.until - now <= WANTS_KNOBS.userLowMs; }
  /** The user's own words, nobody else's. */
  said(text: string, id?: string): void {
    if (!asked()) return;
    if (id !== undefined) { this.own.add(id); keepLast(this.own, 16); }
    if ((id !== undefined && this.early.delete(id)) || saysLow(text)) this.begin();
  }
  /** Her quick read of the message `id` is in (`raw`: as it came). */
  judged(id: string, raw: unknown): void {
    if (!asked() || this.counted.has(id) || !judgedLow(raw)) return;
    this.counted.add(id); keepLast(this.counted, 16);
    if (this.own.has(id)) this.begin(); else { this.early.add(id); keepLast(this.early, 16); }
  }
  read(state: string | undefined): void { if (!asked() || !state) return; if (LOW_STATES.has(state)) this.begin(); else if (GLAD_STATES.has(state)) this.until = 0; }
  private begin(): void { 
    this.until = this.clock() + WANTS_KNOBS.userLowMs; let any = false;
    for (const one of this.here()) if (one.state.wants) { one.state = withoutWants(one.state); any = true; }
    if (any) this.changed();
    if (wantsYouOn()) try { this.began?.(); } catch { /* her voice as it was */ }
  }
}
const PINCHED: Readonly<Record<string, TouchedHow>> = { [pinchReason(undefined)]: 'pinch', [pinchReason('hair')]: 'hair' };
/**
 * A hand on her, as her mood takes it (MoodHost.applyEvent, whichever way it came in). A pinch comes as a stroke's event with its own reason, once, as it
 * is let go: told apart by that, and not by the fingers closing (that is no pinch yet, and it was then told a second time as a pat).
 */
export function handSeen(event: MoodEvent, characterId: string): void {
  if (event.type === 'rua' && event.effectiveMs > 0) handOn(characterId, PINCHED[event.reason ?? ''] ?? 'pat');
}
/** Her own word as the engine takes it. Any other event passes as it came. */
export function withWants(event: MoodEvent, characterId: string): MoodEvent {
  if (event.type !== 'appraisal' || !event.wants) return event;
  try { return realer(characterId) === true ? { ...event, wantsMore: true } : event; } catch { return event; }
}
