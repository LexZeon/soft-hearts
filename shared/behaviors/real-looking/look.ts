/**
 * What she looks at, when, for how long, and what she does when you notice (docs/claude/2026-12-23-real-looking.md). Something shows up, she
 * notices it a moment later (or not: her curiosity decides), looks, then usually looks back at you; now and then she looks at what you are
 * busy with, at whoever stands beside her, or steals a look at you, and a shy one looks aside when you catch her. It chooses only WHERE and
 * WHETHER; how the eyes, head and body get there is the figure's (src/unbound/window-mode/window-real-looking.ts). Pure, no clock but dt.
 */
import type { Offset } from './aim';
import { REAL_LOOKING, type RealLookingKnobs } from './knobs';
import { THEIRS, type SightKind } from './sights';
import type { LookTemper } from './temper';

/** A sight as she sees it: its offset from her eyes in her heights. */
export interface Seen { readonly id: string; readonly kind: SightKind; readonly at: Offset }
export type LookKind = SightKind | 'pointer' | 'back' | 'peek' | 'aside';
export interface LookInput {
  readonly dt: number;
  /** all: free; said: you two talk, only a place you name is looked at; none: something else has her head (a touch, a game, sleep…). */
  readonly may: 'all' | 'said' | 'none';
  readonly seen: readonly Seen[];
  /** The cursor where nothing follows it anyway (full screen); null: none. */
  readonly pointer: Offset | null;
  /** Pose sensing already has her look at you (I-081: its own looks, its own shy look-away): no looks at you are made here. */
  readonly youKnown: boolean;
  /** 偷看归别人管（shared/stage who-first）：这里自己不偷看。 */
  readonly noPeek?: boolean;
  /** Your cursor is on her face. */
  readonly onHer: boolean;
  readonly temper: Readonly<LookTemper>;
}
export interface LookOut {
  /** null: nothing of hers now (she looks as she did before this existed). */
  readonly kind: LookKind | null;
  /** Where: an offset from her eyes; 'you': at you; aside: this much off you (rad, yaw + = her left, pitch + = down). */
  readonly at: Offset | 'you' | { readonly yaw: number; readonly pitch: number } | null;
  /** How much of a held look her head takes over (absent: as always). A shy look at you stays in the eyes. */
  readonly recenter?: number;
}
/** Closed words for her mood: she looked at something new; your eyes met; she looked away, caught. */
/** 'flush': caught at another program's window: she reddens, and her mood is told nothing. */
export type LookEvent = 'noticed' | 'met' | 'shy' | 'flush';

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const NOTHING: LookOut = Object.freeze({ kind: null, at: null });
interface Turn { kind: LookKind; id: string; hold: number; back: number; wait: number; t: number }

export class RealLook {
  private readonly known = new Map<string, { t: number; x: number; y: number }>();
  private turn: Turn | null = null;
  /** Something she is about to look at (the noticing takes a moment). */
  private next: (Turn & { from: number }) | null = null;
  private t = 0;
  private started = false;
  private openedAt = -Infinity;
  private windowIn: number; private otherIn: number; private peekIn: number; private flightIn = 0; private switchIn = 0;
  private lastOther = '';
  private trail: { t: number; x: number; y: number }[] = [];
  private pointerStill = 0;
  private side = 1;
  private hovered = 0; private wasOff = false;
  /** When she last looked at you, or at what you do, on the sly. */
  private stolen = -Infinity;
  /** The look you may catch her at is at another program's window. */
  private theirs = false;
  private readonly events: LookEvent[] = [];

  constructor(private readonly random: () => number = Math.random, private readonly k: RealLookingKnobs = REAL_LOOKING) {
    this.windowIn = this.pick(k.window.everyS) * 0.5; this.otherIn = this.pick(k.other.everyS) * 0.5; this.peekIn = this.pick(k.peek.everyS) * 0.5;
  }

  takeEvents(): LookEvent[] { return this.events.length ? this.events.splice(0) : []; }
  /** What she looks at now (tests, the developer view). */
  get now(): LookKind | null { return this.turn?.kind ?? null; }
  /** Developer mode and the pages: she steals a look at you as soon as she may. */
  peekSoon(): void { this.peekIn = 0; }

  frame(i: LookInput): LookOut {
    const k = this.k, dt = Math.min(0.25, Math.max(0, Number.isFinite(i.dt) ? i.dt : 0)), T = i.temper;
    this.t += dt;
    if (this.turn) this.turn.t += dt;
    this.windowIn -= dt * T.curious; this.otherIn -= dt * T.curious; this.peekIn -= dt * T.fond; this.flightIn -= dt; this.switchIn -= dt * T.curious;
    this.meet(i);
    this.flight(i);
    const said = (kind: LookKind | undefined) => kind === 'said';
    // Whoever has her head has it: what she was about to do is dropped, never played late.
    if (i.may === 'none') { this.turn = this.next = null; this.hovered = 0; this.stolen = -Infinity; return NOTHING; }
    if (i.may === 'said') { if (this.next && !said(this.next.kind)) this.next = null; if (this.turn && !said(this.turn.kind) && this.turn.id !== 'you-asked') this.turn = null; }
    if (this.next && this.t >= this.next.from) { if (this.reachable(this.next, i)) this.begin(this.next); this.next = null; }
    if (i.may === 'all' && !this.turn && !this.next) this.byHerself(i);
    if (i.may === 'all') this.notice(i, dt); else this.hovered = 0; // while you two talk she looks at you openly: nothing to be caught at
    return this.turn ? this.go(i) : NOTHING;
  }

