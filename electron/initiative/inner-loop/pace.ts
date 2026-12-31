/**
 * I-013: how far apart her inner loop's model calls are, on top of the card's own interval: her last random draw x the night / user-away
 * stretch x the setting 「她主动找你说话」. The engine (./inner-loop) keeps the draw per character and asks these.
 */
import type { MoodParameters } from '../../../shared/foundation/mood';
import type { InnerLoopQuiet } from '../../../shared/initiative/inner-loop';
import { innerRhythmDraw, innerRhythmStretch, innerRhythmTalkScale } from '../../../shared/behaviors/inner-rhythm/choose';
import type { InnerLoopDependencies } from './ports';

type Rhythm = InnerLoopDependencies['rhythm'];

/** The multiplier on the minimum spacing: her last random draw (`draw`; 1: none) x the night / user-away stretch; 1 without the rhythm. */
export function rhythmFactor(rhythm: Rhythm, draw: number, quiet: Readonly<InnerLoopQuiet>): number {
  if (!rhythm) return 1;
  let awayMinutes: number | null = null, userAway = false;
  try { awayMinutes = rhythm.awayMinutes(); } catch { awayMinutes = null; }
  try { userAway = rhythm.userAway() === true; } catch { userAway = false; }
  const product = draw * innerRhythmStretch({ night: quiet.night, drowsy: quiet.drowsy, awayMinutes, userAway });
  const scale = talkScale(rhythm);
  return scale === 1 ? product : Math.max(1, product * scale);
}

/** 设置「她主动找你说话」: 1 for 适中 (nothing changes), > 1 少一点, < 1 多一点; a failing reader counts as 适中. */
export function talkScale(rhythm: Rhythm): number {
  if (!rhythm?.talk) return 1;
  try { return innerRhythmTalkScale(rhythm.talk()); } catch { return 1; }
}

/** After a real ask: draw the random multiplier for the next spacing, not too close to the last one. */
export function drawRhythm(rhythm: Rhythm, draws: Map<string, number>, characterId: string, p: MoodParameters): void {
  if (!rhythm) return;
  try { draws.set(characterId, innerRhythmDraw(() => rhythm.random(), p.weights.playful, draws.get(characterId) ?? null)); }
  catch { draws.delete(characterId); }
}
