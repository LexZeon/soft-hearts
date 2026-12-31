/**
 * I-184 (docs/claude/2026-11-22-i184-unbound-kiss.md): the host side of her close moments in full-screen Unbound (凑近看、亲亲、抱抱; one
 * family). All local: no Claude call, no new sense, no new permission.
 *
 *  - Her own: the peek host (peek.ts) asks `own` when it is about to come up to the lens anyway (its idle wait, its pace, the arbiter's
 *    turn): a kiss or a hug this time, or null (the look, as before). Rare: the chooser's share, a day's cap, a cooldown.
 *  - Pulled close: the peek host asks `pulled` when you let her go at the nearest after holding her there (CLOSE_MOMENT_KNOBS.pullHoldMs):
 *    look (the peek as before), kiss, hug, shy back a step, or nothing. One decision per let-go; a kiss or a hug starts a cooldown.
 *  - It happened (the page reached its hold): the mood moment 'kiss' / 'hug' (its own family's cooldown and day count; the journal's
 *    'moment-kiss' / 'moment-hug' row comes with it), the record that caps the next ones, and one fact sentence for her next chat turn.
 * Memory only: a restart starts the counts again (as the mood moments' own gate).
 */
import {
  CLOSE_MOMENT_KNOBS, CloseMomentHistory, answerWait, closeBlock, closeChances, foreheadOn, ownForehead, chatCloseBlock, chooseAfterBeat, chooseCloseMoment, closeBlockOfBody, planCloseMoment,
  type AfterBeat, type ChatCloseBlock, type CloseAct, type CloseDone, type ForeheadHer, type CloseGates, type CloseHappened, type CloseKind, type CloseMomentKnobs, type CloseMomentPlan,
  type CloseTemperament, type CloseVia,
} from '../../shared/unbound/close-moments';
import type { MoodReading } from '../../shared/unbound/director';
import type { ScreenSpot } from '../../shared/unbound/arrival';
import type { BodyAnswer } from '../../shared/actions';
import { missingYou, type MissingYouSource } from '../../shared/foundation/missing-you';
import { MOOD_LABEL_IDS, type MoodLabel } from '../../shared/foundation/mood';
import { momentDay } from '../../shared/foundation/mood-moments';

export interface CloseMomentPorts {
  clock(): number;
  random(): number;
  /** The local day key (default: the mood moments' own). */
  day?(now: number): string;
  /** Her mood for movement (the peek's reading). */
  mood(): MoodReading | null;
  /** The mood view's label now and the card's mood template (weights, intensity): read only. */
  view(): { snapshot?: MissingYouSource & { hurt?: object }; parameters?: { weights?: Record<string, unknown>; intensity?: Record<string, unknown> } } | null;
  /** You are typing to her now (recent keystrokes in her small box: electron/unbound/typing.ts typingNow), not merely the box being open. */
  typing(): boolean;
  /** The mood moment 'kiss' / 'hug' / 'forehead'; true when applied (its own cooldown family gates it). */
  moment(kind: CloseDone): boolean;
  /** I-278 (absent: the shipped switch): her forehead against yours. */
  forehead?(): boolean;
  /** One kiss or hug happened (the interaction history's turn line takes it). */
  happened?(item: CloseHappened): void;
  /** I-309 B18: you waited at her forehead and she did not come (her next turn hears it). */
  notCome?(): void;
  knobs?(): Partial<CloseMomentKnobs>;
}
/**
 * What the peek host knows and hands in (typing is read here). I-279: `asleep`, `pulled` and `armsHeld` are her body's one ledger's (the peek
 * host reads it: shared/behaviors/body-hold), for the chooser of her own and pulled ones (its caps); her reply's asks the table itself.
 */
