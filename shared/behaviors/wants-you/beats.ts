/**
 * One thing after another (I-312, second round): what she is doing about it right now. The first round came up in a second and then stood for nine; here each
 * moment lasts two or three seconds and leads to the next, it ends settled, and a little of it comes again while it is still on her. Frames only, no clock.
 */
import type { WantsPart } from './knobs';

/** jealous: over there → the pout → do you see it? → off again → to you → settled. curious: what? → nearer → a thought → over to the other side → settled. */
export type WantsBeat = 'notice' | 'sulk' | 'peek' | 'hmph' | 'ask' | 'low' | 'lean' | 'wonder' | 'other';
interface Beat {
  readonly s: number;
  /** How much of the look (WANTS_WAY) is in it: her face, her turn from you, which way her head and hips tip (−: the other side), her upper body and hands. */
  readonly face: number; readonly turn: number; readonly tip: number; readonly body: number; readonly hands: number;
  readonly add?: WantsPart;
}
// 用户可能怎么说：吃醋的样子太长／太赶，像在赶场
// 怎么调：s 是这一拍几秒（再按她自己的快慢算）；后面几个数是这一拍里脸、转开、歪向哪边、身子、手各做几成
export const WANTS_BEATS: Readonly<Record<WantsBeat, Beat>> = Object.freeze({
  notice: { s: 0.55, face: 0, turn: 0, tip: 0, body: 0, hands: 0, add: { browUp: 0.55, wide: 0.5, pitch: -0.06, torsoPitch: -0.03 } },
  sulk: { s: 2.3, face: 1, turn: 1, tip: 1, body: 1, hands: 1 },
  peek: { s: 1.4, face: 0.9, turn: 0.3, tip: 0.5, body: 0.8, hands: 1, add: { browUp: 0.2, pitch: 0.05, eyePitch: -0.07 } },
  hmph: { s: 2.1, face: 1.05, turn: 1.1, tip: 1, body: 1, hands: 1 },
  ask: { s: 2.7, face: 0.85, turn: 0.12, tip: 1.05, body: 1, hands: 1 },
  low: { s: Infinity, face: 0.8, turn: 0.75, tip: 0.55, body: 0.6, hands: 0.8 },
  lean: { s: 2.5, face: 1, turn: 1, tip: 1, body: 1, hands: 1 },
  wonder: { s: 1.5, face: 0.75, turn: 1, tip: 0.35, body: 0.6, hands: 0.9, add: { pitch: -0.07, eyePitch: -0.14, eyeYaw: 0.2 } },
  other: { s: 2.6, face: 1, turn: 1, tip: -0.85, body: 1.2, hands: 1 },
});
const RUN = { jealous: ['notice', 'sulk', 'peek', 'hmph', 'ask'], curious: ['notice', 'lean', 'wonder', 'other'] } as const satisfies Record<string, readonly WantsBeat[]>;
/** What comes again once she has settled, one at a time, shorter than the first time. */
const AGAIN = { jealous: ['peek', 'hmph', 'ask'], curious: ['other', 'wonder', 'lean'] } as const satisfies Record<string, readonly WantsBeat[]>;
/** A small one: the pout and a look at you, no "hmph", no coming in; and longer between. */
const BIG: ReadonlySet<WantsBeat> = new Set(['hmph', 'ask']), RARER = 1.8;
/** Curious goes in under a minute, so its next thought comes sooner: with a jealous one's pauses two of three stood as if they had none (2026-12-27). */
const SOONER = 0.5;
const SHORTER = 0.75, JITTER = 0.22;

export class WantsBeats {
  private kind: 'jealous' | 'curious' = 'jealous';
  private step = 0; private again = 0; private left = 0;
  now: WantsBeat = 'notice';
  /** Seconds into this beat, and how long it is. */
  t = 0; s = 0;
  /** `told`: it is new on her (else she said it once more: the pout again, not the surprise). */
  start(kind: 'jealous' | 'curious', told: boolean): void { this.kind = kind; this.step = told ? 0 : 1; if (told) this.again = 0; this.go(RUN[kind][this.step], 1); }
  /** `pace`: how quick she is; `every`: seconds settled until something comes again; `may` false (a hand on her, somebody has her body): nothing new begins; `few`: it is a small one. */
  frame(dt: number, pace: number, every: number, may = true, few = false): WantsBeat {
    if (few) every *= RARER; else if (this.kind === 'curious') every *= SOONER;
    this.t += dt * pace; this.left -= dt * (this.now === 'low' ? 1 : pace);
    if (this.now === 'low') this.left = Math.min(this.left, every * (1 + JITTER));
    if (this.left > 0 || (this.now === 'low' && !may)) return this.now;
    if (this.step < RUN[this.kind].length) this.step++;
    while (few && BIG.has(RUN[this.kind][this.step])) this.step++;
    if (this.step < RUN[this.kind].length) this.go(RUN[this.kind][this.step], 1);
    else if (this.now !== 'low') { this.go('low', 1); this.left = every * (1 + JITTER * (2 * ((this.again * 0.618034) % 1) - 1)); }
    else { const list = AGAIN[this.kind].filter(beat => !few || !BIG.has(beat)); this.go(list[this.again++ % list.length], SHORTER); }
    return this.now;
  }
  private go(beat: WantsBeat, share: number): void { this.now = beat; this.t = 0; this.left = this.s = WANTS_BEATS[beat].s * share; }
}
/** Her eyes are over there: as it comes up on her, and as she goes off again. */
export const looksOver = (beat: WantsBeat, t: number): boolean => beat === 'notice' || (beat === 'hmph' && t < 0.7);
