// C-472, area 3: what the write-back does with absolute keys, a block with two keys, one key bound twice, normals, and a short target.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { shutBlinkAtClosingPoint, type BlinkBind } from '../src/unbound/model/lid-closing';

/** The two-eye face of tests/i281-lid-closing.test.ts as a mesh; `absolute`: the morph target stores positions, not offsets. */
function faceMesh({ absolute = false, secondTarget = false, normal = false, shortTarget = false } = {}) {
  const pos: number[] = [], dy: number[] = [], index: number[] = [];
  const strip = (top: number, bottom: number, n: number, skip?: (c: number) => boolean) => {
    for (let c = 0; c < n; c++) { if (skip?.(c)) continue; const a = top + c, b = top + c + 1, d = bottom + c, e = bottom + c + 1; index.push(a, d, b, b, d, e); }
  };
  for (const x0 of [-3, 1]) {
    const n = 12;
    const row = (y: number, d: number) => { const first = pos.length / 3; for (let c = 0; c <= n; c++) { const inside = c >= 1 && c <= 11; pos.push(x0 + 2 * (c - 1) / 10, y, 0); dy.push(inside ? d : 0); } return first; };
    const rows = [row(3, 0), row(2, -1.25), row(1, -1.25), row(0, 0), row(-1, 0), row(-2, 0)];
    for (let r = 0; r + 1 < rows.length; r++) strip(rows[r], rows[r + 1], n, r === 2 ? c => c >= 1 && c <= 10 : undefined);
  }
  const count = pos.length / 3, geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setIndex(index);
  const target = new Float32Array(pos.length);
  for (let v = 0; v < count; v++) for (let k = 0; k < 3; k++) target[v * 3 + k] = absolute ? pos[v * 3 + k] + (k === 1 ? dy[v] : 0) : (k === 1 ? dy[v] : 0);
  const targets = [new BufferAttribute(shortTarget ? target.slice(0, target.length - 3) : target, 3)];
  if (secondTarget) targets.push(new BufferAttribute(new Float32Array(pos.length), 3));
  geometry.morphAttributes.position = targets;
  geometry.morphTargetsRelative = !absolute;
  if (normal) {
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(pos.map((_, i) => i % 3 === 2 ? 1 : 0)), 3));
    geometry.morphAttributes.normal = [new BufferAttribute(new Float32Array(pos.length), 3)];
  }
  const mesh = new Mesh(geometry); mesh.updateMorphTargets();
  return { mesh, pos, dy, count };
}

const bindsOf = (m: ReturnType<typeof faceMesh>, entries: (readonly [number, number][]) ): BlinkBind[] =>
  entries.map(([index, weight]) => ({ mesh: m.mesh, index, weight }));
/** The face's display of the blink at its bound weights: upper minus lower margin at each eye's middle (negative: overlapping shut). */
const gaps = (m: ReturnType<typeof faceMesh>, binds: BlinkBind[]) => {
  const g = m.mesh.geometry, p = g.getAttribute('position'), rel = g.morphTargetsRelative === true;
  const yAt = (v: number) => { let y = p.getY(v); for (const b of binds) { const t = g.morphAttributes.position![b.index]; y += (t.getY(v) - (rel ? 0 : p.getY(v))) * b.weight; } return y; };
  return [-2.2, 2.2].map(x => {
    let upper = -1, lower = -1;
    for (let v = 0; v < m.count; v++) {
      if (Math.abs(p.getX(v) - x) > 1e-6) continue;
      if (Math.abs(p.getY(v) - 1) < 1e-6) upper = v;
      if (Math.abs(p.getY(v)) < 1e-6) lower = v;
    }
    return yAt(upper) - yAt(lower);
  });
};

test('C472-5: an absolute morph target is reshaped, not scaled: the written key shows the same shut lids', () => {
  const m = faceMesh({ absolute: true }), binds = bindsOf(m, [[0, 1]]);
  const first = shutBlinkAtClosingPoint(binds);
  assert.equal(first.why, 'read'); assert.ok(Math.abs(first.point! - 0.8) < 1e-9); assert.equal(first.reshaped, true);
  const again = shutBlinkAtClosingPoint(binds);
  assert.equal(again.point, null, `read again: ${again.why}`);
  for (const gap of gaps(m, binds)) assert.ok(gap < 0 && gap > -0.1, `a middle pair overlaps just past shut (${gap.toFixed(4)})`);
});

test('C472-6: two targets in one block fall back to step 1\'s scaling (both keys), and the lids still shut at 1', () => {
  const m = faceMesh({ secondTarget: true }), binds = bindsOf(m, [[0, 1], [1, 1]]);
  const first = shutBlinkAtClosingPoint(binds);
  assert.equal(first.reshaped, false, 'two keys cannot be given one reshaped offset');
  const again = shutBlinkAtClosingPoint(binds);
  assert.equal(again.point, null, `scaled: ${again.why}`);
  for (const gap of gaps(m, binds)) assert.ok(Math.abs(gap) < 1e-6, `scaled to meet (${gap})`);
});

test('C472-7: one key bound twice (weights 1 and 0.2) is reshaped and shown at the summed weight; no write is lost', () => {
  const m = faceMesh(), binds = bindsOf(m, [[0, 1], [0, 0.2]]);
  const first = shutBlinkAtClosingPoint(binds);
  assert.equal(first.reshaped, true); assert.ok(Math.abs(first.point! - 1 / 1.5) < 1e-9, String(first.point));
  assert.equal(shutBlinkAtClosingPoint(binds).point, null, 'shown at 1.2 it shuts at 1');
  for (const gap of gaps(m, binds)) assert.ok(gap < 0 && gap > -0.1, `the margin overlaps just past shut at 1.2 (${gap.toFixed(4)})`);
});

test('C472-8: normals follow the position share and stay finite; a target shorter than its block is left alone', () => {
  const m = faceMesh({ normal: true }), binds = bindsOf(m, [[0, 1]]);
  assert.equal(shutBlinkAtClosingPoint(binds).reshaped, true);
  const normals = m.mesh.geometry.morphAttributes.normal![0] as BufferAttribute;
  for (let v = 0; v < normals.count; v++) assert.ok(Number.isFinite(normals.getX(v)) && Number.isFinite(normals.getY(v)) && Number.isFinite(normals.getZ(v)), `normal ${v}`);
  // A short target cannot cover the block: the blink is not read (nothing is written, no throw).
  const short = faceMesh({ shortTarget: true });
  const read = shutBlinkAtClosingPoint(bindsOf(short, [[0, 1]]));
  assert.equal(read.point, null); assert.equal(read.why, 'no-blink');
  const target = short.mesh.geometry.morphAttributes.position![0] as BufferAttribute;
  assert.equal(target.count, short.count - 1, 'the short target is untouched');
});
