// A touch of a moment ago is still a moment ago when the computer's clock is set (docs/claude/2026-12-25-leftovers-told.md). Made-up
// values only. Reads as text (test-affected selects it): 'electron/wiring/mood-wiring.ts'.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { MoodHost } from '../electron/mood/mood';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { TOUCH_RESPONSE_KNOBS as K } from '../shared/behaviors/touch-response/knobs';
import type { TouchJournalRow } from '../shared/behaviors/touch-response/interface';
import { wiringFunction } from './helpers/wiring-source';

const HOUR = 3_600_000;

async function world(room: () => 'typing' | null = () => null) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-told-clock-'));
  const clock = { wall: 1_700_000_000_000, up: 10_000_000 };
  let brain: TouchBrain | null = null;
  const host = new MoodHost(directory, view => { brain?.claims(view.snapshot.cue); }, () => clock.wall, {
    uptimeMs: () => clock.up,
    fatigueClock: { monotonicMs: () => clock.up, wallMs: () => clock.wall, localMinute: wall => new Date(wall).getHours() * 60 + new Date(wall).getMinutes() },
    boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush(),
  });
  const timers: (() => void)[] = [], journal: TouchJournalRow[] = [];
  brain = new TouchBrain({
    mood: () => host as unknown as TouchMoodPort, dispositions: () => deriveDispositions(null), clock: () => clock.wall,
    random: () => 0, room, journal: row => { journal.push(row); },
    timers: { set: run => { timers.push(run); return timers.length; }, clear: () => {} },
  });
  await host.load();
  host.activate('gene');
  // The app's own line: who hears that the clock was moved.
  const nothing = () => {};
  const env = { voiceFollowsFace: nothing, needs: {}, stageMoods: null, moodJudge: { host: { view: () => null }, noteMood: nothing }, bodyActsNoted: nothing, reactions: { attach: nothing }, recordingKnown: () => true, onRecordingChanged: nothing, besideNow: () => null, besideOver: nothing,
    besideClockMoved: nothing, togetherClockMoved: nothing, notThere: () => false, poseSensing: null, lastWordAt: () => null, proactiveSpeechGate: { clockMoved: nothing }, innerLoopHost: { clockMoved: nothing }, userActivity: null,
    touchBrain: brain, companion: { mood: host, currentScope: () => ({}), memory: { onTurnsRemoved: nothing } }, onRecordingOff: nothing, onReadGone: nothing };
  const code = ts.transpileModule(`${wiringFunction('attachMood')}\nattachMood(__env.companion);`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  new Function('__env', `with (__env) { ${code} }`)(env);
  host.get(); // one clock reading before any move
  const move = (by: number) => { clock.wall += by; clock.up += 1_000; host.get(); };
  const pass = (ms: number) => { clock.wall += ms; clock.up += ms; };
  const fire = () => timers.splice(0).forEach(run => run());
  const poke = () => brain!.touch({ kind: 'click', part: 'head', side: null, where: 'unbound', at: clock.wall });
  const done = async () => { brain!.dispose(); await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); };
  return { brain: brain as TouchBrain, host, clock, journal, move, pass, fire, poke, done };
}

test('a clock put ahead does not make a just-made touch an hour old', async t => {
  const w = await world(); t.after(w.done);
  w.poke(); w.move(HOUR); w.pass(K.decideAfterMs); w.fire();
  assert.deepEqual(w.journal.map(row => [row.speak, row.why]), [['asked', undefined]], 'the fresh touch is still answered');
});

test('a clock put back: an old poke does not stay "just now" for another hour', async t => {
  const w = await world(); t.after(w.done);
  w.poke(); w.move(-HOUR); w.pass(K.recentMs + 1_000);
  assert.deepEqual(w.brain.pokesAndPulls('gene'), [], 'past the window it is no longer a moment ago');
});

test('a clock put ahead: a poke of a moment ago is still told with your next words, and her face for it stays', async t => {
  const w = await world(); t.after(w.done);
  w.poke();
  const face = w.brain.moodPort.face!('gene', w.clock.wall, null);
  w.move(HOUR);
  assert.equal(w.brain.pokesAndPulls('gene').length, 1);
  assert.ok(face, 'precondition: she made a face');
  assert.equal(w.brain.moodPort.face!('gene', w.clock.wall, null)?.face, face.face);
});

test('a wish still waiting for room is not given up because the clock was put ahead', async t => {
  let busy: 'typing' | null = 'typing';
  const w = await world(() => busy); t.after(w.done);
  w.poke(); w.pass(K.decideAfterMs); w.fire();
  assert.equal(w.journal.length, 0, 'precondition: she is waiting');
  w.move(HOUR); busy = null; w.pass(K.speakCheckMs); w.fire();
  assert.deepEqual(w.journal.map(row => row.speak), ['asked']);
});
