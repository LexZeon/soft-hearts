/**
 * 2026-12-14: the live leveler for her reading.
 *
 * The cloud voices (Drama 3, Bailian) and her instrument voice come in at whatever size the provider chose; the volume slider only scaled
 * that. This follows one reading's PCM as it arrives, chunk by chunk: it measures the loudness of the speaking parts (K-weighted, 100 ms
 * blocks, silence and breaths left out), keeps the last readings as a starting point, and answers with the gain that brings the
 * reading to VOICE_LOUDNESS_KNOBS.targetLufs. `apply()` scales one chunk (ramping from the previous chunk's gain, so a change is never a
 * step). The slider and the duck come after it, the limiter (./limiter.ts, in the output bus) catches the peaks it raised.
 * Pure: samples in, samples out. Any voice, any language: nothing here knows words or providers.
 */
import { VOICE_LOUDNESS_KNOBS, type VoiceLoudnessKnobs } from '../../../shared/behaviors/voice-loudness/knobs';
import { KWeighter, lufsOfPower, scanSamples } from './k-weighting';

/** Blocks quieter than this are silence or hiss, not speech. */
const ABSOLUTE_GATE_LUFS = -55;
/** Within a reading, a block this far below the speaking mean is a breath or a tail, not speech. */
const RELATIVE_GATE_LU = 12;
/** Speech needed before a reading's own numbers are believed on their own (without a starting point). */
const OWN_MIN_MS = 100;
const BLOCK_MS = 100;

export interface LoudnessReading {
  /** The speaking part's loudness so far (LUFS), or null before any speech was heard. */
  lufs: number | null;
  /** The gain now applied (linear). */
  gain: number;
}

export class LoudnessFollower {
  private weigher: KWeighter | null = null;
  private blockSize = 0; private blockSum = 0; private blockCount = 0;
  private power = 0; private speechMs = 0; private peak = 0;
  private prior = { power: 0, ms: 0, peak: 0 };
  private gain = 1;
  /** Gain is only ever chosen from numbers; nothing is kept of the audio. */
  constructor(private readonly knobs: VoiceLoudnessKnobs = VOICE_LOUDNESS_KNOBS) { this.reach = this.limitedReach; }
  private reach: number;
  private get limitedReach(): number { return Math.pow(10, this.knobs.peakReachDb / 20) * this.knobs.ceiling; }

  /** The most any sample may reach after the gain: past full scale only where a limiter follows (no argument), otherwise `reach` (1). */
  setReach(reach?: number): void { this.reach = reach === undefined ? this.limitedReach : Math.max(0.1, Number.isFinite(reach) ? reach : 1); }

  /** A new reading starts: what this one heard becomes the starting point (weighted by how much speech it was), the rest resets. */
  beginReading(): void {
    if (this.speechMs > 0) {
      const memory = Math.max(1, this.knobs.memoryMs);
      const ms = Math.min(this.speechMs, memory), ownPower = this.power / this.speechMs;
      // The older starting point fades in favour of the newer reading, as far as the new reading is long.
      const oldMs = Math.min(this.prior.ms, Math.max(0, memory - ms));
      const total = ms + oldMs;
      this.prior = { power: (ownPower * ms + this.prior.power * oldMs) / total, ms: total, peak: Math.max(this.peak, this.prior.peak * 0.9) };
    }
    this.weigher = null; this.blockSum = 0; this.blockCount = 0; this.power = 0; this.speechMs = 0; this.peak = 0;
    this.gain = this.prior.ms > 0 ? this.targetGain() : 1;
  }

  /** The state for a reading (numbers only), for tests and the journal. */
  reading(): LoudnessReading {
    const estimate = this.estimate();
    return { lufs: estimate === null ? null : lufsOfPower(estimate), gain: this.gain };
  }

