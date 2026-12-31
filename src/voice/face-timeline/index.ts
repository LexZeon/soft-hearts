/**
 * The voice output's side of her mouth's and face's data (speech-face cues, shared/voice/speech-face-cue.ts), kept out of VoiceOutput (a
 * big file): each scheduled cloud chunk's loudness and the vowels the reader heard in it (./../voice-vowels.ts) go through the timeline
 * (./timeline.ts), which lets them out at most `FACE_TIMELINE.horizonMs` ahead of the sound and re-times them after a feed pause. A
 * timer lets out what comes due while the reading plays on. 'start' and 'stop' go out at once. Record:
 * docs/claude/2026-12-08-i286-lipsync-plan.md "长朗读和暂停后的对时". A failing listener never touches playback: presentation only.
 */
import type { SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import { defaultAudioTimers, type AudioOutputTimers } from '../audio-output';
import { PreviewBegin } from './preview-begin';
import { VoiceVowels } from '../voice-vowels';
import { FACE_TIMELINE } from './knobs';
import { readyVowelCues, type ReadyVowels } from './ready-vowels';
import { CueTimeline, type FaceTimelineKnobs } from './timeline';

export { CueTimeline, type FaceTimelineKnobs, type TimedCue } from './timeline';
export { FACE_TIMELINE } from './knobs';
export { readyVowelCues, type ReadyVowels } from './ready-vowels';

export interface SpeechFaceSenderOptions {
  /** Milliseconds; the same clock the player's `aheadMs` is relative to (VoiceOutput's now()). */
  now(): number;
  emit(cue: SpeechFaceCue): void;
  /** The release timer's timers (read when used; none: setTimeout). */
  timers?(): AudioOutputTimers | undefined;
  knobs?: FaceTimelineKnobs;
}

/** One scheduled chunk as the player reports it (EmotionalVoice VoicePlaybackLevels): loudness per `stepMs`, and the PCM for the vowel reader. */
export interface FaceChunk { aheadMs: number; stepMs: number; levels: number[]; pcm?: Float32Array; /** Of `pcm`; absent: the reader's 24 kHz. */ sampleRate?: number; /** I-288: the sound's own vowels (her instrument voice's score); absent: the reader reads `pcm`. */ vowels?: ReadyVowels }

export class SpeechFaceSender {
  private readonly timeline: CueTimeline;
  /** I-286: the vowels she says, read from each scheduled chunk before it sounds; her mouth shapes itself by them. */
  private readonly vowels: VoiceVowels;
  private readonly knobs: FaceTimelineKnobs;
  private timer: unknown = null;
  private readonly begun = new PreviewBegin();

  constructor(private readonly options: SpeechFaceSenderOptions) {
    this.knobs = options.knobs ?? FACE_TIMELINE;
    this.timeline = new CueTimeline(this.knobs);
    this.vowels = new VoiceVowels(() => options.now());
  }

  /** 'start', 'stop': at once. A preview's first cue of a turn is preceded by its 'begin' (./preview-begin.ts). */
  send(cue: SpeechFaceCue): void { try { for (const out of this.begun.cues(cue)) this.options.emit(out); } catch { /* presentation only */ } }

  /**
   * A chunk of segment `key` in voice `voice`: its loudness, then its vowels: what the reader completed, or the sound's own when it brings
   * them (./ready-vowels.ts). `quiet` (a preview): the loudness
   * goes to her mouth only (`mouthOnly`: her face accents never read a preview's; I-286 step 5: without it a preview's lips stayed open and
   * only changed shape), with the vowels (step 4: her mouth moves during a preview, so it takes the shapes too).
   */
  chunk(voice: string, key: string, chunk: FaceChunk, quiet = false): void {
    const vowels = chunk.vowels ? readyVowelCues(key, chunk.aheadMs, chunk.vowels) : this.vowels.chunk(voice, key, chunk.pcm, chunk.aheadMs, chunk.sampleRate);
    const levels: SpeechFaceCue = { kind: 'levels', key, aheadMs: chunk.aheadMs, stepMs: chunk.stepMs, levels: chunk.levels, ...(quiet ? { mouthOnly: true as const } : {}) };
    this.timed([levels, ...vowels]);
  }

  /** The segment's synthesis is complete: the frames the reader still held back. */
  end(): void { this.timed(this.vowels.end()); }

  /** The player cut its sound `cutAheadMs` from now (undefined: it could not say; the cut is now). */
  hold(cutAheadMs?: number): void {
    const cue = this.timeline.hold(cutAheadMs ?? 0, this.options.now());
    if (!cue) return;
    this.vowels.freeze();
    this.disarm();
    this.send(cue);
  }

  /** The player continued; the cut is heard `cutAheadMs` from now (undefined: shift by the pause's length). */
  resume(cutAheadMs?: number): void {
    const back = this.timeline.resume(this.options.now(), cutAheadMs);
    if (!back) return;
    this.vowels.retime(back.cut, back.shift);
    for (const cue of back.cues) this.send(cue);
    this.arm();
  }

  /** Reading was cut (stopped, failed): nothing kept comes out later, and the reader drops what it held back (it keeps the speaker). */
  cut(): void { this.timeline.clear(); this.vowels.cut(); this.disarm(); }

  /** The reading played out: nothing is left to send. */
  clear(): void { this.timeline.clear(); this.disarm(); }

  private timed(cues: SpeechFaceCue[]): void {
    const now = this.options.now();
    for (const cue of cues) if (cue.kind === 'levels' || cue.kind === 'vowels') for (const out of this.timeline.add(cue, now)) this.send(out);
    this.arm();
  }

  /** Wake when the next kept item comes within the horizon. */
  private arm(): void {
    if (this.timer !== null) return;
    const next = this.timeline.nextAt;
    if (next === null) return;
    const timers = this.options.timers?.() ?? defaultAudioTimers;
    this.timer = timers.set(() => {
      this.timer = null;
      for (const cue of this.timeline.due(this.options.now(), this.knobs.batchMs)) this.send(cue);
      this.arm();
    }, Math.max(20, next - this.options.now()));
  }

  private disarm(): void {
    if (this.timer === null) return;
    (this.options.timers?.() ?? defaultAudioTimers).clear(this.timer);
    this.timer = null;
  }
}
