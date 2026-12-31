/**
 * The safety stage at the end of her voice's output (src/voice/output-bus.ts): a soft ceiling, so that with the volume at 100% the sound
 * plays near the full scale of the computer without clipping. A WaveShaper over a fixed curve: identity up to `kneeStart`, then a
 * smooth bend (tanh) that never passes `ceiling`. Measured in Electron's Chromium: a DynamicsCompressorNode is NOT usable for this - it
 * adds its own make-up gain (1.14x to 1.5x depending on the threshold) and still lets peaks through (docs/claude/2026-12-14-call-volume.md).
 * Stateless, no latency of its own beyond the node's oversampling. Pure curve function; the node is made by `createLimiter`.
 */
import { VOICE_LOUDNESS_KNOBS, type VoiceLoudnessKnobs } from '../../../shared/behaviors/voice-loudness/knobs';

/** The limiter's output for input `x` (any size): |x| up to kneeStart unchanged, above it bent towards ceiling, never over it. */
export function limit(x: number, knobs: Pick<VoiceLoudnessKnobs, 'ceiling' | 'kneeStart'> = VOICE_LOUDNESS_KNOBS): number {
  const ceiling = Math.max(0.1, Math.min(1, knobs.ceiling)), knee = Math.max(0, Math.min(ceiling - 0.01, knobs.kneeStart));
  const a = Math.abs(x);
  if (!(a > knee)) return x;
  const bent = knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
  return x < 0 ? -bent : bent;
}

/** How far over full scale the shaper can see (the input is scaled by 1/REACH before it and the output by REACH after it). */
export const LIMITER_REACH = 2;

/** The curve a WaveShaperNode wants: its -1..1 input stands for -REACH..REACH here (anything beyond reads the end values, the ceiling). */
export function limiterCurve(knobs: Pick<VoiceLoudnessKnobs, 'ceiling' | 'kneeStart'> = VOICE_LOUDNESS_KNOBS, points = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) curve[i] = limit((-1 + 2 * i / (points - 1)) * LIMITER_REACH, knobs) / LIMITER_REACH;
  return curve;
}

export interface Limiter { readonly input: AudioNode; readonly output: AudioNode }

/** A limiter on `context` (gain 1/REACH, shaper, gain REACH), or null when the context cannot make one (the sound then simply goes without). */
export function createLimiter(context: AudioContext, knobs: Pick<VoiceLoudnessKnobs, 'ceiling' | 'kneeStart'> = VOICE_LOUDNESS_KNOBS): Limiter | null {
  try {
    if (typeof context.createWaveShaper !== 'function') return null;
    const pre = context.createGain(), shaper = context.createWaveShaper(), post = context.createGain();
    pre.gain.value = 1 / LIMITER_REACH; post.gain.value = LIMITER_REACH;
    shaper.curve = limiterCurve(knobs); shaper.oversample = '2x';
    pre.connect(shaper); shaper.connect(post);
    return { input: pre, output: post };
  } catch { return null; }
}