  /** She is hidden: no place is kept, only which ones she had seen (they are no news when she is back). */
  forget(): void { this.turn = this.next = null; this.trail = []; for (const seen of this.known.values()) seen.x = seen.y = NaN; }

  // ---- what there is ---------------------------------------------------------------------------------------------------------
  /** New things among the sights: the first reading only tells her what was there all along. */
  private meet(i: LookInput): void {
    const k = this.k, first = !this.started, here = new Set<string>();
    if (first && i.seen.length === 0 && this.t < 1) return; // the first answer is still on its way
    this.started = true;
    for (const s of i.seen) {
      here.add(s.id);
      const was = this.known.get(s.id), moved = !!was && Math.hypot(s.at.x - was.x, s.at.y - was.y) > 0.6;
      if (!was || moved || Number.isNaN(was.x)) this.known.set(s.id, { t: was?.t ?? this.t, x: s.at.x, y: s.at.y });
      if (s.kind === 'said') { if (!was) this.ask({ kind: 'said', id: s.id, ...this.plan(k.said, i) }); continue; }
      if (first || i.may !== 'all') continue;
      if (s.kind === 'opened' && !was && this.t - this.openedAt >= k.opened.gapS) {
        this.openedAt = this.t; // whether she looks or not, the next one right after it is no news either
        if (this.random() < k.opened.chance * i.temper.curious) this.ask({ kind: 'opened', id: s.id, ...this.plan(k.opened, i) });
      } else if (s.kind === 'switched') {
        if (was || this.switchIn > 0 || this.turn || this.next) continue; // you go back and forth: she does not follow every one
        this.switchIn = this.pick(k.switched.gapS);
        if (this.random() < k.switched.chance * i.temper.curious) this.ask({ kind: 'switched', id: s.id, ...this.plan(k.switched, i) });
      } else if (s.kind === 'window' && (!was || moved) && this.random() < k.window.moved * i.temper.curious) this.ask({ kind: 'window', id: s.id, ...this.plan(k.window, i) });
    }
    for (const id of this.known.keys()) if (!here.has(id)) this.known.delete(id);
  }

  /** The cursor flew past her (full screen): she follows it, and lets go a moment after it stopped. */
  private flight(i: LookInput): void {
    const k = this.k.pointer, p = i.pointer;
    if (!p) { this.trail = []; return; }
    this.trail.push({ t: this.t, x: p.x, y: p.y });
    while (this.trail[0]!.t < this.t - 0.3) this.trail.shift();
    const from = this.trail[0]!, went = Math.hypot(p.x - from.x, p.y - from.y);
    this.pointerStill = went > 0.03 ? 0 : this.pointerStill + (this.trail.length > 1 ? this.t - this.trail[this.trail.length - 2]!.t : 0);
    if (went < k.far || i.may !== 'all' || this.flightIn > 0 || this.turn?.kind === 'said' || this.turn?.kind === 'pointer') return;
    this.flightIn = this.pick(k.gapS) / i.temper.curious;
    if (this.random() < k.chance * i.temper.curious) this.ask({ kind: 'pointer', id: 'pointer', hold: this.pick(k.restS) * i.temper.stay, back: 0, wait: this.pick(k.react) / i.temper.quick });
  }

  /** Nothing new: what you are busy with, somebody beside her, or you. */
  private byHerself(i: LookInput): void {
    const k = this.k, T = i.temper, of = (kind: SightKind) => i.seen.filter(s => s.kind === kind);
    if (this.windowIn <= 0) {
      this.windowIn = this.pick(k.window.everyS);
      const at = of('window')[0];
      if (at) { this.ask({ kind: 'window', id: at.id, ...this.plan(k.window, i) }); return; }
    }
    if (this.otherIn <= 0) {
      this.otherIn = this.pick(k.other.everyS);
      const all = of('other'), rest = all.filter(s => s.id !== this.lastOther), at = (rest.length ? rest : all)[Math.floor(this.random() * (rest.length || all.length))];
      if (at) { this.lastOther = at.id; this.ask({ kind: 'other', id: at.id, ...this.plan(k.other, i) }); return; }
    }
    if (this.peekIn <= 0) {
      this.peekIn = this.pick(k.peek.everyS);
      if (!i.youKnown && !i.noPeek) this.ask({ kind: 'peek', id: 'you', hold: this.pick(k.peek.look) * (1 - k.peek.shyShorter * Math.max(0, T.shy)) * T.stay, back: 0, wait: 0.05 });
    }
  }

