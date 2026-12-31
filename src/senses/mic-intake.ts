/**
 * The way of the microphone's sound into MediaInput.ts (split from it on 2026-12-27, its 40 KB limit; docs/claude/2026-12-27-call-seams.md). Every block has the
 * capture's one sample rate (./one-rate.ts). In a call the VAD hears it first, in order (I-099); one it cannot answer goes by loudness. Whatever happens
 * while that answer is on its way, a block stays what it was when it came in: said in that call (`run`), to the one who was there (`capture`).
 * Pure: no DOM; of the sound the last fifth of a second is kept, for when a sentence began (./speech-onset.ts).
 */
import type { VoiceCaptureBinding } from '../../shared/voice';
import type { MediaInputOptions } from './media-input-types';
import { OneRate } from './one-rate';
import { SpeechOnset } from './speech-onset';

type CallVad = NonNullable<MediaInputOptions['callVad']>;

export interface MicBlock { samples: Float32Array; rate: number; /** Open when this was said. */ capture: VoiceCaptureBinding; at: number; /** When this was said, its end; not known: just before it came. */ endedAt?: number }

export class MicIntake {
  /** Every sample behind here has this rate. */
  readonly rate = new OneRate();
  private readonly onset = new SpeechOnset();
  /** Which call (or the time between two): a block of another one counts for nothing. The call's settings told anew are the same call. */
  private run = 0;
  /** The blocks waiting for (or behind) a VAD answer. */
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;

  /** The VAD is asked about the next block: it answers now, or blocks before it still wait for its word. */
  asks(vad: CallVad | undefined): vad is CallVad { return !!vad && (vad.ready || this.waiting > 0); }
  /** A call began or ended. */
  anew(): void { this.run++; this.onset.reset(); }
  /** When the speech in this block (the next one in order) was begun. */
  begun(block: MicBlock, probs: readonly number[] | null, gate: number, speech: number): number { return block.endedAt === undefined ? block.at : this.onset.at(block, block.endedAt, probs, gate, speech); }
  /** Asks the VAD about this block (after those before it), then `route`s it; `probs` null: it could not say. */
  ask(vad: CallVad, block: MicBlock, route: (block: MicBlock, probs: readonly number[] | null) => void): void {
    const run = this.run;
    this.waiting++;
    this.queue = this.queue.then(() => vad.probe(block.samples, block.rate)).catch(() => null).then(probs => { this.waiting--; if (run === this.run) route(block, probs); }).catch(() => { /* one block lost; the next is heard as usual */ });
  }
}