export interface CloseBase { shown: boolean; asleep: boolean; inCall: boolean; speaking: boolean; pulled?: boolean; armsHeld?: boolean }
/** The peek host's view of this (peek.ts PeekPorts.close). */
export interface CloseMomentsLink {
  own(base: CloseBase): CloseDone | null;
  /** I-278: you hold your pointer on her forehead and wait: she comes ('forehead'), looks away ('shy'), or nothing can happen now (null). */
  waited(base: CloseBase): 'forehead' | 'shy' | null;
  pulled(base: CloseBase, heldMs: number): CloseKind;
  /**
   * I-185: her reply's ⟦kiss⟧ / ⟦hug⟧: why it cannot walk up now (chatCloseBlock, then her body: the table's close.reply answer the peek host
   * asked, closeBlockOfBody), or null. `busy`: a peek or a moment is on. Optional: an older link answers 'lighter'.
   */
  chat?(base: CloseBase, kind: 'kiss' | 'hug', busy: boolean, body?: BodyAnswer | null): ChatCloseBlock | null;
  plan(kind: CloseAct, via: CloseVia, spot?: ScreenSpot | null): CloseMomentPlan | null;
  /** `arms` (I-192 follow-up, Codex T-261): 'still' when her arms could not move on this model (the hug was her face coming close). */
  happened(kind: CloseDone, via: CloseVia, after: AfterBeat | null, arms?: 'still'): void;
}
export interface CloseMomentView { last: { via: CloseVia; kind: CloseKind | 'forehead'; at: number } | null; done: number }

