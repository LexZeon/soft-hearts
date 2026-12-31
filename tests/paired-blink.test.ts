import assert from 'node:assert/strict';
import test from 'node:test';
import { glbWithJson, readGlbJson } from '../shared/foundation/glb-json';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { StageModelProfile } from '../src/stage/model-profile';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { IntentLayer } from '../src/unbound/intent-layer';
import { StandardBody } from '../src/unbound/model/standard-body';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { JAPANESE_MORPHS, toyModel, toThreeMesh } from './helpers/model-fixtures';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { inertTextures } from './helpers/unbound-vrm';

function fixture(...omit: string[]) {
  const mesh = toThreeMesh(toyModel({ morphs: JAPANESE_MORPHS.filter(m => !omit.includes(m.name)) }));
  const stage = new StageModelProfile(mesh, { reviewed: false });
  const rig = windowFaceRig(mesh, stage, false, null), intent = new IntentLayer(mesh);
  intent.setSlotMorphs(slotBindings(rig, -1));
  return { mesh, rig, intent, weights: mesh.morphTargetInfluences! };
}

test('both verified PMX winks follow the natural blink and restore each frame', () => {
  const { rig, intent, weights } = fixture('まばたき');
  const { blinkLeft: l, blinkRight: r } = rig.slots;
  assert.ok(l !== undefined && r !== undefined && l !== r);
  assert.equal(rig.slots.blink, l);
  const face = new WindowFace();
  face.attach(rig);
  assert.equal(face.fatigueEyelidsAllowed(), true);
  face.setCard(deriveModelCapabilities(rig.profile!, { closeEyes: 'off' }));
  assert.equal(face.fatigueEyelidsAllowed(), false);
  weights[l] = 0.1; weights[r] = 0.2;
  for (const blink of [0, 0.25, 1, 0.5, 0]) {
    intent.set({ ...REST_TARGETS, blink });
    intent.apply(() => {});
    assert.deepEqual([weights[l], weights[r]], [Math.max(0.1, blink), Math.max(0.2, blink)]);
    intent.restore();
    assert.deepEqual([weights[l], weights[r]], [0.1, 0.2]);
  }
});

test('a sustained blink uses both lids but each deliberate wink stays unilateral', () => {
  for (const slot of ['blink', 'blinkLeft', 'blinkRight'] as const) {
    const { rig, intent, weights } = fixture('まばたき');
    intent.set({ ...REST_TARGETS, expr: { [slot]: 0.7 } });
    for (let i = 0; i < 60; i++) intent.advance(1 / 120);
    intent.apply(() => {});
    assert.equal(weights[rig.slots.blinkLeft!] > 0, slot !== 'blinkRight');
    assert.equal(weights[rig.slots.blinkRight!] > 0, slot !== 'blinkLeft');
    intent.restore();
  }
});

test('a lone wink or unverified dictionary cannot supply shared closure', () => {
  const { rig, intent, weights } = fixture('まばたき', 'ウィンク右');
  assert.equal(rig.slots.blink, undefined);
  intent.set({ ...REST_TARGETS, blink: 1 });
  intent.apply(() => {});
  assert.equal(weights[rig.slots.blinkLeft!], 0);
  intent.restore();
  assert.equal(windowFaceRig(fixture('まばたき').mesh, null, false, null).slots.blink, undefined);
});

test('the original combined blink keeps identical frame weights even when two wink slots exist', () => {
  const { rig, intent, weights } = fixture();
  for (const blink of [0, 0.125, 0.875, 1, 0.5, 0]) {
    intent.set({ ...REST_TARGETS, blink });
    intent.apply(() => {});
    assert.deepEqual(weights, weights.map((_, i) => i === rig.slots.blink ? blink : 0));
    intent.restore();
  }
});

test('VRM blinkLeft and blinkRight reach the actual targets through the standard body', async () => {
  (globalThis as { self?: unknown }).self ??= globalThis;
  const bytes = syntheticVrm({ face: 'full', body: 'full' });
  const json = readGlbJson(bytes)! as Record<string, any>;
  delete json.extensions.VRMC_vrm.expressions.preset.blink;
  json.meshes[1].extras.targetNames[0] = 'Key_00';
  const model = await parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
  const standard = StandardBody.of(model);
  try {
    assert.equal(standard.has('blink'), false);
    const rig = windowFaceRig(standard.mesh, null, false, null, standard);
    const intent = new IntentLayer(standard.mesh);
    intent.setSlotMorphs(slotBindings(rig, -1));
    for (const blink of [0, 0.25, 1, 0]) {
      intent.set({ ...REST_TARGETS, blink });
      intent.apply(() => {});
      standard.present();
      for (const slot of ['blinkLeft', 'blinkRight'] as const) {
        const binds = model.expression(slot);
        assert.ok(binds.length);
        for (const { mesh, index } of binds) assert.equal(mesh.morphTargetInfluences![index], blink);
      }
      intent.restore();
    }
  } finally { standard.dispose(); }
});
