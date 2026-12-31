// A synthetic speaker for the I-286 tests: impulse train through three formant resonators (Peterson and Barney's textbook values), the same
// construction tests/vowel-reader.test.ts uses. `saying` strings vowels (and silences) into one 24 kHz voice.
export const RATE = 24000;
export const VOWEL_NAMES = ['a', 'i', 'u', 'e', 'o'] as const;
const FORMANTS: Record<string, { man: number[]; woman: number[] }> = {
  a: { man: [730, 1090, 2440], woman: [850, 1220, 2810] },
  i: { man: [270, 2290, 3010], woman: [310, 2790, 3310] },
  u: { man: [300, 870, 2240], woman: [370, 950, 2670] },
  e: { man: [530, 1840, 2480], woman: [610, 2330, 2990] },
  o: { man: [570, 840, 2410], woman: [590, 920, 2710] },
};

/** One vowel: `ms` long, at pitch f0, peak 0.3. */
export function vowel(name: string, f0: number, ms: number, voice: 'man' | 'woman' = 'man', rate = RATE): Float32Array {
  const n = Math.round((rate * ms) / 1000), out = new Float64Array(n);
  const period = rate / f0;
  let next = 0;
  for (let i = 0; i < n; i++) if (i >= next) { out[i] = 1; next += period; }
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = out[i] + 0.9 * prev; out[i] = prev; }
  FORMANTS[name][voice].forEach((f, k) => {
    const bw = 60 + 30 * k, r = Math.exp((-Math.PI * bw) / rate), c = 2 * r * Math.cos((2 * Math.PI * f) / rate);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = out[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
  });
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n); for (let i = 0; i < n; i++) res[i] = (0.3 * out[i]) / peak;
  return res;
}

export interface Said { vowel: string | null; startMs: number; endMs: number }

/** Parts: a vowel letter with its length in ms, or null for silence of that length. Returns the audio and where each part is. */
export function saying(parts: readonly (readonly [string | null, number])[], f0 = 120, voice: 'man' | 'woman' = 'man', rate = RATE): { audio: Float32Array; marks: Said[] } {
  const pieces: Float32Array[] = [], marks: Said[] = [];
  let t = 0;
  for (const [v, ms] of parts) {
    pieces.push(v === null ? new Float32Array(Math.round((rate * ms) / 1000)) : vowel(v, f0, ms, voice, rate));
    marks.push({ vowel: v, startMs: t, endMs: t + ms }); t += ms;
  }
  const audio = new Float32Array(pieces.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of pieces) { audio.set(p, o); o += p.length; }
  return { audio, marks };
}

/** Each of あいうえお twice, `ms` long, 60 ms of silence between. */
export function fiveVowels(f0 = 120, voice: 'man' | 'woman' = 'man', ms = 350): ReturnType<typeof saying> {
  const parts: [string | null, number][] = [];
  for (let rep = 0; rep < 2; rep++) for (const v of VOWEL_NAMES) parts.push([v, ms], [null, 60]);
  return saying(parts, f0, voice);
}
