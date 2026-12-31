// C-472 counterexamples: step 1's reading and step 2's reshaping on topologies the delivered tests do not build.
// Each test says what the patch makes happen; where a knob can turn the new rule off, it also shows the failure the rule prevents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LID_CLOSING, readLids, type LidClosingFace } from '../shared/behaviors/part-mix/lid-closing';
import { LID_RESHAPE, reshapeLids, type LidReshapeFace } from '../shared/behaviors/part-mix/lid-reshape';

interface Layer { from?: number; to?: number; top?: number; bottom?: number; topDrop?: number; bottomDrop?: number; z?: number }

/** Two eyes (as tests/i281-lid-closing.test.ts builds them), each a skin patch with its hole; optional strips, one material group each. */
function eyeFace({ down = 1.25, columns = 10, layers = [] as Layer[], openRightEdge = false } = {}) {
  const pos: number[] = [], dy: number[] = [], index: number[] = [];
  const quad = (top: number, bottom: number, n: number, skip?: (c: number) => boolean) => {
    for (let c = 0; c < n; c++) { if (skip?.(c)) continue; const a = top + c, b = top + c + 1, d = bottom + c, e = bottom + c + 1; index.push(a, d, b, b, d, e); }
  };
  for (const x0 of [-3, 1]) {
    const n = columns + 2, row = (y: number, d: number) => {
      const first = pos.length / 3;
      for (let c = 0; c <= n; c++) { const inside = c >= 1 && c <= columns + 1; pos.push(x0 + 2 * (c - 1) / columns, y, 0); dy.push(inside ? d : 0); }
      return first;
    };
    const rows = [row(3, 0), row(2, -down), row(1, -down), row(0, 0), row(-1, 0), row(-2, 0)];
    const skip = (r: number) => r === 2 ? (c: number) => c >= 1 && c <= (openRightEdge ? columns + 1 : columns) : undefined;
    for (let r = 0; r + 1 < rows.length; r++) quad(rows[r], rows[r + 1], n, skip(r));
  }
  const groups = [{ start: 0, count: index.length }];
  const layerVerts: number[][] = [];
  for (const layer of layers) {
    const { from = 0, to = 1, top = 1.05, bottom = 0.95, topDrop = down, bottomDrop = 0, z = 0.02 } = layer;
    const start = index.length, verts: number[] = [];
    for (const x0 of [-3, 1]) {
      const part = (y: number, d: number) => {
        const first = pos.length / 3;
        for (let c = 0; c <= 10; c++) { pos.push(x0 + 2 * (from + (to - from) * c / 10), y, z); dy.push(d); verts.push(pos.length / 3 - 1); }
        return first;
      };
      quad(part(top, -topDrop), part(bottom, -bottomDrop), 10);
    }
    groups.push({ start, count: index.length - start }); layerVerts.push(verts);
  }
  const face: LidReshapeFace = { count: pos.length / 3, index, groups, x: v => pos[v * 3], y: v => pos[v * 3 + 1], z: v => pos[v * 3 + 2], blinkDx: () => 0, blinkDz: () => 0, blinkDy: v => dy[v] };
  return { face, pos, dy, layerVerts };
}

const firstEye = (verts: readonly number[], face: LidClosingFace, side = -1) => verts.filter(v => face.x(v) * side > 0);

test('C472-1: a full-width lash card whose top row is lowered and bottom row still is a layer, not an eye: it is laid on the seam, not crushed onto its own bottom edge', () => {
  const { face, layerVerts } = eyeFace({ layers: [{ from: 0, to: 1, top: 1.05, bottom: 0.95, topDrop: 1.25, bottomDrop: 0 }] });
  const read = readLids(face);
  assert.equal(read.openings.length, 2, `the two eyes only, not the lash's thin band too (${read.openings.length})`);
  assert.ok(read.closing.point !== null && Math.abs(read.closing.point - 0.8) < 1e-9, String(read.closing.point));
  const shaped = reshapeLids(face, LID_RESHAPE, read);
  assert.equal(shaped.why, 'reshaped');
  const r = shaped.reshape!, lash = firstEye(layerVerts[0], face);
  const top = lash.filter(v => face.y(v) > 1), bottom = lash.filter(v => face.y(v) < 1), seam = -LID_RESHAPE.under * 2;
  for (const v of top) assert.ok(Math.abs(face.y(v) + r.dy[v] - seam) < 0.02, `the lash's lowered edge falls to the seam (${(face.y(v) + r.dy[v]).toFixed(3)})`);
  for (const v of bottom) assert.ok(Math.abs(r.dy[v]) < 1e-9, 'its still row stays on the skin');
  // Without the thin-band rule (openAspect 0, the delivered reading) the lash becomes an eye of its own and its lowered edge is crushed to
  // its own bottom row, 0.94 above the seam: the failure the rule prevents.
  const old = readLids(face, { ...LID_CLOSING, openAspect: 0 } as unknown as typeof LID_CLOSING);
  assert.equal(old.openings.length, 4, 'the old reading counts the lash as an eye');
  const wrong = reshapeLids(face, LID_RESHAPE, old).reshape!;
  const crushed = Math.min(...top.map(v => face.y(v) + wrong.dy[v]));
  assert.ok(crushed > 0.5, `the old reading leaves the lash at ${crushed.toFixed(3)}, not at the seam`);
});