const safe = <T>(read: () => T, fallback: T): T => { try { const value = read(); return value ?? fallback; } catch { return fallback; } };
const num = (v: unknown, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** The card's template as the chooser reads it (anything odd: neutral). */
export function temperamentOf(parameters: { weights?: Record<string, unknown>; intensity?: Record<string, unknown> } | null | undefined): CloseTemperament {
  const w = parameters?.weights ?? {}, i = parameters?.intensity ?? {};
  return { weights: { playful: num(w.playful, 1), close: num(w.close, 1), comfortable: num(w.comfortable, 1), cautious: num(w.cautious, 1) },
    intensity: { expression: num(i.expression, 50), playful: num(i.playful, 50) } };
}
export const labelOf = (value: unknown): MoodLabel | null => (MOOD_LABEL_IDS as readonly unknown[]).includes(value) ? value as MoodLabel : null;

export class CloseMomentsHost implements CloseMomentsLink {
  readonly history = new CloseMomentHistory();
  private last: CloseMomentView['last'] = null;
  private done = 0;

  constructor(private readonly ports: CloseMomentPorts) {}

  private now(): number { const value = safe(() => this.ports.clock(), Date.now()); return Number.isFinite(value) ? value : Date.now(); }
  private knobs(): CloseMomentKnobs { return { ...CLOSE_MOMENT_KNOBS, ...safe(() => this.ports.knobs?.() ?? {}, {}) }; }
  private day(now: number): string { return safe(() => this.ports.day?.(now) ?? momentDay(now), momentDay(now)); }
  private read() {
    const view = safe(() => this.ports.view(), null);
    return { mood: safe(() => this.ports.mood(), null), label: labelOf(missingYou(view?.snapshot).label), temperament: temperamentOf(view?.parameters), hurt: !!view?.snapshot?.hurt /* hurt itself, whether or not her face shows it (automatic expressions may be off) */ };
  }
  private gates(base: CloseBase): CloseGates {
    return { shown: base.shown, asleep: base.asleep, inCall: base.inCall, speaking: base.speaking, typing: safe(() => this.ports.typing(), false),
      armsHeld: base.armsHeld === true, pulled: base.pulled === true };
  }
  private choose(via: CloseVia, base: CloseBase): CloseKind {
    const now = this.now(), r = this.read();
    if (!r.mood) return 'look'; // no mood reading: as before
    const choice = chooseCloseMoment({ via, now, day: this.day(now), mood: r.mood, label: r.label, temperament: r.temperament, gates: this.gates(base),
      history: this.history, knobs: this.knobs() }, safe(() => this.ports.random(), 0.5));
    this.last = { via, kind: choice.kind, at: now };
    return choice.kind;
  }

  private get forehead(): boolean { return safe(() => this.ports.forehead?.() ?? foreheadOn(), false); }
  /** I-278: her as the forehead reads her; null without her mood. */
  private foreheadHer(): ForeheadHer | null { const r = this.read(); return r.mood ? { ...r, mood: r.mood } : null; }
  /** I-278: you wait for her. No cooldown (you asked); what stops it is what cannot happen now, and herself. */
  waited(base: CloseBase): 'forehead' | 'shy' | null {
    const her = this.forehead ? this.foreheadHer() : null;
    if (!her || closeBlock(this.gates(base))) return null;
    const kind = answerWait(her) === 'come' ? 'forehead' as const : 'shy' as const;
    this.last = { via: 'waited', kind, at: this.now() };
    if (kind === 'shy') safe(() => { this.ports.notCome?.(); return true; }, false);
    return kind;
  }
  /** I-278: by herself, in the family's own caps (a day's count, the time since the last one: closeChances). */
  private ownForehead(base: CloseBase): boolean {
    const her = this.forehead ? this.foreheadHer() : null;
    if (!her) return false;
    const now = this.now(), family = closeChances({ via: 'own', now, day: this.day(now), mood: her.mood, label: her.label, gates: this.gates(base), history: this.history, knobs: this.knobs() });
    if (family.block || family.capped.includes('day') || family.capped.includes('cooldown') || !ownForehead(her, safe(() => this.ports.random(), 1))) return false;
    this.last = { via: 'own', kind: 'forehead', at: now };
    return true;
  }

  /** The peek's slot: a kiss, a hug or (I-278) her forehead this time, or null (the look). */
  own(base: CloseBase): CloseDone | null {
    if (this.ownForehead(base)) return 'forehead';
    const kind = this.choose('own', base);
    return kind === 'kiss' || kind === 'hug' ? kind : null;
  }

  /** A let-go at the nearest. Held there shorter than the knob: the look, as before (no decision). */
  pulled(base: CloseBase, heldMs: number): CloseKind {
    if (!(num(heldMs, 0) >= this.knobs().pullHoldMs)) return 'look';
    return this.choose('pulled', base);
  }

  /**
   * I-185: her reply's kiss or hug (no chooser: she wrote it); the family's gates except "she is speaking"; never a cooldown.
   * I-279: what holds her body is the table's (`body`: not now → its reason as the block word; her hand reach gives way instead, as before).
   */
  chat(base: CloseBase, kind: 'kiss' | 'hug', busy: boolean, body?: BodyAnswer | null): ChatCloseBlock | null {
    const now = this.now();
    const block = chatCloseBlock({ kind, gates: this.gates(base), busy }) ?? (body?.verdict === 'refuse' || body?.verdict === 'wait' ? closeBlockOfBody(body.why) : null);
    this.last = { via: 'chat', kind: block ? 'none' : kind, at: now };
    return block;
  }

  /** The plan for an act (null without her mood). */
  plan(kind: CloseAct, via: CloseVia, spot: ScreenSpot | null = null): CloseMomentPlan | null {
    const r = this.read();
    if (!r.mood) return null;
    const random = () => safe(() => this.ports.random(), 0.5);
    const after: AfterBeat = kind === 'shy' ? 'shy' : chooseAfterBeat({ mood: r.mood, label: r.label, temperament: r.temperament }, random());
    return planCloseMoment({ kind, after, via, mood: r.mood, label: r.label, temperament: r.temperament, knobs: this.knobs(), spot,
      // I-278: she is hurt and you wait for her: she looks away, no blush, no smile.
      ...(kind === 'shy' && via === 'waited' && answerWait({ ...r, mood: r.mood }) === 'hurt' ? { show: 0.05 } : {}) }, random);
  }

  /** The page reached the hold: it happened (once per performance; the peek host calls it once). */
  happened(kind: CloseDone, via: CloseVia, after: AfterBeat | null, arms?: 'still'): void {
    const now = this.now();
    this.history.record({ kind, via, at: now, day: this.day(now) });
    this.done++;
    safe(() => this.ports.moment(kind), false);
    // I-192 follow-up: what played: a hug whose arms could not move says so (nothing claims they moved).
    safe(() => { this.ports.happened?.({ kind, via, after, at: now, ...(arms === 'still' ? { arms } : {}) }); return true; }, false);
  }

  view(): CloseMomentView { return { last: this.last ? { ...this.last } : null, done: this.done }; }
}
