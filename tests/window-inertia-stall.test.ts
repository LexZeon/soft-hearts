// Her window after a stall or a hidden stretch: the stage caps the time it animates by (0.1 s), so how long it really was comes beside it
// (docs/claude/2026-12-25-small-leftovers-words.md, item 5; c640).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WindowRide } from '../src/unbound/window-mode/window-inertia';
import { listenBody } from './helpers/window-listen-run';
import { NEUTRAL } from './helpers/window-inertia-run';

/** Held still, then `gap` real seconds with no frame, during which the window went 600 px; the frames are drawn as the stage draws them. */
async function afterGap(gap: number): Promise<number> {
  const g = await listenBody('gene'), place = { x: 100, y: 100 };
  const ride = new WindowRide(() => ({ held: true, x: place.x, y: place.y, ratio: 1 }), { push() {}, carried() {} }, () => false);
  const frame = (real: number) => ride.frame(Math.min(real, 0.1), { body: g.figure, camera: g.camera, height: 640, character: NEUTRAL, mood: null, hurt: null, free: true, head: true, face: true, mouth: true }, real);
  try {
    for (let i = 0; i < 30; i++) frame(1 / 60);
    place.x += 600; frame(gap);
    let most = 0;
    for (let i = 0; i < 30; i++) { frame(1 / 60); most = Math.max(most, Math.abs(ride.readout().speed)); }
    return most;
  } finally { ride.clear(); g.close(); }
}

test('where the window went during a stall is no pull; a move between two ordinary frames still is', async () => {
  assert.equal(await afterGap(0.6), 0);
  assert.equal(await afterGap(4), 0);
  assert.ok(await afterGap(1 / 60) > 0);
});

test('the stage hands the real time to the ride', () => {
  assert.match(readFileSync('src/unbound/window-mode/window-liveliness.ts', 'utf8'), /!owners\.feeding \}, physicsDelta\) \?\? null;/u);
});
