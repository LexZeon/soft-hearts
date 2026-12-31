// C-480 review of eef97f5c2 (the VRM custom-expression step): edges asked for in the task, synthetic VRM only.
//
// 1. A preset and a custom expression may share a name (the two VRM groups are separate dictionaries). The step excluded
//    presets by asking the name-keyed map, which keeps whichever expression was read first — with the preset group read
//    first, a custom "sad" silently became the preset "sad" (a whole face), so a brow-only custom sad was lost.
// 2. A VRM 0.x blendShapeGroup's presetName "unknown" marks a custom group; the same-name collision happens there too,
//    because 0.x presets are renamed ("sorrow" → "sad") before the custom group is read.
// 3. A morphTargetBind index is a glTF morph target index: a negative one is not a target. The reader kept it and the
//    adapter only checked "index < morph count", so the slot counted as present and the standard face got a morph that
//    writes no target. The positive out-of-range case is already dropped.
// 4. The preset-first slots (vowels, blinks) must keep the preset even when a custom expression carries their name; the
//    existing tests/vrm-custom-expressions.test.ts compares two models that have no such custom, so it cannot see this.
// 5. A custom expression whose case differs from the preset name ("Sad" beside preset "sad") already works: the collision
//    is exact-name only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import type { LoadedModel, MorphBind } from '../src/stage/model-adapter/types';import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm, type SyntheticVrmOptions } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

/** The full Charakuru-like face (or any synthetic VRM), with its GLB JSON edited after it is built. */
async function load(edit: (json: Record<string, any>) => void, options: SyntheticVrmOptions = {}): Promise<LoadedModel> {
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true, ...options });
  const json = readGlbJson(bytes)! as Record<string, any>;
  edit(json);
  return parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
}

/** The morph target names a binding moves (once each: one face of two primitives binds every shape on both). */
const namesOf = (_model: LoadedModel, binds: readonly MorphBind[]) =>
  [...new Set(binds.map(bind => Object.entries(bind.mesh.morphTargetDictionary ?? {}).find(([, index]) => index === bind.index)?.[0]))];

/** The check-up exactly as the window measures it. */
function checked(model: LoadedModel) {
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  return { standard, measure, profile: measure.profile!.profile! };
}

const bindOf = (json: Record<string, any>, group: 'preset' | 'custom', name: string) =>
  json.extensions.VRMC_vrm.expressions[group][name].morphTargetBinds[0] as { node: number; index: number; weight: number };

test('C-480: a custom expression named like a preset (sad) keeps its own binds, not the preset\'s', async () => {
  const model = await load(json => {
    const custom = json.extensions.VRMC_vrm.expressions.custom, brow = bindOf(json, 'custom', 'brow_sad');
    // Beside the whole-face preset "sad" (Fcl_MTH_Down), the model also has a custom "sad" that is the brow shape.
    custom.sad = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }] };
  });
  const { standard, measure, profile } = checked(model);
  try {
    assert.deepEqual(namesOf(model, model.expression('sad')), ['EA_brow_sad'], 'the custom sad, not the preset sad');
    assert.equal(model.expressionNamed('sad').length > 0, true, 'the preset is still there by its own name');
    assert.ok(profile.morphs.sad.index >= 0, `sad found (${JSON.stringify(profile.morphs.sad.rejected)})`);
    assert.equal(deriveModelCapabilities(profile).drowsyFace.detected, true);
  } finally { standard.dispose(); measure.painter?.dispose(); }
});

test('C-480 (0.x): presetName "unknown" marks a custom group, and a custom group named "sad" keeps its own binds beside preset "sorrow"', async () => {
  const model = await load(json => {
    const groups = json.extensions.VRM.blendShapeMaster.blendShapeGroups as Record<string, unknown>[];
    // 0.x's preset "sorrow" is renamed "sad" by the reader; the custom group is also named "sad" and binds another target.
    groups.push({ name: 'Sorrow', presetName: 'sorrow', binds: [{ mesh: 1, index: 0, weight: 100 }] });
    groups.push({ name: 'sad', presetName: 'unknown', binds: [{ mesh: 1, index: 2, weight: 100 }] });
  }, { version: '0.x' });
  try {
    assert.deepEqual(namesOf(model, model.expression('sad')), ['Fcl_EYE_Joy'], 'the custom group (index 2), not preset sorrow (index 0)');
  } finally { model.dispose(); }
});

test('C-480 (0.x): a custom group whose presetName is unknown is found by the slot alias even with isBinary set', async () => {
  const model = await load(json => {
    const groups = json.extensions.VRM.blendShapeMaster.blendShapeGroups as Record<string, unknown>[];
    groups.push({ name: 'Sorrow', presetName: 'sorrow', binds: [{ mesh: 1, index: 0, weight: 100 }] });
    // A binary group: the flag is read but not used for selection; it still binds its own target.
    groups.push({ name: 'brow_sad', presetName: 'unknown', isBinary: true, binds: [{ mesh: 1, index: 2, weight: 100 }] });
  }, { version: '0.x' });
  try {
    assert.deepEqual(namesOf(model, model.expression('sad')), ['Fcl_EYE_Joy'], 'the custom brow shape, ahead of preset sorrow');
  } finally { model.dispose(); }
});

