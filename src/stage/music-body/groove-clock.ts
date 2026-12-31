/**
 * Where the beat is, for a body that has to come down ON it (I-055). The dance's loop never looked at the beat (it ran at the last gaps between
 * drum hits), so her low point sat anywhere: 126-175 ms off in the middle on the synthetic songs, 300 being the worst a beat can be missed by.
 *
 * Here: every hit that has a low or a middle part says "the beat is here"; a hit is timed by the weight of its rise over the two reads it falls
 * across (finer than one read). A phase-locked loop follows them in time and, a little, in tempo; when the hits agree with each other on
 * another place (the drums came back half a beat away), it moves there. `shown` is the beat she moves by: it runs at the tempo and only ever
 * catches up at a bounded rate, so the picture never jumps. Without hits it goes on by itself for a while (a break) and the lock fades.
 *
 * The tempo's first guess is the music layer's (music-likeness.ts `period`). Pure; times are the capture's own seconds.
 */
import type { MusicEnergySample } from '../music-dance';
import { onsetDelta } from '../../../shared/senses';
import { foldPeriod } from '../music-react/beat-clock';
import { MUSIC_BODY_KNOBS } from './knobs';

/** Hits closer than this are one (s), and how long the evidence for a place is remembered (s). */
const ONE_HIT_S = 0.12, MEMORY_S = 5;
/** The loop: how much of a hit's error is taken in time and in tempo. */
const PHASE_GAIN = 0.18, TEMPO_GAIN = 0.02;
/** The low band's rise (dB) of an ordinary kick, and how much a middle-band hit (a snare) says about the beat. */
const FULL_DB = 9, MIDDLE = 0.35;
/** With no beat to be heard (pads), her slow sway keeps a pace of its own (s). */
const FREE_S = 0.75;
/** Hits this much together count as one beat (0..1). */
const AGREE = 0.72;
const wrap = (x: number): number => x - Math.round(x);
const clamp = (x: number, lo = 0, hi = 1): number => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo;

/** How much each band rose from one read to the next (dB): the capture's onset counters, or the levels themselves where a capture has none. */
export function bandRise(now: MusicEnergySample, last: MusicEnergySample): { low: number; mid: number; high: number } {
  const db = (a: number, b: number) => Math.max(0, 20 * Math.log10(Math.max(1e-4, a) / Math.max(1e-4, b)));
  const of = (a: number | undefined, b: number | undefined, x: number, y: number) => { const d = onsetDelta(a, b); return Number.isFinite(d) ? d : db(x, y); };
  return { low: of(now.onsetLow, last.onsetLow, now.low, last.low), mid: of(now.onsetMid, last.onsetMid, now.mid, last.mid), high: of(now.onsetHigh, last.onsetHigh, now.high, last.high) };
}

export class GrooveClock {
  private period = 0;
  private triedAt = -Infinity;
  /** The last hits and their weight. */
  private hits: { t: number; w: number }[] = [];
  /** The pace of what she shows: the beat's as far as it is sure of it, else an even one of its own; eased. */
  private pace = FREE_S;
  /** The strongest hit lately: a lighter one between two kicks says little about where the beat is. */
  private peak = 0;
  /** A beat's time and its number. */
  private at = Number.NaN;
  private count = 0;
  private last: MusicEnergySample | null = null;
  private rise: { from: number; sum: number; when: number } | null = null;
  private z = { x: 0, y: 0, w: 0, t: Number.NaN };
  /** The beat she moves by, in beats (whole = on the beat). */
  private beat = 0;

  get beatS(): number { return this.period; }
  /** How long a beat of what she shows is now (s). */
  get paceS(): number { return this.pace; }
  /** The beat she moves by now: whole numbers are beats. */
  get shown(): number { return this.beat; }
  /** 0..1: how sure it is of the beat (the hits agree, and there were enough of them lately). */
  lock(now: number): number {
    const { x, y, w, t } = this.z;
    if (!this.period || !(w > 0) || !Number.isFinite(this.at)) return 0;
    const fade = Math.exp(-Math.max(0, now - t) / MEMORY_S), together = Math.hypot(x, y) / w;
    return clamp((together - 0.35) / 0.35) * clamp(w * fade / 1.1 - 0.2);
  }

  /**
   * The tempo the music layer hears now (s per beat, 0: none). It flips between a beat, two, three and one and a half of them while the song
   * stays the same, so it only offers tempos; the hits themselves say which one they fall on, and a tempo they agree on is kept.
   */
  hear(period: number): void {
    const p = foldPeriod(period), now = this.last?.time ?? Number.NaN;
    if (!p) return;
    if (!this.period) { this.period = p; return; }
    if (now - this.triedAt < 0.5) return;
    this.triedAt = now;
    if (this.agree(this.period, now) >= AGREE) return;
    for (const to of [p, p / 1.5, p * 1.5]) {
      if (to < 0.35 || to > 1.05 || Math.abs(to - this.period) <= 0.03 * this.period || this.agree(to, now) < AGREE) continue;
      this.period = to; this.at = Number.NaN; this.z = { x: 0, y: 0, w: 0, t: Number.NaN };
      return;
    }
  }
  /** 0..1: how well the last hits fall on one place of a beat of `p` seconds (0 with too few to tell). */
  private agree(p: number, now: number): number {
    let x = 0, y = 0, w = 0, n = 0;
    for (const hit of this.hits) {
      const age = now - hit.t, k = age < 9 ? hit.w * Math.exp(-age / MEMORY_S) : 0;
      if (!(k > 0)) continue;
      x += k * Math.cos(2 * Math.PI * age / p); y += k * Math.sin(2 * Math.PI * age / p); w += k; if (hit.w > 0.3) n++;
    }
    return n >= 4 ? Math.hypot(x, y) / w : 0;
  }

