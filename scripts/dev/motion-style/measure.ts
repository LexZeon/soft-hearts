// I-302 round 1 numbers (docs/claude/2026-12-15-i302-motion-style.md): every case on every model on the real window frame loop at 60 and
// 30 fps (tests/helpers/motion-style-run.ts), plus blinks and beats per minute from the pure rhythm and schedule with each case's factors.
// Writes <out>/numbers.json (default .local/motion-style) and prints a table. Heavy-ish (about two minutes): run it through the gate,
//   node scripts/dev/heavy.mjs --label motion-style -- node node_modules/tsx/dist/cli.mjs scripts/dev/motion-style/measure.ts [out]
import fs from 'node:fs';
import path from 'node:path';
import { Quaternion } from 'three';
import { STYLE_MODELS, styleHash, styleRun, type StyleFrame, type StyleRunOptions } from '../../../tests/helpers/motion-style-run';
import { surprises } from '../../../tests/helpers/unbound-window';
import { MEASURE_SCENE, QUIET, STYLE_CASES, TALKING } from './cases';
import { BlinkRhythm, blinkTempoOf, blinkTempoWithBase } from '../../../shared/behaviors/blink-rhythm/blink-rhythm';
import { SpeechBeatSchedule } from '../../../shared/behaviors/speech-beats/schedule';
import { motionStyleOf, setMotionJoinOn, setMotionStyleOn, styleOwn, type MotionFactors } from '../../../shared/behaviors/motion-style';
import { DEFAULT_MOOD_PARAMETERS } from '../../../shared/foundation/mood';
import { deriveDispositions } from '../../../shared/mood';

const out = path.resolve(process.argv[2] ?? '.local/motion-style');
fs.mkdirSync(out, { recursive: true });
const DEG = 180 / Math.PI, r = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Head: its small moves (RMS °, away from its own 1 s running average, so where she looks does not count) and how fast it moves on average (°/s). */
function head(all: readonly StyleFrame[], fps: number, [from, to]: [number, number]) {
  const qs = all.filter(f => f.t >= from && f.t <= to).map(f => f.head).filter((q): q is Quaternion => !!q);
  if (qs.length < 3) return { amp: 0, speed: 0 };
  const half = Math.round(fps / 2), mean = new Quaternion();
  let sum = 0, n = 0;
  for (let i = half; i < qs.length - half; i++) {
    mean.set(0, 0, 0, 0);
    for (let j = i - half; j <= i + half; j++) { const q = qs[j], k = Math.sign(q.dot(qs[i])) || 1; mean.x += q.x * k; mean.y += q.y * k; mean.z += q.z * k; mean.w += q.w * k; }
    mean.normalize(); sum += (qs[i].angleTo(mean) * DEG) ** 2; n++;
  }
  let path = 0; for (let i = 1; i < qs.length; i++) path += qs[i].angleTo(qs[i - 1]) * DEG;
  return { amp: Math.sqrt(sum / n), speed: path / ((qs.length - 1) / fps) };
}
/** Blinks per minute (quiet and speaking) from the pure rhythm with the case's factors over a happy mood, 20 minutes each. */
function blinksPerMinute(own: MotionFactors) {
  const per = (speaking: boolean) => {
    let s = 3; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const rhythm = new BlinkRhythm(random), tempo = blinkTempoWithBase(blinkTempoOf({ label: 'happy', arousal: 0.4 }), own);
    for (let i = 0; i < 60 * 60 * 20; i++) rhythm.frame(1 / 60, { tempo, speaking });
    return rhythm.counts.blinks / 20;
  };
  return { quiet: per(false), speaking: per(true), length: blinkTempoWithBase(blinkTempoOf({ label: 'happy', arousal: 0.4 }), own)!.lengthS };
}
/** Beats per minute when her words come faster than she can act them (read-aloud off, 60 beats at 60 places shown at once), and the gap of a performance-only reply. */
function beatsPerMinute(often: number) {
  const s = new SpeechBeatSchedule(); s.setDensity(often); s.begin('r', 'shown', 0);
  s.add('r', Array.from({ length: 60 }, (_, i) => ({ word: 'smile', at: i * 3 })) as never, 0); s.shown('r', 400, 0); s.done('r', 400, 0);
  let played = 0, last = 0; for (let t = 0; t <= 120_000 && played < 60; t += 10) { const n = s.due(t).length; if (n) { played += n; last = t; } }
  const p = new SpeechBeatSchedule(); p.setDensity(often); p.begin('p', 'shown', 0); p.add('p', [{ word: 'smile', at: 0 }, { word: 'nod', at: 1 }] as never, 0); p.performanceOnly('p', 0);
  const times: number[] = []; for (let t = 0; t <= 3000; t++) for (const _ of p.due(t)) times.push(t);
  return { flood: r(59 / (last / 60_000), 1), gapMs: times[1] - times[0] };
}

