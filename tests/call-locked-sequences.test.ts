// The orders in which a lock, a sleep, the microphone's switch and a missed "unlocked" can come (docs/claude/2026-12-28-call-when-locked.md), on the real
// decision with fake system events. No screen is locked. Whose lock it is: tests/call-when-locked.test.ts; the whole app: tests/call-when-locked-app.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LockedScreen, type LockEvent } from '../electron/senses/locked-screen';

function rig(idle: number) {
  const on = new Map<LockEvent, () => void>(), w = { hears: true, idle, asked: 0, open: true, now: 0, system: null as boolean | null, look: null as (() => void) | null };
  const screen = new LockedScreen({ on: (event, then) => { on.set(event, then); }, idleSeconds: () => { w.asked++; return w.idle; }, hears: () => w.hears, call: () => 1, rest: closed => { w.open = !closed; }, now: () => w.now,
    stillLocked: () => w.system, every: look => { w.look = look; return () => { w.look = null; }; } });
  return { w, screen, tell: (event: LockEvent) => on.get(event)!(), turn: (value: boolean) => { w.hears = value; screen.switched(); } };
}

test('the computer locked itself; the microphone goes off and is turned on again behind the lock: it waits for the unlock', () => {
  const { w, tell, turn } = rig(600); tell('lock-screen'); assert.equal(w.open, true);
  turn(true); assert.equal(w.open, true, 'a switch that did not move changes nothing');
  turn(false); turn(true); assert.equal(w.open, false);
  tell('unlock-screen'); assert.equal(w.open, true);
});

test('the computer locked itself, slept, and somebody woke it without unlocking: closed until it is unlocked; nobody is asked again', () => {
  const { w, tell } = rig(600); tell('lock-screen'); tell('suspend'); assert.equal(w.open, true); w.now += 3_600_000; tell('resume');
  assert.equal(w.open, false); assert.equal(w.asked, 1);
  tell('unlock-screen'); assert.equal(w.open, true);
  tell('suspend'); tell('resume'); assert.equal(w.open, true, 'a sleep without a lock closes nothing');
  const off = rig(600); off.tell('lock-screen'); off.tell('suspend'); off.w.hears = false; off.tell('resume'); assert.equal(off.w.open, true);
  off.turn(true); assert.equal(off.w.open, false, 'off while it slept, turned on behind the lock');
});

test('a missed "unlocked": the system that said "locked" now says it is not, and she hears again; one that never said "locked" is not believed', () => {
  const a = rig(3); a.tell('lock-screen'); assert.equal(a.w.open, false);
  a.w.system = false; a.w.look!(); assert.equal(a.w.open, false, 'never said "locked": this may be a system that cannot tell');
  a.w.system = true; a.w.look!(); a.w.system = null; a.w.look!(); assert.equal(a.w.open, false, 'no answer is no unlock');
  a.w.system = false; a.w.look!(); assert.equal(a.w.open, true); assert.equal(a.w.look, null, 'nobody asks any more'); assert.equal(a.w.asked, 1);
  a.tell('unlock-screen'); assert.equal(a.w.open, true);
});

test('a new lock before the missed "unlocked" was noticed: what the system said before it cannot open the microphone', () => {
  const a = rig(3); a.w.system = true; a.tell('lock-screen'); a.w.system = false; a.tell('lock-screen');
  assert.equal(a.w.open, false); assert.ok(a.w.look, 'it still counts as locked'); a.w.look(); assert.equal(a.w.open, false);
  a.w.system = true; a.w.look!(); a.w.system = false; a.w.look!(); assert.equal(a.w.open, true);
});

test('a missed "unlocked" of the computer\'s own lock: the microphone turned off and on later is not taken for one behind a lock', () => {
  const a = rig(600); a.w.system = true; a.tell('lock-screen'); a.w.system = false; a.w.look!();
  a.turn(false); a.turn(true); assert.equal(a.w.open, true);
});
