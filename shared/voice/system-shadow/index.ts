/**
 * I-286 step 4 (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 4 步"): the free system voice speaks through the browser, which hands out
 * no sound, only "started", each word's boundary and "ended". So the host says the same words again, silently, in the same system voice at
 * the same pace (a "shadow"), runs the vowel reader (../vowel-reader/) on that sound and sends back only numbers: the vowel frames and where
 * each word starts in the shadow. The window lines those up with the browser's word boundaries (src/voice/system-shadow/). The sound never
 * crosses the channel and is never kept.
 *
 * This file is the contract both sides check: the request's bounds, the answer's shape, how the browser's pace maps onto the engine, and
 * which installed voice is "the same voice". Pure.
 */
import { FRAME_MS, type VowelReader } from '../vowel-reader';
import { VOWEL_STRIDE } from '../speech-face-cue';

/**
 * What the window asks: the browser voice's own name and language, the utterance rate it handed the engine, and the words it speaks.
 * `preview` (I-286 S5 review): this is a preview, not a reply. The host never lets a preview take the one engine from a reply's running
 * shadow (the reply would lose a whole sentence's lips); a preview asked while the host is busy gets no shadow and keeps the beat.
 */
export interface ShadowRequest { voice: string; lang: string; rate: number; text: string; preview?: true }

/**
 * What comes back. `frames`: VOWEL_STRIDE numbers per `stepMs` (a i u e o closed confidence), frame n describing the shadow's sound from
 * n × stepMs. `words`: flat triples [first char, last char, ms] in `text`'s UTF-16 positions: where each word starts in the shadow's sound.
 * `levels` (I-286 step 5): the shadow's loudness, one RMS per frame (shadowLevels); her lips open and close with it per syllable, as with a
 * cloud voice. Empty: no loudness (the mouth keeps the beat for the opening).
 */
export interface ShadowResult { stepMs: number; frames: number[]; words: number[]; durationMs: number; levels: number[] }

export const SHADOW_LIMITS = Object.freeze({
  /** Longer text gets no shadow (her mouth keeps the beat): one reply sentence is far shorter; under a minute of sound is the most read at once. */
  maxChars: 200,
  maxVoiceName: 200,
  maxLang: 35,
  /** SpeechSynthesisUtterance.rate's own range. */
  minRate: 0.1,
  maxRate: 10,
  /** The longest shadow sound read (ms); a longer one is dropped whole. */
  maxAudioMs: 90_000,
});

/** The most frames and word triples an answer may carry. */
export const SHADOW_MAX_FRAMES = Math.ceil(SHADOW_LIMITS.maxAudioMs / FRAME_MS) + 50;
const LANG = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8})*$/;

/** A request from the window: a well-formed copy, or null (anything out of bounds is refused, never cut). */
export function sanitizeShadowRequest(value: unknown): ShadowRequest | null {
  if (!value || typeof value !== 'object') return null;
  const { voice, lang, rate, text, preview } = value as Record<string, unknown>;
  if (typeof voice !== 'string' || voice.length === 0 || voice.length > SHADOW_LIMITS.maxVoiceName) return null;
  if (typeof lang !== 'string' || lang.length > SHADOW_LIMITS.maxLang || !LANG.test(lang)) return null;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < SHADOW_LIMITS.minRate || rate > SHADOW_LIMITS.maxRate) return null;
  if (typeof text !== 'string' || !text.trim() || text.length > SHADOW_LIMITS.maxChars) return null;
  return { voice, lang, rate, text, ...(preview === true ? { preview: true as const } : {}) };
}

/** An answer from the host, for a text of `textLength` UTF-16 units: a well-formed copy, or null. */
export function sanitizeShadowResult(value: unknown, textLength: number): ShadowResult | null {
  if (!value || typeof value !== 'object') return null;
  const { stepMs, frames, words, durationMs, levels } = value as Record<string, unknown>;
  if (stepMs !== FRAME_MS || !Array.isArray(frames) || !Array.isArray(words)) return null;
  if (frames.length === 0 || frames.length % VOWEL_STRIDE !== 0 || frames.length > SHADOW_MAX_FRAMES * VOWEL_STRIDE) return null;
  // The loudness is one number per frame or absent (no loudness); any other length does not describe these frames.
  if (levels !== undefined && (!Array.isArray(levels) || (levels.length !== 0 && levels.length !== frames.length / VOWEL_STRIDE))) return null;
  if (words.length % 3 !== 0 || words.length > SHADOW_LIMITS.maxChars * 3) return null;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0 || durationMs > SHADOW_LIMITS.maxAudioMs) return null;
  const outWords: number[] = [];
  for (let n = 0; n < words.length; n += 3) {
    const start = words[n], end = words[n + 1], ms = words[n + 2];
    if (!Number.isInteger(start) || !Number.isInteger(end) || typeof ms !== 'number' || !Number.isFinite(ms)) return null;
    if ((start as number) < 0 || (end as number) < (start as number) || (end as number) >= textLength || ms < 0 || ms > durationMs) return null;
    outWords.push(start as number, end as number, ms);
  }
  const unit = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
  // Array.from, not map: a sparse answer (a hole over IPC) has to become a real number per frame, or the mouth reads undefined and shuts
  // on a sample nobody meant to silence. (I286-S5 review)
  return { stepMs: FRAME_MS, durationMs, words: outWords, frames: Array.from(frames, unit), levels: Array.isArray(levels) ? Array.from(levels, unit) : [] };
}

