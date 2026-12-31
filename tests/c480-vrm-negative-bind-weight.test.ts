// C-480 (C-479's leftover, negative bind weights): a VRM expression bind's weight is added to the transfer's per-target
// influence, which starts at 0 every frame and is clamped to [0, 1] (src/unbound/model/body-transfer.ts applyFaces). A bind
// whose weight is negative can therefore never show on its own, so a slot whose every bind is negative is not a face this
// model has. The Charakuru-like synthetic face's custom brow_sad is given weight -1: the brow band moves the wrong way; the
// check-up used to accept it as "sad" (at the brows) and the window's rig and fallback card offered it, while the stage wrote
// 0. Nothing from a real model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import type { LoadedModel } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

/** The custom face with brow_sad's bind weights set; `presetSad: false` removes the whole-face preset beside it. */
async function load(weights: readonly number[], presetSad: boolean): Promise<LoadedModel> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>;
  const expressions = json.extensions.VRMC_vrm.expressions, brow = expressions.custom.brow_sad.morphTargetBinds[0];
  const mouth = expressions.preset.sad.morphTargetBinds[0];
  if (!presetSad) delete expressions.preset.sad;
  // The first bind is the brow shape; a second one (when given) is the whole-face preset's mouth shape, with its own weight.
  expressions.custom.brow_sad.morphTargetBinds = [{ node: brow.node, index: brow.index, weight: weights[0] },
    ...(weights.length > 1 ? [{ node: mouth.node, index: mouth.index, weight: weights[1] }] : [])];
  return parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
}

/** The check-up exactly as the window measures it. */
function checked(model: LoadedModel) {
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  return { standard, measure, profile: measure.profile!.profile! };
}

test('C-480: a negative-only brow bind is not offered as sad by the check-up, the window rig or the face\'s own slots', async () => {
  for (const presetSad of [true, false]) {
    const model = await load([-1], presetSad);
    const { standard, measure, profile } = checked(model);
    try {
      assert.equal(standard.has('sad'), false, 'no positive bind: the standard face has no sad to write');
      assert.equal(profile.morphs.sad.index, -1, `the check-up called the reversed brow movement "sad" (${JSON.stringify(profile.morphs.sad.rejected)})`);
      const rig = windowFaceRig(standard.mesh, null, false, standard.head, standard);
      assert.equal(rig.slots.sad, undefined, 'the window face rig offers no sad');
    } finally { standard.dispose(); measure.painter?.dispose(); }
  }
});

test('C-480: a negative-only named face shape (cheekPuff) is not offered either', async () => {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>;
  json.extensions.VRMC_vrm.expressions.custom.cheekPuff.morphTargetBinds[0].weight = -1;
  const model = await parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
  const { standard, measure, profile } = checked(model);
  try {
    assert.equal(standard.morphs.some(morph => morph.shape === 'cheekPuff'), false, 'the soft layer must not think the model has its own puff shape');
    assert.equal(profile.faceShapes.cheekPuff, undefined, 'the check-up does not list it');
  } finally { standard.dispose(); measure.painter?.dispose(); }
});

test('C-480: a slot with a positive brow bind and a negative mouth bind is still offered, and the stage shows the brow alone', async () => {
  const model = await load([1, -1], false);
  const { standard, measure, profile } = checked(model);
  try {
    assert.equal(standard.has('sad'), true, 'the positive brow bind can show');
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
