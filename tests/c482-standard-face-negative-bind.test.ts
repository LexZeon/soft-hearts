// C-482: `standardFaceMesh` (the face exclusive's view of a VRM's face) summed every bind's signed displacement. The stage's transfer
// (body-transfer.ts applyFaces) adds a standard morph's bind weights into each mesh's own influence and clamps it to [0, 1]; a negative bind
// therefore writes nothing, and an over-1 bind shows at 1. Because the synthetic face still counted the negative bind, a troubled face ("sad":
// a positive brow bind plus a negative mouth bind) was taken to move the mouth too: the mouth's own morphs were pulled into the wink/pout
// conflict group and the face exclusive took vertices the VRM could never show. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { standardFaceMesh } from '../src/unbound/model/standard-face';
import { FaceExclusive } from '../src/stage/face-exclusive';
import type { LoadedModel } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

/** A Charakuru-like face whose custom brow_sad carries a positive brow bind and `mouthWeight` on the mouth. */
async function load(mouthWeight: number): Promise<{ model: LoadedModel; standard: StandardBody }> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const expressions = json.extensions.VRMC_vrm.expressions;
  const brow = expressions.custom.brow_sad.morphTargetBinds[0], mouth = expressions.preset.sad.morphTargetBinds[0];
  delete expressions.preset.sad; // the custom brow_sad is the sad slot
  expressions.custom.brow_sad.morphTargetBinds = [{ ...brow, weight: 1 }, { ...mouth, weight: mouthWeight }];
  const model = await parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
  return { model, standard: StandardBody.of(model) };
}

const maxOffset = (offset: Float32Array) => {
  let most = 0;
  for (let i = 0; i < offset.length; i += 3) most = Math.max(most, Math.hypot(offset[i], offset[i + 1], offset[i + 2]));
  return most;
};

test('C-482: a negative bind writes no vertex of the synthesized standard face, and does not pull the mouth into the sad face\'s group', async () => {
  const { model, standard } = await load(-1);
  try {
    const binds = model.expression('sad');
    const negatives = binds.filter(bind => bind.weight < 0), positives = binds.filter(bind => bind.weight > 0);
    assert.ok(positives.length >= 1 && negatives.length >= 1, 'positive brow bind(s) and negative mouth bind(s)');
    const moved: number[] = [];
    for (const negative of negatives) {
      const target = negative.mesh.geometry.morphAttributes.position![negative.index];
      for (let v = 0; v < target.count; v++) if (Math.hypot(target.getX(v), target.getY(v), target.getZ(v)) > 1e-7) moved.push(v);
    }
    assert.ok(new Set(moved).size > 10, `the mouth target moves ${new Set(moved).size} vertices`);

    const sad = standard.morphs.findIndex(morph => morph.slot === 'sad');
    assert.ok(sad >= 0, 'the standard face has the sad morph (its positive brow bind)');
    const face = standardFaceMesh(standard), offsets = face.geometry!.morphAttributes!.position![sad] as unknown as { getX(i: number): number; getY(i: number): number; getZ(i: number): number };
    for (const v of moved) assert.ok(Math.hypot(offsets.getX(v), offsets.getY(v), offsets.getZ(v)) === 0, `the negative mouth bind leaves vertex ${v} alone`);

    // The face exclusive groups by the vertices a shape moves: the sad face must not own the mouth's own morph through the clamped bind.
    const mouthPucker = standard.morphs.findIndex(morph => morph.slot === 'mouthPucker');
    assert.ok(mouthPucker >= 0, 'the standard face has a mouth shape');
    const group = new FaceExclusive(face).conflictGroup([sad]);
    assert.equal(group.includes(mouthPucker), false, `the mouth is not in the sad face's group (${group.join(',')})`);

    // What the transfer really writes: the brow at 1, the negative mouth target at 0.
    standard.mesh.morphTargetInfluences![sad] = 1;
    standard.present(0);
    for (const negative of negatives) assert.equal(negative.mesh.morphTargetInfluences![negative.index], 0, 'the negative mouth bind is clamped to 0');
    for (const positive of positives) assert.equal(positive.mesh.morphTargetInfluences![positive.index], 1, 'the positive brow bind shows');
  } finally { standard.dispose(); }
});

test('C-482: an over-1 bind is measured at 1, as the transfer caps it', async () => {
  const one = await load(1);
  let single = 0, over = 0;
  try {
    const sad = one.standard.morphs.findIndex(morph => morph.slot === 'sad');
    const face = standardFaceMesh(one.standard), offsets = face.geometry!.morphAttributes!.position![sad] as unknown as { array: Float32Array };
    single = maxOffset(offsets.array);
  } finally { one.standard.dispose(); }
  const two = await load(2);
  try {
    const sad = two.standard.morphs.findIndex(morph => morph.slot === 'sad');
    const face = standardFaceMesh(two.standard), offsets = face.geometry!.morphAttributes!.position![sad] as unknown as { array: Float32Array };
    over = maxOffset(offsets.array);
  } finally { two.standard.dispose(); }
  assert.ok(single > 0, 'the brow moves');
  assert.ok(Math.abs(over / single - 1) < 1e-6, `weight 2 is measured at 1 (${over} vs ${single})`);
});
