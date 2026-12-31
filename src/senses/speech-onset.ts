/**
 * When a sentence was begun. Who was there at that moment owns all of it (./voice-bindings.ts, I-298), and a block of sound is up to 256 ms long: neither its
 * end nor its beginning says it (docs/claude/2026-12-27-voice-walk.md, 7). The voice detector knows a word only some windows into it, so from its first
 * window the sound is followed back to where it rose out of the quiet, into the block before as well. Where that cannot be told, the detector's window, or the
 * block's beginning. It errs to the later side: what is begun after a switch is never taken for the one who left.
 * Pure: no DOM. The last fifth of a second stays in memory, until the next block; never written anywhere.
 */
import { VAD_WINDOW_MS } from '../voice';

const FRAME_MS = 5;
/** How far back a beginning is looked for. */
const BACK_MS = 200;
/** A silence this long inside the sound is the quiet before it (between two sounds of one word it is shorter). */
const GAP_MS = 40;
/** Of the first sound's own loudness: below this it is what the room makes, or somebody's last breath. */
const RISE = 0.3;
/** Blocks further apart than this do not follow one another (another microphone, a pause). */
const APART_MS = 40;

export class SpeechOnset {
  private kept = new Float32Array(0);
  private keptRate = 0;
  private keptEnd = -Infinity;

  reset(): void { this.kept = new Float32Array(0); this.keptEnd = -Infinity; }

  /** When the speech in this block began (it ended at `end`). `gate`: what counts as loud without a voice detector (`probs` null); `speech`: what the detector counts as speech. */
  at(block: { samples: Float32Array; rate: number }, end: number, probs: readonly number[] | null, gate: number, speech: number): number {
    const { samples, rate } = block, start = end - samples.length / rate * 1000;
    const before = this.keptRate === rate && Math.abs(start - this.keptEnd) < APART_MS ? this.kept : new Float32Array(0);
    const all = new Float32Array(before.length + samples.length); all.set(before); all.set(samples, before.length);
    this.kept = all.slice(-Math.round(BACK_MS / 1000 * rate)); this.keptRate = rate; this.keptEnd = end;
    const size = Math.max(1, Math.round(FRAME_MS / 1000 * rate)), count = Math.floor(all.length / size), offset = all.length - count * size;
    const level = (frame: number): number => { let sum = 0; for (let i = offset + frame * size, to = i + size; i < to; i++) sum += all[i]! * all[i]!; return Math.sqrt(sum / size); };
    const time = (sample: number): number => end - (all.length - sample) / rate * 1000;
    const levels = Array.from({ length: count }, (_, frame) => level(frame)), own = Math.max(0, Math.ceil((before.length - offset) / size));
    let first = -1;
    if (probs?.length) {
      const window = probs.findIndex(p => p >= speech);
      if (window < 0) return start;
      first = Math.max(own, count - Math.round((probs.length - window) * VAD_WINDOW_MS / FRAME_MS));
    } else first = levels.findIndex((one, frame) => frame >= own && one >= gate && (frame === count - 1 || levels[frame + 1]! >= gate)); // one alone is a click
    if (first < 0 || first >= count) return start;
    const near = Math.ceil(2 * VAD_WINDOW_MS / FRAME_MS), loud = Math.max(probs ? 0 : gate, RISE * Math.max(...levels.slice(first, first + near)));
    let onset = -1;
    for (let frame = first; frame < Math.min(count, first + near) && onset < 0; frame++) if (levels[frame]! >= loud) onset = frame;
    if (onset < 0 || !(loud > 0)) return time(offset + first * size);
    for (let frame = Math.min(onset, first) - 1, gap = (onset - frame - 1) * FRAME_MS; frame >= 0 && (first - frame) * FRAME_MS <= BACK_MS && gap < GAP_MS; frame--) if (levels[frame]! >= loud) { onset = frame; gap = 0; } else gap += FRAME_MS;
    for (let i = offset + onset * size, to = i + size; i < to; i++) if (Math.abs(all[i]!) >= loud) return time(i);
    return time(offset + (onset + 1) * size);
  }
}
