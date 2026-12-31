// C-485 review: a failed head-region refresh must not leave the previous region looking current.
//
// The app's stamp says WHICH CAMERA a region was computed with. When the refresh cannot compute a region
// (no head / the model is loading / a degenerate side-on projection) the old region stays on the canvas. If the
// camera has not changed since, the old stamp still equals the page's camera key, so `headRegionNow().fresh`
// stays true and a reader (the real-shots tool) trusts a region that is no longer measured. This test pins the
// missing invalidation.
// From the C-485 review (DeepSeek), docs/claude/2026-12-08-vrm-real-shots.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGION_REFRESH_MS, RegionReadout, cameraKey } from '../src/unbound/window-mode/window-region-readout';
// @ts-expect-error plain .mjs
import { headRegionNow } from '../scripts/model-shots/real-shots-page.mjs';

const cam = (x = 0) => ({ position: { x, y: 1, z: 5 }, quaternion: { x: 0, y: 0.1, z: 0, w: 0.99 }, fov: 32 });
const region = { x: 3, y: 10, axisXX: 5, axisXY: 0, axisYX: 0, axisYY: 5, cheeks: [] };
const stage = { clientWidth: 480, clientHeight: 640, getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 640 }) };
const stamp = (canvas: HTMLCanvasElement) => JSON.parse(canvas.dataset.interactionRegionStamp ?? 'null');
const canvasWith = () => ({ dataset: {} as Record<string, string> }) as unknown as HTMLCanvasElement;

/** What the real-shots page sees: headRegionNow() with this canvas and this camera in the page's globals. */
function read(canvas: HTMLCanvasElement, camera: ReturnType<typeof cam>) {
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  g.document = { querySelector: (q: string) => (q === '#stage canvas' ? canvas : stage) };
  g.window = { __shots: { last: { camera } } }; g.innerWidth = 480; g.innerHeight = 640;
  try { return headRegionNow(); } finally { Object.assign(g, saved); }
}

test('a failed refresh with the same camera does not leave the old region looking fresh', () => {
  const canvas = canvasWith(), camera = cam();
  let now = 0;
  const out = new RegionReadout(canvas, () => now);
  out.drawn(true, () => cameraKey(camera, 480, 640), () => region);
  assert.equal(read(canvas, camera).fresh, true, 'a successful write is fresh for its camera');
  assert.equal(read(canvas, camera).region.x, 3);
  now += REGION_REFRESH_MS + 1;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => null); // no head this time: nothing was measured
  const reading = read(canvas, camera);
  assert.equal(reading.region.x, 3, 'the old value is still the last one on the canvas');
  assert.equal(reading.fresh, false, 'but it must not be presented as measured for this camera now');
  assert.notEqual(stamp(canvas).cam, cameraKey(camera, 480, 640), 'the stamp no longer names this camera');
});

test('a failed refresh after a camera change is not fresh either (the old stamp names the old camera)', () => {
  const canvas = canvasWith();
  let now = 0, camera = cam();
  const out = new RegionReadout(canvas, () => now);
  out.drawn(true, () => cameraKey(camera, 480, 640), () => region);
  camera = cam(1); now += 16;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => null);
  assert.equal(read(canvas, camera).fresh, false, 'the old stamp is for another camera');
});

test('a camera that moves away and comes back, failing both times, does not bring the old region back to fresh', () => {
  const canvas = canvasWith();
  let now = 0, camera = cam();
  const out = new RegionReadout(canvas, () => now);
  out.drawn(true, () => cameraKey(camera, 480, 640), () => region); // measured with camera A
  camera = cam(1); now += 16;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => null);   // camera B: nothing measured
  camera = cam(); now += 16;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => null);   // back to A: still nothing measured
  assert.equal(read(canvas, camera).fresh, false, 'the region on the canvas was not measured now, even though it was once measured with this camera');
});

test('after the invalidation a later successful compute is fresh again', () => {
  const canvas = canvasWith(), camera = cam();
  let now = 0;
  const out = new RegionReadout(canvas, () => now);
  out.drawn(true, () => cameraKey(camera, 480, 640), () => region);
  now += REGION_REFRESH_MS + 1;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => null);
  assert.equal(read(canvas, camera).fresh, false);
  now += REGION_REFRESH_MS + 1;
  out.drawn(true, () => cameraKey(camera, 480, 640), () => ({ ...region, x: 4 }));
  const reading = read(canvas, camera);
  assert.equal(reading.fresh, true, 'a real measurement restores freshness');
  assert.equal(reading.region.x, 4);
});
