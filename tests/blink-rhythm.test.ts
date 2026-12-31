// I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): her one blink rhythm (shared/behaviors/blink-rhythm/), the same in the companion
// window and full screen. The rhythm alone (shapes, pulls that keep the count, holds, the one slow blink), then both stages through their
// real modules with a fake clock: 4 minutes a case, two or more moods, 60 and 30 fps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLINK_CALM_TEMPO, BlinkRhythm, ShownPauses, SlowBlinks, blinkCueOfListen, blinkShapeAt, blinkTempoOf, type BlinkTempo } from '../shared/behaviors/blink-rhythm/blink-rhythm';
import { BLINK_RHYTHM_KNOBS } from '../shared/behaviors/blink-rhythm/knobs';
import { WindowLife, type WindowLifeInput } from '../src/unbound/window-mode/window-life';
import { ShowcasePerformer } from '../src/unbound/showcase/performer';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { validateBeats } from '../shared/unbound/showcase';
import { laptopLens } from './helpers/unbound-peek';
import { blinkSummary, closures, fullBlinks, seeded, windowBlinks, type BlinkMoodName } from './helpers/blink-rhythm-run';

const SEEDS = [1, 2, 3, 4]; // 4 × 60 s = 4 minutes a case
const minute = (fps: number, step: (t: number) => number, seconds = 60) => { const out: number[] = []; for (let k = 0; k < seconds * fps; k++) out.push(step(k / fps)); return out; };
const lifeInput = (dt: number, over: Partial<WindowLifeInput> = {}): WindowLifeInput => ({ dt, pointer: null, eyes: null, follow: false, pat: false, ...over });

test('the tempo: drowsy is slower and longer, tense and excited more often (more doubles), calm in between; read only', () => {
  const calm = blinkTempoOf({ label: 'calm' }), drowsy = blinkTempoOf({ label: 'calm', drowsy: 0.9 }), excited = blinkTempoOf({ label: 'excited', arousal: 0.6, tension: 0.7 });
  assert.ok(drowsy.intervalS > calm.intervalS && drowsy.lengthS > calm.lengthS, JSON.stringify({ calm, drowsy }));
  assert.ok(excited.intervalS < calm.intervalS && excited.double > calm.double, JSON.stringify({ calm, excited }));
  assert.ok(Math.abs(calm.intervalS - BLINK_RHYTHM_KNOBS.restIntervalS) < 1e-9, 'a calm, neutral mood is the resting tempo');
  const mood = Object.freeze({ label: 'excited', arousal: 0.5, tension: 0.5 });
  blinkTempoOf(mood); // frozen: writing to it would throw
  assert.deepEqual(blinkTempoOf({ label: 'no-such-label' }), calm, 'an unknown label is calm');
});

test('one blink\'s shape: S5 ramps from open to shut and back (no step), a double one closes twice with an opening between', () => {
  const single = { close: 0.07, hold: 0.04, open: 0.13, double: false, gap: 0.07, second: 0.9 };
  const samples = minute(1000, t => blinkShapeAt(single, t), 0.3);
  assert.equal(samples[0], 0); assert.equal(Math.max(...samples), 1); assert.equal(samples[samples.length - 1], 0);
  assert.ok(Math.max(...samples.slice(1).map((v, i) => Math.abs(v - samples[i]))) < 0.05, 'no step at 1 ms');
  const double = minute(1000, t => blinkShapeAt({ ...single, double: true }, t), 0.6);
  assert.equal(closures(double).length, 2, 'two closes');
});

test('moments pull the next blink without adding any: the count stays the tempo\'s (pauses every 3 s vs none, 100 minutes)', () => {
  // 5 seeds × 20 min: about 2,700 blinks each way, so chance moves the totals by about 1.5% (one standard deviation); the bound is 4%.
  const run = (cues: boolean, seed: number) => {
    const rhythm = new BlinkRhythm(seeded(seed));
    for (let k = 0; k < 1200 * 60; k++) { if (cues && k % 180 === 0) rhythm.cue('pause'); rhythm.frame(1 / 60, { speaking: true }); }
    return rhythm.counts;
  };
  let plain = 0, cued = 0, pulls = 0;
  for (const seed of [1, 2, 3, 4, 5]) { const a = run(false, seed), b = run(true, seed); plain += a.blinks; cued += b.blinks; pulls += b.pulls; }
  assert.ok(pulls > 500, `pulls happen (${pulls})`);
  assert.ok(Math.abs(cued - plain) <= plain * 0.04, `${cued} with moments vs ${plain} without`);
});

