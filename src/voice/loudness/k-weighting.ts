/**
 * How loud a sound is, the way listeners hear it: ITU-R BS.1770 K-weighting (a high shelf and a low cut) and the mean square of the
 * weighted signal, in LUFS. Coefficients are derived from the standard's analog prototypes at any sample rate (the same method as
 * libebur128), so 24 kHz cloud PCM, 48 kHz instrument audio and a measuring script all agree. Pure; no DOM, no Web Audio.
 * Used by ./follower.ts (the live leveler) and scripts/dev/voice-loudness-measure.ts (the numbers in docs/claude/2026-12-14-call-volume.md).
 */

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

/** The two K-weighting stages for `rate` (BS.1770-4 prototypes: shelf f0 1681.97 Hz +4 dB, high-pass f0 38.14 Hz). */
export function kWeightingStages(rate: number): [Biquad, Biquad] {
  const shelf = (() => {
    const f0 = 1681.974450955533, g = 3.999843853973347, q = 0.7071752369554196;
    const k = Math.tan(Math.PI * f0 / rate), vh = Math.pow(10, g / 20), vb = Math.pow(vh, 0.4996667741545416);
    const a0 = 1 + k / q + k * k;
    return { b0: (vh + vb * k / q + k * k) / a0, b1: 2 * (k * k - vh) / a0, b2: (vh - vb * k / q + k * k) / a0, a1: 2 * (k * k - 1) / a0, a2: (1 - k / q + k * k) / a0 };
  })();
  const low = (() => {
    const f0 = 38.13547087602444, q = 0.5003270373238773;
    const k = Math.tan(Math.PI * f0 / rate);
    const a0 = 1 + k / q + k * k;
    return { b0: 1, b1: -2, b2: 1, a1: 2 * (k * k - 1) / a0, a2: (1 - k / q + k * k) / a0 };
  })();
  return [shelf, low];
}

/** The K-weighting filter with its state kept between chunks, so a stream measured in pieces reads like the whole. */
export class KWeighter {
  private readonly stages: [Biquad, Biquad];
  private readonly z = new Float64Array(4); // z1, z2 for each stage (direct form II transposed)
  constructor(readonly rate: number) { this.stages = kWeightingStages(rate); }
  /** One sample through both stages. A non-finite sample counts as 0, so it never enters the filter state (a NaN there would stay for good; a finite input cannot make the state non-finite). */
  step(x: number): number {
    let v = Number.isFinite(x) ? x : 0;
    for (let s = 0; s < 2; s++) {
      const c = this.stages[s], i = s * 2;
      const y = c.b0 * v + this.z[i];
      this.z[i] = c.b1 * v - c.a1 * y + this.z[i + 1];
      this.z[i + 1] = c.b2 * v - c.a2 * y;
      v = y;
    }
    return v;
  }
}

/** LUFS of a mean square of the weighted signal. */
export const lufsOfPower = (power: number): number => power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity;
export const powerOfLufs = (lufs: number): number => Math.pow(10, (lufs + 0.691) / 10);

/** Mean squares of consecutive blocks of `blockMs` (the last partial block is dropped). */
export function blockPowers(samples: ArrayLike<number>, rate: number, blockMs = 100): number[] {
  const weigher = new KWeighter(rate), size = Math.max(1, Math.round(rate * blockMs / 1000)), out: number[] = [];
  let sum = 0, count = 0;
  for (let i = 0; i < samples.length; i++) {
    const y = weigher.step(samples[i]);
    sum += y * y; count++;
    if (count === size) { out.push(sum / count); sum = 0; count = 0; }
  }
  return out;
}

/**
 * Integrated loudness (BS.1770-4 gating: 400 ms windows every 100 ms, absolute gate -70 LUFS, relative gate 10 LU below the mean).
 * -Infinity when nothing passes the gates (silence).
 */
export function integratedLufs(samples: ArrayLike<number>, rate: number): number {
  const blocks = blockPowers(samples, rate, 100), windows: number[] = [];
  for (let i = 0; i + 4 <= blocks.length; i++) windows.push((blocks[i] + blocks[i + 1] + blocks[i + 2] + blocks[i + 3]) / 4);
  const loud = windows.filter(p => lufsOfPower(p) > -70);
  if (!loud.length) return -Infinity;
  const mean = loud.reduce((a, p) => a + p, 0) / loud.length;
  const kept = loud.filter(p => lufsOfPower(p) > lufsOfPower(mean) - 10);
  return kept.length ? lufsOfPower(kept.reduce((a, p) => a + p, 0) / kept.length) : -Infinity;
}

/** Largest finite absolute sample (0..1+), and whether every sample was finite: NaN and Infinity are never part of a measurement (c592 item 3). */
export function scanSamples(samples: ArrayLike<number>): { peak: number; finite: boolean } {
  let peak = 0, finite = true;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) { if (v === Infinity) finite = false; else peak = v; } else if (v !== v) finite = false; // NaN fails both comparisons
  }
  return { peak, finite };
}
/** Largest absolute sample (0..1+), non-finite samples left out. */
export const samplePeak = (samples: ArrayLike<number>): number => scanSamples(samples).peak;
export const toDb = (linear: number): number => linear > 0 ? 20 * Math.log10(linear) : -Infinity;
