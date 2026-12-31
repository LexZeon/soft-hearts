// The head-region readout on the canvas (docs/claude/2026-12-08-vrm-real-shots.md): kept fresh from the drawn-frame path while the readouts are on,
// stamped with the camera it was computed with; the real-shots tool's page function builds the same camera key and judges freshness by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowReadouts, type ReadoutSources } from '../src/unbound/window-mode/window-readouts';
import { REGION_REFRESH_MS, RegionReadout, cameraKey } from '../src/unbound/window-mode/window-region-readout';
// @ts-expect-error plain .mjs
import { headRegionNow } from '../scripts/model-shots/real-shots-page.mjs';
import { readoutTrusted, sameCamera } from '../scripts/model-shots/real-shots-plan.mjs';

const cam = (x = 0, fov = 32) => ({ position: { x, y: 1, z: 5 }, quaternion: { x: 0, y: 0.1, z: 0, w: 0.99 }, fov });
const canvasWith = () => ({ dataset: {} as Record<string, string> }) as unknown as HTMLCanvasElement;
const stamp = (canvas: HTMLCanvasElement) => JSON.parse(canvas.dataset.interactionRegionStamp ?? 'null');
const region = (x: number) => ({ x, y: 10, axisXX: 5, axisXY: 0, axisYX: 0, axisYY: 5, cheeks: [] });

test('with the readouts on, the region is rewritten at once when the camera changes, and otherwise at most every REGION_REFRESH_MS', () => {
  const canvas = canvasWith();
  let now = 0, camera = cam(), computes = 0;
  const out = new RegionReadout(canvas, () => now);
  const frame = (on = true) => out.drawn(on, () => cameraKey(camera, 480, 640), () => { computes++; return region(computes); });
  frame(); assert.equal(computes, 1, 'the first drawn frame writes');
  assert.equal(stamp(canvas).cam, cameraKey(camera, 480, 640));
  now += 16; frame(); frame(); assert.equal(computes, 1, 'same camera, inside the interval: no recompute');
  camera = cam(0.5); now += 16; frame();
  assert.equal(computes, 2, 'a camera change is read at once');
  assert.equal(stamp(canvas).cam, cameraKey(camera, 480, 640), 'and the stamp is the new camera');
  now += REGION_REFRESH_MS + 1; frame(); assert.equal(computes, 3, 'the head moves with the camera still: refreshed after the interval');
  assert.ok(stamp(canvas).n >= 4, 'n counts the drawn frames');
});

test('with the readouts off nothing is computed or written here', () => {
  const canvas = canvasWith();
  const out = new RegionReadout(canvas, () => 0);
  let computes = 0;
  for (let i = 0; i < 5; i++) out.drawn(false, () => 'k', () => { computes++; return region(1); });
  assert.equal(computes, 0);
  assert.deepEqual(Object.keys(canvas.dataset), []);
});

test('WindowReadouts refreshes through its sources in developer mode only, and the touch input write carries the stamp', () => {
  const canvas = canvasWith();
  let developer = false, camera = cam(), computes = 0;
  const sources = { presence: () => 1, clock: () => ({}), guard: () => ({}), mood: () => null, blink: () => 0, closure: () => 0, pinch: () => null,
    clips: () => ({ chat: null, behavior: null, body: null, bridge: {} }), physics: () => null, crying: () => ({ frame: null, support: '', surface: null }),
    poseTime: () => 0, proceduralLife: () => null, herLife: () => null, rps: () => null, music: () => null,
    region: () => { computes++; return region(7); }, cameraKey: () => cameraKey(camera, 480, 640) } as unknown as ReadoutSources;
  let now = 0;
  const readouts = new WindowReadouts(canvas, () => developer, sources, () => now);
  readouts.drawn(); assert.equal(computes, 0); assert.equal(canvas.dataset.interactionRegion, undefined, 'readouts off: untouched');
  developer = true; readouts.drawn();
  assert.equal(computes, 1);
  assert.equal(JSON.parse(canvas.dataset.interactionRegion!).x, 7);
  camera = cam(2); readouts.writeRegion(region(9));
  assert.equal(stamp(canvas).cam, cameraKey(camera, 480, 640), 'a write from the touch input is stamped with the camera of that moment');
});

