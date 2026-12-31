/**
 * How loud her voice plays at 100% volume, before and after the leveler + limiter (2026-12-14, docs/claude/2026-12-14-call-volume.md).
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/voice-loudness-measure.ts [folder-with-pcm ...]
 * Reads 24 kHz mono s16le .pcm files read-only (the call fillers a paid voice left in a profile are real provider output), plus her instrument voice
 * synthesized here and a speech-like test signal. Prints numbers only (LUFS, peak dBFS); nothing is written or copied.
 * Each file is fed in 100 ms pieces through the same LoudnessFollower the player uses, files of one folder as consecutive readings.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LoudnessFollower } from '../../src/voice/loudness/follower';
import { integratedLufs, samplePeak, toDb } from '../../src/voice/loudness/k-weighting';
import { limit } from '../../src/voice/loudness/limiter';
import { INSTRUMENTS, synthesizeInstrumentVoice } from '../../src/voice/instrument';

interface Row { name: string; beforeLufs: number; beforePeak: number; afterLufs: number; afterPeak: number }
const fmt = (n: number) => Number.isFinite(n) ? Math.round(n * 10) / 10 : -99;

/** Through the leveler in `piece`-sample chunks, then the limiter (what reaches the destination at volume 1, no duck). */
export function played(samples: Float32Array, rate: number, follower: LoudnessFollower, piece = Math.round(rate / 10)): Float32Array {
  follower.beginReading();
  const out = new Float32Array(samples.length);
  for (let at = 0; at < samples.length; at += piece) {
    const chunk = follower.apply(samples.subarray(at, Math.min(samples.length, at + piece)), rate);
    for (let i = 0; i < chunk.length; i++) out[at + i] = limit(chunk[i]);
  }
  return out;
}

export function row(name: string, samples: Float32Array, rate: number, follower: LoudnessFollower): Row {
  const after = played(samples, rate, follower);
  return { name, beforeLufs: fmt(integratedLufs(samples, rate)), beforePeak: fmt(toDb(samplePeak(samples))), afterLufs: fmt(integratedLufs(after, rate)), afterPeak: fmt(toDb(samplePeak(after))) };
}

/** A speech-like signal: a 130 Hz voice with formant-ish partials, syllable-shaped bursts and pauses. */
export function speechLike(seconds: number, rate: number, level: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate, syllable = Math.max(0, Math.sin(2 * Math.PI * 3.2 * t)) ** 1.5, phrase = (t % 2.4) < 1.9 ? 1 : 0.02;
    let v = 0; for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * 130 * h * t) / h ** 0.9;
    out[i] = v * 0.3 * syllable * phrase * level;
  }
  return out;
}

function main(): void {
  const rows: Row[] = [];
  for (const dir of process.argv.slice(2)) {
    const follower = new LoudnessFollower();
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const byFolder = new Map<string, string[]>();
    for (const file of walk(dir).filter(f => f.endsWith('.pcm'))) byFolder.set(path.dirname(file), [...(byFolder.get(path.dirname(file)) ?? []), file]);
    let n = 0;
    for (const [folder, files] of byFolder) {
      const set = new LoudnessFollower();
      const label = `voice${++n}`;
      files.sort().forEach(file => {
        const buffer = fs.readFileSync(file), view = new DataView(buffer.buffer, buffer.byteOffset, buffer.length & ~1);
        const samples = new Float32Array(view.byteLength / 2);
        for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
        rows.push(row(`${label}/${path.basename(file, '.pcm')}`, samples, 24000, set));
      });
      void folder;
    }
    void follower;
  }
  const instrument = new LoudnessFollower();
  for (const kind of INSTRUMENTS) {
    let speech;
    try { speech = synthesizeInstrumentVoice('今天天气真好，我们一起去散步吧。', { instrument: kind }); } catch { continue; }
    rows.push(row(`instrument/${kind}`, speech.pcm, speech.sampleRate, instrument));
  }
  const synthetic = new LoudnessFollower();
  for (const level of [0.1, 0.25, 0.6]) rows.push(row(`speech-like x${level}`, speechLike(6, 24000, level), 24000, synthetic));
  console.table(rows);
  for (const set of [...new Set(rows.map(r => r.name.split('/')[0]))].filter(n => n.startsWith('voice'))) {
    const own = rows.filter(r => r.name.startsWith(set + '/')), mean = (pick: (r: Row) => number) => fmt(own.reduce((x, r) => x + pick(r), 0) / own.length);
    console.log(set, `n=${own.length}`, 'mean LUFS before', mean(r => r.beforeLufs), 'after', mean(r => r.afterLufs), '| max peak before', fmt(Math.max(...own.map(r => r.beforePeak))), 'after', fmt(Math.max(...own.map(r => r.afterPeak))));
  }
  const avg = (pick: (r: Row) => number, filter: (r: Row) => boolean) => { const r = rows.filter(filter); return r.length ? fmt(r.reduce((a, x) => a + pick(x), 0) / r.length) : NaN; };
  for (const [label, filter] of [['voices (provider files)', (r: Row) => r.name.startsWith('voice')], ['instrument', (r: Row) => r.name.startsWith('instrument')]] as const) {
    if (!rows.some(filter)) continue;
    console.log(label, 'mean LUFS before', avg(r => r.beforeLufs, filter), 'after', avg(r => r.afterLufs, filter), '| max peak before', fmt(Math.max(...rows.filter(filter).map(r => r.beforePeak))), 'after', fmt(Math.max(...rows.filter(filter).map(r => r.afterPeak))));
  }
}
if (process.argv[1] && /voice-loudness-measure/.test(process.argv[1])) main();
