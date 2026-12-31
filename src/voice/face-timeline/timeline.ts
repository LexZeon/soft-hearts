/**
 * The sender's clock for her mouth's and face's data (DeepSeek review I286-S3, D4 and "a pause is not re-timed"; record:
 * docs/claude/2026-12-08-i286-lipsync-plan.md "长朗读和暂停后的对时").
 *
 * The cloud voices' PCM arrives about 2.5 times faster than it plays and the player schedules each chunk as it comes, so a long reading
 * is scheduled further and further ahead. Before, each chunk's loudness and vowel frames went out at once with "plays in aheadMs":
 * after ~40 s of a long reading that was over the checker's 60 s and the cue was refused, and every receiver's ring filled up and
 * pushed out the samples about to play. A feed pause (B06) moved the sound later but not the data already sent.
 *
 * Now the data is kept here on the sender's clock (ms, the voice output's now()) and let out only when it starts within `horizonMs`:
 *  - add: a chunk's levels or vowel frames; out at once when due (a short reading: exactly the cues of before, one per chunk);
 *  - due: what has come within the horizon since (the sender's timer asks);
 *  - hold: the player cut its sound `cutAheadMs` from now. A 'hold' cue tells the receivers to forget everything from the cut on; here
 *    everything from the cut on (a chunk across it from the sample holding the cut) is kept back, unsent, until
 *  - resume: the cut sounds again `shift` later: what was kept back moves by it and goes out again as it comes due. What played before
 *    the cut is never sent again;
 *  - clear: a stop, a failure, a new reading: nothing kept comes out later.
 * Numbers only, never sound. Pure: the caller gives the clock.
 */
