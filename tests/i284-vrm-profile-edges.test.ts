// I-284 edges, from DeepSeek's C-479 review (taken in as written, the run line adapted): a VRM's model check-up (模型档案) is measured
// from the standard skeleton, and two of its first claims
// do not hold on models a VRM file may legally be:
//
// 1. A VRM's fallback cheeks (the pinch's, when the blush probe cannot be built) are measured from the eye BONES. On a VRM those
//    are the look-at pivots, not the eyeballs: on the bundled One they sit 16 mm off the midline while her eyes are at 39.5 mm,
//    so cheekAnchorsFrom puts the fallback cheeks at ±17 mm, z 56 mm — on the nose, 3 cm inside the face — instead of on her
//    cheeks (±47 mm, z 79 mm). The blush probe itself measures the visible eyes and gets it right; this test asks the fallback
//    to agree with it.
// 2. A VRM need not have a neck bone (optional in VRM 1.0). The check-up then says 脖子 is missing, so her nod/shake/tilt/lean/
//    bow are refused — although the standard skeleton's neck (always there) sits above her driven head, and a 首 track turns that
//    head (the nod clip writes both 頭 and 首).
//
// Fixed in src/unbound/model/standard-profile.ts (the seen eyes; the neck as a steering part) and src/stage/model-profile.ts attachHead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Quaternion, Vector3 } from 'three';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { StandardBody } from '../src/unbound/model/standard-body';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { standardProfileSource } from '../src/unbound/model/standard-profile';
import { StageModelProfile } from '../src/stage/model-profile';
import { herActionSupport } from '../shared/actions/her-actions';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';
import type { LoadedModel } from '../src/stage/model-adapter/types';

const ONE_FILE = 'assets/bundled/one/one.vrm';

/** The bundled One, read only, as the window loads it (`noFaceNormals`: the blush probe cannot be built). */
async function one(noFaceNormals = false): Promise<LoadedModel> {
  const loaded = await parseVrmModel(new Uint8Array(await readFile(ONE_FILE)), { textureLoader: inertTextures, relaxArms: false });
  if (noFaceNormals) for (const mesh of loaded.meshes) if (mesh.morphTargetDictionary?.Fcl_MTH_A !== undefined) mesh.geometry.deleteAttribute('normal');
  return loaded;
}

/** The check-up exactly as the window measures it (the model profile and the painted blush's probe). */
async function measured(noFaceNormals = false) {
  const standard = StandardBody.of(await one(noFaceNormals));
  const measure = measureWindowModel(standard.mesh, standard, false);
  measure.painter?.build(null, true); // the probe's own measurement, as the stage asks for it on the first refresh
  return { standard, measure };
}

const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const round = (point: readonly number[]) => point.map(n => +n.toFixed(4));

test('C-479 · I-284 (1): a VRM\'s fallback cheeks (blush probe unavailable) are on her cheeks, measured from her eyes, not from her eye bones', async () => {
  const bare = await measured(true); // no face the blush probe can use: the pinch has only the check-up's fallback
  const fine = await measured(false); // the probe measures her real eyes and cheeks
  try {
    assert.equal(bare.measure.painter, null, 'the blush probe cannot be built on this VRM');
    const fallback = bare.measure.profile?.cheekAnchors ?? null;
    assert.ok(fallback, 'the check-up gives the pinch her cheeks (I-284)');
    const visible = fine.measure.painter?.cheeks ?? null;
    assert.ok(visible, 'the blush probe measured her face on the same model');
    // Both are in the VRM head's own space (StageModelProfile.attachHead and probeBlushAnchors), so they compare directly.
    for (const side of ['leftCheek', 'rightCheek'] as const) {
      const gap = distance(fallback[side], visible[side]);
      assert.ok(gap < 0.02, `${side}: the fallback ${JSON.stringify(round(fallback[side]))} is ${(gap * 1000).toFixed(0)} mm from her measured cheek ` +
        `${JSON.stringify(round(visible[side]))} (her eye bones are not her eyes)`);
    }
    const spacing = Math.abs(fallback.eyeDistance - visible.eyeDistance) / visible.eyeDistance;
    assert.ok(spacing < 0.25, `the fallback's eye distance ${fallback.eyeDistance.toFixed(4)} m vs her measured eyes' ` +
      `${visible.eyeDistance.toFixed(4)} m (${(spacing * 100).toFixed(0)}% off): the eye bones' pivot spacing, not her eyes'`);
    console.log('  C-479 fallback', JSON.stringify({ leftCheek: round(fallback.leftCheek), eyeDistance: +fallback.eyeDistance.toFixed(4) }),
      'measured', JSON.stringify({ leftCheek: round(visible.leftCheek), eyeDistance: +visible.eyeDistance.toFixed(4) }));
  } finally { bare.standard.dispose(); fine.standard.dispose(); bare.measure.painter?.dispose(); fine.measure.painter?.dispose(); }
});

test('C-479 · I-284 (2): a VRM with no neck bone (VRM 1.0 leaves it optional) can still nod: the standard neck carries her driven head', async () => {
  const loaded = await parseVrmModel(syntheticVrm({ face: 'full', body: 'full' }), { textureLoader: inertTextures, relaxArms: false });
  assert.ok(loaded.bone('neck'), 'the fixture has a neck bone to take away');
  const model = { ...loaded, bone: (slot: Parameters<LoadedModel['bone']>[0]) => slot === 'neck' ? undefined : loaded.bone(slot) };
  const standard = StandardBody.of(model as LoadedModel); // the standard skeleton still places a neck between her chest and head
  try {
    const profile = new StageModelProfile(standardProfileSource(standard), { reviewed: false, nameCheck: false });
    const check = profile.profile!;
    assert.ok(check.bones.map.head, 'her head bone is there');
    assert.deepEqual(herActionSupport(check).nod.missing, [], 'the nod needs 脖子 and 頭; her head bone is driven and a 首 track turns it');
    // The mechanism: a turn on the standard neck (what the nod clip's 首 track writes) turns her own head bone.
    const neck = standard.specs.findIndex(spec => spec.slot === 'neck'), head = model.bone('head')!;
    assert.ok(neck >= 0, 'the standard skeleton has its neck node');
    const before = head.getWorldQuaternion(new Quaternion());
    standard.mesh.skeleton.bones[neck].quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
    standard.present(0);
    standard.mesh.updateMatrixWorld(true);
    const turned = before.angleTo(head.getWorldQuaternion(new Quaternion())) * 180 / Math.PI;
    assert.ok(turned > 10, `her own head turned ${turned.toFixed(1)}° on the standard neck's turn`);
  } finally { standard.dispose(); }
});
