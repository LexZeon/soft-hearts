/**
 * I-073 part 3, layer 4 ("排时"). The level track itself moved to shared/voice/level-track.ts on 2026-12-06 (I-283: her mouth reads the same
 * levels); it is re-exported here so the speech-face layer and its tests keep their import.
 */
export { LevelTrack } from '../../../shared/voice/level-track';

/** Loudness of a PCM span as RMS per window (`windowSamples` samples each), for EmotionalVoice's scheduled chunks. */
export function rmsLevels(samples: ArrayLike<number>, windowSamples: number): number[] {
  const out: number[] = [];
  const size = Math.max(1, Math.floor(windowSamples));
  for (let start = 0; start < samples.length; start += size) {
    const end = Math.min(samples.length, start + size);
    let sum = 0;
    for (let i = start; i < end; i++) { const s = samples[i]; sum += s * s; }
    out.push(Math.round(Math.sqrt(sum / Math.max(1, end - start)) * 1e4) / 1e4);
  }
  return out;
}