import type { SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import { VOWEL_STRIDE } from '../../../shared/voice/speech-face-cue';
import { FACE_TIMELINE } from './knobs';

export type TimedCue = Extract<SpeechFaceCue, { kind: 'levels' | 'vowels' }>;
/** The knobs' shape (./knobs.ts), widened so a test can pass other values. */
export type FaceTimelineKnobs = Readonly<Record<keyof typeof FACE_TIMELINE, number>>;

interface Item {
  kind: 'levels' | 'vowels';
  key: string;
  /** When its first sample sounds (ms, the sender's clock). */
  at: number;
  stepMs: number;
  /** Flat values, `stride` per sample (levels 1, vowel frames VOWEL_STRIDE). */
  values: number[];
  stride: number;
  sent: boolean;
  /** Kept back by a hold: waits for the shift. */
  held: boolean;
  /** Levels for her mouth only (a preview's; I-286 step 5): they go out marked so. */
  mouthOnly: boolean;
}

const count = (item: Item) => Math.floor(item.values.length / item.stride);
const endOf = (item: Item) => item.at + count(item) * item.stepMs;
/** The receivers forget samples from `cut - 1e-6 s` (shared/voice/level-track.ts, src/unbound/voice-mouth/vowels.ts): a cut a hair before a boundary is that boundary. */
const CUT_EPSILON_MS = 1e-3;

export class CueTimeline {
  private items: Item[] = [];
  /** The cut (ms, sender clock) while held, and when the hold began; null when not held. */
  private cut: number | null = null;
  private heldSince = 0;

  constructor(private readonly knobs: FaceTimelineKnobs = FACE_TIMELINE) {}

  /** Levels or vowel frames heard `cue.aheadMs` after `now`: the cues to send now (this one, when it is due, and any earlier one now due). */
  add(cue: TimedCue, now: number): SpeechFaceCue[] {
    const values = cue.kind === 'levels' ? cue.levels : cue.frames, stride = cue.kind === 'levels' ? 1 : VOWEL_STRIDE;
    if (!(cue.stepMs > 0) || !Number.isFinite(cue.aheadMs) || values.length < stride) return [];
    const item: Item = { kind: cue.kind, key: cue.key, at: now + cue.aheadMs, stepMs: cue.stepMs, values: values.slice(), stride, sent: false, held: false, mouthOnly: cue.kind === 'levels' && cue.mouthOnly === true };
    this.items.push(item);
    if (this.cut !== null) this.keepBack(item, this.cut);
    return this.due(now);
  }

  /** What starts within the horizon (+ `extraMs`, a timer's batch) and has not gone out yet, oldest first. */
  due(now: number, extraMs = 0): SpeechFaceCue[] {
    const limit = now + this.knobs.horizonMs + Math.max(0, extraMs);
    const out: Item[] = [];
    for (const item of this.items) {
      if (item.sent || item.held || item.at > limit) continue;
      item.sent = true;
      // A timer can wake late (a hidden window's timers are throttled): the part of the run that has already passed is not sent; the
      // receivers' checker would refuse the whole cue for it (aheadMs under its -1000 ms), losing the part still to be heard as well.
      const skip = item.at < now - this.knobs.lateGraceMs ? Math.ceil((now - this.knobs.lateGraceMs - item.at) / item.stepMs) : 0;
      if (skip >= count(item)) continue; // its sound has fully passed: nothing left to keep her mouth on
      if (skip > 0) { item.at += skip * item.stepMs; item.values = item.values.slice(skip * item.stride); }
      out.push(item);
    }
    out.sort((a, b) => a.at - b.at);
    this.prune(now);
    return out.map((item): SpeechFaceCue => item.kind === 'levels'
      ? { kind: 'levels', key: item.key, aheadMs: item.at - now, stepMs: item.stepMs, levels: item.values, ...(item.mouthOnly ? { mouthOnly: true as const } : {}) }
      : { kind: 'vowels', key: item.key, aheadMs: item.at - now, stepMs: item.stepMs, frames: item.values });
  }

  /** When (sender clock, ms) the next kept item comes within the horizon; null when none waits (or all wait for a resume). */
  get nextAt(): number | null {
    let next: number | null = null;
    for (const item of this.items) if (!item.sent && !item.held && (next === null || item.at < next)) next = item.at;
    return next === null ? null : next - this.knobs.horizonMs;
  }

  get holding(): boolean { return this.cut !== null; }
  /** Items kept (sent ones not yet let go included); for tests and diagnostics. */
  get size(): number { return this.items.length; }

  /**
   * The player cut its sound `cutAheadMs` from `now`: everything from the cut on is kept back. Returns the 'hold' cue for the receivers,
   * or null when already held.
   */
  hold(cutAheadMs: number, now: number): SpeechFaceCue | null {
    if (this.cut !== null) return null;
    // Behind now only for a clock found standing (../standing-clock.ts): the cut is when it stood. The checker takes -1000 ms.
    const ahead = Number.isFinite(cutAheadMs) ? Math.min(60_000, Math.max(-1_000, cutAheadMs)) : 0;
    this.cut = now + ahead; this.heldSince = now;
    for (const item of [...this.items]) this.keepBack(item, this.cut);
    return { kind: 'hold', aheadMs: ahead };
  }

  /**
   * The sound continues: the cut is heard `cutAheadMs` from `now` (undefined: the player could not say; the pause's length is used). What
   * was kept back moves by the shift; returns the cut, the shift (both ms) and the cues due now, or null when nothing was held.
   */
  resume(now: number, cutAheadMs?: number): { cut: number; shift: number; cues: SpeechFaceCue[] } | null {
    const cut = this.cut;
    if (cut === null) return null;
    this.cut = null;
    const shift = Math.max(0, typeof cutAheadMs === 'number' && Number.isFinite(cutAheadMs) ? now + cutAheadMs - cut : now - this.heldSince);
    for (const item of this.items) if (item.held) { item.held = false; item.at += shift; }
    return { cut, shift, cues: this.due(now) };
  }

  /** A stop, a failure, the end, a new reading: nothing kept comes out later. */
  clear(): void { this.items = []; this.cut = null; }

  /**
   * From the cut on, `item` waits for the resume, unsent. A run across the cut is split at the sample holding the cut: the receivers keep
   * that sample (it starts before the cut) and also get it again, moved, since the rest of its sound plays after the pause.
   */
  private keepBack(item: Item, cut: number): void {
    if (endOf(item) <= cut) return;
    if (item.at >= cut) { item.sent = false; item.held = true; return; }
    const from = Math.min(count(item) - 1, Math.max(0, Math.floor((cut - item.at + CUT_EPSILON_MS) / item.stepMs)));
    const tail: Item = { ...item, at: item.at + from * item.stepMs, values: item.values.slice(from * item.stride), sent: false, held: true };
    item.values = item.values.slice(0, from * item.stride);
    if (!item.values.length) this.items.splice(this.items.indexOf(item), 1, tail);
    else this.items.splice(this.items.indexOf(item) + 1, 0, tail);
  }

  /** Let go of what has gone out and finished sounding (it is before any future cut, so it is never sent again). */
  private prune(now: number): void {
    if (!this.items.some(item => item.sent && endOf(item) < now - this.knobs.keepMs)) return;
    this.items = this.items.filter(item => !(item.sent && endOf(item) < now - this.knobs.keepMs));
  }
}
