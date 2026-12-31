// I-297 follow-up (DeepSeek review c602): every raise of a window by a full-screen program is followed by a restack, also when the
// reading comes from the cached replay (late joiner) or when a character re-enters while the program is still in front.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedFullscreen } from '../electron/unbound/company/shared-senses';
import { FullscreenHere } from '../electron/unbound/fullscreen-display';
import type { FullscreenListener } from '../electron/unbound/fullscreen-watch';
import type { DisplayFacts } from '../shared/unbound/world';

const A: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 }, scaleFactor: 5 / 3, internal: true };
const B: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 }, scaleFactor: 1, internal: false };

test('a character joining late on the covered display is restacked after the cached reading raises her window', async () => {
  const probe: { send?: FullscreenListener } = {};
  const shared = new SharedFullscreen({ start: send => { probe.send = send; }, stop: () => {} });
  const covered = { a: false, b: false };
  const onA = new FullscreenHere(() => A.bounds), onB = new FullscreenHere(() => B.bounds);
  let restacks = 0;
  const settle = shared.watchRaises(() => [['a', covered.a], ['b', covered.b]], () => { restacks++; });
  // First character is on display A; a full-screen program is in front on display B.
  shared.probeFor()!.start((value, where) => { covered.a = onA.hear(value, where); });
  probe.send!('fullscreen', B.bounds);
  assert.deepEqual([covered, restacks], [{ a: false, b: false }, 0], 'nobody was covered yet');
  // Second character joins late, on display B. Her host starts and receives the cached reading; in the host
  // this calls fullscreenReading -> fullscreenSet(true) -> win.raise().
  shared.probeFor()!.start((value, where) => { covered.b = onB.hear(value, where); });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(covered.b, true, 'the late joiner was newly covered and her window raised');
  // The stage must put the windows back in depth order after that raise (shared-senses.ts watchRaises).
  assert.equal(restacks, 1, 'a window raised by the cached reading is not followed by restack');
  settle();
});


test('the first character re-entering Unbound while the program is still full screen is restacked on her new window', () => {
  let send: FullscreenListener | undefined;
  let stops = 0;
  const shared = new SharedFullscreen({ start: fn => { send = fn; }, stop: () => { stops++; send = undefined; } });
  const onA = new FullscreenHere(() => A.bounds);
  let inStage = true, covered = false;
  let restacks = 0;
  const settle = shared.watchRaises(() => (inStage ? [['main', covered]] : []), () => { restacks++; });
  const main = shared.probeFor()!;
  main.start((value, where) => { covered = onA.hear(value, where); });
  send!('fullscreen', A.bounds);
  assert.deepEqual([covered, restacks], [true, 1], 'first arrival covers and restacks');
  // She leaves Unbound: stopWatching() stops the probe and resets the host reading; the stage has no one.
  main.stop();
  assert.equal(stops, 1);
  inStage = false; covered = false; onA.reset();
  // She comes back while the program is still full screen: the probe starts anew and reports it; the
  // host starts at fullscreen false and raises her new window on that reading.
  inStage = true;
  main.start((value, where) => { covered = onA.hear(value, where); });
  send!('fullscreen', A.bounds);
  assert.equal(covered, true, 'her new window was raised for the full-screen program');
  assert.equal(restacks, 2, 'the re-entry raise is not followed by restack');
  settle();
});
