// The user locks the screen in a call, through the app's real wiring under the stand-ins (docs/claude/2026-12-28-call-when-locked.md; the parts one by
// one: tests/call-when-locked.test.ts). Reads as text (test-affected selects this test when they change): 'electron/main.ts', 'electron/wiring/call-locked-wiring.ts', 'electron/wiring/senses-voice-input-wiring.ts'.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('the app: from the system\'s event to both windows, over a lock of the user\'s, of the computer\'s, one that cannot be told, a sleep, and switches moved behind it', { timeout: standInTimeout() }, async () => {
  const r = await runScenario('call-locked.ts', 'CALL-LOCKED-REPORT');
  assert.equal(r.error, undefined);
  const row = (name: string) => { const { microphone, voiceInput, camera, locked, on, says, hersSays, asked } = r[name]; return [microphone, voiceInput, camera, locked, on, says && hersSays, asked]; };
  const OPEN = [true, true, true, false, true, false, 0];
  assert.deepEqual(row('before'), OPEN);
  assert.deepEqual(row('self'), [false, true, true, true, true, true, 1]); assert.deepEqual(row('selfOpen'), OPEN);
  assert.deepEqual(row('computer'), [...OPEN.slice(0, 6), 1]); assert.deepEqual(row('computerOpen'), OPEN);
  assert.deepEqual(row('unclear'), [false, true, true, true, true, true, 1]); assert.deepEqual(row('unclearOpen'), OPEN);
  assert.deepEqual(row('slept'), [false, true, true, true, true, true, 0]); assert.deepEqual(row('sleptOpen'), OPEN);
  assert.equal(r.sameCapture, true, 'the same call and the same capture session');
  assert.deepEqual(r.told, { spoke: true, first: true, second: false });
  assert.deepEqual(row('hungUp'), [false, false, false, true, false, false, 0]); assert.deepEqual(row('hungUpOpen'), [false, false, false, false, false, false, 0], 'turned off behind the lock: off');
  assert.deepEqual(row('silent'), [false, false, false, false, false, false, 0], 'nothing hears: the system is not asked');
  assert.deepEqual(row('turnedOn'), [false, true, false, true, false, false, 0]); assert.deepEqual(row('turnedOnOpen'), [true, true, false, false, false, false, 0]);
  const SHUT = [false, true, false, true, false, false, 0], HEARS = [true, true, false, false, false, false, 0];
  assert.deepEqual(row('againBehind'), SHUT, 'off and on again behind the computer\'s own lock: it waits for the unlock'); assert.deepEqual(row('againBehindOpen'), HEARS);
  assert.deepEqual(row('woken'), SHUT, 'woken behind the lock: who is there cannot be told'); assert.deepEqual(row('wokenOpen'), HEARS);
  assert.deepEqual(row('neverSaid'), SHUT, 'a system that never says "locked" is not believed when it says "not locked"');
  assert.deepEqual(row('stillLocked'), SHUT); assert.deepEqual(row('missed'), HEARS, 'a missed "unlocked": she hears again by herself');
  assert.deepEqual([r.device, r.deviceOpen], ['locked', 'open']);
  assert.equal(r.halfSaidOff, 0); assert.deepEqual(r.halfSaid, ['over', 'close', 'close'], 'what was half said ends first, once');
  assert.ok(r.thresholds > 365 * 86_400, 'the question can only be answered with locked or not, never with how long nobody touched anything');
  assert.deepEqual(row('input'), [false, true, false, true, false, false, 1], '语音输入 left on: the same rule'); assert.deepEqual(row('inputOpen'), [true, true, false, false, false, false, 0]);
});