test('her voice\'s pauses are found in the raw flag: a stream\'s short stall is not one, a real pause after a phrase is (once)', () => {
  const rhythm = new BlinkRhythm(() => 0.5);
  const voice = (t: number) => (t >= 1 && t < 2.5 && ((t - 1) * 1000) % 350 < 250) || (t >= 3 && t < 4);
  for (let k = 0; k < 5 * 60; k++) rhythm.frame(1 / 60, { voice: voice(k / 60), speaking: true });
  assert.equal(rhythm.counts.pauses, 2, 'the pause after each phrase, never the 100 ms stalls');
});

test('holds: no blink starts while her eyes are truly shut, while lids are held (a pat) or while a performed blink shows; one running finishes', () => {
  for (const fps of [60, 30]) {
    const shut = new WindowLife(seeded(3));
    const shutCurve = minute(fps, () => shut.frame(lifeInput(1 / fps, { eyesShut: true })).blink, 30);
    assert.equal(closures(shutCurve).length, 0, `${fps} fps: none while an owner holds her eyes shut`);
    const asleep = new WindowLife(seeded(3)); // asleep: her soft lids shut (window-sleep's eyelids)
    minute(fps, () => asleep.frame(lifeInput(1 / fps, { face: { lids: 0, softLids: 1, ownsPat: false, gaze: { pull: 1, x: 0, y: 0, strength: 1, allowed: false, eyeYaw: 0, eyePitch: 0 } } })).blink, 30);
    assert.equal(asleep.rhythm.counts.blinks, 0, `${fps} fps: none while asleep`);
    const patted = new WindowLife(seeded(3));
    minute(fps, () => patted.frame(lifeInput(1 / fps, { pat: true })).blink, 30);
    assert.equal(patted.rhythm.counts.blinks, 0, `${fps} fps: none while a pat holds her lids`);
    // Released: blinks come back (a little after the hold), never all at once.
    minute(fps, () => patted.frame(lifeInput(1 / fps)).blink, 30);
    assert.ok(patted.rhythm.counts.blinks >= 4, `${fps} fps: blinks come back after the pat (${patted.rhythm.counts.blinks} in 30 s)`);
    // A running blink finishes when a hold begins ("禁止" stops a new one, it never freezes one).
    const running = new WindowLife(() => 0.5);
    let k = 0, value = 0;
    while (running.rhythm.counts.blinks === 0 && k++ < fps * 10) value = running.frame(lifeInput(1 / fps)).blink;
    const after = minute(fps, () => running.frame(lifeInput(1 / fps, { eyesShut: true })).blink, 1);
    assert.ok(value > 0 || after[0] > 0, 'caught mid-blink');
    assert.equal(after[after.length - 1], 0, `${fps} fps: it opened again`);
  }
});

test('a double blink draws both closes in the window (60 and 30 fps)', () => {
  for (const fps of [60, 30]) {
    const life = new WindowLife(() => 0.1); // every draw low: each blink is a double one
    const tempo: BlinkTempo = { ...BLINK_CALM_TEMPO, double: 0.3 };
    const curve = minute(fps, () => life.frame(lifeInput(1 / fps, { tempo })).blink, 12);
    assert.ok(life.rhythm.counts.doubles >= 2, `${fps} fps: doubles (${life.rhythm.counts.doubles})`);
    assert.ok(closures(curve).length >= 2 * life.rhythm.counts.doubles - 1, `${fps} fps: ${closures(curve).length} closes for ${life.rhythm.counts.doubles} double blinks`);
  }
});

