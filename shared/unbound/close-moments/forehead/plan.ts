/**
 * I-278: how she does it this time, from her mood and character (everything at 1 at her usual). Pure; the curves are ../timeline.ts, the way there
 * and back the family's (src/unbound/director/close-moment.ts).
 */
import type { CloseVia } from '../chooser';
import type { AfterBeat } from '../after-beat';
import type { CloseExtra } from '../extras';
import type { CloseMomentPlan } from '../plan';
import type { ScreenSpot } from '../../arrival';
import { ARRIVAL_KNOBS } from '../../arrival';
import { liftOf } from '../../../mood';
import { NEUTRAL_TEMPERAMENT } from '../chooser';
import { FOREHEAD_KNOBS } from './knobs';
import { foreheadReading, type ForeheadHer } from './will';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const clamp01 = (v: number) => clamp(v, 0, 1);

/** Where her forehead goes: the place your pointer waits, kept where the rest of her face still fits; without one, the knob's. */
export function foreheadSpot(at: ScreenSpot | null | undefined): ScreenSpot {
  const k = FOREHEAD_KNOBS;
  if (!at || !Number.isFinite(at.u) || !Number.isFinite(at.v)) return { u: 0, v: k.foreheadV };
  return { u: clamp(at.u, -k.spotSide, k.spotSide), v: clamp(at.v, k.foreheadV - 0.1, k.foreheadV + 0.1) };
}

export function planForehead(input: ForeheadHer & { after: AfterBeat; via: CloseVia; spot?: ScreenSpot | null }, random: () => number): CloseMomentPlan {
  const k = FOREHEAD_KNOBS, r = foreheadReading(input), t = input.temperament ?? NEUTRAL_TEMPERAMENT, rnd = () => clamp01(random());
  const playful = clamp((t.intensity.playful - 50) / 50, -1, 1), warm = Math.max(0, liftOf(input.mood, 'O'));
  const side = rnd() < 0.5 ? 1 : -1, seed = rnd(), vary = 0.92 + 0.16 * rnd();
  const extras: CloseExtra[] = [];
  if (rnd() < clamp01(0.3 + 0.25 * r.cautious + 0.3 * r.tense + 0.2 * warm)) extras.push('blush');
  if (rnd() < clamp01(0.25 + 0.4 * r.longing + 0.25 * playful + 0.15 * warm - 0.3 * r.tense)) extras.push('nuzzle');
  return {
    action: 'close-moment', kind: 'forehead', via: input.via, seed, extras,
    // A wink or a laugh breaks what this is: a quiet smile instead; the other ways back stay hers.
    after: input.after === 'wink' || input.after === 'grin' ? 'pleased' : input.after,
    show: clamp01(0.35 + 0.65 * t.intensity.expression / 100),
    noticeS: clamp(0.7 + 0.3 * r.tense + 0.2 * r.cautious - 0.2 * r.longing, 0.4, 1.4),
    walkSpeedMps: clamp(0.65 + 0.1 * r.longing - 0.08 * r.sleepy, 0.5, 0.8),
    // Slower when unsure or sleepy, a little sooner when she has missed you.
    approachS: clamp(k.approachS * (1 + 0.2 * r.tense + 0.12 * r.cautious + 0.1 * r.sleepy - 0.12 * r.longing), 1.8, 3),
    holdS: clamp(k.holdS * (1 + 0.6 * r.longing + 0.3 * r.sleepy + 0.35 * warm - 0.4 * r.tense - 0.15 * r.cautious) * vary, 2.5, ARRIVAL_KNOBS.holdCapS),
    backS: clamp(1.6 + 0.3 * r.longing + 0.2 * r.sleepy, 1.4, 2.2),
    afterS: clamp(1.6 + 0.6 * warm, 1.2, 2.4),
    leanRad: clamp(0.17 + 0.04 * r.longing + 0.03 * r.sleepy - 0.04 * r.tense, 0.1, 0.24),
    tiltRad: side * clamp(0.04 + 0.03 * playful, 0.02, 0.08),
    yawRad: 0,
    bowRad: clamp(k.bowDeg + 3 * r.longing + 3 * r.sleepy - 4 * r.tense, 12, 30) * Math.PI / 180,
    spot: foreheadSpot(input.spot),
  };
}