/**
 * I-286 step 5: the shadow's loudness for `frameCount` frames of FRAME_MS: frame n's level is the RMS of the 40 ms around its own 20 ms
 * ([n·20 − 10, n·20 + 30) ms; the cloud voices' levels are 40 ms windows too, so the mouth reads both alike), rounded like rmsLevels.
 */
export function shadowLevels(pcm: Float32Array, sampleRate: number, frameCount: number): number[] {
  const out: number[] = [], per = sampleRate * FRAME_MS / 1000;
  for (let n = 0; n < frameCount; n++) {
    const from = Math.max(0, Math.round((n - 0.5) * per)), to = Math.min(pcm.length, Math.round((n + 1.5) * per));
    let sum = 0;
    for (let i = from; i < to; i++) { const s = pcm[i]; if (Number.isFinite(s)) sum += s * s; }
    out.push(to > from ? Math.round(Math.sqrt(sum / (to - from)) * 1e4) / 1e4 : 0);
  }
  return out;
}

/**
 * The browser's rate as the engine runs it. Measured on 12-08 in Electron 45 (Chromium 156) on Windows: the browser speaks through the
 * OneCore voices with SAPI's whole-number rate, trunc(10·log10(rate)) between -10 and 10 (rate 0.8 sounds exactly like 1; 1.5 like 1.116;
 * 2 like 1.39), and SAPI rate r is 3^(r/10) times the normal pace. Pitch changes no timing (checked: pitch 1.3 left every word in place),
 * so the shadow is said at the normal pitch.
 */
export function engineRate(rate: number): number {
  const steps = Math.max(-10, Math.min(10, Math.trunc(10 * Math.log10(rate))));
  return 3 ** (steps / 10);
}

/** The installed voice that IS the browser's voice: the very same name and language, never another voice standing in. -1: none. */
export function matchShadowVoice(installed: readonly { name: string; lang: string }[], request: Pick<ShadowRequest, 'voice' | 'lang'>): number {
  const lang = normalLang(request.lang);
  return installed.findIndex(item => item.name === request.voice && normalLang(item.lang) === lang);
}

const normalLang = (lang: string): string => lang.replace(/_/g, '-').toLowerCase();

/** The shadow's mono PCM (-1..1) through `reader` (kept per voice: it knows the speaker): every frame, flat, VOWEL_STRIDE numbers each. */
export function readShadowFrames(reader: VowelReader, pcm: Float32Array): number[] {
  const out: number[] = [];
  for (let at = 0; at < pcm.length;) at = readShadowSlice(reader, pcm, at, out);
  put(out, reader.flush());
  return out;
}

/** The same, giving the thread back (`pause`) about every two seconds of sound: the host reads on the main thread. */
export async function readShadowFramesPaced(reader: VowelReader, pcm: Float32Array, pause: () => Promise<void>): Promise<number[]> {
  const out: number[] = [];
  for (let at = 0, blocks = 0; at < pcm.length; blocks++) { at = readShadowSlice(reader, pcm, at, out); if (blocks % 50 === 49) await pause(); }
  put(out, reader.flush());
  return out;
}

/** One 40 ms block from `at`; returns where the next starts. */
function readShadowSlice(reader: VowelReader, pcm: Float32Array, at: number, out: number[]): number {
  const end = Math.min(pcm.length, at + Math.max(1, Math.round(reader.sampleRate * 0.04)));
  put(out, reader.push(pcm.subarray(at, end)));
  return end;
}

function put(out: number[], list: readonly { a: number; i: number; u: number; e: number; o: number; closed: number; confidence: number }[]): void {
  for (const f of list) out.push(round(f.a), round(f.i), round(f.u), round(f.e), round(f.o), round(f.closed), round(f.confidence));
}

const round = (x: number): number => (Number.isFinite(x) ? Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000 : 0);