  sample(sample: MusicEnergySample): void {
    const last = this.last;
    if (!Number.isFinite(sample.time) || (last && sample.time <= last.time)) { if (last && sample.time < last.time - 0.5) this.reset(); return; }
    this.last = sample;
    if (!last) return;
    const { low, mid } = bandRise(sample, last);
    const value = clamp(low / FULL_DB, 0, 1.4) + MIDDLE * clamp(mid / 12, 0, 1);
    const strong = value >= 0.25 && sample.rms >= 0.004;
    if (this.rise && (!strong || sample.time - this.rise.from > 0.075)) { this.hit(this.rise.when / this.rise.sum, this.rise.sum); this.rise = null; if (!strong) return; }
    if (!strong) return;
    // The rise happened between the two reads: its middle.
    const when = (sample.time + last.time) / 2;
    if (!this.rise) { if (Number.isFinite(this.z.t) && when - this.z.t < ONE_HIT_S) return; this.rise = { from: sample.time, sum: value, when: when * value }; }
    else { this.rise.sum += value; this.rise.when += when * value; }
  }

  private hit(time: number, weight: number): void {
    const z = this.z;
    this.peak = Math.max(weight, this.peak * (Number.isFinite(z.t) ? Math.exp(-(time - z.t) / 12) : 1));
    const w = (weight / this.peak) ** 2;
    this.hits.push({ t: time, w });
    if (this.hits.length > 40) this.hits.shift();
    if (!this.period) { z.t = time; return; }
    if (!Number.isFinite(this.at)) { this.at = time; z.t = time; z.x = w; z.y = 0; z.w = w; return; }
    const k = Number.isFinite(z.t) ? Math.exp(-(time - z.t) / MEMORY_S) : 0;
    this.roll(time);
    let error = wrap((time - this.at) / this.period);
    z.x = z.x * k + w * Math.cos(2 * Math.PI * error); z.y = z.y * k + w * Math.sin(2 * Math.PI * error); z.w = z.w * k + w; z.t = time;
    // The hits agree with each other, on another place than the clock's: go there (what she shows catches up smoothly).
    const place = Math.atan2(z.y, z.x) / (2 * Math.PI);
    if (Math.abs(place) > 0.15 && z.w > 1.8 && Math.hypot(z.x, z.y) / z.w > 0.6) { this.at += place * this.period; const r = Math.hypot(z.x, z.y); z.x = r; z.y = 0; error = wrap(error - place); }
    if (Math.abs(error) > 0.25) return; // an off-beat hit: evidence, not a correction
    this.at += PHASE_GAIN * w * error * this.period;
    this.period = clamp(this.period * (1 + TEMPO_GAIN * w * error), 0.35, 1.05);
  }

  /** Keeps `at` the beat nearest before or at `time`. */
  private roll(time: number): void { const n = Math.floor((time - this.at) / this.period + 0.5); if (n) { this.at += n * this.period; this.count += n; } }

  /** One frame: `now` in capture seconds, `lead` seconds ahead of it is what she should be showing. `unseen`: nothing of it is on her, so it may go straight there. */
  frame(dt: number, now: number, lead: number, unseen: boolean): void {
    if (!(dt > 0)) return;
    const sure = Number.isFinite(now) ? this.lock(now) : 0;
    this.pace += ((this.period || FREE_S) * sure + FREE_S * (1 - sure) - this.pace) * (1 - Math.exp(-dt / 0.4));
    this.beat += dt / this.pace;
    if (!this.period || !Number.isFinite(this.at) || !Number.isFinite(now)) return;
    const target = this.count + (now + lead - this.at) / this.period;
    if (unseen) { this.beat = target; this.pace = this.period; return; }
    const d = wrap(target - this.beat), most = MUSIC_BODY_KNOBS.beat.slew * sure * dt; // whole beats of difference do not show; which side she is on does not change
    this.beat += Math.max(-most, Math.min(most, d * Math.min(1, 5 * dt)));
  }

  reset(): void {
    this.period = this.peak = 0; this.triedAt = -Infinity; this.hits = []; this.pace = FREE_S; this.at = Number.NaN; this.count = 0; this.last = null; this.rise = null;
    this.z = { x: 0, y: 0, w: 0, t: Number.NaN }; this.beat = 0;
  }
}