test('C-480: a bind with a negative morph index is not a binding (no slot without a target)', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions;
    expressions.custom.brow_sad.morphTargetBinds[0].index = -1;
    delete expressions.preset.sad; // nothing else binds sad: after the bad bind is dropped the slot must be empty
  });
  const standard = StandardBody.of(model);
  try {
    assert.equal(model.expression('sad').length, 0, 'the standard face has no sad morph to write');
    assert.equal(standard.has('sad'), false, 'the window face rig must not offer sad');
    const rig = windowFaceRig(standard.mesh, null, false, standard.head, standard);
    assert.equal(rig.slots.sad, undefined, 'no sad in the window rig\'s slots either');
  } finally { standard.dispose(); }
});

test('C-480: a custom expression named like a preset-first slot does not displace the vowel\'s preset', async () => {
  const model = await load(json => {
    const custom = json.extensions.VRMC_vrm.expressions.custom, mouth = bindOf(json, 'preset', 'aa');
    const targets = json.meshes.find((mesh: { name: string }) => mesh.name === 'Face').extras.targetNames as string[];
    custom.a = { morphTargetBinds: [{ node: mouth.node, index: targets.indexOf('Fcl_MTH_Down'), weight: 1 }] };
  });
  try {
    assert.deepEqual(namesOf(model, model.expression('a')), ['Fcl_MTH_A'], 'the "aa" preset, not the custom "a"');
  } finally { model.dispose(); }
});

test('C-480: a brow-only custom sad writes the brow alone at full weight (the whole-face preset is not written beside it)', async () => {
  const model = await load(() => {});
  const standard = StandardBody.of(model);
  try {
    const sad = standard.morphs.findIndex(morph => morph.slot === 'sad');
    assert.ok(sad >= 0);
    standard.mesh.morphTargetInfluences![sad] = 1;
    standard.present(0);
    const face = model.meshes.find(mesh => mesh.morphTargetDictionary?.EA_brow_sad !== undefined)!;
    const dictionary = face.morphTargetDictionary!, influences = face.morphTargetInfluences!;
    assert.equal(influences[dictionary.EA_brow_sad], 1, 'the custom brow shows');
    assert.equal(influences[dictionary.Fcl_MTH_Down], 0, 'the preset whole-face sad is not written too');
  } finally { standard.dispose(); }
});

test('C-480: a custom expression whose case differs from the preset name is already the custom one', async () => {
  const model = await load(json => {
    const custom = json.extensions.VRMC_vrm.expressions.custom, brow = bindOf(json, 'custom', 'brow_sad');
    custom.Sad = { morphTargetBinds: [{ node: brow.node, index: brow.index, weight: 1 }] };
  });
  try {
    assert.deepEqual(namesOf(model, model.expression('sad')), ['EA_brow_sad'], 'normalization folds the case, and the exact names differ');
  } finally { model.dispose(); }
});

for (const version of ['1.0', '0.x'] as const) {
  test('C-815: numbered targets with only eyeBlink and jawOpen in VRM ' + version, async () => {
    const model = await load(json => {
      json.meshes[1].extras.targetNames.splice(0, 2, 'Key_01', 'Key_02');
      if (version === '1.0') {
        const { preset, custom } = json.extensions.VRMC_vrm.expressions;
        custom.eyeBlink = preset.blink; custom.jawOpen = preset.aa;
        delete preset.blink; delete preset.aa;
      } else {
        for (const group of json.extensions.VRM.blendShapeMaster.blendShapeGroups) {
          if (group.presetName !== 'blink' && group.presetName !== 'a') continue;
          group.name = group.presetName === 'blink' ? 'eyeBlink' : 'jawOpen';
          group.presetName = 'unknown';
        }
      }
    }, { version });
    const { standard, measure } = checked(model);
    try {
      for (const [slot, key] of [['blink', 'Key_01'], ['a', 'Key_02']] as const) {
        assert.deepEqual(namesOf(model, model.expression(slot)), [key]);
        assert.equal(standard.has(slot), true, slot);
      }
    } finally { standard.dispose(); measure.painter?.dispose(); }
  });
}

test('a custom expression for one eye, named side first, is not her blink; one with another word before it still is', async () => {
  for (const [name, blinks] of [['leftEyeBlink', false], ['R_EyeBlink', false], ['Face_EyeBlink', true], ['brightEyeBlink', true]] as const) {
    const model = await load(json => {
      json.meshes[1].extras.targetNames.splice(0, 2, 'Key_01', 'Key_02');
      const { preset, custom } = json.extensions.VRMC_vrm.expressions;
      custom[name] = preset.blink; delete preset.blink;
    });
    try { assert.deepEqual(namesOf(model, model.expression('blink')), blinks ? ['Key_01'] : [], name); } finally { model.dispose(); }
  }
});

test('C-815: a named mesh shape still precedes a competing custom expression without a preset', async () => {
  const model = await load(json => {
    const { preset, custom } = json.extensions.VRMC_vrm.expressions;
    custom.eyeBlink = preset.aa; custom.jawOpen = preset.blink;
    delete preset.blink; delete preset.aa;
  });
  try {
    assert.deepEqual(namesOf(model, model.expression('blink')), ['Fcl_EYE_Close']);
    assert.deepEqual(namesOf(model, model.expression('a')), ['Fcl_MTH_A']);
  } finally { model.dispose(); }
});
