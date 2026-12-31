/**
 * I-286 step 3 (docs/claude/2026-12-08-i286-lipsync-plan.md): the voice output's side of "her mouth takes the vowels she says". Each PCM chunk
 * a cloud voice (Fish, Bailian) gets scheduled is also read by the vowel reader (shared/voice/vowel-feed/) before it sounds; what it
 * heard goes out as speech-face cues 'vowels' next to the 'levels' cue of the same chunk (shared/voice/speech-face-cue.ts), and her mouth
 * (src/unbound/voice-mouth/) shapes itself by them. Numbers only; the sound itself goes nowhere and is not kept.
 *
 * One reader per voice: the same voice keeps what it learned about the speaker from reply to reply, another voice (another character, Fish
 * instead of Bailian) starts again. A failing read never touches playback: presentation only.
 */
import { VowelFeed, type VowelRun } from '../../shared/voice/vowel-feed';
import type { SpeechFaceCue } from '../../shared/voice/speech-face-cue';
import { rmsLevels } from './speech-face/timing';

/** A call's short sound: its loudness per this many ms (the cloud voices' own step, EmotionalVoice). */
const LEVEL_STEP_MS = 40;

export class VoiceVowels {
  private readonly feed: VowelFeed;
  /**
   * 2026-12-08 (B06 feed pause): while the player holds its sound the reader's clock stands at the moment it paused, so frames it still
   * gives out (a sentence's held-back tail) are judged and timed as of then, not dropped as stale; `retime` moves them when it continues.
   */
  private frozen: number | null = null;

  constructor(private readonly now: () => number = () => performance.now(), private readonly sampleRate = 24000) {
    this.feed = new VowelFeed({ now: () => this.frozen ?? now() });
  }

  /** A run as a cue relative to the real now (the reader's own clock may stand still during a pause). */
  private asCue(run: VowelRun): SpeechFaceCue {
    const lag = this.frozen === null ? 0 : this.now() - this.frozen;
    return { kind: 'vowels', key: run.key, aheadMs: run.aheadMs - lag, stepMs: run.stepMs, frames: run.frames };
  }

  /**
   * A chunk of segment `key` in voice `voice` that sounds `aheadMs` from now: the cues for the frames it completed. `sampleRate` is the
   * chunk's own (I-288: her instrument voice is not 24 kHz); absent, the reader's default.
   */
  chunk(voice: string, key: string, pcm: Float32Array | undefined, aheadMs: number, sampleRate?: number): SpeechFaceCue[] {
    if (!pcm) return [];
    try { this.feed.use(voice, sampleRate ?? this.sampleRate); return this.feed.push(key, pcm, aheadMs).map(run => this.asCue(run)); } catch { this.feed.reset(); return []; }
  }

  /** The player held its sound (a snack): the reader's clock stands still until `retime`. */
  freeze(): void { this.frozen ??= this.now(); }

  /** The player continued: what was to sound at or after `fromMs` (the real clock) sounds `shiftMs` later; the reader's clock runs again. */
  retime(fromMs: number, shiftMs: number): void {
    this.frozen = null;
    try { this.feed.retime(fromMs, shiftMs); } catch { this.feed.reset(); }
  }

  /**
   * A whole short sound at once (a call's "嗯"): its loudness for her mouth only (I-286 step 5: the lips open and close with it, the stage's
   * accents never read a call's short sound) and the cues for all of its frames.
   */
  whole(voice: string, key: string, pcm: Float32Array, aheadMs: number, sampleRate = this.sampleRate): SpeechFaceCue[] { // I-288 batch 2: her instrument voice's 44.1 kHz
    const cues: SpeechFaceCue[] = pcm.length > 0 ? [{ kind: 'levels', key, aheadMs, stepMs: LEVEL_STEP_MS, levels: rmsLevels(pcm, sampleRate * LEVEL_STEP_MS / 1000), mouthOnly: true }] : [];
    cues.push(...this.chunk(voice, key, pcm, aheadMs, sampleRate), ...this.end());
    return cues;
  }

  /** The segment's synthesis is complete (all its chunks were given): the frames the reader still held back. */
  end(): SpeechFaceCue[] {
    try { return this.feed.end().map(run => this.asCue(run)); } catch { this.feed.reset(); return []; }
  }

  /** Reading was cut (stopped, a new reply, hung up): what was held back is dropped; the speaker is kept. */
  cut(): void { this.frozen = null; try { this.feed.discard(); } catch { this.feed.reset(); } }
}
