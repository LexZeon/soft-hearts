// 偷看你，被你抓到了 (docs/claude/2026-12-23-caught-looking.md): the scene's rules without a model. What counts as caught, how often, how her
// character and mood change it, what her mood is told, and when it never happens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAUGHT_LOOKING, CaughtScript, CaughtWatch, caughtDrive, chooseManner, choosePretend, lookS, nextPeekS, parseCaughtFact, type CaughtBeat, type CaughtInput, type CaughtManner, type CaughtSource } from '../shared/behaviors/caught-looking';
import { caughtLookingFact } from '../electron/mood/caught-looking';
import { setEarlyOn } from '../shared/foundation/early-features';
import type { HerMood } from '../shared/mood';

const seeded = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const calm = (over: Partial<HerMood> = {}): HerMood => ({ D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0, ...over });
const usual = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
const source = (over: Partial<CaughtSource> = {}): CaughtSource => ({ character: usual, mood: calm(), ...over });
const ON = { x: 0.05, y: -0.1 }, AWAY = { x: 2, y: -1 };
const input = (over: Partial<CaughtInput> = {}): CaughtInput => ({ dt: 1 / 60, may: true, on: true, focus: 0.8, spot: null, touched: false, character: usual, mood: calm(), ...over });
/** Plays one scene from the ask; `cursor` says where you are in each beat. */
function play(seed: number, over: Partial<CaughtInput>, cursor: (beat: CaughtBeat, since: number) => CaughtInput['spot'], seconds = 60, fps = 60) {
  const script = new CaughtScript(seeded(seed)), beats: CaughtBeat[] = [], events: string[] = []; let was: CaughtBeat = 'idle', since = 0, blush = 0;
  script.soon();
  for (let k = 0; k < seconds * fps; k++) {
    script.frame(input({ ...over, dt: 1 / fps, spot: cursor(script.beat, since) }));
    since = script.beat === was ? since + 1 / fps : 0;
    if (script.beat !== was) beats.push(was = script.beat);
    events.push(...script.takeEvents()); blush = Math.max(blush, script.blush);
  }
  return { script, beats, events, blush };
}
const caught = (beat: CaughtBeat, since: number) => beat === 'peek' && since < 4 || beat === 'own' || beat === 'idle' ? AWAY : ON;

test('a cursor that stops on her face is a catch; one that crosses it, or was there all along, is not', () => {
  const run = (path: (t: number) => { x: number; y: number } | null, seconds = 2) => { const w = new CaughtWatch(), out: string[] = []; w.arm(path(0)); for (let k = 1; k < seconds * 60; k++) { const e = w.frame(1 / 60, path(k / 60)); if (e) out.push(e); } return out; };
  assert.deepEqual(run(t => ({ x: 2 - 4 * Math.min(t, 0.5), y: 0 })), ['caught'], 'came in quickly and stopped');
  assert.deepEqual(run(t => ({ x: 2 - 4 * t, y: 0 })), ['passed'], 'went straight across');
  assert.deepEqual(run(t => ({ x: t < 0.15 ? 2 - 20 * t : t < 0.35 ? -1 + 5 * (t - 0.15) : 0, y: 0 })), ['caught'], 'a quick hand goes past her, comes back and stops (2026-12-23, the real app: she only put her eyes away)');
  assert.deepEqual(run(() => ON), [], 'rested there before she looked');
  assert.deepEqual(run(t => t < 0.5 ? ON : t < 1 ? AWAY : ON), ['caught'], 'left and came back');
  assert.deepEqual(run(() => null), [], 'not on her window');
});

test('an hour of your work holds one or two looks, however you stop and start; not absorbed, none', () => {
  for (const seed of [3, 17, 99]) for (const mood of [calm(), calm({ M: 100, O: 95 })]) {
    const script = new CaughtScript(seeded(seed)), at: number[] = []; let was: CaughtBeat = 'idle';
    for (let t = 0; t < 4 * 3600; t += 0.1) { script.frame(input({ dt: 0.1, mood, focus: t % 1200 < 60 ? 0 : 0.8 })); if (script.beat === 'own' && was !== 'own') at.push(t); was = script.beat; }
    assert.ok(at.length >= 3 && at.length <= 14, `${at.length} looks in four hours`);
    // I-309 B19: no floor of half an hour; still, stopping and starting does not bring the next one forward to the short first wait.
    for (let i = 1; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! >= (mood.M ? 12 : 25) * 60, `${(at[i]! - at[i - 1]!) / 60} minutes apart`);
  }
  const idle = new CaughtScript(seeded(5)); for (let t = 0; t < 3 * 3600; t += 0.1) { idle.frame(input({ dt: 0.1, focus: 0.3 })); assert.equal(idle.beat, 'idle'); }
});