  /** Measures the chunk, updates the gain, and returns the chunk scaled (a new array; `samples` is left as it was). */
  apply(samples: Float32Array, rate: number): Float32Array {
    if (!this.knobs.enabled || !samples.length || !(rate > 0)) return samples;
    const finite = this.measure(samples, rate);
    const target = this.targetGain();
    // The peak guard always wins: no sample may pass `reach`, whatever the previous gain was. A fall to protect the ears is immediate;
    // only a rise is slew-limited (c591 item 1: after a quiet reading the gain sat near +18 dB, and a loud first chunk came out 7.85x full scale).
    const cap = this.peakCap(), from = Math.min(this.gain, cap);
    // At most slewDb of change per 100 ms of sound, in either direction, as a ramp across the chunk (c591 item 2: a whole sentence in one
    // chunk used to take its 16 dB in the first 50 ms). The speed of the ramp is the same however the sound is cut; where it is heading is not:
    // a chunk is measured whole before it is levelled, so a loud half inside one chunk is known from its first sample (by design, c592 item 4),
    // and beginReading() starts the next reading at the earlier readings' target, not at the gain the last chunk had slewed to (c592 item 2;
    // the peak guard still caps a loud first chunk).
    const ratio = Math.pow(10, Math.max(0.1, this.knobs.slewDb) / (0.1 * rate) / 20), step = target >= from ? ratio : 1 / ratio;
    let g = from;
    if (finite && from === 1 && target === 1 && cap >= 1) return samples;
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      if (g !== target) { g *= step; if (step > 1 ? g > target : g < target) g = target; }
      const x = samples[i];
      out[i] = x - x === 0 ? x * (g > cap ? cap : g) : 0; // a non-finite sample (NaN, Infinity) is silence, never a number the guard cannot bound (c592 item 3)
    }
    this.gain = Math.min(g, cap);
    return out;
  }

  private estimate(): number | null {
    const memory = this.prior.ms, own = this.speechMs;
    if (own + memory < (memory > 0 ? BLOCK_MS : OWN_MIN_MS)) return null;
    return (this.power + this.prior.power * memory) / (own + memory);
  }

  /** The most gain any sample of this reading may have: the peak reach over the loudest sample heard (this reading, or the starting point's). */
  private peakCap(): number {
    const peak = Math.max(this.peak, this.prior.peak);
    return peak > 0 ? this.reach / peak : Infinity;
  }

  /** The gain the numbers so far ask for (linear): the target loudness, within the boost and cut limits, never past the peak reach. */
  private targetGain(): number {
    const estimate = this.estimate();
    if (estimate === null) return 1;
    const wantDb = (this.knobs.targetLufs - lufsOfPower(estimate)) * Math.max(0, Math.min(1, this.knobs.pull)); // not all the way: her whisper stays lighter than her laugh
    let db = Math.max(-this.knobs.maxCutDb, Math.min(this.knobs.maxBoostDb, Number.isFinite(wantDb) ? wantDb : 0));
    const cap = this.peakCap();
    if (cap !== Infinity) db = Math.min(db, 20 * Math.log10(cap)); // may go below 0 dB: a hot voice is brought down to its reach
    return Math.pow(10, Math.max(-this.knobs.maxCutDb, db) / 20);
  }

  /** Measures the chunk; false when it held a non-finite sample (left out of the peak, and fed to the filter as silence). */
  private measure(samples: Float32Array, rate: number): boolean {
    if (!this.weigher || this.weigher.rate !== rate) { this.weigher = new KWeighter(rate); this.blockSize = Math.max(1, Math.round(rate * BLOCK_MS / 1000)); this.blockSum = 0; this.blockCount = 0; }
    const scan = scanSamples(samples);
    this.peak = Math.max(this.peak, scan.peak);
    const weigher = this.weigher;
    for (let i = 0; i < samples.length; i++) {
      const y = weigher.step(samples[i]);
      this.blockSum += y * y; this.blockCount++;
      if (this.blockCount < this.blockSize) continue;
      const power = this.blockSum / this.blockCount;
      this.blockSum = 0; this.blockCount = 0;
      const loud = lufsOfPower(power);
      if (loud < ABSOLUTE_GATE_LUFS) continue;
      const mean = this.speechMs > 0 ? this.power / this.speechMs : null;
      if (mean !== null && this.speechMs >= 3 * BLOCK_MS && loud < lufsOfPower(mean) - RELATIVE_GATE_LU) continue;
      this.power += power * BLOCK_MS; this.speechMs += BLOCK_MS;
    }
    return scan.finite;
  }
}

/** The loudness (LUFS) a reading would be played at after the leveler: used by tests and the measuring script. */
export const leveledLufs = (lufs: number, knobs: VoiceLoudnessKnobs = VOICE_LOUDNESS_KNOBS): number =>
  lufs + Math.max(-knobs.maxCutDb, Math.min(knobs.maxBoostDb, (knobs.targetLufs - lufs) * knobs.pull));
