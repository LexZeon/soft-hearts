/**
 * 闹别扭的样子 (I-263): the numbers. Angles in rad (pitch + = down, yaw + = her left, roll + = toward her left shoulder), face amounts 0–1,
 * all at full size (HURT_LOOK.fullDepth deep, her numbers at her own baseline, the card's expression at 50). `side` is applied by pose.ts.
 */
import type { HurtTemper } from './temper';

/** What one moment of the look asks. `atUser`: how much her look is on you (the cursor's pull, or straight out); `recenter`: how much of a held look her head takes; `hush`: how far an idle smile is held down. */
export const HURT_CHANNELS = ['pout', 'angry', 'sad', 'narrow', 'lids', 'down', 'pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw',
  'eyeYaw', 'eyePitch', 'atUser', 'recenter', 'hush'] as const;
export type HurtChannel = typeof HURT_CHANNELS[number];
export type HurtPose = Record<HurtChannel, number>;

type Part = Partial<HurtPose>;
interface TemperLook {
  /** The face by what hurt her; the body, and the look, by her temperament. */
  readonly cross: Part; readonly sad: Part; readonly body: Part;
  /** Added while she steals a look back at you. */
  readonly peek: Part;
  /** How much of the body's turn and droop is left once she has been coaxed all the way (0–1), and during a peek. */
  readonly coaxedBody: number; readonly peekBody: number;
  /** Her pace: how quickly she settles into it and moves in it (1: the table's own), and how much of her idle's own pace is left. */
  readonly pace: number; readonly idle: number;
}

export const HURT_TEMPERS: Readonly<Record<HurtTemper, TemperLook>> = Object.freeze({
  // 嘴硬: a pout, the chin up, her eyes held aside while her face stays nearly to the front.
  stubborn: {
    cross: { pout: 1, angry: 0.6, narrow: 0.45, lids: 0.1 }, sad: { pout: 0.8, angry: 0.15, sad: 0.6, narrow: 0.35, lids: 0.15 },
    body: { pitch: -0.1, yaw: 0.12, roll: -0.05, neckPitch: -0.03, torsoPitch: -0.035, torsoYaw: 0.12, eyeYaw: 0.27, eyePitch: 0.02, recenter: 0 },
    peek: { lids: 0.1 }, coaxedBody: 0.55, peekBody: 0.8, pace: 1.1, idle: 0.9,
  },
  // 安静下来: the head hangs, the lids are low, little moves.
  quiet: {
    cross: { pout: 0.35, angry: 0.35, sad: 0.5, down: 0.8, lids: 0.42 }, sad: { sad: 1, down: 0.8, lids: 0.46 },
    body: { pitch: 0.18, yaw: 0.07, roll: 0.05, neckPitch: 0.14, torsoPitch: 0.1, torsoYaw: 0.04, eyeYaw: 0.06, eyePitch: 0.14, recenter: 0.3 },
    peek: { lids: -0.2, eyePitch: -0.3 }, coaxedBody: 0.55, peekBody: 0.72, pace: 0.7, idle: 0.6,
  },
  // 转过身等人哄: head and upper body turned away; now and then the eyes come back to see whether you are coming.
  turned: {
    cross: { pout: 0.9, angry: 0.5, narrow: 0.4, lids: 0.12 }, sad: { pout: 0.55, sad: 0.8, lids: 0.28, down: 0.3 },
    body: { pitch: 0.02, yaw: 0.18, roll: 0.05, neckPitch: 0.02, neckYaw: 0.09, torsoPitch: 0.02, torsoYaw: 0.33, eyeYaw: 0.17, recenter: 0 },
    peek: {}, coaxedBody: 0.6, peekBody: 0.6, pace: 1, idle: 0.9,
  },
});

export const HURT_LOOK = Object.freeze({
  /** Depth → size: just visible (25) is already read at a glance; this deep is the full look; the deepest a little more. */
  fullDepth: 60, shallow: 0.66, deepest: 1.1,
  /** The card's expression intensity: 50 changes nothing; a card that shows little (or much) still shows it. */
  card: { perPoint: 0.004, low: 0.82, high: 1.15 },
  /** Her numbers now against her own baseline (-1 bottom, 0 baseline, 1 top): N up is bigger and quicker, down is smaller and slower. */
  lively: { size: 0.3, speed: 0.55 },
  /** Closeness: O up, she looks back sooner (its share of the wait), down, later. */
  close: { peek: 0.6 },
  /** Tired: from this much sleep pressure on, up to full; then smaller, slower, shorter looks back, heavier lids. */
  tired: { from: 0.5, full: 0.9, drowsy: 0.8, size: 0.35, speed: 0.4, peek: 0.45, lids: 0.22 },
  /** How far each time she was coaxed brings her round (1 − e^(−n·this)). */
  coaxed: 0.7,
  /** The looks back: the wait between two (s), how long one is (s), and what being coaxed all the way does to each. */
  peek: { every: 8, firstShare: 0.6, coaxedEvery: 0.45, hold: 1.9, coaxedHold: 1.4, jitter: 0.2 },
  /** The layer's own ease (critically damped, 1/s): her body and face; her body as she looks back; her eyes; and both when a hand on her takes over (her answer to it comes first). */
  omega: { body: 3.4, peek: 5, eyes: 7, touchedFace: 16, touchedBody: 8 },
  /** However she stands already, her face never points further away than this (rad, at full size; `least`: the share of her own turn that is always left). */
  furthest: { yaw: 0.85, least: 0.35, settle: 1.2 },
  /** What is left of the body's part, of the face and of looking away while something else asks for her. A hand on her (a poke, a pat, a snack) has her face and her look whole. */
  yields: { none: { body: 1, face: 1, away: 1 }, touched: { body: 0.25, face: 0, away: 0 }, speaking: { body: 0.65, face: 1, away: 0.6 }, shown: { body: 0.6, face: 0.25, away: 0.5 } },
  /** The coordinator's own share of a held look (what `recenter` eases from and back to). */
  usualRecenter: 0.9,
});
