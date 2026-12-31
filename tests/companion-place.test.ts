import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CompanionPlaceStore, placeOf, startingCompanionPosition, type PlaceDisplay } from '../electron/stage/companion-place';

const A: PlaceDisplay = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 } };
const B: PlaceDisplay = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 } };
const SIZE = { width: 400, height: 560 };

test('a window left on the second display is remembered with that display and opens there next time', () => {
  const place = placeOf({ x: 2000, y: 300, width: 400, height: 560 }, [A, B])!;
  assert.equal(place.displayId, 2);
  assert.deepEqual(startingCompanionPosition(place, [A, B], A, SIZE, {}, 'stable'), { x: 2000, y: 300 });
});

test('the same spot on the display follows the display if the arrangement moved it', () => {
  const place = placeOf({ x: 2000, y: 300, width: 400, height: 560 }, [A, B])!;
  const moved = { ...B, bounds: { ...B.bounds, x: 1600 }, workArea: { ...B.workArea, x: 1600 } };
  assert.deepEqual(startingCompanionPosition(place, [A, moved], A, SIZE, {}, 'stable'), { x: 2064, y: 300 });
});

test('a display that is gone sends her back to the primary, fully visible', () => {
  const place = placeOf({ x: 2000, y: 300, width: 400, height: 560 }, [A, B])!;
  const p = startingCompanionPosition(place, [A], A, SIZE, {}, 'stable');
  assert.ok(p.x >= 0 && p.y >= 0 && p.x + 400 <= 1536 && p.y + 560 <= 920, JSON.stringify(p));
});

test('a remembered spot that no longer fits the work area is pulled inside it', () => {
  const place = placeOf({ x: 3600, y: 1000, width: 400, height: 560 }, [A, B])!;
  const small = { ...B, bounds: { ...B.bounds, width: 1920, height: 1080 }, workArea: { x: 1536, y: 0, width: 1920, height: 1040 } };
  const p = startingCompanionPosition({ ...place, displayBounds: small.bounds }, [A, small], A, SIZE, {}, 'stable');
  assert.ok(p.x + 400 <= 3456 && p.y + 560 <= 1040 && p.x >= 1536);
});

test('garbage or missing memory and test launches use the usual corner of the primary', () => {
  const usual = startingCompanionPosition(null, [A, B], A, SIZE, {}, 'stable');
  assert.deepEqual(startingCompanionPosition({ displayId: 'x' }, [A, B], A, SIZE, {}, 'stable'), usual);
  const place = placeOf({ x: 2000, y: 300, width: 400, height: 560 }, [A, B])!;
  const test = startingCompanionPosition(place, [A, B], A, SIZE, { SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, 'dev'); // no-pet-ok: the existing test-env variable name
  assert.deepEqual(test, { x: 30, y: 30 });
});

test('the store round-trips and survives a missing or broken file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-place-'));
  try {
    const store = new CompanionPlaceStore(dir);
    assert.equal(store.load(), null);
    const place = placeOf({ x: 2000, y: 300, width: 400, height: 560 }, [A, B])!;
    store.save(place);
    assert.deepEqual(store.load(), place);
    fs.writeFileSync(path.join(dir, 'companion-place.json'), '{nope');
    assert.equal(store.load(), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
