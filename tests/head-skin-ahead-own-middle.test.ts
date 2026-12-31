// DeepSeek c604 #7 (docs/claude/2026-12-20-deepseek-c604-fixes.md "head skin: ahead from the piece's own middle"): the front worn rule
// (src/unbound/head-skin.ts, DeepSeek c603 #2) asks whether the piece lying inside another is centred straight ahead (FACE_AHEAD_DEG). It
// used to look from the head's middle, the 2–98 % middle of every point the head bone carries, so any other piece moved it:
//  - a long lock hanging below the chin pulled it down, the mouth's inside lay level with it, and her face skin was taken for a shell over
//    that inside: the cheeks sank to 71 mm, the chin to 75 mm, the mouth to 85 mm on a 90 mm head (the same head without the lock: 90);
//  - a hat above (or a lock below) a wig over a face that is only a mask moved the mask off straight ahead, so the wig was her face again
//    (every anchor on the wig, 99 or 117 mm out);
//  - a wig over a mask with the mouth's inside behind it: the mask was taken for a shell over that inside (cheeks 64 mm).
// Then ahead was seen from the middle of the piece lying over; since 2026-12-20 (Codex T-1705: a real hood's own middle sits high above
// the face) no direction is asked at all, only the shape of the piece inside (tests/head-skin-face-shaped.test.ts). These cases stay as
// guards. Long hair behind (which moves the head's middle 36–64 mm back) read right before and still does. Synthetic heads, any model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MM, ballHead, faceAnchors, type Ball } from './helpers/head-balls';
import { measureHead } from '../src/unbound/arm-reach-head';

const R = 90;
const skin: Ball = { radius: R };
const mask: Ball = { radius: R, keep: (_x, _y, z) => z > 0.8 * R };
const mouthInside: Ball = { radius: 30, at: [0, -30, 48], grid: [24, 16] };
const lockBelow: Ball = { radius: 40, at: [0, -110, 0], grid: [24, 16] };
const hairBehind: Ball = { radius: 60, at: [0, -20, -130], grid: [24, 16] };
const hatAbove: Ball = { radius: 50, at: [0, 150, 0], grid: [24, 16] };
const lockBelowShell: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] }; // below the 1.3 R wig, not through it
const wig = (at: number): Ball => ({ radius: R * at });

/** Each anchor's distance from the skin's middle (mm), by name. */
function radii(balls: Ball[], only?: string[]) {
  const { mesh, head } = ballHead(balls);
  return Object.entries(faceAnchors(measureHead(mesh, head)!)).filter(([name]) => !only || only.includes(name)).map(([name, p]) => [name, p.length() / MM] as const);
}

test('a lock below or hair behind the head does not make her face skin a shell over the inside of her mouth', () => {
  for (const [name, r] of radii([skin, lockBelow])) assert.ok(Math.abs(r - R) < 1, `without the mouth's inside, ${name}: ${r.toFixed(1)} mm`);
  for (const [what, other] of [['a lock below', lockBelow], ['hair behind', hairBehind]] as const) {
    for (const [name, r] of radii([skin, mouthInside, other])) {
      assert.ok(Math.abs(r - R) < 1, `${what}, with the mouth's inside: ${name} at ${r.toFixed(1)} mm (her skin: ${R} mm)`);
    }
  }
});

test('a hat above or a lock below a wig over a face that is only a mask: the wig is still not her face', () => {
  for (const at of [1.1, 1.3]) for (const [what, other] of [['nothing', null], ['a hat above', hatAbove], ['a lock below', lockBelowShell]] as const) {
    for (const [name, r] of radii([mask, wig(at), ...(other ? [other] : [])])) {
      assert.ok(r <= R * 1.01, `wig at ${at} R, ${what}: ${name} on the wig, ${r.toFixed(1)} mm from the middle (her skin: ${R} mm)`);
    }
  }
});

test('a wig over a mask with the inside of the mouth behind it: the mask stays her face', () => {
  // The cheeks and the mouth (the chin takes the lowest of her large pieces in the middle, the inside's underside, as without the wig).
  for (const at of [1.1, 1.3]) for (const [name, r] of radii([mask, wig(at), mouthInside], ['left cheek', 'right cheek', 'mouth'])) {
    assert.ok(Math.abs(r - R) < 1, `wig at ${at} R: ${name} at ${r.toFixed(1)} mm (her skin: ${R} mm)`);
  }
});
