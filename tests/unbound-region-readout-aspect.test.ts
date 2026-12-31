// C-485 review: the camera key must name the PROJECTION, not only the camera pose/fov and the window size.
//
// On a window resize the browser runs the animation-frame callbacks BEFORE the ResizeObserver callback: the
// window's clientWidth/Height are already the new size, while the app's WindowView.resize() (which updates
// camera.aspect + projectionMatrix) has not run yet. In that frame the refreshed region is measured with the
// OLD projection but stamped with the NEW window size. If the key does not include the aspect, the next page
// read (after the ResizeObserver re-rendered with the new projection) still matches the stamp, and the reader
// gets `fresh: true` for a region that does not describe the picture on screen until the 100 ms refresh.
//
// From the C-485 review (DeepSeek), docs/claude/2026-12-08-vrm-real-shots.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraKey } from '../src/unbound/window-mode/window-region-readout';
// @ts-expect-error plain .mjs
import { headRegionNow } from '../scripts/model-shots/real-shots-page.mjs';

const cam = (x = 0, aspect?: number) => ({ position: { x, y: 1, z: 5 }, quaternion: { x: 0, y: 0.1, z: 0, w: 0.99 }, fov: 32, ...(aspect === undefined ? {} : { aspect }) });
const region = { x: 3, y: 10, axisXX: 5, axisXY: 0, axisYX: 0, axisYY: 5, cheeks: [] };
const stage = { clientWidth: 600, clientHeight: 400, getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }) };

function read(canvas: { dataset: Record<string, string> }, camera: ReturnType<typeof cam>) {
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  g.document = { querySelector: (q: string) => (q === '#stage canvas' ? canvas : stage) };
  g.window = { __shots: { last: { camera } } }; g.innerWidth = 600; g.innerHeight = 400;
  try { return headRegionNow(); } finally { Object.assign(g, saved); }
}

test('two cameras that differ only in aspect are different keys', () => {
  const a = cam(0, 0.75), b = cam(0, 1.5);
  assert.notEqual(cameraKey(a, 600, 400), cameraKey(b, 600, 400), 'the projection changed, so the key must change');
});

test('a region stamped for one projection is not fresh under another at the same window size', () => {
  const canvas = { dataset: {
    interactionRegion: JSON.stringify(region),
    interactionRegionStamp: JSON.stringify({ n: 2, cam: cameraKey(cam(0, 0.75), 600, 400) }),
  } };
  const reading = read(canvas, cam(0, 1.5)); // 0.75 -> 1.5: the resize's projection update, same client size
  assert.equal(reading.fresh, false, 'an old-aspect region must not be trusted after the projection changed');
});

test('the same projection is still fresh (the normal reader path)', () => {
  const canvas = { dataset: {
    interactionRegion: JSON.stringify(region),
    interactionRegionStamp: JSON.stringify({ n: 2, cam: cameraKey(cam(0, 0.75), 600, 400) }),
  } };
  assert.equal(read(canvas, cam(0, 0.75)).fresh, true);
});
