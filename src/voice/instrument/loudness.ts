/**
 * I-288: how loud a sound is to the ear, and setting it. The three instruments differ a lot in raw level (a square wave is much
 * "hotter" than a hum at the same sample values), so each rendered sound is measured with a weighting that favours the 1-4 kHz band
 * the ear is most sensitive to, ignoring the silent frames, and scaled to one target. Only then does the mood's own loudness apply.
 */

/** Frame length for measuring, seconds. */
const FRAME_S = 0.02;
/** A frame quieter than this (weighted mean square) is silence and does not count. */
const SILENCE = 1e-5;

/** The sound after a +4 dB peaking boost at 1.5 kHz (a cheap stand-in for how the ear weighs the mid-high band). */
export function weighted(pcm: Float32Array, sampleRate: number): Float32Array {
  const f0 = 1500, gain = 10 ** (4 / 40), w = 2 * Math.PI * f0 / sampleRate, alpha = Math.sin(w) / 2 * Math.SQRT2, c = Math.cos(w), sq = 2 * Math.sqrt(gain) * alpha;
  const b0 = gain * ((gain + 1) + (gain - 1) * c + sq), b1 = -2 * gain * ((gain - 1) + (gain + 1) * c), b2 = gain * ((gain + 1) + (gain - 1) * c - sq);
  const a0 = (gain + 1) - (gain - 1) * c + sq, a1 = 2 * ((gain - 1) - (gain + 1) * c), a2 = (gain + 1) - (gain - 1) * c - sq;
  const out = new Float32Array(pcm.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < pcm.length; i++) { const y = (b0 * pcm[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = pcm[i]; y2 = y1; y1 = y; out[i] = y; }
  return out;
}

export interface Loudness { /** Weighted level over the sounding frames, dB (0 is full scale). */ rmsDb: number; peak: number; /** Mean sample value: should be near 0. */ dc: number }

export function measureLoudness(pcm: Float32Array, sampleRate: number): Loudness {
  const heard = weighted(pcm, sampleRate);
  const frame = Math.max(1, Math.round(FRAME_S * sampleRate));
  let sum = 0, count = 0, peak = 0, dc = 0;
  for (let i = 0; i + frame <= heard.length; i += frame) {
    let energy = 0;
    for (let j = 0; j < frame; j++) { energy += heard[i + j] ** 2; peak = Math.max(peak, Math.abs(pcm[i + j])); dc += pcm[i + j]; }
    if (energy / frame > SILENCE) { sum += energy; count += frame; }
  }
  return { rmsDb: 10 * Math.log10(sum / Math.max(1, count) + 1e-12), peak, dc: dc / Math.max(1, pcm.length) };
}

/**
 * Scales `pcm` in place so its weighted level is `targetDb` plus `extraGain` (a plain multiplier, the mood's loudness), and never lets
 * the peak go over `peakCeiling`: where it would, the whole sound is lowered rather than clipped.
 */
export function setLoudness(pcm: Float32Array, sampleRate: number, targetDb: number, extraGain: number, peakCeiling: number): void {
  const { rmsDb, peak } = measureLoudness(pcm, sampleRate);
  if (!(peak > 0)) return;
  let gain = 10 ** ((targetDb - rmsDb) / 20) * extraGain;
  gain = Math.min(gain, peakCeiling / peak);
  for (let i = 0; i < pcm.length; i++) pcm[i] *= gain;
}

/** Lowers the whole sound, if need be, so no sample is past `ceiling` (a plain gain: the shape is kept, nothing is clipped). Used on a made buffer before setLoudness. */
export function fitPeak(pcm: Float32Array, ceiling: number): void {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  if (!(peak > ceiling)) return;
  const gain = ceiling / peak;
  for (let i = 0; i < pcm.length; i++) pcm[i] *= gain;
}
