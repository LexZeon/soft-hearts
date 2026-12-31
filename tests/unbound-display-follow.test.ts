import assert from 'node:assert/strict';
import test from 'node:test';
import { arrivalAcross, carryBounds, displayOfRect, neighbourDisplay, type FollowDisplay } from '../electron/unbound/display-follow';

const A: FollowDisplay = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 } };
const B: FollowDisplay = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 } };
const C: FollowDisplay = { id: 3, bounds: { x: -1920, y: 100, width: 1920, height: 1080 }, workArea: { x: -1920, y: 100, width: 1920, height: 1040 } };

test('the neighbour is the display beyond the pushed edge, or nothing', () => {
  assert.equal(neighbourDisplay([A, B], 1, 1, 400)?.id, 2);
  assert.equal(neighbourDisplay([A, B], 2, -1, 400)?.id, 1);
  assert.equal(neighbourDisplay([A, B], 1, -1, 400), null, 'nothing to the left of the first display');
  assert.equal(neighbourDisplay([A, B], 2, 1, 400), null);
  assert.equal(neighbourDisplay([A, B, C], 1, -1, 400)?.id, 3, 'a display at negative coordinates is the left neighbour');
  assert.equal(neighbourDisplay([A, B], 99, 1, 400), null, 'an unknown current display hands over nowhere');
});

test('a display above or below (no shared height) and one far away are not neighbours', () => {
  const below = { ...B, id: 4, bounds: { x: 0, y: 960, width: 1536, height: 900 } };
  assert.equal(neighbourDisplay([A, below], 1, 1, 400), null);
  const far = { ...B, id: 5, bounds: { x: 5000, y: 0, width: 1000, height: 1000 } };
  assert.equal(neighbourDisplay([A, far], 1, 1, 400), null);
});

test('she steps in just inside the opposite edge', () => {
  assert.ok(arrivalAcross(1) < 0.2 && arrivalAcross(1) > 0.05);
  assert.ok(arrivalAcross(-1) > 0.8 && arrivalAcross(-1) < 0.95);
});

test('the companion window is carried to the same spot on the new work area, fully inside it', () => {
  assert.deepEqual(carryBounds({ x: 1100, y: 340, width: 400, height: 560 }, A, B), { x: 2636, y: 340, width: 400, height: 560 });
  assert.deepEqual(carryBounds({ x: 3600, y: 800, width: 400, height: 560 }, B, A), { x: 1136, y: 360, width: 400, height: 560 });
  const tiny = { ...A, workArea: { x: 0, y: 0, width: 300, height: 300 } };
  assert.deepEqual(carryBounds({ x: 3600, y: 800, width: 400, height: 560 }, B, tiny), { x: 0, y: 0, width: 300, height: 300 });
});

test('the display of a rectangle is the one holding its centre, else the nearest', () => {
  assert.equal(displayOfRect([A, B], { x: 2000, y: 100, width: 400, height: 560 })?.id, 2);
  assert.equal(displayOfRect([A, B], { x: 1400, y: 100, width: 300, height: 560 })?.id, 2);
  assert.equal(displayOfRect([A, B], { x: -900, y: 100, width: 400, height: 560 })?.id, 1);
  assert.equal(displayOfRect([], { x: 0, y: 0, width: 1, height: 1 }), null);
});