test('the slow blink is one blink: it waits for a running natural blink to open (never reshapes it), and the rhythm after it is unchanged', () => {
  for (const fps of [60, 30]) {
    const dt = 1 / fps;
    // Two lives on one seed; on one a slow blink is asked in the middle of its first natural blink.
    const plain = new WindowLife(seeded(9)), slowed = new WindowLife(seeded(9)), slow = new SlowBlinks();
    const a: number[] = [], b: number[] = [];
    let asked = false;
    for (let k = 0; k < 60 * fps; k++) {
      const s = slow.frame(dt, slowed.naturalBlink);
      a.push(plain.frame(lifeInput(dt)).blink);
      b.push(slowed.frame(lifeInput(dt, { face: { lids: 0, softLids: s.softLids, blink: s.blink, ownsPat: false, gaze: { pull: 1, x: 0, y: 0, strength: 1, allowed: true, eyeYaw: 0, eyePitch: 0 } } })).blink);
      if (!asked && slowed.naturalBlink > 0.5) { slow.start(); asked = true; }
    }
    // Until the natural blink has opened, both curves are the same: the slow one did not close lids that were opening.
    const peak = a.findIndex(v => v > 0.5), opened = a.findIndex((v, i) => i > peak && v <= 0.01);
    assert.ok(peak >= 0 && opened > peak && asked, `${fps} fps: a natural blink ran and opened`);
    for (let i = 0; i <= opened; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-9, `${fps} fps: frame ${i} reshaped (${a[i]} vs ${b[i]})`);
    // One slow closure, then natural blinks at the tempo: over the minute, at most one fewer than without it (its own gap only).
    assert.ok(Math.abs(closures(b).length - closures(a).length - 1) <= 2, `${fps} fps: ${closures(b).length} closes with the slow blink vs ${closures(a).length}`);
  }
});

test('a slow blink asked again while one plays does not restart it (one at a time, never from the top in the middle)', () => {
  const slow = new SlowBlinks(), curve: number[] = [];
  slow.start();
  for (let k = 0; k < 60; k++) { if (k === 15) slow.start(); curve.push(slow.frame(1 / 60, 0).blink); }
  const top = curve.indexOf(Math.max(...curve));
  assert.ok(curve.slice(top).every((v, i, a) => i === 0 || v <= a[i - 1] + 1e-9), 'after its peak it only opens');
});

test('a hold right after a pull gives the pull back: the count stays the tempo\'s', () => {
  const run = (held: boolean, seed: number) => {
    const rhythm = new BlinkRhythm(seeded(seed));
    for (let k = 0; k < 600 * 60; k++) { if (k % 180 === 0) rhythm.cue('pause'); rhythm.frame(1 / 60, { hold: held && k % 180 === 1 ? 'held' : null }); }
    return rhythm.counts.blinks;
  };
  for (const seed of [1, 2]) { const plain = run(false, seed), held = run(true, seed); assert.ok(held <= plain, `seed ${seed}: ${held} with holds after each pull vs ${plain}`); }
});

test('the showcase\'s slow blink (blink-style soft) is that blink only: the style after it stays, the rate after it stays', () => {
  const lens = laptopLens(), beats = (slow: boolean) => validateBeats([{ at: 0, dur: 1, kind: 'notice', intensity: 0.5, feel: '—' }, { at: 1, dur: 10, kind: 'hold-gaze', intensity: 0.5, feel: '—' },
    ...(slow ? [{ at: 3, dur: 1, kind: 'blink-style', style: 'soft', intensity: 0.5, feel: '—' }] : [])] as never, { from: 0, to: 30 })!.beats;
  const counts = (slow: boolean) => {
    let total = 0;
    for (const seed of [0.1, 0.3, 0.5, 0.7]) {
      const p = new ShowcasePerformer({ x: 0, z: -1 }, 0.5, seed, 'standing');
      p.append(beats(slow));
      for (let i = 0; i < 60 * 90; i++) p.frame(1 / 60, lens);
      assert.equal((p as unknown as { blinkStyle: string }).blinkStyle, 'calm', 'no style stays after the slow blink');
      total += p.blinkTimes.filter(t => t > 8).length;
    }
    return total;
  };
  const plain = counts(false), slowed = counts(true);
  assert.ok(Math.abs(plain - slowed) <= Math.max(4, plain * 0.12), `natural blinks after it: ${slowed} vs ${plain} without`);
});

test('her words without her voice: a pause mark or a sentence end is a moment; a new reply starts over', () => {
  const p = new ShownPauses();
  assert.equal(p.note('a', '今天'), false);
  assert.equal(p.note('a', '今天天气'), false);
  assert.equal(p.note('a', '今天天气，真'), true);
  assert.equal(p.note('a', '今天天气，真好'), false);
  assert.equal(p.note('b', '嗯。'), false, 'the first look at a new reply is no moment');
  assert.equal(p.note(null, ''), false);
  assert.equal(blinkCueOfListen('voice-turn'), 'user'); assert.equal(blinkCueOfListen('voice-held'), 'user');
  assert.equal(blinkCueOfListen('typing'), null); assert.equal(blinkCueOfListen({}), null);
});

