// A VRM's own custom expressions are found by the slot aliases (docs/claude/2026-12-06-i284-vrm-model-profile.md, "custom expressions").
// The user's Charakuru export names its brow, lid and eye shapes as custom expressions (brow_sad, smile_eye, half_closed …) whose mesh shapes
// carry a prefix (EA_brow_sad), so the mesh-shape search found none, and sad / smileEyes fell to the whole-face presets (brows, eyes AND mouth
// moved together): the check-up refused its sad ("not at the brows"), the card said no drowsy face, her troubled look and a pat's smiling eyes
// moved the mouth. The adapter's expression(slot) now looks at the model's own custom expressions before the presets. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { MorphSlot } from '../shared/foundation/universal-skeleton';
import { MORPH_SLOTS } from '../shared/foundation/universal-skeleton';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { StandardBody } from '../src/unbound/model/standard-body';
import { parseVrmModel, VRM_PRESET_FIRST } from '../src/stage/model-adapter/vrm';
import type { LoadedModel, MorphBind } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const load = async (options: Parameters<typeof syntheticVrm>[0]): Promise<LoadedModel> =>
  parseVrmModel(syntheticVrm(options), { textureLoader: inertTextures, relaxArms: false });
/** The morph target names a binding moves (once each: a face of two primitives binds every shape on both). */
const namesOf = (_model: LoadedModel, binds: readonly MorphBind[]) =>
  [...new Set(binds.map(bind => Object.entries(bind.mesh.morphTargetDictionary ?? {}).find(([, index]) => index === bind.index)?.[0]))];

test('a VRM with custom expressions and whole-face presets: the slots take the custom expressions, not the presets', async () => {
  const model = await load({ face: 'full', customFace: true });
  assert.deepEqual(namesOf(model, model.expression('sad')), ['EA_brow_sad'], 'before: the preset "sad" (the mouth shape)');
  assert.deepEqual(namesOf(model, model.expression('angry')), ['EA_brow_angry']);
  // The order is part shape (the mesh's own, unprefixed Fcl_EYE_Joy) → custom expression → preset: the mesh shape still wins where there is one.
  assert.deepEqual(namesOf(model, model.expression('smileEyes')), ['Fcl_EYE_Joy']);
  assert.deepEqual(namesOf(model, model.expression('jitome')), ['EA_half_closed']);
  assert.deepEqual(namesOf(model, model.expression('browUp')), ['EA_brow_up']);
  assert.deepEqual(namesOf(model, model.expression('mouthPucker')), ['EA_mouth_pucker']);
  // The presets are still there for their own name (a caller asking for it by name, the preset-first slots).
  assert.deepEqual(namesOf(model, model.expressionNamed('sad')), ['Fcl_MTH_Down']);
});

test('slots that are preset first (vowels, blinks) are not touched by the custom step', async () => {
  const plain = await load({ face: 'full' }), custom = await load({ face: 'full', customFace: true });
  for (const slot of VRM_PRESET_FIRST) assert.deepEqual(namesOf(custom, custom.expression(slot)), namesOf(plain, plain.expression(slot)), slot);
});

test('a VRM without custom expressions binds as before: part shape, then preset, then the VRoid stand-in', async () => {
  const model = await load({ face: 'full' });
  // The full face has Fcl_EYE_Joy as the preset "happy" and no part-shape alias for smileEyes: the preset, as before.
  assert.deepEqual(namesOf(model, model.expression('smileEyes')), ['Fcl_EYE_Joy']);
  // Its custom cheekPuff expression is not an alias of any slot: the slots it has no shape for stay empty (compared by name: a bind holds a mesh).
  for (const slot of ['sad', 'angry', 'browUp', 'shy'] as const) assert.deepEqual(namesOf(model, model.expression(slot)), [], slot);
});

test('the bundled One binds every slot as it did before the custom step (it has no custom expression named like an alias)', async () => {
  const model = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inertTextures, relaxArms: false });
  const bound = Object.fromEntries(MORPH_SLOTS.map(slot => [slot, namesOf(model, model.expression(slot as MorphSlot))]));
  // Recorded before the change (every bind, one entry per mesh primitive); the custom step must not move any of them.
  const was = JSON.parse(await readFile('tests/fixtures/vrm-one-expression-bindings.json', 'utf8')) as Record<string, string[]>;
  assert.deepEqual(bound, Object.fromEntries(Object.entries(was).map(([slot, names]) => [slot, [...new Set(names)]])));
});

test('the check-up accepts a sad that moves only the brows, and the card then has a drowsy face', async () => {
  const model = await load({ face: 'full', body: 'full', customFace: true });
  const standard = StandardBody.of(model);
  const measure = measureWindowModel(standard.mesh, standard, false);
  try {
    const profile = measure.profile!.profile!;
    assert.ok(profile.morphs.sad.index >= 0, `sad found (${JSON.stringify(profile.morphs.sad.rejected)})`);
    assert.equal(standard.mesh.morphTargetDictionary![profile.morphs.sad.name!], profile.morphs.sad.index);
    assert.equal(deriveModelCapabilities(profile).drowsyFace.detected, true, deriveModelCapabilities(profile).drowsyFace.missing.join('、'));
  } finally { standard.dispose(); measure.painter?.dispose(); }
});
