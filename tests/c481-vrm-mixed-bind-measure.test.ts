// C-481 (optional leftover from C-480 report §11.3): the model profile must measure what the transfer writes. The
// transfer adds each bind's weight to its morph target and clamps that target to [0, 1] (body-transfer.ts applyFaces),
// so a negative bind is never displacement of its own. morphOffsets summed every bind's signed displacement instead:
// a sad with a positive brow bind and a strong negative mouth bind was measured down at the mouth and refused ("not at
// the brows"), although the stage could only ever show the brow. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import type { LoadedModel } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

async function load(): Promise<LoadedModel> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>;
  const expressions = json.extensions.VRMC_vrm.expressions;
  const brow = expressions.custom.brow_sad.morphTargetBinds[0], mouth = expressions.preset.sad.morphTargetBinds[0];
  delete expressions.preset.sad;
  // The brow shows; the negative mouth bind is clamped to 0 by the transfer, so it writes nothing.
  expressions.custom.brow_sad.morphTargetBinds = [{ node: brow.node, index: brow.index, weight: 1 },
    { node: mouth.node, index: mouth.index, weight: -20 }];
  return parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
}

test('C-481: the profile measures the positive brow, not the negative mouth the stage clamps to 0', async () => {
  const model = await load();
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  try {
    assert.equal(standard.has('sad'), true, 'the positive brow bind can show');
    const profile = measure.profile!.profile!;
    assert.ok(profile.morphs.sad.index >= 0, `sad found (${JSON.stringify(profile.morphs.sad.rejected)})`);
    const sad = standard.morphs.findIndex(morph => morph.slot === 'sad');
    standard.mesh.morphTargetInfluences![sad] = 1;
    standard.present(0);
    const face = model.meshes.find(mesh => mesh.morphTargetDictionary?.EA_brow_sad !== undefined)!;
    const dictionary = face.morphTargetDictionary!, influences = face.morphTargetInfluences!;
    assert.equal(influences[dictionary.EA_brow_sad], 1, 'the brow shows');
    assert.equal(influences[dictionary.Fcl_MTH_Down], 0, 'the negative mouth bind is clamped to 0');
  } finally { standard.dispose(); measure.painter?.dispose(); }
});

// Main session, merging C-481: the face mesh's two primitives share one position block (synthetic-vrm.ts, as VRoid exports do), and an
// expression bind on the face node becomes a bind on each primitive. Each primitive's influence is its own (the transfer writes the
// weight to each, and each draws the shape once), so the profile must measure the shape once at the bind's weight: neither the two
// primitives' 0.5s added into a full 1, nor the shape counted once per primitive. The yardstick is the same face with one primitive.
async function sadAmplitude(weight: number, primitives: 1 | 2): Promise<number> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>;
  const expressions = json.extensions.VRMC_vrm.expressions;
  delete expressions.preset.sad;
  expressions.custom.brow_sad.morphTargetBinds[0].weight = weight;
  const face = json.meshes.find((mesh: { name: string }) => mesh.name === 'Face');
  if (primitives === 1) face.primitives.length = 1;
  const model = await parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  try {
    const sad = model.expression('sad');
    assert.equal(new Set(sad.map(bind => bind.mesh.geometry.getAttribute('position'))).size, 1, 'one position block');
    assert.equal(sad.length, primitives, 'the brow bind lands on each primitive of the face');
    const profile = measure.profile!.profile!;
    assert.ok(profile.morphs.sad.index >= 0, `sad found (${JSON.stringify(profile.morphs.sad.rejected)})`);
    return profile.morphs.sad.amplitude!;
  } finally { standard.dispose(); measure.painter?.dispose(); }
}

test('C-481: a bind on primitives that share their vertices is measured once, at its weight (not added up per primitive)', async () => {
  const single = await sadAmplitude(1, 1);
  for (const weight of [1, 0.5]) {
    const shared = await sadAmplitude(weight, 2);
    assert.ok(Math.abs(shared / single - weight) < 0.02, `weight ${weight}: ${shared} on two primitives vs ${single} on one`);
  }
});

test('C-481: a bind over 1 is measured at 1, as the stage caps it', async () => {
  const single = await sadAmplitude(1, 1), over = await sadAmplitude(2, 1);
  assert.ok(Math.abs(over / single - 1) < 0.02, `weight 2: ${over} vs ${single} at 1`);
});