test('the page function reads the stamp and builds the same camera key the app writes; fresh only when they agree', () => {
  const camera = cam(1.25);
  const canvas = { dataset: { interactionRegion: JSON.stringify(region(3)), interactionRegionStamp: JSON.stringify({ n: 12, cam: cameraKey(camera, 480, 640) }) } };
  const stage = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 640 }), clientWidth: 480, clientHeight: 640 };
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, innerWidth: g.innerWidth, innerHeight: g.innerHeight };
  g.document = { querySelector: (q: string) => (q === '#stage canvas' ? canvas : stage) };
  g.window = { __shots: { last: { camera } } }; g.innerWidth = 480; g.innerHeight = 640;
  try {
    const reading = headRegionNow();
    assert.equal(reading.camNow, cameraKey(camera, 480, 640), 'same text on both sides');
    assert.equal(reading.fresh, true);
    assert.deepEqual(reading.stamp, { n: 12, cam: cameraKey(camera, 480, 640) });
    (g.window as { __shots: { last: { camera: unknown } } }).__shots.last.camera = cam(1.75);
    assert.equal(headRegionNow().fresh, false, 'the camera moved on: the readout is for the old one');
    delete (canvas.dataset as Record<string, string>).interactionRegionStamp;
    assert.equal(headRegionNow().fresh, false, 'no stamp: never fresh');
  } finally { Object.assign(g, saved); }
});

test('readoutTrusted needs a fresh reading and a camera that stood still; sameCamera ignores storage rounding', () => {
  const a = { camNow: 'k1', fresh: true }, b = { camNow: 'k1', fresh: true };
  assert.equal(readoutTrusted(null, a), false, 'a first reading alone is not enough');
  assert.equal(readoutTrusted(a, b), true);
  assert.equal(readoutTrusted(a, { camNow: 'k2', fresh: true }), false, 'the camera still moves');
  assert.equal(readoutTrusted(a, { camNow: 'k1', fresh: false }), false, 'stale readout');
  assert.equal(readoutTrusted(a, null), false);
  const base = { yaw: 0, pitch: 0, distance: 30, targetX: 0, targetY: 10, targetZ: 0, fov: 32 };
  assert.equal(sameCamera(base, { ...base, distance: 30.0004 }), true);
  assert.equal(sameCamera(base, { ...base, distance: 25 }), false);
  assert.equal(sameCamera(base, null), false);
});

test('meanRegion averages the head readings (one reading is itself; the cheeks stay the first one\'s)', async () => {
  const { meanRegion } = await import('../scripts/model-shots/real-shots-plan.mjs');
  const one = { ...region(10), cheeks: [{ side: 'left', x: 1, y: 2 }] };
  assert.deepEqual(meanRegion([one]), one);
  const mean = meanRegion([one, { ...region(20), axisXX: 15, cheeks: [] }]);
  assert.equal(mean.x, 15); assert.equal(mean.axisXX, 10); assert.deepEqual(mean.cheeks, one.cheeks);
});

test('faceStep with a gain below 1 moves and zooms only part of the way', async () => {
  const { faceStep } = await import('../scripts/model-shots/real-shots-plan.mjs');
  const cam = { yaw: 0, pitch: 0, distance: 30, targetX: 0, targetY: 10, targetZ: 0, fov: 32 };
  const high = { x: 240, y: 120, axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20 }, win = { width: 480, height: 640 };
  const full = faceStep(cam, high, win), half = faceStep(cam, high, win, { gain: 0.5 });
  assert.ok(half.distance < cam.distance && half.distance > full.distance, 'nearer, but not all the way');
  assert.ok(half.targetY > cam.targetY && half.targetY < full.targetY, 'aims up, but not all the way');
});
