// Another gesture takes a hand still up in one over from where it is drawn (src/unbound/arm-handoff.ts gestureTakesOver; wrist round 3, Codex
// T-1769, T-1791, T-1795, T-1810). Before, it waited for the hand to come all the way down at the weight's 1 Hz (over a second): a V asked
// for 0.6 s right after a hand at her cheek was never drawn. The arm's own turn is given time (HANDOFF_TURN_ACCEL), so the wrist turning from
// a palm to a V's back does not snap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { armSurpriseDeg, runReach } from './helpers/wrist3a-run';
import { gestureTakesOver, holdTakesOver, turnSpan, HANDOFF_TURN_ACCEL } from '../src/unbound/arm-handoff';

test('who takes over: any other gesture on a hand that is up and drawn twice; not one on its way down or asking nothing, not an aim, not the same pose', () => {
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1 }, 'cheek', true, true), true);
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1, leaving: true }, 'cheek', true, true), false);
  assert.equal(gestureTakesOver({ pose: 'aim', weight: 1 }, 'cheek', true, true), false, 'an aim: holdTakesOver or from rest');
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1 }, 'aim', true, true), false, 'a performer\'s aim is not cut short');
  assert.equal(gestureTakesOver({ pose: 'cheek', weight: 1 }, 'cheek', true, true), false);
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1 }, null, true, true), false);
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1 }, 'cheek', false, true), false, 'a hand that is down starts afresh');
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 1 }, 'cheek', true, false), false, 'not two drawn frames yet: it waits, as before');
  assert.equal(gestureTakesOver({ pose: 'vsign', weight: 0 }, 'cheek', true, true), false, 'a request that asks nothing does not take the hand');
  assert.equal(holdTakesOver({ pose: 'aim', held: true }, 'cheek', true, true), true, 'the hold keeps its own rule');
  // A turn of 120 degrees is given about 0.7 s; none given (the hold): no span of its own.
  assert.ok(Math.abs(turnSpan(2.1, HANDOFF_TURN_ACCEL) - 0.696) < 0.01);
  assert.equal(turnSpan(2.1, Infinity), 0);
});

test('Gene: a V right after a hand at her cheek is drawn at once and turns over smoothly, 60 and 30 fps, either hand (before: never drawn)', { timeout: 180_000 }, async () => {
  const g = await loadPublicGeneForTargets();
  for (const [from, to] of [['cheek', 'vsign'], ['vsign', 'cheek'], ['mouth', 'wave-big']] as const) for (const side of ['left', 'right'] as const) for (const fps of [60, 30]) {
    const r = runReach(g.mesh, side, fps, 3, { target: t => (t <= 1.5 ? { pose: from, weight: 1, wave: 0 } : t <= 2.1 ? { pose: to, weight: 1, wave: Math.sin(6 * t) } : null) });
    const name = `${from} → ${to}, ${side}, ${fps} fps`;
    const first = r.frames.find(f => f.pose === to && f.written);
    assert.ok(first && first.t < 1.5 + 2.5 / fps, `${name}: drawn from ${first?.t.toFixed(3) ?? 'never'}`);
    // No new unexpected step: the hand at her cheek alone has 0.3 degrees at 60 fps and 1.2 at 30.
    const s = armSurpriseDeg(r, 1.4, 2.6);
    assert.ok(s < (fps === 60 ? 1 : 3), `${name}: unexpected step ${s.toFixed(2)} degrees`);
  }
});