  // ---- one look --------------------------------------------------------------------------------------------------------------
  private plan(k: { react: readonly [number, number] | readonly number[]; hold: readonly number[]; back: readonly number[] }, i: LookInput) {
    return { wait: this.pick(k.react) / i.temper.quick, hold: this.pick(k.hold) * i.temper.stay, back: i.youKnown ? 0 : this.pick(k.back) };
  }
  private ask(turn: Omit<Turn, 't'>): void {
    if (turn.kind !== 'said' && (this.turn?.kind === 'said' || this.next?.kind === 'said')) return; // you asked: nothing pulls her off it
    this.next = { ...turn, t: 0, from: this.t + turn.wait };
  }
  private reachable(turn: Turn, i: LookInput): boolean { return turn.kind === 'pointer' ? !!i.pointer : turn.kind === 'peek' ? !i.youKnown : i.seen.some(s => s.id === turn.id); }
  private begin(turn: Turn): void {
    this.turn = { ...turn, t: 0 }; this.hovered = 0; this.wasOff = false; this.pointerStill = 0;
    // Never for another program's window (2026-12-24): its place may only guide her eyes, and a moment of hers is written down with the time.
    if ((turn.kind === 'said' || turn.kind === 'opened') && !turn.id.startsWith(THEIRS)) this.events.push('noticed');
  }

  /** You notice her looking (your cursor comes to her face): away, or she holds it. Only a look at you or at what you do can be caught; a shy
   *  one is over before a hand gets there, so a moment later still counts: she knows you saw. */
  private notice(i: LookInput, dt: number): void {
    const turn = this.turn, k = this.k.caught, looking = turn?.kind === 'peek' || turn?.kind === 'window' || turn?.kind === 'switched';
    if (looking) { this.stolen = this.t; this.theirs = turn.kind === 'switched'; }
    else if (turn || this.t - this.stolen > k.lateS) { this.hovered = 0; return; }
    if (!i.onHer) { this.wasOff = true; this.hovered = 0; return; }
    if (!this.wasOff || (looking && turn!.t < k.graceS)) return; // it was there all along: not a catch
    if ((this.hovered += dt) < k.noticeS) return;
    this.stolen = -Infinity; this.hovered = 0;
    if (this.random() < i.temper.flee) {
      this.side = this.random() < 0.5 ? -1 : 1;
      this.turn = { kind: 'aside', id: 'you', hold: this.pick(k.aside) * (1 + 0.3 * i.temper.shy), back: 0, wait: 0, t: 0 }; this.events.push(this.theirs ? 'flush' : 'shy');
      this.peekIn = Math.max(this.peekIn, this.pick(this.k.peek.everyS) * 0.4);
    } else { this.turn = { kind: 'back', id: 'you', hold: this.pick(k.met) * i.temper.stay, back: 0, wait: 0, t: 0 }; if (!this.theirs) this.events.push('met'); }
  }

  private go(i: LookInput): LookOut {
    const turn = this.turn!, k = this.k, shy = clamp01(i.temper.shy);
    if (turn.kind === 'pointer') {
      if (!i.pointer || turn.t > k.pointer.most || this.pointerStill > turn.hold) { this.turn = null; return NOTHING; }
      return { kind: 'pointer', at: i.pointer };
    }
    if (turn.kind === 'aside') {
      if (turn.t >= turn.hold) { this.turn = null; return NOTHING; }
      return { kind: 'aside', at: { yaw: this.side * k.caught.yawDeg * Math.PI / 180, pitch: k.caught.downDeg * Math.PI / 180 } };
    }
    if (turn.kind === 'peek' || turn.kind === 'back') {
      if (turn.t >= turn.hold || i.youKnown) { this.turn = null; return NOTHING; }
      const eyes = turn.kind === 'peek' && shy > 0 ? 0.9 + (k.peek.recenter - 0.9) * Math.min(1, shy * 2) : null;
      return { kind: turn.kind, at: 'you', ...(eyes === null ? {} : { recenter: eyes }) };
    }
    const s = i.seen.find(x => x.id === turn.id);
    if (s && turn.t < turn.hold) return { kind: turn.kind, at: s.at };
    // Seen: back to you (did you see that too?), then on with what she was at.
    if (turn.back > 0 && !i.youKnown) { this.turn = { kind: 'back', id: turn.kind === 'said' ? 'you-asked' : 'you', hold: turn.back, back: 0, wait: 0, t: 0 }; return { kind: 'back', at: 'you' }; }
    this.turn = null;
    return NOTHING;
  }
  private pick([low, high]: readonly number[]): number { return low! + (high! - low!) * clamp01(this.random()); }
}