const results: Record<string, unknown> = {};
for (const model of STYLE_MODELS) for (const fps of [60, 30]) {
  const today = await styleRun(model, fps, MEASURE_SCENE.seconds, MEASURE_SCENE.script, { none: true });
  const todayHash = today.frames.map(styleHash), todaySurprise = Math.max(...surprises(today.frames.map(f => f.turns)).perFrame);
  for (const [id, c] of Object.entries(STYLE_CASES)) {
    const run = id === 'today' ? today : await styleRun(model, fps, MEASURE_SCENE.seconds, MEASURE_SCENE.script, c.options as StyleRunOptions);
    const quiet = head(run.frames, fps, QUIET), talking = head(run.frames, fps, TALKING), surprise = Math.max(...surprises(run.frames.map(f => f.turns)).perFrame);
    const identical = run.frames.every((f, i) => styleHash(f) === todayHash[i]);
    const inTalk = run.frames.filter(f => f.t >= TALKING[0] && f.t <= TALKING[1]);
    const speakingPitch = Math.max(...inTalk.map(f => Math.abs(f.goals.head.pitch) * DEG));
    const lateral = Math.max(...run.frames.map(f => Math.abs(f.goals.lateral))) * 1000;
    // Her mood's own smile (continuous expression) in the quiet stretch, after the shown warm smile has gone.
    const inQuiet = run.frames.filter(f => f.t >= QUIET[0] + 3 && f.t <= QUIET[1]);
    const smile = inQuiet.reduce((sum, f) => sum + f.goals.smile, 0) / Math.max(1, inQuiet.length);
    const tune = inTalk.reduce((sum, f) => sum + (f.tune ?? 1), 0) / Math.max(1, inTalk.length);
    results[`${model}@${fps}|${id}`] = { model, fps, case: id, identical, quietAmpDeg: r(quiet.amp), quietSpeedDegS: r(quiet.speed), talkAmpDeg: r(talking.amp), talkSpeedDegS: r(talking.speed),
      headInDeg: r(speakingPitch), lateralMm: r(lateral, 1), smileQuiet: r(smile), springHz: r(tune), surpriseDeg: r(surprise), surpriseToday: r(todaySurprise), blinksInRun: run.blinks };
  }
}
// The pure ones: once per case (the model does not change them; a model without a blink morph shows none).
const pure: Record<string, unknown> = {};
for (const [id, c] of Object.entries(STYLE_CASES)) {
  const o = c.options as StyleRunOptions;
  setMotionJoinOn(o.join ?? null);
  const style = o.none ? null : motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS), stored: o.stored ?? null });
  setMotionStyleOn(o.on ?? null);
  const own = styleOwn(style);
  setMotionStyleOn(null); setMotionJoinOn(null);
  pure[id] = { own, join: style?.join ?? null, blinks: blinksPerMinute(own), beats: beatsPerMinute(own.often) };
}
fs.writeFileSync(path.join(out, 'numbers.json'), JSON.stringify({ about: 'I-302 round 1: per model and frame rate, per case (scripts/dev/motion-style/cases.ts)', results, pure }, null, 1) + '\n');
for (const row of Object.values(results) as Record<string, unknown>[]) console.log(Object.values(row).join('\t'));
for (const [id, p] of Object.entries(pure)) console.log(id, JSON.stringify(p));
