/**
 * How far her movement lands from the beat (I-055, docs/claude/2026-12-23-music-body.md): a synthetic song (tests/helpers/music-fixtures.ts, no
 * real recording) → the capture's analysers (listen-audio.ts) → WindowMusic exactly as the companion window runs it, one display frame at a time
 * (a sample reaches her `transportMs` after it was read, as through the host) → what `write()` puts on her head and body per frame → every
 * low point against the song's own nearest true beat. Bones are stand-ins, so this measures the music's part alone.
 */
import { Bone } from 'three';
import { loadMusicForEngine, type MusicEnergySample } from '../../src/stage';
import type { MoodView } from '../../shared/mood';
import type { MusicSettings } from '../../shared/senses';
import { WindowMusic, type WindowMusicEnv } from '../../src/unbound/window-mode/window-music';
import type { UnderPort } from '../../src/unbound/window-mode/window-under-layer';
import { faceView } from './window-face-fixture';
import { analyserSamples } from './listen-audio';
import { structuredSong, type SongKind, type StructuredSong } from './music-fixtures';

export interface WrittenFrame { t: number; head: number[]; chest: number[]; center: number[]; lift: number; side: number; reason: string | null; presence: string }
export interface MusicWriteRun { song: StructuredSong; frames: WrittenFrame[]; beats: number[]; music: WindowMusic }

export const quietEnv = (view: MoodView | null, over: Partial<WindowMusicEnv> = {}): WindowMusicEnv => ({ view, shown: true, speaking: false, adjusting: false,
  behaviorBlocked: false, touched: false, manualHead: false, asleep: false, ...over });

/** The faces the song reactions ask for go nowhere here. */
export const noFace = () => ({ performPick: () => null, setTint: () => {} });

export async function musicWriteRun(kind: SongKind | StructuredSong, options: { fps?: number; settings?: Partial<MusicSettings>; view?: MoodView; seed?: number; seconds?: number;
  transportMs?: number; env?: (t: number) => Partial<WindowMusicEnv>; tail?: number; ended?: () => void; prepare?: (music: WindowMusic) => void; each?: (t: number, music: WindowMusic) => void } = {}): Promise<MusicWriteRun> {
  const song = typeof kind === 'string' ? structuredSong(kind, options.seed ?? 77) : kind, fps = options.fps ?? 60, view = options.view ?? faceView({ primary: 'playful', companion: null });
  const samples: MusicEnergySample[] = analyserSamples(song.pcm, { offset: 1000 }), transport = (options.transportMs ?? 8) / 1000;
  let clock = 0;
  const music = new WindowMusic({ face: noFace as never, hasFace: () => false, now: () => clock * 1000, wall: () => 1_700_000_000_000 + clock * 1000, ended: options.ended });
  options.prepare?.(music);
  music.load(await loadMusicForEngine());
  music.setSettings(options.settings ?? {});
  music.setEnabled(true);
  const center = new Bone(), chest = new Bone(), head = new Bone();
  music.attach({ center, chest, head, height: 20 });
  const frames: WrittenFrame[] = [], until = Math.min(options.seconds ?? Infinity, song.pcm.length / 48_000 + (options.tail ?? 0));
  let next = 0;
  for (let i = 0; i / fps < until; i++) {
    const t = clock = i / fps, now: WrittenFrame = { t, head: [0, 0, 0], chest: [0, 0, 0], center: [0, 0, 0], lift: 0, side: 0, reason: null, presence: '' };
    while (next < samples.length && samples[next]!.time - 1000 + transport <= t) music.setSample(samples[next++]);
    music.frame(i ? 1 / fps : 0, quietEnv(view, options.env?.(t)));
    const port: UnderPort = {
      blend: () => {}, move: (bone, x, y) => { if (bone === center) { now.lift += y; now.side += x; } },
      rotate: (bone, x, y, z) => { const to = bone === head ? now.head : bone === chest ? now.chest : bone === center ? now.center : null; if (to) { to[0]! += x; to[1]! += y; to[2]! += z; } },
    };
    music.write(port);
    now.reason = music.yieldReason; now.presence = music.presence().music;
    frames.push(now);
    options.each?.(t, music);
  }
  const beat = 60 / song.bpm, last = song.sections.at(-1)!.to, beats: number[] = [];
  for (let k = 0; k * beat < last; k++) beats.push(k * beat);
  return { song, frames, beats, music };
}

export interface Landing { n: number; /** ms, + = late */ median: number; /** ms: the middle error whatever its sign, and the 90th percentile */ abs: number; p90: number; within50: number }

/** The local maxima of `pick` (deep enough: `prominence` of the range) between `from` and `to`, each against the nearest true beat. */
export function landings(run: MusicWriteRun, pick: (f: WrittenFrame) => number, from: number, to: number, prominence = 0.25): Landing {
  const inside = run.frames.filter(f => f.t >= from && f.t < to), v = inside.map(pick);
  const range = Math.max(...v) - Math.min(...v), errors: number[] = [];
  let low = Infinity;
  for (let i = 1; i + 1 < v.length; i++) {
    low = Math.min(low, v[i]!);
    if (!(v[i]! >= v[i - 1]! && v[i]! > v[i + 1]!) || v[i]! - low < prominence * range || range < 1e-5) continue;
    // The top between the frames (a parabola through three), so the frame rate does not round it.
    const a = v[i - 1]!, b = v[i]!, c = v[i + 1]!, d = a - 2 * b + c, at = inside[i]!.t + (d ? 0.5 * (a - c) / d : 0) * (inside[i + 1]!.t - inside[i]!.t);
    const nearest = run.beats.reduce((best, x) => Math.abs(x - at) < Math.abs(best - at) ? x : best, Infinity);
    errors.push((at - nearest) * 1000); low = v[i]!;
  }
  const sorted = [...errors].sort((a, b) => a - b), abs = errors.map(Math.abs).sort((a, b) => a - b), at = (list: number[], q: number) => list.length ? list[Math.min(list.length - 1, Math.floor(q * list.length))]! : NaN;
  return { n: errors.length, median: at(sorted, 0.5), abs: at(abs, 0.5), p90: at(abs, 0.9), within50: abs.filter(e => e <= 50).length / Math.max(1, abs.length) };
}
export const describeLanding = (l: Landing) => `${l.n} 下 · 中位 ${l.median.toFixed(0)} ms · 绝对中位 ${l.abs.toFixed(0)} · p90 ${l.p90.toFixed(0)} · ±50 ms 内 ${(l.within50 * 100).toFixed(0)}%`;
