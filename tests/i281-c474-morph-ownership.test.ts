// C-474 review of I-281 step 3, first finding: a lid morph written without POSITION is filled by three's glTF loader with the mesh's base
// position attribute (the same object every such target gets). Reading or writing that back as the morph's own offsets scales or reshapes
// her whole face. The engine must skip a target that is not the morph's own, as it already skips a normal target that is the base normal
// (src/unbound/model/lid-closing.ts, ownPosition / ownNormal).
// Synthetic faces here; the bundled One and Mumi are read in i281-lid-closing.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { shutBlinkAtClosingPoint, shutLidsAtClosingPoint } from '../src/unbound/model/lid-closing';

/** Two eyes, each a patch of skin with the eye's hole (as i281-lid-closing.test.ts builds it). */
function eyeFace({ down }: { down: number }) {
  const columns = 10, pos: number[] = [], dy: number[] = [], index: number[] = [];
  const strip = (top: number, bottom: number, n: number, skip?: (c: number) => boolean) => {
    for (let c = 0; c < n; c++) { if (skip?.(c)) continue; const a = top + c, b = top + c + 1, d = bottom + c, e = bottom + c + 1; index.push(a, d, b, b, d, e); }
  };
  for (const x0 of [-3, 1]) {
    const n = columns + 2;
    const row = (y: number, d: number) => {
      const first = pos.length / 3;
      for (let c = 0; c <= n; c++) { const inside = c >= 1 && c <= columns + 1; pos.push(x0 + 2 * (c - 1) / columns, y, 0); dy.push(inside ? d : 0); }
      return first;
    };
    const rows = [row(3, 0), row(2, -down), row(1, -down), row(0, 0), row(-1, 0), row(-2, 0)];
    for (let r = 0; r + 1 < rows.length; r++) strip(rows[r], rows[r + 1], n, r === 2 ? c => c >= 1 && c <= columns : undefined);
  }
  return { pos, dy, index };
}

const near = (a: number | null, b: number, eps = 1e-6) => a !== null && Math.abs(a - b) <= eps;

/** A relative blink mesh; `positions` and `normals` are the morph attributes to install. */
function morphMesh(f: ReturnType<typeof eyeFace>, positions: BufferAttribute[], normals?: BufferAttribute[], relative = true, basePosition?: BufferAttribute) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', basePosition ?? new BufferAttribute(new Float32Array(f.pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(f.pos.map((_, i) => (i % 3 === 2 ? 1 : 0))), 3));
  geometry.setIndex(f.index);
  geometry.morphAttributes.position = positions;
  if (normals) geometry.morphAttributes.normal = normals;
  geometry.morphTargetsRelative = relative;
  const mesh = new Mesh(geometry);
  return { mesh, geometry };
}

const relativePositions = (f: ReturnType<typeof eyeFace>) => new BufferAttribute(new Float32Array(f.dy.flatMap(d => [0, d, 0])), 3);
const ownNormals = (count: number, x = 0.2) => new BufferAttribute(new Float32Array(Array.from({ length: count * 3 }, (_, i) => (i % 3 === 0 ? x : 0))), 3);

test('a lid morph written without positions is not written back: the mesh keeps her face as it was loaded', () => {
  const f = eyeFace({ down: 1.25 }), base = new BufferAttribute(new Float32Array(f.pos), 3), target = relativePositions(f);
  const { mesh, geometry } = morphMesh(f, [target, base], [new BufferAttribute(new Float32Array(f.pos.length), 3), ownNormals(f.pos.length / 3)], true, base);
  const before = Float32Array.from(base.array as Float32Array), ownNormal = geometry.morphAttributes.normal[1];
  const normalBefore = Float32Array.from(ownNormal.array as Float32Array);
  // One expression binding two morph targets of the mesh: the second was written without POSITION (three fills it with the base positions).
  const read = shutBlinkAtClosingPoint([{ mesh, index: 0, weight: 1 }, { mesh, index: 1, weight: 1 }], new Set(), { reshape: false });
  assert.ok(near(read.point, 0.8), `read ${read.point} ${read.why}`);
  assert.deepEqual(Float32Array.from(base.array as Float32Array), before, 'the mesh\'s own positions are not a morph target');
  const lowered = f.dy.findIndex(d => d < 0);
  assert.ok(Math.abs(target.getY(lowered) + 1) < 1e-6, `the target that does carry positions is scaled (${target.getY(lowered)})`);
  assert.ok(Math.abs((ownNormal.array as Float32Array)[lowered * 3] - 0.2 * 0.8) < 1e-6, 'its own normals are scaled');
  assert.notDeepEqual(Float32Array.from(ownNormal.array as Float32Array), normalBefore, 'its own normals were written');
});

test('one morph target shared by two lid slots is scaled once, not once per slot', () => {
  const f = eyeFace({ down: 1.25 }), shared = relativePositions(f), { mesh } = morphMesh(f, [shared, shared]);
  const lowered = f.dy.findIndex(d => d < 0);
  const r = shutLidsAtClosingPoint(slot => (slot === 'blink' ? [{ mesh, index: 0, weight: 1 }] : slot === 'blinkLeft' ? [{ mesh, index: 1, weight: 1 }] : []), { reshape: false });
  assert.ok(near(r.blink.point, 0.8), `read ${r.blink.point}`);
  assert.equal(r.blinkLeft.point, null, 'the wink is the same offsets, scaled already');
  assert.ok(Math.abs(shared.getY(lowered) + 1) < 1e-6, `scaled by 0.8 once, not 0.64 (${shared.getY(lowered)})`);
});

