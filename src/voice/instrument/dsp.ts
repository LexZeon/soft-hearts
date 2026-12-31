/** I-288: small signal helpers for the instrument voice. Pure; the seeded random numbers are what keeps one text sounding the same every time. */

export function hash(text: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Band-limited step correction for a naive saw or square edge (polyBLEP). */
export const blep = (t: number, dt: number): number => {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
};

/** 0 to 1 along a half cosine: no corner at either end. */
export const smooth = (x: number): number => x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);

/** Attack, a settle to `sustain`, and an exponential release after `dur`. */
export function envelope(t: number, dur: number, attack: number, release: number, sustain = 1, decay = 0.05): number {
  const a = smooth(t / attack);
  const d = sustain + (1 - sustain) * Math.exp(-Math.max(0, t - attack) / decay);
  const r = t <= dur ? 1 : Math.exp(-(t - dur) / release);
  return a * d * r;
}

/** A two-pole band-pass at `freq` Hz. */
export function bandpass(freq: number, q: number, sampleRate: number): (x: number) => number {
  const w = 2 * Math.PI * freq / sampleRate, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
  const b0 = alpha / a0, b2 = -alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => { const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

/** Removes the slow drift (a one-pole high-pass at 25 Hz) in place, so the sound sits on zero. */
export function removeDrift(pcm: Float32Array, sampleRate: number): void {
  const k = Math.exp(-2 * Math.PI * 25 / sampleRate);
  let px = 0, py = 0;
  for (let i = 0; i < pcm.length; i++) { const y = k * (py + pcm[i] - px); px = pcm[i]; py = y; pcm[i] = y; }
}
