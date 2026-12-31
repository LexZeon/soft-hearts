/**
 * One sample rate for all the sound of a capture (docs/claude/2026-12-27-call-seams.md). A microphone chosen or plugged in during a call goes on in the same
 * capture, with a sample rate of its own (a Bluetooth headset has 16 kHz where the built-in one has 48), so everything behind the microphone would hold pieces
 * of two rates and count them all by the last one. Here they become one before anybody counts samples. The first microphone's rate is kept, and its
 * sound passes untouched; never less than the recognizer's 16 kHz, or a poor first microphone would make every later one sound like it.
 */
const LEAST = 16_000;

export class OneRate {
  /** The capture's rate; null: nothing was heard yet. */
  private kept: number | null = null;
  private from = 0;
  /** Samples of the microphone in use not given on yet, and where in the first of them the next one begins. */
  private rest = new Float32Array(0);
  private phase = 0;

  get rate(): number { return this.kept ?? LEAST; }
  /** Another capture: its first microphone decides. */
  reset(): void { this.kept = null; this.from = 0; this.rest = new Float32Array(0); this.phase = 0; }

  /** This block at the capture's rate; what does not make a whole sample waits for the next block of the same microphone. */
  push(samples: Float32Array, rate: number): Float32Array {
    this.kept ??= Math.max(LEAST, rate);
    if (rate !== this.from) { this.from = rate; this.rest = new Float32Array(0); this.phase = 0; }
    if (rate === this.kept) return samples;
    const input = new Float32Array(this.rest.length + samples.length), ratio = rate / this.kept;
    input.set(this.rest); input.set(samples, this.rest.length);
    const output = new Float32Array(Math.max(0, Math.floor((input.length - this.phase) / ratio + 1e-6)));
    for (let i = 0; i < output.length; i++) output[i] = rate < LEAST ? between(input, this.phase + i * ratio) : mean(input, this.phase + i * ratio, this.phase + (i + 1) * ratio);
    const next = this.phase + output.length * ratio, whole = Math.min(input.length, Math.floor(next + 1e-6));
    this.rest = input.slice(whole); this.phase = Math.max(0, next - whole);
    return output;
  }
}

/** The mean of that stretch. Of a 16 kHz microphone in a 48 kHz capture it is the sample itself, three times: brought down to 16 kHz again it is what the microphone gave. */
function mean(input: Float32Array, start: number, end: number): number {
  let sum = 0; const stop = Math.min(end, input.length);
  for (let at = Math.floor(start); at < stop; at++) sum += input[at]! * (Math.min(stop, at + 1) - Math.max(start, at));
  return sum / (stop - start);
}
/** Below 16 kHz: on the line between two samples, as the clip was always made. */
function between(input: Float32Array, at: number): number {
  const left = Math.floor(at), part = at - left;
  return input[left]! * (1 - part) + input[Math.min(left + 1, input.length - 1)]! * part;
}