test('a morph accessor shared by two meshes is scaled once, and never reshaped with one mesh\'s vertex offsets', () => {
  const f = eyeFace({ down: 1.25 }), shared = relativePositions(f);
  const a = morphMesh(f, [shared]), b = morphMesh(f, [shared]);
  for (const { geometry } of [a, b]) geometry.addGroup(0, f.index.length, 0);
  const bp = b.geometry.getAttribute('position') as BufferAttribute;
  for (let v = 0; v < bp.count; v++) bp.setX(v, bp.getX(v) + 10); // a second mesh far to the side, same offsets
  const ap = a.geometry.getAttribute('position') as BufferAttribute, beforeA = Float32Array.from(ap.array as Float32Array), beforeB = Float32Array.from(bp.array as Float32Array);
  const read = shutBlinkAtClosingPoint([{ mesh: a.mesh, index: 0, weight: 1 }, { mesh: b.mesh, index: 0, weight: 1 }]);
  assert.ok(near(read.point, 0.8), `both meshes read as their own layers (${read.point})`);
  assert.equal(read.reshaped, false, 'one mesh\'s offsets do not fit the other: scaled instead');
  const lowered = f.dy.findIndex(d => d < 0);
  assert.ok(Math.abs(shared.getY(lowered) + 1) < 1e-6, `scaled once by 0.8 (${shared.getY(lowered)})`);
  assert.deepEqual(Float32Array.from(ap.array as Float32Array), beforeA, 'the first mesh\'s base positions untouched');
  assert.deepEqual(Float32Array.from(bp.array as Float32Array), beforeB, 'the second mesh\'s base positions untouched');
});

test('absolute morphs (morphTargetsRelative false): the offsets are scaled or reshaped against the base, which is not touched', () => {
  const f = eyeFace({ down: 1.25 }), offsets = f.dy.flatMap(d => [0, d, 0]);
  const absolute = () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(f.pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(f.pos.map((_, i) => (i % 3 === 2 ? 1 : 0))), 3));
    geometry.setIndex(f.index);
    const p = geometry.getAttribute('position') as BufferAttribute, n = geometry.getAttribute('normal') as BufferAttribute;
    geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(f.pos.map((v, i) => v + offsets[i])), 3)];
    geometry.morphAttributes.normal = [new BufferAttribute(new Float32Array(Array.from({ length: f.pos.length / 3 }, () => [0.2, 0, 1]).flat()), 3)];
    geometry.morphTargetsRelative = false;
    const basePositions = Float32Array.from(p.array as Float32Array), baseNormals = Float32Array.from(n.array as Float32Array);
    const mesh = new Mesh(geometry);
    return { mesh, p, n, target: geometry.morphAttributes.position[0], normal: geometry.morphAttributes.normal[0], basePositions, baseNormals };
  };
  const scaled = absolute(), lowered = f.dy.findIndex(d => d < 0);
  const read = shutBlinkAtClosingPoint([{ mesh: scaled.mesh, index: 0, weight: 1 }], new Set(), { reshape: false });
  assert.ok(near(read.point, 0.8), `read ${read.point}`);
  assert.deepEqual(Float32Array.from(scaled.p.array as Float32Array), scaled.basePositions, 'base positions untouched');
  assert.deepEqual(Float32Array.from(scaled.n.array as Float32Array), scaled.baseNormals, 'base normals untouched');
  assert.ok(Math.abs(scaled.target.getY(lowered) - (scaled.basePositions[lowered * 3 + 1] - 1)) < 1e-6, `absolute position scaled to the base plus 0.8 of its offset (${scaled.target.getY(lowered)})`);
  assert.ok(Math.abs(scaled.normal.getX(0) - 0.16) < 1e-6, `absolute normal scaled to the base plus 0.8 of its offset (${scaled.normal.getX(0)})`);

  const shaped = absolute();
  const done = shutBlinkAtClosingPoint([{ mesh: shaped.mesh, index: 0, weight: 1 }]);
  assert.equal(done.reshaped, true, String(done.why));
  assert.deepEqual(Float32Array.from(shaped.p.array as Float32Array), shaped.basePositions, 'a reshape leaves the base positions alone too');
  assert.deepEqual(Float32Array.from(shaped.n.array as Float32Array), shaped.baseNormals, 'and the base normals');
});

test('a target bound twice keeps its normal offsets once, by the summed weight', () => {
  const f = eyeFace({ down: 1.25 }), target = relativePositions(f), normal = ownNormals(f.pos.length / 3), { mesh } = morphMesh(f, [target], [normal]);
  const read = shutBlinkAtClosingPoint([{ mesh, index: 0, weight: 1 }, { mesh, index: 0, weight: 0.2 }], new Set(), { reshape: false });
  assert.ok(near(read.point, 1 / 1.5), `read at 1 / (1.25 x 1.2) (${read.point})`);
  const lowered = f.dy.findIndex(d => d < 0);
  assert.ok(Math.abs(target.getY(lowered) + 1.25 / 1.5) < 1e-6, `the position scaled once by the summed weight (${target.getY(lowered)})`);
  assert.ok(Math.abs(normal.getX(0) - 0.2 / 1.5) < 1e-6, `the normal scaled once by the summed weight (${normal.getX(0)})`);
});
