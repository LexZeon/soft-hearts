import assert from 'node:assert/strict';
import test from 'node:test';
import { findFace } from '../src/stage/deform/parts/face';
import { asMmd, asVrmLike, synthBody } from './helpers/synthetic-parts-body';

for (const mode of ['left', 'right', 'weak', 'split'] as const) {
  test('a single moving eyelid is not a pair of eyes (T-712): ' + mode, () => {
    const body = synthBody(), blink = body.morphs.get('まばたき')!;
    for (const [v] of blink) {
      if ((body.pos[3 * v] < 0) === (mode === 'right')) continue;
      if (mode === 'weak') blink.set(v, [0, -0.02, 0]);
      else blink.delete(v);
    }
    const source = (mode === 'split' ? asVrmLike(body) : asMmd(body)).source;
    const unit = mode === 'split' ? 12.5 : 1;
    const face = findFace(source);
    assert.equal(face.marks?.eyeFrom, 'bones', face.cheeks.why);
    assert.ok(face.cheeks.part && face.cheeks.part.length === 2);
    for (const cheek of face.cheeks.part) {
      assert.ok(cheek.center[0] * unit * cheek.side > 0.3);
      source.meshes.forEach((mesh, m) => {
        for (const mat of mesh.materials) for (const v of mat.vertices) {
          const x = mesh.rest[v * 3] * unit, y = mesh.rest[v * 3 + 1] * unit;
          const w = cheek.weights[m]?.[v] ?? 0;
          if (mat.name === 'Hair_HAIR' || (mat.name === 'Face_SKIN' && Math.abs(x) < 0.12)) assert.equal(w, 0);
          // Existing eye-bone fallback leaves a tiny tail near the eye; far below the grip threshold (0.1).
          if (mat.name === 'Face_SKIN' && Math.hypot(Math.abs(x) - 0.45, y - 17.95) < 0.25) assert.ok(w < 0.00001);
        }
      });
    }
  });
}

test('bilateral lids stay primary, absent eyes are not invented', () => {
  const normal = asMmd(synthBody()).source;
  const absent = asMmd(synthBody({ noEyes: true, noBlink: true })).source;
  assert.equal(findFace(normal).marks?.eyeFrom, 'lids');
  assert.equal(findFace(absent).cheeks.part, null);
});