test('caught: a stop, away, her own small thing, a second look, then she owns up and your eyes meet', () => {
  let whole = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { script, beats, events } = play(seed, {}, caught);
    assert.deepEqual(beats.slice(0, 3), ['own', 'peek', 'freeze']);
    assert.equal(script.beat, 'idle', 'the scene ends and hands her back');
    if (beats.join() === 'own,peek,freeze,flee,pretend,second,met,ease,idle') { whole++; assert.deepEqual(events, ['blush', 'met']); }
  }
  assert.ok(whole >= 15, `${whole} of 30 play the whole story at the baseline`);
});

test('never noticed: her mood is told nothing, she does not blush', () => {
  for (let seed = 1; seed <= 10; seed++) { const { beats, events, blush } = play(seed, {}, () => AWAY); assert.deepEqual([beats.join(), events.length, blush], ['own,peek,leave,ease,idle', 0, 0]); }
  const gone = play(4, {}, (beat, since) => beat === 'freeze' || beat === 'peek' && since > 4 ? ON : AWAY);
  if (gone.beats.includes('second')) assert.ok(gone.beats.includes('relieved') && !gone.events.includes('met'), 'you had already looked away: relieved, no meeting');
  // The bold one looks back at once; if your cursor has gone by then she still smiles, and nothing is counted.
  const bold = { shy: 5, clingy: 95, lively: 95, restrained: 5 }; let bolds = 0;
  for (let seed = 1; seed <= 12; seed++) { const r = play(seed, { character: bold }, (beat, since) => beat === 'peek' && since > 4 ? ON : AWAY); if (r.script.manner === 'bold' && r.beats.includes('met')) { bolds++; assert.deepEqual(r.events, []); } }
  assert.ok(bolds > 5);
});

test('you are at her face before she has looked: she lets it be, and takes her look when you have gone', () => {
  const script = new CaughtScript(seeded(4)), beats: CaughtBeat[] = []; let was: CaughtBeat = 'idle'; script.soon();
  for (let k = 0; k < 40 * 60; k++) { const t = k / 60; script.frame(input({ focus: 0, spot: t > 1 && t < 12 ? ON : AWAY })); if (script.beat !== was) { beats.push(was = script.beat); if (was === 'own' && beats.length > 1) assert.ok(t >= 12, 'not while you are there'); } }
  assert.equal(beats.slice(0, 5).join(), 'own,ease,idle,own,peek');
});

test('her head moves when she looks away, your cursor does not: at the edge of her face you are still there when she looks back', () => {
  // In the app her head drifts up to a third of a head from a cursor that never moved (docs/claude/2026-12-23-caught-looking.md).
  const edge = { x: 0.42, y: -0.1 }, drifted = { x: 0.72, y: -0.2 }; let met = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { beats, events } = play(seed, {}, (beat, since) => beat === 'idle' || beat === 'own' || beat === 'peek' && since < 4 ? AWAY : beat === 'peek' || beat === 'freeze' ? edge : drifted);
    assert.ok(beats.includes('freeze')); assert.ok(!beats.includes('relieved'), beats.join());
    if (beats.includes('second')) { met++; assert.ok(events.includes('met')); }
  }
  assert.ok(met >= 8, `${met} of 12`);
});

test('a hand on her goes first; somebody who needs her ends it, both without a jump at 60 and 30 frames a second', () => {
  for (const fps of [60, 30]) {
    const script = new CaughtScript(seeded(8)); script.soon(); let t = 0, last = { ...script.pose }, speed = { ...script.pose }, worst = 0; const beats: string[] = [];
    for (let k = 0; k < 40 * fps; k++, t += 1 / fps) {
      script.frame(input({ dt: 1 / fps, spot: AWAY, touched: t > 8 && t < 9, on: t < 12 }));
      if (beats.at(-1) !== script.beat) beats.push(script.beat);
      const now = { ...script.pose };
      for (const c of Object.keys(now) as (keyof typeof now)[]) { const v = (now[c] - last[c]) * fps; worst = Math.max(worst, Math.abs(now[c] - last[c]) * fps / 60); speed[c] = v; }
      last = now;
    }
    assert.ok(beats.includes('touched') && !beats.includes('freeze'), beats.join());
    assert.equal(script.beat, 'idle');
    assert.ok(worst < 0.2, `largest move in a sixtieth ${worst.toFixed(3)}`);
  }
});

