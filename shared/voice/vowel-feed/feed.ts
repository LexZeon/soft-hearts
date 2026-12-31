// I-286 step 3: the vowel reader put in front of a voice's PCM chunks. The cloud voices hand their chunks to the player a little before
// they sound; this runs the reader on each chunk as it arrives and says WHEN each frame it finishes sounds, so her mouth (the Unbound
// engine, src/unbound/voice-mouth/) can shape itself to the vowel being heard. Pure: no audio context, no timers; the caller gives the
// clock and how far ahead each chunk plays. Nothing of the sound leaves here, only frames of numbers.
//
// The reader's frames come `delayMs` (about 160 ms) after the sound they describe, so a frame that describes sound at t reaches the mouth
// only once PCM up to t + delay has arrived; when the player is scheduled further ahead than that (the usual case after the first
// moment) the frame is early, and at the start of a sentence it may already be late: the mouth then follows the loudness until frames
// catch up (src/unbound/voice-mouth/vowels.ts). A frame whose sound has already passed is dropped here.
import { VowelReader, FRAME_MS, type VowelFrame } from '../vowel-reader';
import { MAX_VOWEL_FRAMES } from '../speech-face-cue';

/** Numbers per frame in a cue: a, i, u, e, o, closed, confidence (the same as shared/voice/speech-face-cue.ts VOWEL_STRIDE). */
export const FRAME_STRIDE = 7;

/** Frames per run at most: the checker's own limit (shared/voice/speech-face-cue.ts). A longer cue is refused whole, so a long run is split (I286-S3). */
export const MAX_RUN_FRAMES = MAX_VOWEL_FRAMES;

/** One run of consecutive frames: `frames` is flat (FRAME_STRIDE numbers each), the first sounds `aheadMs` after the call. */
export interface VowelRun { key: string; aheadMs: number; stepMs: number; frames: number[] }

interface Chunk { start: number; length: number; atMs: number }
interface Segment { key: string; chunks: Chunk[]; samples: number; frames: number }

export interface VowelFeedOptions {
  /** Milliseconds on any steady clock (the same one for every call). */
  now(): number;
  /** Frames whose sound ended more than this long ago are of no use to a mouth (ms). */
  staleMs?: number;
}

export class VowelFeed {
  private reader: VowelReader | null = null;
  private voice = '';
  private rate = 0;
  private seg: Segment | null = null;
  private readonly staleMs: number;

  constructor(private readonly options: VowelFeedOptions) { this.staleMs = options.staleMs ?? 200; }

  /**
   * Whose voice and what rate the next chunks are in. A different voice (another character, Fish instead of Bailian, another voice id)
   * forgets the learned speaker; the same voice keeps it, so a reply starts already tuned to her.
   */
  use(voice: string, sampleRate: number): void {
    if (this.reader && voice === this.voice && sampleRate === this.rate) return;
    this.reset();
    this.reader = new VowelReader(sampleRate);
    this.voice = voice; this.rate = sampleRate;
  }

  /** The reader's own delay (ms): how far ahead of its sound a frame can first be known. 0 before the first `use`. */
  get delayMs(): number { return this.reader?.delayMs ?? 0; }

  /** A chunk of segment `key` (mono float PCM -1..1) that sounds `aheadMs` from now. A new key ends the segment before it. */
  push(key: string, pcm: Float32Array, aheadMs: number): VowelRun[] {
    const reader = this.reader;
    if (!reader || pcm.length === 0 || !Number.isFinite(aheadMs)) return [];
    const out: VowelRun[] = [];
    if (this.seg && this.seg.key !== key) out.push(...this.end());
    const seg = this.seg ??= { key, chunks: [], samples: 0, frames: 0 };
    seg.chunks.push({ start: seg.samples, length: pcm.length, atMs: this.options.now() + aheadMs });
    seg.samples += pcm.length;
    out.push(...this.runs(seg, reader.push(pcm)));
    return out;
  }

  /** The segment ended (its last chunk was pushed): the frames still held back. The learned speaker is kept. */
  end(): VowelRun[] {
    const seg = this.seg, reader = this.reader;
    if (!seg || !reader) return [];
    this.seg = null;
    return this.runs(seg, reader.flush());
  }

  /** Cut: nothing of this segment is mouthed any more. The learned speaker is kept. */
  discard(): void {
    const had = this.seg;
    this.seg = null;
    if (had) this.reader?.flush();
  }

  /**
   * The player held its sound (B06 feed pause) and restarted it: everything this segment had to sound at or after `fromMs` now sounds
   * `shiftMs` later. A chunk across the cut is split there, so the frames still to come out of the reader get their real times.
   */
  retime(fromMs: number, shiftMs: number): void {
    const seg = this.seg;
    if (!seg || !Number.isFinite(fromMs) || !(shiftMs > 0) || !Number.isFinite(shiftMs)) return;
    const out: Chunk[] = [];
    for (const chunk of seg.chunks) {
      const cut = Math.ceil(((fromMs - chunk.atMs) * this.rate) / 1000);
      if (cut >= chunk.length) out.push(chunk);
      else if (cut <= 0) out.push({ ...chunk, atMs: chunk.atMs + shiftMs });
      else out.push({ start: chunk.start, length: cut, atMs: chunk.atMs }, { start: chunk.start + cut, length: chunk.length - cut, atMs: chunk.atMs + (cut * 1000) / this.rate + shiftMs });
    }
    seg.chunks = out;
  }

  /** Forget everything, the speaker too. */
  reset(): void { this.seg = null; this.reader = null; this.voice = ''; this.rate = 0; }

  /** Frames to runs on the wall clock: where each frame's sound starts is the start of the chunk holding it. */
  private runs(seg: Segment, frames: VowelFrame[]): VowelRun[] {
    const out: VowelRun[] = [], now = this.options.now();
    let run: VowelRun | null = null, lastAt = 0;
    for (const frame of frames) {
      const index = seg.frames++, at = this.timeOf(seg, index);
      if (at === null || at + FRAME_MS < now - this.staleMs) { run = null; continue; }
      if (!run || run.frames.length >= MAX_RUN_FRAMES * FRAME_STRIDE || Math.abs(at - lastAt - FRAME_MS) > FRAME_MS / 4) {
        run = { key: seg.key, aheadMs: at - now, stepMs: FRAME_MS, frames: [] };
        out.push(run);
      }
      run.frames.push(frame.a, frame.i, frame.u, frame.e, frame.o, frame.closed, frame.confidence);
      lastAt = at;
    }
    // Chunks wholly behind the next frame are not needed again.
    const keep = Math.floor((seg.frames * FRAME_MS * this.rate) / 1000);
    while (seg.chunks.length > 1 && seg.chunks[0].start + seg.chunks[0].length <= keep) seg.chunks.shift();
    return out;
  }

  private timeOf(seg: Segment, frame: number): number | null {
    const sample = Math.floor((frame * FRAME_MS * this.rate) / 1000);
    for (let n = seg.chunks.length - 1; n >= 0; n--) {
      const chunk = seg.chunks[n];
      if (sample >= chunk.start) return sample < chunk.start + chunk.length ? chunk.atMs + ((sample - chunk.start) * 1000) / this.rate : null;
    }
    return null;
  }
}
