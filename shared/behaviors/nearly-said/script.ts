/**
 * The scene: you emptied your box → her eyes stay on you, she waits → she comes a little nearer, or smiles and nods slowly, or lowers her eyes and
 * looks up again → back to her own things; a while later one more look. Beats only set goals and every channel walks there critically damped, so
 * your next key, a hand on her or a mood that changes makes no jump. Clocks run on frames only. Pure.
 */
import { between, chooseNearly, nearlyDrive, type NearlyDrive, type NearlyManner, type NearlySource } from './choose';
import { NEARLY_CHANNELS, NEARLY_NOD, NEARLY_OMEGA, NEARLY_POSES as P, NEARLY_SAID as K, type NearlyChannel, type NearlyPart, type NearlyPose } from './knobs';

export type NearlyBeat = 'idle' | 'wait' | NearlyManner | 'later' | 'ease';
export interface NearlyInput extends NearlySource { readonly dt: number; /** Nothing and nobody else has her: she may begin, or go on. */ readonly may: boolean; /** How much her look is on you already (you were writing to her): it stays, it does not dip first. */ readonly looking?: number }

const rest = (): NearlyPose => Object.fromEntries(NEARLY_CHANNELS.map(c => [c, 0])) as NearlyPose;
const FACE: ReadonlySet<NearlyChannel> = new Set(['smile', 'brow', 'press']);
const LOOK: ReadonlySet<NearlyChannel> = new Set(['look', 'lower']);
const SIZED: ReadonlySet<NearlyChannel> = new Set(['lean', 'roll', 'pitch']);

export class NearlyScript {
  beat: NearlyBeat = 'idle';
  manner: NearlyManner = 'soft';
  readonly pose: NearlyPose = rest();
  private readonly speed: NearlyPose = rest();
  private side: 1 | -1 = 1;
  private t = 0;
  private lasts = 0;
  private drive: NearlyDrive | null = null;
  private asked = false;
  /** Seconds until she looks once more; null: she does not. */
  private later: number | null = null;
  private recent: NearlyManner[] = [];
  constructor(private readonly random: () => number = Math.random) {}

  get active(): boolean { return this.beat !== 'idle'; }
  /** You just emptied the box. Again in the middle of it: she goes on waiting. */
  emptied(): void { this.asked = true; this.later = null; }
  /** You write on, or it went out: nothing is left hanging. */
  over(): void { this.asked = false; this.later = null; if (this.beat !== 'idle' && this.beat !== 'ease') this.go('ease'); }
  /** Out of sight, another body or another character: nothing of it is left. */
  reset(): void { this.beat = 'idle'; Object.assign(this.pose, rest()); Object.assign(this.speed, rest()); this.asked = false; this.later = null; this.drive = null; this.t = 0; }

  frame(input: NearlyInput): void {
    const dt = Number.isFinite(input.dt) ? Math.min(0.1, Math.max(0, input.dt)) : 0;
    this.t += dt;
    if (!input.may) { if (this.asked || this.beat !== 'idle' && this.beat !== 'ease') this.over(); } // taken: it is over, not kept for later
    else if (this.asked) this.begin(input, input.looking ?? 0);
    if (this.later !== null && this.beat === 'idle') { this.later -= dt; if (this.later <= 0 && input.may) { this.later = null; this.lasts = between(this.random, K.later.look); this.go('later'); } }
    if (this.beat !== 'idle' && this.beat !== 'ease' && this.t >= this.lasts) this.next();
    this.move(dt);
    if (this.beat === 'ease' && this.t >= K.beats.ease && NEARLY_CHANNELS.every(c => Math.abs(this.pose[c]) < 2e-3)) { this.beat = 'idle'; Object.assign(this.pose, rest()); Object.assign(this.speed, rest()); }
  }

  private begin(s: NearlySource, looking: number): void {
    this.asked = false;
    if (this.beat === 'idle') this.side = this.random() < 0.5 ? 1 : -1;
    this.pose.look = Math.max(this.pose.look, Math.min(1, looking));
    this.drive = nearlyDrive(s, this.random);
    this.manner = chooseNearly(s, this.random, this.recent); this.recent = [this.manner, ...this.recent].slice(0, 2);
    this.lasts = between(this.random, K.beats.wait) * this.drive.wait;
    this.go('wait');
  }
  private next(): void {
    if (this.beat === 'wait') { this.lasts = between(this.random, K.beats[this.manner]) * (this.manner === 'soft' ? 1 : this.drive!.wait); this.go(this.manner); return; }
    if (this.beat !== 'later') this.later = this.drive?.laterS ?? null;
    this.go('ease');
  }
  private go(beat: NearlyBeat): void { this.beat = beat; this.t = 0; }

  private goal(): NearlyPart {
    switch (this.beat) {
      case 'wait': return P.wait;
      case 'lean': return P.lean;
      case 'soft': { const k = Math.min(1, this.t / NEARLY_NOD.s); return { ...P.soft, pitch: P.soft.pitch + NEARLY_NOD.pitch * Math.sin(Math.PI * k) ** 2 }; }
      case 'lower': return this.t < this.lasts * 0.5 ? P.lower : P.lowerUp;
      case 'later': return P.later;
      default: return {};
    }
  }
  private move(dt: number): void {
    if (this.beat === 'idle' || dt <= 0) return;
    const goal = this.goal(), size = this.drive?.size ?? 1, smile = this.drive?.smile ?? 1, pace = this.drive?.pace ?? 1;
    for (const c of NEARLY_CHANNELS) {
      const to = (goal[c] ?? 0) * (c === 'roll' ? this.side : 1) * (SIZED.has(c) ? size : c === 'smile' ? smile : 1);
      [this.pose[c], this.speed[c]] = ease(this.pose[c], this.speed[c], to, (LOOK.has(c) ? NEARLY_OMEGA.look : FACE.has(c) ? NEARLY_OMEGA.face : NEARLY_OMEGA.body) * pace, dt);
    }
  }
}

/** Critically damped toward `goal`, exact for any step: 30 and 60 frames a second agree. */
function ease(x: number, v: number, goal: number, omega: number, dt: number): [number, number] {
  const d = x - goal, j = v + omega * d, e = Math.exp(-omega * dt);
  return [goal + (d + j * dt) * e, (v - omega * j * dt) * e];
}
