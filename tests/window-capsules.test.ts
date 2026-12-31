import assert from 'node:assert/strict';
import test from 'node:test';
import { measureBodyCapsules, measureBoneCapsules, type BoneCapsule } from '../src/foundation/body-capsules';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { measureStandardCapsules } from '../src/unbound/model/standard-capsules';
import { loadWindowModel } from '../src/unbound/window-mode/window-model';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { inertTextures } from './helpers/unbound-vrm';

for (const format of ['pmx', 'vrm'] as const) test(format + ': window capsules are ready before the first hit and match a live fit', async () => {
  const gene = format === 'pmx' ? await loadPublicGeneForTargets() : null;
  const loaded = await loadWindowModel('asset://her/model.' + format, {
    host: { isBehaviorModelSupported: async () => !!gene, getModelProfile: async () => null } as never,
    current: () => true, idle: Promise.resolve(null), random: () => .5, breath: .5,
    loadMmd: async () => ({ mesh: gene!.mesh, textures: Promise.resolve() }),
    loadVrm: () => parseVrmModel(syntheticVrm({ face: 'full', body: 'full' }), { textureLoader: inertTextures, relaxArms: false }),
  });
  assert.ok(loaded);
  const { mesh, standard } = loaded;
  const restore: (() => void)[] = [];
  try {
    assert.equal(!!standard, format === 'vrm');
    let reads = 0;
    for (const w of new Set((standard?.model.meshes ?? [mesh]).map(m => m.geometry.getAttribute('skinWeight')))) {
      if (!w) continue;
      const get = w.getComponent;
      w.getComponent = (i, k) => { reads++; return get.call(w, i, k); };
      restore.push(() => { w.getComponent = get; });
    }
    const check = (step: string, warm = false) => {
      reads = 0;
      const actual = measureBodyCapsules(mesh);
      if (warm) assert.equal(reads, 0, step + ': skin weights read after the window load returned');
      assert.ok(actual.length > 0);
      reads = 0;
      const expected = standard ? measureStandardCapsules(mesh, standard.specs, standard.model) : measureBoneCapsules(mesh);
      assert.ok(reads > 0, 'positive control: the direct fit visits the instrumented weights');
      assert.equal(actual.length, expected.length, step);
      const shape = (c: BoneCapsule) => [c.bone, c.a.toArray(), c.b.toArray(), c.r, c.reach?.map(p => p.toArray())];
      actual.forEach((c, i) => {
        assert.ok(c.place === expected[i].place, step + ': placing bone');
        assert.deepEqual(shape(c), shape(expected[i]), step + ': capsule ' + i);
      });
      return actual.map(shape);
    };
    // The standard body has always frozen its fit on first use. Move the joints BEFORE that first call.
    const elbow = standard ? standard.model.bone('elbowLeft') : mesh.skeleton.bones.find(b => b.name === '左ひじ');
    const wrist = standard ? standard.model.bone('wristLeft') : mesh.skeleton.bones.find(b => b.name === '左手首');
    assert.ok(elbow && wrist);
    elbow.rotation.z += .37;
    (standard?.model.object ?? mesh).scale.multiplyScalar(1.25);
    wrist.position.multiplyScalar(.25);
    mesh.updateMatrixWorld(true);
    check('first access after pose, scale and wrist change', true);
    check('repeat', true);
  } finally {
    for (const reset of restore) reset();
    loaded.painter?.dispose();
    loaded.body.dispose();
    gene?.close();
  }
});
