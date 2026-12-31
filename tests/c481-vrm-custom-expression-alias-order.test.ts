// C-481 (C-480 review, problem A): the custom-expression step searched MORPH_ALIASES[slot] in table order. That table is
// "MMD Japanese first", not "part-specific first", so a custom expression named with a generic alias (sad, 笑い, 上 …) was
// chosen before the model's own part-specific one (brow_sad, fcl_eye_joy, 眉上げ …):
//   - a custom "sad" that moves only the mouth replaced the custom "brow_sad": the check-up refused the sad ("not at the
//     brows") and the card said the model has no troubled face, although it has the brow shape;
//   - a whole-face custom "sad" was accepted as sad, so her troubled look moved the mouth too.
// The table stays as it is (MMD profile name matching and partShape share it); the fix only makes the custom step try the
// aliases that name a face part first. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import type { LoadedModel, MorphBind } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

/** The morph target names a binding moves (once each: a face of two primitives binds every shape on both). */
const namesOf = (binds: readonly MorphBind[]) =>
  [...new Set(binds.map(bind => Object.entries(bind.mesh.morphTargetDictionary ?? {}).find(([, index]) => index === bind.index)?.[0]))];

/** The Charakuru-like synthetic face, its GLB JSON edited after it is built. */
async function load(edit: (json: Record<string, any>) => void): Promise<LoadedModel> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>;
  edit(json);
  return parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
}

const bindOf = (json: Record<string, any>, group: 'preset' | 'custom', name: string) =>
  json.extensions.VRMC_vrm.expressions[group][name].morphTargetBinds[0] as { node: number; index: number; weight: number };

test('C-481: a mouth-only custom "sad" does not shadow the model\'s own "brow_sad"', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions, mouth = expressions.preset.sad.morphTargetBinds[0];
    delete expressions.preset.sad; // isolate the custom step: no preset sad to collide with
    expressions.custom.sad = { morphTargetBinds: [{ node: mouth.node, index: mouth.index, weight: 1 }] };
  });
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  try {
    assert.deepEqual(namesOf(model.expression('sad')), ['EA_brow_sad'], 'the brow-only custom, not the mouth-only "sad"');
    const profile = measure.profile!.profile!;
    assert.ok(profile.morphs.sad.index >= 0, `the check-up finds the sad (${JSON.stringify(profile.morphs.sad.rejected)})`);
    assert.equal(deriveModelCapabilities(profile).drowsyFace.detected, true, 'the card says she has a troubled face');
  } finally { standard.dispose(); measure.painter?.dispose(); }
});

test('C-481: a whole-face custom "sad" does not replace the model\'s own "brow_sad" (the mouth stays still)', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions, mouth = expressions.preset.sad.morphTargetBinds[0], brow = expressions.custom.brow_sad.morphTargetBinds[0];
    delete expressions.preset.sad;
    expressions.custom.sad = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }, { node: mouth.node, index: mouth.index, weight: 1 }] };
  });
  const standard = StandardBody.of(model);
  try {
    assert.deepEqual(namesOf(model.expression('sad')), ['EA_brow_sad'], 'the sad slot should be the brows alone');
    const sad = standard.morphs.findIndex(morph => morph.slot === 'sad');
    assert.ok(sad >= 0, 'the standard face has a sad morph');
    standard.mesh.morphTargetInfluences![sad] = 1;
    standard.present(0);
    const face = model.meshes.find(mesh => mesh.morphTargetDictionary?.EA_brow_sad !== undefined)!;
    const influences = face.morphTargetInfluences!, dictionary = face.morphTargetDictionary!;
    assert.equal(influences[dictionary.EA_brow_sad], 1, 'the brow shows');
    assert.equal(influences[dictionary.Fcl_MTH_Down], 0, 'the mouth must not move for a troubled look');
  } finally { standard.dispose(); }
});

test('C-481: the part rule reads the Japanese and Chinese part words in the aliases, not only English ones', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions;
    const mouth = expressions.preset.sad.morphTargetBinds[0], brow = expressions.custom.brow_up.morphTargetBinds[0];
    // browUp: a generic custom "上" (whole face) and a part-specific "眉上げ" (brows): the brows win.
    delete expressions.custom.brow_up;
    expressions.custom['上'] = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }, { node: mouth.node, index: mouth.index, weight: 1 }] };
    expressions.custom['眉上げ'] = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }] };
    // mouthSmile: a generic custom "微笑" (whole face) and a part-specific "嘴角上扬" (mouth): the mouth wins.
    expressions.custom['微笑'] = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }, { node: mouth.node, index: mouth.index, weight: 1 }] };
    expressions.custom['嘴角上扬'] = { morphTargetBinds: [{ node: mouth.node, index: mouth.index, weight: 1 }] };
  });
  try {
    assert.deepEqual(namesOf(model.expression('browUp')), ['EA_brow_up'], 'the Japanese "眉上げ", not the whole-face "上"');
    assert.deepEqual(namesOf(model.expression('mouthSmile')), ['Fcl_MTH_Down'], 'the Chinese "嘴角上扬", not the whole-face "微笑"');
  } finally { model.dispose(); }
});
