/**
 * Her body in the song: goals from the beat, carried by springs. Each part has its own spring (her hips lead, the chest and shoulders come a
 * moment later and settle by themselves), and each goal runs ahead by exactly what that spring is late at this tempo, so she arrives ON the
 * beat however soft she is; the spring's own gain at this tempo is taken out too, so a slow and a quick song are as big as they are meant.
 * Everything is a share of her height or an angle: any model moves by its own size. Pure numbers; the window writes them on her bones.
 */
import { springTo } from '../deform/grab/grab-spring';
import { MUSIC_BODY_KNOBS } from './knobs';

export const MOVE_CHANNELS = ['side', 'drop', 'hipRoll', 'chestPitch', 'chestYaw', 'chestRoll', 'headPitch', 'headYaw', 'headRoll', 'shoulderLeft', 'shoulderRight'] as const;
export type MoveChannel = typeof MOVE_CHANNELS[number];
export type BodyMove = Record<MoveChannel, number>;
type Part = 'hip' | 'chest' | 'head' | 'shoulder';
const PART: Readonly<Record<MoveChannel, Part>> = { side: 'hip', drop: 'hip', hipRoll: 'hip', chestPitch: 'chest', chestYaw: 'chest', chestRoll: 'chest', headPitch: 'head', headYaw: 'head',
  headRoll: 'head', shoulderLeft: 'shoulder', shoulderRight: 'shoulder' };
export const stillMove = (): BodyMove => Object.fromEntries(MOVE_CHANNELS.map(c => [c, 0])) as BodyMove;

export interface MoveInput {
  /** Whole = on the beat; and how long a beat is (s). */
  beat: number; beatS: number;
  /** 0..1 each: how much is going on, how quiet it is, the eased weight of a heavy hit, of the song's end. */
  drive: number; quiet: number; hit: number; end: number;
  /** How much of her body and of her head is in it (who else holds her, dance or nod, how sure the beat is), her size and her quickness. */
  body: number; head: number; size: number; slow: number; quick: number;
  /** Which way of moving weighs more now (sums to about 1 each side of it): side to side, down, twisting. */
  lean: readonly [number, number, number];
  /** The song's own shape (music-react: bouncy or swaying, a heavier nod, her reactions). */
  shape: { sway: number; bounce: number; nod: number; slow: number; headX: number; headZ: number };
}

/** What a spring does to a swing of `cycleS` seconds: how late it shows it (s) and how much of it. */
export function springAt(spring: { hz: number; damping: number }, cycleS: number): { lateS: number; share: number } {
  const r = 1 / (cycleS * spring.hz), re = 1 - r * r, im = 2 * spring.damping * r;
  return { lateS: Math.atan2(im, re) / (2 * Math.PI) * cycleS, share: 1 / Math.hypot(re, im) };
}
const TAU = 2 * Math.PI;

export class BodyMoves {
  readonly now: BodyMove = stillMove();
  private readonly speed: BodyMove = stillMove();
  private readonly goal: BodyMove = stillMove();

  frame(dt: number, i: MoveInput): BodyMove {
    if (!(dt > 0)) return this.now;
    const k = MUSIC_BODY_KNOBS.body, S = MUSIC_BODY_KNOBS.spring, beatS = Math.min(1.2, Math.max(0.3, i.beatS));
    const every = beatS < MUSIC_BODY_KNOBS.beat.halfUnderS ? 2 : 1; // a very quick song: down on every second beat
    const want = stillMove();
    /** cos over `beats` beats with its top on a beat, as this part's spring will show it, `after` beats behind. */
    const swing = (part: Part, beats: number, after: number = S[part].after): number => {
      const spring = { hz: S[part].hz * i.quick, damping: S[part].damping }, at = springAt(spring, beats * beatS);
      return Math.cos(TAU * (i.beat - after + at.lateS / beatS) / beats) / Math.max(0.55, at.share);
    };
    const up = k.verse + (1 - k.verse) * i.drive, go = k.size * i.size * up * (1 - i.quiet), calm = k.size * i.slow * k.quietSide * i.quiet, [side, down, twist] = i.lean;
    const slow = Math.min(1, i.shape.slow), step = 2 * every, wide = 4 * every;
    /** From foot to foot: one side a beat; softer songs and quiet stretches one side every two. */
    const across = (part: Part): number => go * side * i.shape.sway * ((1 - slow) * swing(part, step) + slow * swing(part, wide)) + calm * swing(part, wide);
    /** Down on the beat, 0..1. */
    const dip = (part: Part): number => 0.5 + 0.5 * swing(part, every);
    const hip = across('hip'), chest = across('chest'), headSide = across('head'), hit = i.hit * i.size;
    want.side = k.side * hip;
    want.drop = -k.drop * (go * down * i.shape.bounce * dip('hip') + 0.35 * calm + 0.8 * hit + 0.5 * i.end);
    want.hipRoll = k.hipRoll * hip;
    want.chestRoll = -k.chestRoll * chest;
    want.chestPitch = k.chestPitch * (go * down * dip('chest') + 0.9 * hit + 0.5 * i.end);
    want.chestYaw = k.chestYaw * go * i.drive * twist * swing('chest', step, S.chest.after + 0.2);
    // Her head goes down on every beat; in a quiet stretch it hangs a little and sways with her.
    const nod = Math.max(0.55, up) * k.size * Math.min(1.25, i.size) * (1 - i.quiet);
    want.headPitch = k.headPitch * (nod * i.shape.nod * dip('head') + 0.45 * i.quiet + 0.5 * hit) + 0.65 * i.shape.headX;
    want.headRoll = k.headRoll * headSide * (1 + 0.5 * i.quiet) + 0.65 * i.shape.headZ;
    want.headYaw = -0.5 * want.chestYaw; // she keeps facing you while her chest turns
    const lift = k.shoulder * go * i.drive;
    want.shoulderLeft = lift * (0.5 + 0.5 * swing('shoulder', step)) + 0.6 * k.shoulder * hit;
    want.shoulderRight = lift * (0.5 - 0.5 * swing('shoulder', step)) + 0.6 * k.shoulder * hit;
    for (const c of MOVE_CHANNELS) {
      const spring = S[PART[c]], share = PART[c] === 'head' ? i.head : i.body, goal = want[c] * share;
      [this.now[c], this.speed[c]] = springTo(this.now[c], this.speed[c], this.goal[c], goal, { hz: spring.hz * i.quick, damping: spring.damping }, dt);
      this.goal[c] = goal;
      // At rest is exactly nothing.
      if (goal === 0 && Math.abs(this.now[c]) < 1e-6 && Math.abs(this.speed[c]) < 1e-5) this.now[c] = this.speed[c] = 0;
    }
    return this.now;
  }
  get still(): boolean { return MOVE_CHANNELS.every(c => this.now[c] === 0 && this.speed[c] === 0); }
  reset(): void { for (const c of MOVE_CHANNELS) this.now[c] = this.speed[c] = this.goal[c] = 0; }
}
