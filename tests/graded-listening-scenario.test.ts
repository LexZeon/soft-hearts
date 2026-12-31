/**
 * T-790: 分级倾听's curves on Codex's shared scenario (scripts/dev/t790/scenario.ts, curves.ts), the ones handed over for replay in the
 * same scene. The short sound at 0.5 s brings her eyes only; level 2 comes only after the clearly addressed turn at 1.5 s (later when
 * absorbed); after the talk ends at 4.1 s her hands go back to it from where they stood a beat later while her eyes stay (2026-12-14, the
 * user's choice "先瞥你一眼，再接着做": by Codex's frame 286 she is back at it, Codex's own resume is at speed from ~268); the frame-171 branch (an outside
 * action takes over) lets go within the quick release and never holds the activity again.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeCurves } from '../scripts/dev/t790/curves';
import { branchAt, hz, last } from '../scripts/dev/t790/scenario';
import { GRADED_LISTENING_KNOBS as K } from '../shared/behaviors/graded-listening/knobs';
import { listenOver } from '../src/unbound/window-mode/window-listening';

const dt = 1 / hz;

test('shared scenario: the short sound is a glance; level 2 only after the addressed turn; she looks on after the talk, then goes on', () => {
  for (const absorption of ['absorbed', 'calm', 'acting'] as const) {
    const c = claudeCurves({ absorption });
    assert.equal(c.length, last + 1);
    // What the curves stand for in her body: a frame with eyes 1, body 1 leans her by leanRad (window-listening.ts listenOver).
    assert.equal(listenOver({ lateral: 0, torsoRoll: 0, neckRoll: 0, headRoll: 0, smile: 0, look: 0, rate: 1 }, { level: 2, phase: 'attend', eyes: 1, body: 1, rate: 0 }, K.attend.leanRad).lean, K.attend.leanRad);
    const sound = c.filter(f => f.i >= 30 && f.i < 90);
    assert.ok(sound.every(f => f.level <= 1 && f.advance === dt && f.turn === 0), `${absorption}: the short sound stops nothing`);
    assert.ok(sound.some(f => f.look > 0.99), `${absorption}: her eyes come`);
    assert.ok(c.filter(f => f.i < 90).every(f => f.level < 2));
    const two = c.find(f => f.level === 2)!;
    const delay = K.attend.absorbedDelayS * (absorption === 'absorbed' ? 1 : absorption === 'acting' ? 0.5 : 0);
    assert.ok(Math.abs(two.i / hz - (90 / hz + delay)) <= dt * 1.01, `${absorption}: level 2 at ${two.i}`);
    assert.ok(c.some(f => f.level === 3 && f.i >= 246 && f.look === 1 && f.advance === 0), `${absorption}: right after the talk she keeps looking, a beat before her hands move`);
    const a = absorption === 'absorbed' ? 1 : absorption === 'acting' ? 0.5 : 0, mix = (x: { calmS: number; absorbedS: number }) => x.calmS + (x.absorbedS - x.calmS) * a;
    const back = c.find(f => f.i > 246 && f.rate >= 0.95)!;
    assert.ok(back.i <= 246 + (mix(K.pickUp) + 0.82 * mix(K.resume)) * hz + 2 && back.i <= 290, `${absorption}: back at it promptly (≥ 0.95 at frame ${back.i})`);
    assert.ok(back.look === 1 && back.level === 3, `${absorption}: while her eyes are still on you`);
    if (absorption !== 'absorbed') assert.ok(c[286].rate >= 0.95, `${absorption}: at frame 286 her hands are back at speed (${c[286].rate})`);
    for (let i = 1; i < c.length; i++) assert.ok(Math.abs(c[i].advance - c[i - 1].advance) <= dt * 1.875 / K.stop.calmS * dt + 1e-12, `${absorption}: the clock's speed is continuous at ${i}`);
    const firstHeld = c.findIndex(f => f.advance === 0), resumed = c.findIndex((f, i) => i > firstHeld && f.advance > 0);
    assert.ok(firstHeld > 90 && resumed > 246, `${absorption}: held from ${firstHeld}, goes on from ${resumed}`);
  }
});

test('shared scenario, frame-171 branch: an outside action takes over; listening lets go within the quick release and starts nothing after', () => {
  for (const absorption of ['absorbed', 'calm'] as const) {
    const c = claudeCurves({ absorption, branch: true });
    const back = c.find(f => f.i >= branchAt && f.advance === dt)!;
    assert.ok((back.i - branchAt) / hz <= K.limits.quickReleaseS + dt, `${absorption}: own pace again at ${back.i}`);
    assert.ok(c.filter(f => f.i >= back.i).every(f => f.advance === dt && f.turn === 0 && f.level === 0), `${absorption}: the answer at 174 does not bring it back`);
    assert.ok(c.filter(f => f.i >= branchAt + Math.ceil(K.glance.outS * hz) + 1).every(f => f.look === 0));
  }
});
