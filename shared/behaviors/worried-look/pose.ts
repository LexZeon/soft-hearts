/** What her worry asks at one moment (WorryPlay: a clock through its stretches), bent by who she is (shaped). Goals only. Pure. */
import type { WorryDrive } from './drive';
import { WORRIED_LOOK, WORRY_CHANNELS, WORRY_LOOK_KNOBS as K, type WorryBeat, type WorryChannel, type WorryPose } from './knobs';
import type { WorryStage, WorryView } from './worry';

export const restingWorry = (): WorryPose => Object.fromEntries(WORRY_CHANNELS.map(c => [c, 0])) as WorryPose;
const SIDED: ReadonlySet<WorryChannel> = new Set(['yaw', 'roll', 'torsoYaw', 'torsoRoll', 'eyeYaw']);
/** A first moment older than this is not played by a window that only now sees it. */
/** Begun longer ago than this, its first moment is over: whoever sees her only now finds her in the middle of it. */
export const FRESH_MS = 4_000;

export class WorryPlay {
  private id = ''; private stage: WorryStage | null = null;
  private first = -1; private at = 0; private left = 0; private count = 0; private ran = 0; private phase = 0;
  side: 1 | -1 = 1;
  constructor(private seed = 1) {}
  /** Seconds in this stage. */
  get sinceS(): number { return this.ran; }
  reset(): void { this.id = ''; this.stage = null; this.first = -1; this.ran = 0; }
  reseed(seed: number): void { this.seed = seed; this.side = this.random(3) < 0.5 ? 1 : -1; }
  private random(n: number): number { const x = Math.sin((Math.abs(this.seed) % 1000 + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }
  private lengthOf(beat: WorryBeat): number { return beat.s * (1 + K.vary * (2 * this.random(++this.count) - 1)); }

  /** The goal now, before it is eased, and how quickly to go there. */
  frame(dt: number, view: WorryView, d: WorryDrive): { goal: WorryPose; quick: number; stage: WorryStage; /** 0..1 through a breath's rise and fall. */ breath: number } {
    const look = WORRIED_LOOK[view.stage];
    if (view.id !== this.id) {
      const anew = this.stage !== view.stage;
      this.id = view.id;
      if (anew) { this.stage = view.stage; this.ran = 0; this.first = view.ageMs < FRESH_MS && look.first.length ? 0 : -1; this.at = 0; this.left = this.first === 0 ? look.first[0].s : this.lengthOf(look.beats[0]); }
    }
    this.ran += dt; this.left -= dt * (this.first >= 0 ? 1 : d.speed);
    if (this.left <= 0) {
      if (this.first >= 0 && this.first + 1 < look.first.length) { this.first++; this.left = look.first[this.first].s; }
      else if (this.first >= 0) { this.first = -1; this.at = 0; this.left = this.lengthOf(look.beats[0]); }
      else { this.at = (this.at + 1) % look.beats.length; this.left = this.lengthOf(look.beats[this.at]); }
    }
    const beat = this.first >= 0 ? look.first[this.first] : look.beats[this.at], goal = restingWorry();
    for (const part of [look.hold, beat.add]) for (const [c, v] of Object.entries(part) as [WorryChannel, number][]) goal[c] += v * (SIDED.has(c) ? this.side : 1);
    if (this.ran < d.reachAfterS) goal.reach = 0;
    const s = view.stage === 'kept' ? view.strength : 1;
    shape(goal, d);
    if (s < 1) for (const c of WORRY_CHANNELS) goal[c] *= s;
    this.phase = (this.phase + dt * (K.breath.hz[0] + (K.breath.hz[1] - K.breath.hz[0]) * Math.min(K.breath.most, goal.breath))) % 1;
    return { goal, quick: (beat.quick ?? 1) * d.speed, stage: view.stage, breath: 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase) };
  }
}

/** Who she is, on one moment of it. */
function shape(p: WorryPose, d: WorryDrive): void {
  for (const c of ['torsoPitch', 'forward'] as const) if (p[c] > 0) p[c] *= d.near;
  p.pitch -= K.faceUp * Math.max(0, p.torsoPitch); // her body comes to you, her face stays up to yours: a lowered one looks out from under its brows, cold or cross (read blind)
  p.roll *= d.tilt; p.torsoRoll *= d.tilt;
  p.shoulderIn += 7 * d.shy * Math.min(1, p.chest); if (p.shoulderUp > 0) p.shoulderUp *= 0.6 + 0.8 * d.tense;
  p.pitch += 2.5 * d.shy * Math.min(1, p.sad);
  // Lips shut on one who holds it in; parted on one who does not.
  p.open *= 1.35 - d.held; p.o *= 1.35 - d.held; p.down += 0.3 * d.held * Math.min(1, p.chest) * (p.smile > 0 ? 0 : 1);
  p.reach = Math.max(0, p.reach) * d.reach; p.breath *= 0.6 + 0.8 * d.tense;
  for (const c of WORRY_CHANNELS) if (!['chest', 'reach', 'hold', 'lets', 'hush', 'rate', 'breath', 'eyeYaw', 'eyePitch', 'lids', 'worse'].includes(c)) p[c] *= d.size;
}

/** The worst moment on a VRoid's face: a full worried brow lies on the wide lid and the wide mouth shouts, which reads as blaming you. Eased in and out with the moment itself. */
export function unblaming(p: WorryPose): WorryPose {
  const u = Math.min(1, Math.max(0, p.worse)), F = K.frightFace, by = (v: number, of: number) => v * (1 - u * (1 - of));
  return u ? { ...p, sad: by(p.sad, F.sad), browUp: p.browUp + u * F.browUp, open: by(p.open, F.open), o: by(p.o, F.o), down: by(p.down, F.down) } : p;
}