test('C472-2: a lowered brow (a separate decal group wholly above the open lid) is not pressed onto the seam; a liner that reaches the lid still is', () => {
  // The brow is 0.4 .. 0.45 above the open upper margin (y 1) and moves the whole 1.25 with the blink: in the liner band, but not on the lid.
  const { face, layerVerts } = eyeFace({ layers: [{ from: 0, to: 1, top: 1.45, bottom: 1.4, topDrop: 1.25, bottomDrop: 1.25 }] });
  const shaped = reshapeLids(face, LID_RESHAPE, readLids(face));
  assert.equal(shaped.why, 'reshaped', String(shaped.why));
  const r = shaped.reshape!, brow = firstEye(layerVerts[0], face);
  for (const v of brow) assert.ok(face.y(v) + r.dy[v] > 0.2, `the brow stays above the shut lid, not on the seam (${(face.y(v) + r.dy[v]).toFixed(3)})`);
  for (const v of brow) assert.ok(r.keep[v] < 1, 'it still follows the lid by the author\'s share');

  // A liner drawn over the lid margin (its lowest row below the open upper margin) is still laid flat on the seam.
  const lined = eyeFace({ layers: [{ from: 0, to: 1, top: 1.02, bottom: 0.95, topDrop: 1.25, bottomDrop: 0 }] });
  const linedShaped = reshapeLids(lined.face, LID_RESHAPE, readLids(lined.face));
  assert.equal(linedShaped.why, 'reshaped');
  const lr = linedShaped.reshape!, liner = firstEye(lined.layerVerts[0], lined.face), seam = -LID_RESHAPE.under * 2;
  for (const v of liner.filter(v => lined.face.y(v) > 1)) assert.ok(Math.abs(lined.face.y(v) + lr.dy[v] - seam) < 0.02, `the liner is laid on the seam (${(lined.face.y(v) + lr.dy[v]).toFixed(3)})`);
});

test('C472-3: topologies that must not produce a wrong scale are not read: a hole joined across both eyes, a hole opened to the face outline, few lid vertices, a wide thin crease', () => {
  // Two eyes' holes joined into one: no eye's upper margin is that wide, so it is not read (the model is left as it is).
  const joined = (() => {
    const pos: number[] = [], dy: number[] = [], index: number[] = [];
    const n = 30, row = (y: number, d: number) => { const first = pos.length / 3; for (let c = 0; c <= n; c++) { pos.push(-3 + 6 * c / n, y, 0); dy.push(c > 0 && c < n ? d : 0); } return first; };
    const rows = [row(3, 0), row(2, -1.25), row(1, -1.25), row(0, 0), row(-1, 0)];
    const quad = (a: number, b: number, skip?: (c: number) => boolean) => { for (let c = 0; c < n; c++) { if (skip?.(c)) continue; index.push(a + c, b + c, a + c + 1, a + c + 1, b + c, b + c + 1); } };
    quad(rows[0], rows[1]); quad(rows[1], rows[2]); quad(rows[2], rows[3], c => c < 1 || c >= n - 1); quad(rows[3], rows[4]);
    return { count: pos.length / 3, x: (v: number) => pos[v * 3], y: (v: number) => pos[v * 3 + 1], z: () => 0, blinkDy: (v: number) => dy[v], index } as LidClosingFace;
  })();
  assert.equal(readLids(joined).closing.point, null, 'one hole across both eyes: not an eye');
  // A hole whose right edge runs into the outer boundary: the rim is one long path with the face's outline. It is either read right or not
  // read at all; the outline's still vertices must not turn it into a different number.
  const opened = eyeFace({ openRightEdge: true });
  const openedRead = readLids(opened.face).closing;
  assert.ok(openedRead.point === null || Math.abs(openedRead.point - 0.8) < 1e-9, `opened rim: ${openedRead.why} ${openedRead.point}`);
  // Few upper-margin vertices (columns 3): too few agree in the middle, so nothing is acted on.
  assert.equal(readLids(eyeFace({ columns: 3 }).face).closing.point, null, 'few lid vertices: not read');
  // A wide, thin crease inside the opening: over half the eye across, but flat; the width rule alone would let it through.
  const creased = eyeFace({ layers: [{ from: 0.1, to: 0.9, top: 0.5, bottom: 0.35, topDrop: 1.25, bottomDrop: 0 }] });
  assert.equal(readLids(creased.face).openings.length, 2, 'the crease is not an eye');
});

test('C472-4: a mirrored face reads the same point (negative x does not flip the eye split or the upper/lower sides)', () => {
  const { face, pos } = eyeFace();
  for (let v = 0; v < face.count; v++) pos[v * 3] = -pos[v * 3];
  const read = readLids(face);
  assert.equal(read.closing.why, 'read');
  assert.ok(read.closing.point !== null && Math.abs(read.closing.point - 0.8) < 1e-9, String(read.closing.point));
  assert.equal(read.openings.length, 2);
  for (const o of read.openings) assert.ok(o.point !== null && Math.abs(o.point - 0.8) < 1e-9);
});
