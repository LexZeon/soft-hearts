// C-474 review of I-281 step 3, second finding: the blink's point read straight down misses a lid that also slides sideways. The read follows
// the upper margin to where it lands; the straight-down point still decides whether a model is left alone (at about 1) or acted on, so a model
// that only looked shut at 1 by the old measure keeps its file's own blink.
// Synthetic face here; the bundled One and Mumi are read in i281-lid-closing.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readLids, type LidClosingFace } from '../shared/behaviors/part-mix/lid-closing';

/** Two eyes, each a patch of skin with the eye's hole (as i281-lid-closing.test.ts builds it), sheared up to the right (`slope`: the lower
 *  margin's height depends on x, so a sideways slide changes where the lids meet) and with the upper margin sliding `slide` at full weight. */
function eyeFace({ down, slope = 0, slide = 0 }: { down: number; slope?: number; slide?: number }) {
  const columns = 10, pos: number[] = [], dy: number[] = [], dx: number[] = [], index: number[] = [];
  const strip = (top: number, bottom: number, n: number, skip?: (c: number) => boolean) => {
    for (let c = 0; c < n; c++) { if (skip?.(c)) continue; const a = top + c, b = top + c + 1, d = bottom + c, e = bottom + c + 1; index.push(a, d, b, b, d, e); }
  };
  for (const x0 of [-3, 1]) {
    const n = columns + 2;
    const row = (y: number, d: number, sx: number) => {
      const first = pos.length / 3;
      for (let c = 0; c <= n; c++) {
        const inside = c >= 1 && c <= columns + 1, x = x0 + 2 * (c - 1) / columns;
        pos.push(x, y + slope * x, 0); dy.push(inside ? d : 0); dx.push(inside ? sx : 0);
      }
      return first;
    };
    const rows = [row(3, 0, 0), row(2, -down, slide), row(1, -down, slide), row(0, 0, 0), row(-1, 0, 0), row(-2, 0, 0)];
    for (let r = 0; r + 1 < rows.length; r++) strip(rows[r], rows[r + 1], n, r === 2 ? c => c >= 1 && c <= columns : undefined);
  }
  return { pos, dy, dx, index };
}

const faceOf = (f: ReturnType<typeof eyeFace>): LidClosingFace => ({
  count: f.pos.length / 3,
  x: v => f.pos[v * 3], y: v => f.pos[v * 3 + 1], z: v => f.pos[v * 3 + 2],
  blinkDx: v => f.dx[v], blinkDy: v => f.dy[v], index: f.index,
});

const near = (a: number | null, b: number, eps = 1e-6) => a !== null && Math.abs(a - b) <= eps;

test('where the lid lands, not straight down: a sliding lid is read earlier, and the straight-down point still decides whether to touch the model', () => {
  // A sheared face: the lower margin rises 1.5 per x to the right, and the upper margin slides 0.4 right as it closes (so it lands where
  // the lower margin is 0.6 higher). Straight down the lids meet at 0.8; where the lid lands, at 1 / (1.25 + 0.6) = 0.54.
  const slide = eyeFace({ down: 1.25, slope: 1.5, slide: 0.4 }), read = readLids(faceOf(slide));
  assert.ok(near(read.openings[0].point, 0.8), `straight down ${read.openings[0].point}`);
  assert.ok(near(read.openings[0].landing, 0.54054, 1e-4), `where it lands ${read.openings[0].landing}`);
  assert.ok(near(read.closing.point, 0.54054, 1e-4), `the point is where the lids meet (${read.closing.point})`);

  // The same slide on a blink that the straight-down read already puts at 0.99: the model is left as its author made it, even though where
  // the lid lands the read would say 1 / (1.0101 + 0.3) = 0.76. This is what keeps Mumi's 0.984 from becoming a scaled 0.932.
  const late = readLids(faceOf(eyeFace({ down: 1 / 0.99, slope: 1.5, slide: 0.2 })));
  assert.equal(late.closing.point, null, 'a model that already shuts at about 1 by the old read is left');
  assert.equal(late.closing.why, 'shuts-at-one');
  assert.ok(late.openings[0].landing !== null && late.openings[0].landing < 0.8, `its landing read is earlier (${late.openings[0].landing})`);
});

test('a lid that does not slide is read exactly as before', () => {
  const f = eyeFace({ down: 1.25 }), face = faceOf(f), read = readLids(face);
  assert.ok(near(read.closing.point, 0.8), `read ${read.closing.point}`);
  // No blinkDx at all: the face is the old interface, and the landing read falls back to straight down.
  const old: LidClosingFace = { ...face, blinkDx: undefined };
  assert.ok(near(readLids(old).closing.point, 0.8));
});
