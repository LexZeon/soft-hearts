/**
 * I-073 part 3: what the voice output (or, with reading aloud off, the bubble) tells the stage, in either window. Facts
 * only, all relative to "now" when sent, so no clock has to be shared between windows (BroadcastChannel relay):
 *  - start: this reply segment's text is being heard from now on (voiced), or was just shown (voice off);
 *  - levels: loudness of this segment's PCM, the first value `aheadMs` from now, one per `stepMs` (cloud voices only);
 *    `mouthOnly` (I-286 step 5): loudness only her mouth reads, never the stage's accents: the system voice's silent shadow, a preview, a call's
 *    short sound. Every sound whose vowels are read sends its loudness too, so the lips open and close per syllable (vowel frames alone
 *    give the shape but no syllable rhythm: in the first real-render run on 12-08 the system voice's mouth stayed open and only changed shape);
 *  - vowels (I-286 step 3): what the vowel reader (shared/voice/vowel-reader/) heard in this segment's PCM: one frame of VOWEL_STRIDE numbers
 *    (a i u e o closed confidence, each 0..1) per `stepMs`, the first `aheadMs` from now; her mouth shapes itself by them (src/unbound/voice-mouth/);
 *  - begin (2026-12-19, Codex T-1529): a preview (an audition) of this key is about to sound. Only her mouth reads it: it takes the mouth over from
 *    whatever sounded before (a reply that has ended leaves its turn behind), so the new voice's loudness is followed, or the beat when it brings
 *    none. Sent before the preview's first data, once per preview; never for a reply (its 'start' does this);
 *  - stop: reading was interrupted (stopped, cut, a new reply). What has not happened is dropped, nothing replays later. With a `key`
 *    (I-288: anything in her instrument voice) only that sound ends, and her lips close with it: whoever shows another turn by then keeps
 *    it, so a late end never shuts the mouth of what came after;
 *  - hold (2026-12-08, the B06 feed pause): the voice is held from `aheadMs` from now on. Forget every level and vowel frame that starts at
 *    or after that moment, in every segment. NOT an end: the turn, its start and its accents stay. The voice output sends what was dropped
 *    again with its new times when the voice continues (src/voice/face-timeline/); it also sends levels and vowels only a bounded time
 *    ahead of the sound, so no receiver's track has to hold a whole long reading.
 * `key` is `${replyId}#${segmentIndex}`; the part before '#' is the turn.
 *
 * Moved here from src/voice/speech-face/cues.ts (which re-exports it) on 2026-11-21 (docs/claude/2026-11-21-unbound-full-ACH.md, batch A):
 * the host checks a cue with the same rule before it relays one to her full-screen Unbound window.
 */
export type SpeechFaceCue =
  | { kind: 'start'; key: string; text: string; voiced: boolean }
  | { kind: 'levels'; key: string; aheadMs: number; stepMs: number; levels: number[]; mouthOnly?: true }
  | { kind: 'vowels'; key: string; aheadMs: number; stepMs: number; frames: number[] }
  | { kind: 'begin'; key: string }
  | { kind: 'hold'; aheadMs: number }
  | { kind: 'stop'; key?: string };

/** Numbers per vowel frame in a 'vowels' cue: a, i, u, e, o, closed, confidence. */
export const VOWEL_STRIDE = 7;

/** Frames per 'vowels' cue at most; the vowel feed splits longer runs to fit (shared/voice/vowel-feed/feed.ts). */
export const MAX_VOWEL_FRAMES = 600;
const MAX_TEXT = 4000, MAX_LEVELS = 4096;

/** A cue from the other window or a caller: well-formed copy, or null. */
export function sanitizeSpeechFaceCue(value: unknown): SpeechFaceCue | null {
  if (!value || typeof value !== 'object') return null;
  const cue = value as Record<string, unknown>;
  if (cue.kind === 'stop') {
    if (cue.key === undefined) return { kind: 'stop' };
    return typeof cue.key === 'string' && cue.key.length > 0 && cue.key.length <= 200 ? { kind: 'stop', key: cue.key } : null; // a broken key never widens to "everything"
  }
  if (cue.kind === 'hold') {
    const aheadMs = Number(cue.aheadMs);
    return Number.isFinite(aheadMs) && aheadMs >= -1000 && aheadMs <= 60_000 ? { kind: 'hold', aheadMs } : null;
  }
  const key = typeof cue.key === 'string' && cue.key.length > 0 && cue.key.length <= 200 ? cue.key : null;
  if (!key) return null;
  if (cue.kind === 'begin') return { kind: 'begin', key };
  if (cue.kind === 'start') {
    if (typeof cue.text !== 'string' || typeof cue.voiced !== 'boolean') return null;
    return { kind: 'start', key, text: cue.text.slice(0, MAX_TEXT), voiced: cue.voiced };
  }
  if (cue.kind === 'levels') {
    const aheadMs = Number(cue.aheadMs), stepMs = Number(cue.stepMs);
    if (!Number.isFinite(aheadMs) || aheadMs < -1000 || aheadMs > 60_000 || !(stepMs >= 5 && stepMs <= 500) || !Array.isArray(cue.levels) || cue.levels.length > MAX_LEVELS) return null;
    const levels = Array.from(cue.levels, x => typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
    return cue.mouthOnly === true ? { kind: 'levels', key, aheadMs, stepMs, levels, mouthOnly: true } : { kind: 'levels', key, aheadMs, stepMs, levels };
  }
  if (cue.kind === 'vowels') {
    const aheadMs = Number(cue.aheadMs), stepMs = Number(cue.stepMs);
    if (!Number.isFinite(aheadMs) || aheadMs < -1000 || aheadMs > 60_000 || !(stepMs >= 5 && stepMs <= 500) || !Array.isArray(cue.frames)
      || cue.frames.length === 0 || cue.frames.length % VOWEL_STRIDE !== 0 || cue.frames.length > MAX_VOWEL_FRAMES * VOWEL_STRIDE) return null;
    return { kind: 'vowels', key, aheadMs, stepMs, frames: Array.from(cue.frames, x => typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0) };
  }
  return null;
}

export const turnOf = (key: string): string => { const at = key.lastIndexOf('#'); return at < 0 ? key : key.slice(0, at); };

/**
 * I-286 step 4 (I286-S4 review): a preview's cues use a key with this prefix. A preview is heard in the window that asks for it, and its
 * face cues are relayed to the other window too; the other window's mouth must not take a preview for its own playback and forget the
 * loudness/vowels of a reply it is hearing (src/unbound/voice-mouth/index.ts).
 */
export const PREVIEW_KEY_PREFIX = 'preview:';
export const isPreviewKey = (key: string): boolean => key.startsWith(PREVIEW_KEY_PREFIX);

/**
 * I-288: a short sound of hers with no "she is speaking" flag (a feeding "啊", the waiting hum) uses a key with this prefix, one number per
 * sound. Her mouth moves for as long as its loudness lasts (src/unbound/mouth.ts), and nothing else about her changes: her thinking look,
 * her motions and her chewing go on.
 */
export const SHORT_SOUND_KEY_PREFIX = 'cue:';
export const isShortSoundKey = (key: string): boolean => key.startsWith(SHORT_SOUND_KEY_PREFIX);
