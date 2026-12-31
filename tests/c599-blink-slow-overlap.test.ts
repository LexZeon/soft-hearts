// DeepSeek review c599, item 8 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix:
// Section 4 (slow blink): a second 慢慢眨眼 word played while the first slow blink is still opening starts a
// second slow blink at once instead of waiting for the first to finish. In the window the lids close, open
// part-way, then re-close in the middle of the same blink.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';

const gates = { shown: true, asleep: false, armsHeld: false };

test('two blink-slow beats close together never re-close her lids after the first closure starts opening', () => {
  const beats = new WindowBeats();
  assert.equal(beats.play('blink-slow', gates), true);
  const curve: number[] = [];
  for (let k = 0; k < 90; k++) {
    if (k === 20) assert.equal(beats.play('blink-slow', gates), true);
    curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).blink);
  }
  const peak = curve.indexOf(Math.max(...curve));
  assert.ok(peak > 0 && curve[peak] > 0.99, 'the first slow blink closed');
  let lowest = curve[peak];
  let reclosedAt = -1;
  for (let i = peak + 1; i < curve.length; i++) {
    if (curve[i] < lowest) lowest = curve[i];
    if (lowest > 0.05 && curve[i] > lowest + 0.05) { reclosedAt = i; break; }
  }
  assert.equal(reclosedAt, -1, `lids re-closed at frame ${reclosedAt} (after dropping to ${lowest.toFixed(2)}): ${curve.map(v => v.toFixed(2)).join(' ')}`);
});

/** How many times the lids start closing (a rise from below 0.05 after they were open). */
function closes(curve: readonly number[]): number {
  let count = 0, open = true;
  for (const value of curve) { if (open && value > 0.05) { count++; open = false; } else if (!open && value < 0.01) open = true; }
  return count;
}

test('a second blink-slow after the first fully opened is a new slow blink (asked while one plays: dropped, not queued)', () => {
  const beats = new WindowBeats();
  const curve: number[] = [];
  beats.play('blink-slow', gates);
  for (let k = 0; k < 240; k++) {
    if (k === 20) beats.play('blink-slow', gates); // while the first plays: dropped
    if (k === 150) beats.play('blink-slow', gates); // after it opened: a new one
    curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).blink);
  }
  assert.equal(closes(curve), 2, curve.map(v => v.toFixed(2)).join(' '));
  assert.ok(curve.slice(140, 150).every(v => v === 0), 'fully open before the next one');
});

test('a release while a slow blink waits for a natural blink to open does not start it over the opening lids', () => {
  const beats = new WindowBeats();
  beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 });
  beats.play('blink-slow', gates);
  const natural = [0.9, 0.7, 0.5, 0.3, 0.1, 0, 0, 0];
  const curve: number[] = [];
  curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: natural[0] }).blink);
  beats.release();
  for (const value of natural.slice(1)) curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: value }).blink);
  for (let k = 0; k < 90; k++) curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).blink);
  assert.ok(curve.every(v => v === 0), `nothing started after the release: ${curve.map(v => v.toFixed(2)).join(' ')}`);
});

test('without a release, a slow blink asked during a natural blink waits for it to open, then plays once', () => {
  const beats = new WindowBeats();
  beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 });
  beats.play('blink-slow', gates);
  const natural = [0.9, 0.7, 0.5, 0.3, 0.1, 0];
  const curve = natural.map(value => beats.frame(1 / 60, { armsHeld: false, naturalBlink: value }).blink);
  assert.ok(curve.slice(0, 5).every(v => v === 0), 'waits while the natural blink opens');
  for (let k = 0; k < 120; k++) curve.push(beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).blink);
  assert.equal(closes(curve), 1);
});