const share = (s: CaughtSource, manner: CaughtManner, n = 600) => { const random = seeded(11); let hits = 0; for (let i = 0; i < n; i++) if (chooseManner(s, random) === manner) hits++; return hits / n; };
test('who she is decides how she takes it, and it is never the only way', () => {
  const shy = { shy: 95, clingy: 50, lively: 30, restrained: 50 }, held = { shy: 40, clingy: 30, lively: 25, restrained: 95 }, open = { shy: 10, clingy: 85, lively: 95, restrained: 20 };
  assert.ok(share(source({ character: shy }), 'flustered') > 0.85);
  assert.ok(share(source({ character: held }), 'cool') > 0.6);
  assert.ok(share(source({ character: open }), 'bold') > 0.75);
  const base = share(source(), 'flustered'); assert.ok(base > 0.4 && base < 0.75, `usual ${base}`);
  for (const m of ['cool', 'bold'] as const) assert.ok(share(source(), m) > 0.1);
});

test('the same moment, another mood: more and longer missing you, no second look when tense, back at you sooner when close', () => {
  const half = () => 0.5;
  assert.ok(nextPeekS(source({ mood: calm({ M: 100 }) }), half) < 0.8 * nextPeekS(source(), half));
  assert.ok(lookS(source({ mood: calm({ M: 100 }) }), half) > 1.4 * lookS(source(), half));
  const drive = (mood: HerMood, random = half) => caughtDrive('flustered', source({ mood }), random);
  const seconds = (mood: HerMood) => { const random = seeded(3); let n = 0; for (let i = 0; i < 400; i++) if (drive(mood, random).second) n++; return n / 400; };
  assert.ok(seconds(calm()) > 0.95 && seconds(calm({ C: 90 })) < 0.35, `${seconds(calm())} ${seconds(calm({ C: 90 }))}`);
  assert.ok(drive(calm({ O: 90 })).pretendS < 0.85 * drive(calm()).pretendS && drive(calm({ O: 90 })).smile > 1.15);
  assert.ok(share(source({ mood: calm({ O: 95 }) }), 'bold') > 1.4 * share(source(), 'bold'));
  assert.ok(drive(calm({ A: 0.9 })).pace < drive(calm()).pace);
  const sleepy = seeded(9); let dozed = 0; for (let i = 0; i < 300; i++) if (choosePretend(source({ mood: calm({ A: 0.95 }) }), sleepy) === 'doze') dozed++;
  assert.ok(dozed > 60, `she pretends to doze when she is sleepy: ${dozed}/300`);
});

test('the hundredth time: caught again and again she pretends for less long', () => {
  const half = () => 0.5;
  assert.ok(caughtDrive('flustered', source({ again: 3 }), half).pretendS < 0.75 * caughtDrive('flustered', source(), half).pretendS);
  assert.ok(share(source({ again: 3 }), 'bold') > 1.3 * share(source(), 'bold'));
});

test('her mood hears one closed word from her own window, only while the feature is on', () => {
  const heard: string[] = [], note = (kind: string) => { heard.push(kind); return true; };
  for (const bad of [null, 'met', [], {}, { event: 'peek' }, { event: 'met', x: 3 }]) assert.equal(parseCaughtFact(bad), null);
  assert.equal(caughtLookingFact({ event: 'met' }, true, note), false, 'off as shipped');
  setEarlyOn(['caught-looking']);
  try {
    assert.equal(caughtLookingFact({ event: 'met' }, true, note), true); assert.equal(caughtLookingFact({ event: 'blush' }, true, note), true);
    assert.equal(caughtLookingFact({ event: 'met' }, false, note), false, 'another window'); assert.equal(caughtLookingFact({ event: 'met', at: 1 }, true, note), false);
    assert.deepEqual(heard, ['eye-contact', 'shy']);
  } finally { setEarlyOn([]); }
});

test('your cursor as the app reads it (ten times a second, drawn in between): she notices within a third of a second of the stop, never on the way through', () => {
  // `at`: where the cursor really is; what the window draws runs from the reading before last to the last one.
  const caughtAt = (at: (t: number) => number, fps: number): number | null => {
    const watch = new CaughtWatch(); watch.arm(null);
    for (let i = 0; i < 2 * fps; i++) { const t = i / fps, k = Math.floor(t * 10), part = t * 10 - k, a = at((k - 1) / 10), b = at(k / 10); if (watch.frame(1 / fps, { x: a + (b - a) * part, y: 0 }) === 'caught') return t; }
    return null;
  };
  for (const fps of [30, 60]) for (const takes of [0.2, 0.35]) {
    const stop = caughtAt(t => -3 + 3 * Math.min(1, Math.max(0, t / takes)), fps);
    assert.ok(stop !== null && stop > takes && stop - takes < 0.35, `fps ${fps}: ${stop} s for a stop at ${takes} s`);
    assert.equal(caughtAt(t => -3 + 6 * t / (2 * takes), fps), null, 'on the way through');
  }
});
