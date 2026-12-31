// The user locks the screen with only the camera on, through the app's real wiring under the stand-ins (docs/claude/2026-12-28-call-when-locked.md; the
// parts: tests/camera-when-locked.test.ts). Reads as text (test-affected selects this test when they change): 'electron/main.ts', 'electron/wiring/call-locked-wiring.ts', 'electron/wiring/senses-voice-input-wiring.ts', 'electron/wiring/brain-turn-facts-wiring.ts', 'electron/wiring/shell-wiring.ts'.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('the app with only the camera on: a lock of the user\'s closes it, the computer\'s own does not, a snapshot counts, and she is told once, in typed chat too', { timeout: standInTimeout() }, async () => {
  const r = await runScenario('camera-locked.ts', 'CAMERA-LOCKED-REPORT');
  assert.equal(r.error, undefined);
  const OPEN = [false, true, true, 0], SHUT = [true, true, false, 0], OFF = [false, false, false, 0];
  assert.deepEqual(r.off, OFF, 'nothing on: the system is not asked, not once');
  assert.deepEqual(r.before, OPEN);
  assert.deepEqual(r.computer, [false, true, true, 1], 'the computer locked itself: she goes on seeing'); assert.deepEqual(r.computerOpen, OPEN);
  assert.deepEqual(r.unclear, [true, true, false, 1]); assert.deepEqual(r.unclearOpen, OPEN);
  assert.deepEqual(r.woken, SHUT, 'woken behind the lock'); assert.deepEqual(r.wokenOpen, OPEN);
  assert.deepEqual(r.missed, OPEN, 'a missed "unlocked" is noticed');
  assert.deepEqual(r.self, [true, true, false, 1]); assert.deepEqual(r.selfOpen, OPEN);
  assert.deepEqual(r.told, { spoke: true, first: true, second: false, heard: false });
  assert.deepEqual(r.micBehind, SHUT, 'another sense turned on behind the computer\'s own lock'); assert.deepEqual(r.micBehindOpen, OPEN);
  for (const was of ['cameraLocal', 'cameraImages']) assert.deepEqual(r[`beside:${was}`], [true, true, true, false, 0, true], `the other camera switch, turned on beside ${was} behind the computer's own lock`);
  assert.equal(r.offTold, false, 'the camera was turned off meanwhile: nothing to tell');
  assert.deepEqual(r.snapshot, [false, false, true, 0]); assert.deepEqual(r.snapshotLocked, [true, false, false, 1], 'the snapshot under way'); assert.deepEqual(r.snapshotOpen, OFF);
  assert.deepEqual(r.offAgain, OFF); assert.deepEqual(r.snapshotBehind, [true, false, false, 0], 'asked for behind the lock: it waits');
});
