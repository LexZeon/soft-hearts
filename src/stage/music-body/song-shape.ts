/**
 * Where the song is, as continuous numbers (never names: it cannot know "a chorus"): how much is going on (`drive`), a quiet stretch
 * (`quiet`), and three moments: it rose, one heavy hit, it ended. From the capture's samples only; no sound is kept. Pure.
 *
 * `drive` compares the level now with the loudest this song has been, and how many beats carry a low hit. At first there is
 * nothing to compare with, so it leaves room for something louder (headroomDb): she listens herself into a song before she lets go.
 */
import type { MusicEnergySample } from '../music-dance';
import { bandRise } from './groove-clock';
import { MUSIC_BODY_KNOBS } from './knobs';

const SOUND = 0.004;
const clamp = (x: number, lo = 0, hi = 1): number => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo;
const ease = (x: number): number => { const t = clamp(x); return t * t * (3 - 2 * t); };

export interface SongMoments { rose: number; hit: number; ended: boolean }

export class SongShape {
  /** 0..1. */
  drive = 0;
  quiet = 0;
  /** Seconds of sound heard in this song, and of silence now. */
  heardS = 0;
  silentS = 0;
  private last: MusicEnergySample | null = null;
  private level = Number.NaN;
  private slow = Number.NaN;
  private high = Number.NaN;
  private room = 1;
  private drumS = 0;
  private kicks = 0;
  private lastKick = -Infinity;
  /** The loudest the low band has been lately: a rise out of near silence is not a kick. */
  private thump = 0;
  private usual = 0;
  private hits = 0;
  private before = 0;
  private sinceRise = Infinity;
  private sinceHit = Infinity;
  private rose = 0;
  private hitNow = 0;
  private endedOnce = false;

  sample(sample: MusicEnergySample, beatS: number): void {
    const last = this.last;
    if (!Number.isFinite(sample.time) || (last && sample.time <= last.time)) { if (last && sample.time < last.time - 0.5) this.reset(); return; }
    this.last = sample;
    const dt = last ? Math.min(0.25, sample.time - last.time) : 1 / 30;
    if (sample.rms < SOUND) return;
    if (this.silentS > 3) this.reset(sample); // another song
    this.silentS = 0; this.endedOnce = false; this.heardS += dt;
    const db = 20 * Math.log10(Math.max(1e-5, sample.rms)), follow = (s: number) => 1 - Math.exp(-dt / s);
    if (!Number.isFinite(this.level)) { this.level = this.slow = this.high = db; }
    this.level += (db - this.level) * follow(0.4);
    // The loudest so far, forgotten over a minute.
    // Louder than its own last seconds, with the drums in for a while already: that is the stretch she kept room for (the drums' first entry is not).
    this.slow += (this.level - this.slow) * follow(6); if (this.kicks > 0.4) this.drumS += dt;
    if (this.drumS > 8 && this.level - this.slow > 1.7) this.room = 0;
    this.high = Math.max(this.level + this.room * MUSIC_BODY_KNOBS.song.headroomDb * (1 - ease(this.heardS / 60)), this.high + (this.level - this.high) * follow(60));
    const { low: a, mid: b, high: c } = last ? bandRise(sample, last) : { low: 0, mid: 0, high: 0 };
    const beat = beatS > 0 ? beatS : 0.55;
    this.kicks *= Math.exp(-dt / (4 * beat)); this.sinceHit += dt;
    this.thump = Math.max(sample.low, this.thump * Math.exp(-dt / 20));
    if (a > 6 && sample.low > 0.4 * this.thump && sample.time - this.lastKick > 0.14) { this.kicks += 0.25; this.lastKick = sample.time; } // 1 with one on every beat
    // One heavy hit: all bands together, louder than it was, well over the usual hit.
    const all = (a + 0.7 * b + 0.7 * c) * Math.max(0.2, sample.rms / Math.max(1e-4, Math.pow(10, this.level / 20)));
    if (all > 4) {
      const k = MUSIC_BODY_KNOBS.song;
      if (this.hits >= 8 && all > k.hitTimes * this.usual && this.sinceHit > k.hitGapS) { this.hitNow = clamp(all / Math.max(1, this.usual) / (2 * k.hitTimes), 0.5, 1); this.sinceHit = 0; }
      this.usual += (Math.min(all, 2 * Math.max(4, this.usual)) - this.usual) * (this.hits < 8 ? 1 / (this.hits + 1) : 0.08); this.hits++;
    }
  }

  frame(dt: number): SongMoments {
    const k = MUSIC_BODY_KNOBS.song, out: SongMoments = { rose: 0, hit: this.hitNow, ended: false };
    this.hitNow = 0;
    if (!(dt > 0) || !this.last) return out;
    this.silentS += dt;
    const sounding = this.silentS < k.endS;
    const level = Number.isFinite(this.level) ? clamp(1 - (this.high - this.level) / k.rangeDb) : 0;
    const want = sounding ? k.levelShare * level + (1 - k.levelShare) * clamp(this.kicks) : 0;
    this.drive += (want - this.drive) * (1 - Math.exp(-dt / k.followS));
    const still = sounding ? ease((k.quietUnder - want) / 0.14) * ease((0.55 - this.kicks) / 0.35) : 0;
    this.quiet += (still - this.quiet) * (1 - Math.exp(-dt / 0.7));
    // It rose: well over where it was a few seconds ago.
    this.before += (this.drive - this.before) * (1 - Math.exp(-dt / 2.5)); this.sinceRise += dt;
    this.rose = this.drive - this.before;
    if (sounding && this.rose > k.riseBy && this.sinceRise > k.riseGapS && this.heardS > 4) { this.sinceRise = 0; out.rose = clamp(this.rose / (2 * k.riseBy), 0.5, 1); }
    if (!sounding && !this.endedOnce && this.heardS >= k.endAfterS) { this.endedOnce = true; out.ended = true; }
    return out;
  }

  reset(keep: MusicEnergySample | null = null): void {
    this.drive = this.quiet = this.heardS = this.silentS = this.kicks = this.usual = this.hits = this.before = this.rose = this.hitNow = 0;
    this.drumS = this.thump = 0; this.room = 1; this.level = this.slow = this.high = Number.NaN; this.lastKick = -Infinity; this.sinceRise = this.sinceHit = Infinity; this.endedOnce = false; this.last = keep;
  }
}
