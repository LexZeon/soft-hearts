// Codex T-1172, T-1175, T-1176, T-1178, T-1179 (docs/claude/2026-12-15-arm-release-receipt.md): she offers her right hand while a speech beat's
// hand (a V sign, a hand at her cheek) is still up on it. The arm layer hands one gesture at a time per hand, so her reach waits while the beat's
// hand comes down; you take her hand (the button sits on it) and let go before it is down. On main the reach, already on its way back, then took
// the hand on the next frame and her wrist went out 391 mm from where it rests (weight 0.56 at F169, writes until F307): she reached for you
// after you let go. Now a request on its way down (`leaving`) begins nothing on a hand that does not carry it yet: her hand settles from where
// it is, exactly as if the reach had stopped asking at the let-go. A hold that did get the hand keeps its release unchanged, frame for frame.
// Real chain (speech-beat player, WindowGames, HandsSession, withOutGames, layFace, ArmReach) on a synthetic two-armed skeleton, 60 and 30 fps.
// Since the hold's handoff (tests/hold-handoff.test.ts) your click takes her hand at once, so the first test takes the `held` mark off: a reach
// the hand never took (an offer not taken, a touch) on its way back while the beat's hand still comes down, which is what `leaving` guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apart, runHandRelease, type ReleaseRun } from './helpers/hand-release-run';
import type { HandTarget, HandTargets } from '../src/unbound/arm-reach';

const EARLY = 121 / 60; // the let-go of Codex T-1172: before the beat's hand is down
const LATE = 3.0; // after her reach got the hand: a real hold

const strip = (hands: HandTargets): HandTargets => {
  const plain = (t: HandTarget | null) => { if (!t) return t; const { leaving: _, ...rest } = t; return rest as HandTarget; };
  return { left: plain(hands.left), right: plain(hands.right) };
};
const unheld = (hands: HandTargets): HandTargets => {
  const plain = (t: HandTarget | null) => { if (!t) return t; const { held: _, ...rest } = t; return rest as HandTarget; };
  return { left: plain(hands.left), right: plain(hands.right) };
};
const sameFrames = (a: ReleaseRun, b: ReleaseRun, from: number, to: number, what: string) => {
  for (let f = from; f < to; f++) {
    assert.deepEqual(a.frames[f].wrist, b.frames[f].wrist, `${what}: wrist at F${f}`);
    assert.equal(a.frames[f].weight, b.frames[f].weight, `${what}: weight at F${f}`);
    assert.equal(a.frames[f].written, b.frames[f].written, `${what}: written at F${f}`);
  }
};

for (const fps of [60, 30]) for (const word of ['v', 'hand-cheek'] as const) {
  test(`${word} at ${fps} fps: a hold that never got her hand does not start after you let go`, () => {
    const run = runHandRelease({ word, fps, release: EARLY, hands: unheld });
    const settle = runHandRelease({ word, fps, release: EARLY, dropAfterRelease: true, hands: unheld });
    const r = run.releaseAt!;
    assert.ok(run.heldAt !== null && run.heldAt < r, 'you held her hand before letting go');
    // The scenario: through the whole hold the arm layer still carried the beat's hand down; her reach never wrote.
    assert.ok(run.frames.slice(run.heldAt!, r).every(x => !(x.pose === 'aim' && x.written)), 'no hold pose was written while you held');
    assert.ok(run.frames.slice(r).some(x => x.aim !== null && x.aim > 0.5), 'the reach still asks, on its way back, after the let-go');
    // After the let-go: no hold pose is ever written, and her hand is where it is when nothing asks any more (to the bit).
    const late = run.frames.slice(r).filter(x => x.pose === 'aim' && x.written);
    let worst = 0;
    for (const x of run.frames.slice(r)) worst = Math.max(worst, apart(x.wrist, settle.frames[x.f].wrist));
    assert.equal(late.length, 0, `the hold pose first written at F${late[0]?.f} after the let-go at F${r}; wrist ${worst.toFixed(1)} mm off settling`);
    sameFrames(run, settle, 0, run.frames.length, 'settles as if the reach stopped asking');
    // Her right hand's receipt says the hold never wrote.
    assert.deepEqual(run.frames.at(-1)!.receipt, { pose: 'aim', state: 'pending' });
  });

  test(`${word} at ${fps} fps: while you hold, and a hold that got her hand, stay as they were`, () => {
    const holding = runHandRelease({ word, fps, release: null, seconds: 3.6 });
    const early = runHandRelease({ word, fps, release: EARLY, seconds: 3.6 }), late = runHandRelease({ word, fps, release: LATE, seconds: 3.6 });
    sameFrames(early, holding, 0, early.releaseAt!, 'until the early let-go');
    sameFrames(late, holding, 0, late.releaseAt!, 'until the late let-go');
    // The late let-go: her reach had the hand (written during the hold); the mark on its way down changes nothing of how it comes back.
    assert.ok(late.frames.slice(0, late.releaseAt!).some(x => x.pose === 'aim' && x.written), 'the late hold wrote while held');
    const unmarked = runHandRelease({ word, fps, release: LATE, seconds: 3.6, hands: strip });
    sameFrames(late, unmarked, 0, late.frames.length, 'a real hold comes back as before');
    assert.ok(late.frames.slice(late.releaseAt!).some(x => x.aim !== null && x.aim > 0), 'the late release still sends its way back');
  });
}