// ---- both stages, real modules, 4 minutes a case ------------------------------------------------------------------------------------
for (const fps of [60, 30]) {
  test(`rates in both stages (${fps} fps): about 15 a minute at rest, about 20 speaking, mood moves them; full screen no longer blinks twice`, () => {
    const rate = (stage: 'window' | 'full', mood: BlinkMoodName, talk: boolean) =>
      blinkSummary(SEEDS.map(s => stage === 'window' ? windowBlinks(s, mood, talk, fps) : fullBlinks(s, mood, talk, fps))).perMin;
    for (const stage of ['window', 'full'] as const) {
      const calmQuiet = rate(stage, 'calm', false), calmTalk = rate(stage, 'calm', true), excitedQuiet = rate(stage, 'excited', false);
      assert.ok(calmQuiet >= 12 && calmQuiet <= 19, `${stage}: calm, quiet ${calmQuiet.toFixed(2)}/min`);
      assert.ok(calmTalk >= 16.5 && calmTalk <= 24 && calmTalk > calmQuiet, `${stage}: calm, speaking ${calmTalk.toFixed(2)}/min`);
      assert.ok(excitedQuiet > calmQuiet + 3, `${stage}: excited ${excitedQuiet.toFixed(2)} vs calm ${calmQuiet.toFixed(2)}`);
      if (stage === 'window') {
        const drowsy = rate(stage, 'drowsy', false);
        assert.ok(drowsy < calmQuiet, `${stage}: drowsy ${drowsy.toFixed(2)} vs calm ${calmQuiet.toFixed(2)}`);
      } else {
        const excitedTalk = rate(stage, 'excited', true);
        assert.ok(excitedTalk <= 30, `${stage}: excited, speaking ${excitedTalk.toFixed(2)}/min (was over 40 with two rhythms)`);
      }
    }
  });

  test(`blinks fall at her pauses well above chance (${fps} fps, both stages)`, () => {
    for (const stage of ['window', 'full'] as const) {
      const s = blinkSummary(SEEDS.map(seed => stage === 'window' ? windowBlinks(seed, 'calm', true, fps) : fullBlinks(seed, 'calm', true, fps)));
      assert.ok(s.aligned > 2 * s.chance && s.aligned > 0.35, `${stage}: ${(s.aligned * 100).toFixed(0)}% of onsets within ±0.25 s of a pause's start (chance ${(s.chance * 100).toFixed(0)}%)`);
    }
  });

  test(`full screen: she blinks while she smiles (${fps} fps)`, () => {
    const s = blinkSummary(SEEDS.map(seed => fullBlinks(seed, 'calm', true, fps, ['smile-warm', 'laugh', 'smile-warm'])));
    assert.ok(s.smileSeconds > 60, `the smile held ${s.smileSeconds.toFixed(0)} s`);
    assert.ok(s.smilingPerMin > 10, `${s.smilingPerMin.toFixed(1)} closes a minute while smiling`);
  });
}

test('the window\'s 慢慢眨眼 waits for a natural blink already running to open (at most a moment), so opening lids never close again', () => {
  for (const fps of [60, 30]) {
    const beats = new WindowBeats();
    assert.equal(beats.play('blink-slow', { shown: true, asleep: false, armsHeld: false }), true);
    const during = Array.from({ length: Math.round(0.2 * fps) }, () => beats.frame(1 / fps, { armsHeld: false, naturalBlink: 0.8 }).blink);
    assert.deepEqual(during.filter(v => v > 0), [], `${fps} fps: nothing while the natural blink runs`);
    const after = Array.from({ length: fps }, () => beats.frame(1 / fps, { armsHeld: false, naturalBlink: 0 }).blink);
    assert.ok(Math.max(...after) > 0.99, `${fps} fps: then the slow blink`);
    const stuck = new WindowBeats();
    stuck.play('blink-slow', { shown: true, asleep: false, armsHeld: false });
    const held = Array.from({ length: fps }, () => stuck.frame(1 / fps, { armsHeld: false, naturalBlink: 0.5 }).blink);
    assert.ok(held.findIndex(v => v > 0) <= Math.ceil((BLINK_RHYTHM_KNOBS.slow.waitS + 0.05) * fps), `${fps} fps: never waits longer than ${BLINK_RHYTHM_KNOBS.slow.waitS} s`);
  }
});
