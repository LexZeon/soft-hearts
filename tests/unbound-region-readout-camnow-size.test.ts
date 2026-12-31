// C-485 review, test hardening (this file PASSES on the current code; it exists to close a hole in the old test):
// the page's `camNow` must be built from `#stage.clientWidth/clientHeight`, the same size the app's `cameraKey`
// and the head region use. `scripts/model-shots/real-shots-page.mjs` also reads `getBoundingClientRect()`, but that
// is a different number when the element is fractional or transformed, and the old test set both to the same value,
// so using the rect for the key survived. This test makes the two values differ.
//
// From the C-485 review (DeepSeek), docs/claude/2026-12-08-vrm-real-shots.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraKey } from '../src/unbound/window-mode/window-region-readout';
// @ts-expect-error plain .mjs
import { headRegionNow } from '../scripts/model-shots/real-shots-page.mjs';

const camera = { position: { x: 0, y: 1, z: 5 }, quaternion: { x: 0, y: 0.1, z: 0, w: 0.99 }, fov: 32 };
const region = { x: 3, y: 10, axisXX: 5, axisXY: 0, axisYX: 0, axisYY: 5, cheeks: [] };

test('camNow uses the stage client size, not the fractional bounding rect', () => {
  const canvas = { dataset: {
    interactionRegion: JSON.stringify(region),
    interactionRegionStamp: JSON.stringify({ n: 4, cam: cameraKey(camera, 500, 700) }),
  } };
  const stage = { clientWidth: 500, clientHeight: 700, getBoundingClientRect: () => ({ left: 0, top: 0, width: 480.5, height: 640.25 }) };
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  g.document = { querySelector: (q: string) => (q === '#stage canvas' ? canvas : stage) };
  g.window = { __shots: { last: { camera } } }; g.innerWidth = 500; g.innerHeight = 700;
  try {
    const reading = headRegionNow();
    assert.equal(reading.camNow, cameraKey(camera, 500, 700), 'the key is made from clientWidth/clientHeight');
    assert.equal(reading.fresh, true, 'and a region stamped with that key is fresh');
  } finally { Object.assign(g, saved); }
});
