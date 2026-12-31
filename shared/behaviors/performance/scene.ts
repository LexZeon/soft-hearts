/**
 * 表演层 (I-290 step 1): a scene is a few beats; a beat moves some channels by a curve (./envelope.ts), each channel starting a little
 * after the one that leads it (PERFORMANCE_KNOBS.chain: eyes, then head, then chest, then the hips; hands a little late), with a seeded
 * variation so a repeat is never the same twice. The composer (`PerformanceScenes`) adds up every beat's channels: offsets a stage lays
 * over its own goals (rad, m). Pure: a clock and numbers, no three.js, no DOM.
 */
import { beatEnd, beatValue, type BeatShape } from './envelope';
import { PERFORMANCE_KNOBS } from './knobs';

export type ChainChannel = keyof typeof PERFORMANCE_KNOBS.chain;
/** What a scene moves (rad; `lateral` m, + = her left). */
export const BODY_KEYS = ['headPitch', 'headYaw', 'headRoll', 'chestPitch', 'chestYaw', 'chestRoll', 'lateral'] as const;
export type BodyKey = typeof BODY_KEYS[number];
export type BodyOffsets = Record<BodyKey, number>;
export const NO_BODY: Readonly<BodyOffsets> = Object.freeze({ headPitch: 0, headYaw: 0, headRoll: 0, chestPitch: 0, chestYaw: 0, chestRoll: 0, lateral: 0 });
const CHANNEL_OF: Readonly<Record<BodyKey, ChainChannel>> = { headPitch: 'head', headYaw: 'head', headRoll: 'head', chestPitch: 'chest', chestYaw: 'chest', chestRoll: 'chest', lateral: 'hips' };

/** A small deterministic generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = (Math.floor(Math.abs(seed) * 2 ** 31) ^ 0x9e3779b9) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 1 ± share, from the generator. */
export const vary = (random: () => number, share: number) => 1 + share * (2 * random() - 1);

/** How late a channel moves (s): the chain's lag, scaled (a sleepy mood comes half a beat later). */
export function lagOf(channel: ChainChannel, scale = 1): number { return Math.max(0, PERFORMANCE_KNOBS.chain[channel] * (Number.isFinite(scale) ? scale : 1)); }

export interface SceneBeat {
  /** Seconds after the scene starts. */
  at: number;
  shape: BeatShape;
  /** Where each channel goes at the curve's full value. */
  to: Partial<BodyOffsets>;
}

interface Playing { id: number; start: number; beats: SceneBeat[]; lagScale: number }

export class PerformanceScenes {
  private t = 0;
  private nextId = 1;
  private playing: Playing[] = [];

  get active(): boolean { return this.playing.length > 0; }
  get clock(): number { return this.t; }

  /** Starts a scene now; returns its id. `lagScale` stretches the chain (mood). */
  play(beats: readonly SceneBeat[], lagScale = 1): number {
    const id = this.nextId++;
    this.playing.push({ id, start: this.t, beats: beats.map(b => ({ ...b, shape: { ...b.shape } })), lagScale });
    return id;
  }

  /** Everything (or one scene) eases back from where it is: each beat's hold ends now (its release curve plays). Nothing is cut. */
  release(id?: number): void {
    for (const scene of this.playing) if (id === undefined || scene.id === id) for (const beat of scene.beats) {
      const since = this.t - scene.start - beat.at - (beat.shape.anticipation ? beat.shape.anticipationS ?? 0 : 0);
      beat.shape.hold = Math.max(0, Math.min(beat.shape.hold, since));
    }
  }

  /** Hard clear (the model went away): nothing carries over. */
  reset(): void { this.playing = []; this.t = 0; }

  /** Advances the clock and returns the summed offsets. */
  frame(dt: number): BodyOffsets {
    this.t += Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    const out: BodyOffsets = { ...NO_BODY };
    this.playing = this.playing.filter(scene => scene.beats.some(beat => this.t - scene.start - beat.at <= beatEnd(beat.shape) + lagOf('hips', scene.lagScale) + 1e-9));
    for (const scene of this.playing) for (const beat of scene.beats) for (const key of BODY_KEYS) {
      const to = beat.to[key];
      if (!to) continue;
      const channel = CHANNEL_OF[key], arrive = PERFORMANCE_KNOBS.arrive[channel];
      const shape = arrive === 1 || !Number.isFinite(arrive) || arrive <= 0 ? beat.shape : { ...beat.shape, rise: beat.shape.rise * arrive };
      out[key] += to * beatValue(this.t - scene.start - beat.at - lagOf(channel, scene.lagScale), shape);
    }
    return out;
  }
}
