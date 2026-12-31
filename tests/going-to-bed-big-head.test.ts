/**
 * Asleep at the desk on a model with a doll's head (I-308, docs/claude/2026-12-28-sleepy-way-round13.md): her capsule said nothing of it, and the desk
 * went through her face, one eye over it and one under. Bundled models whose drawn head is made bigger, on the page's own loop.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type Mesh, type Object3D } from 'three';
import { setGoingToBedOn } from '../shared/mood';
import { skullLow, skullOf } from '../src/stage/sleep-head';
import { forward, placePose, type SleepRig } from '../src/stage/sleep-postures';
import { dollHead, headShare } from './helpers/doll-head';
import { asleepPage } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page): SleepRig => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig, seconds = { timeout: 240_000 };

/** The lowest of her drawn head over the top of the desk (share of her height; what is not over it left out; null: there is no desk). */
function overDesk(page: Page, watched: readonly number[]): number | null {
  let desk: Object3D | null = null; page.scene.updateMatrixWorld(true); page.scene.traverse(o => { if (o.name === 'sleep-desk' && o.visible) desk = o; }); if (!desk) return null;
  const top = (desk as Object3D).children[0] as Mesh, mesh = page.meshes[0], p = new Vector3(), size = top.getWorldScale(new Vector3()).y; top.geometry.computeBoundingBox(); mesh.skeleton.update(); const box = top.geometry.boundingBox!; let low = Infinity;
  for (const v of watched) { top.worldToLocal(mesh.localToWorld(mesh.getVertexPosition(v, p))); if (p.x > box.min.x && p.x < box.max.x && p.z > box.min.z && p.z < box.max.z) low = Math.min(low, p.y - box.max.y); }
  return low * size / (rigOf(page).height * mesh.getWorldScale(new Vector3()).y);
}

for (const model of ['Mumi', 'Gene'] as const) test(`${model} with a head two and a half times as big: all of it stays over the desk, from her heels until she is up again`, seconds, async () => {
  const page = await asleepPage(model, 'laptop', { bed: ['desk', 'side'], dress: mesh => dollHead(mesh, 2.5) });
  try {
    const mesh = page.meshes[0], head = [...Array(mesh.geometry.getAttribute('position').count).keys()].filter(v => headShare(mesh, v) > 0.5), watched = head.filter((_, i) => i % Math.ceil(head.length / 1200) === 0); let worst = Infinity, at = '', asleep = Infinity, choice = '';
    for (let i = 0; i < 10 * 56; i++) {
      const f = page.frame(i < 5 ? 'awake' : i < 230 ? 'falling-asleep' : i < 330 ? 'asleep' : 'awake', 0.1); if (f.progress < 1.02) continue; choice = f.choice; const low = overDesk(page, watched); if (low === null) continue;
      if (low < worst) { worst = low; at = `p ${f.progress.toFixed(2)} ${f.t.toFixed(1)} s`; } if (f.progress > 1.98) asleep = Math.min(asleep, low);
    }
    assert.equal(choice.split(':').at(-1), 'desk'); assert.ok(worst > 0, `at ${at} her head is ${(-100 * worst).toFixed(1)} % of her height in the desk`); assert.ok(asleep < 0.05, `her head hangs ${(100 * asleep).toFixed(1)} % of her height over the desk`);
  } finally { page.close(); }
});

test('a head no lean brings over the desk: she never goes there, she lies down on her side from the first moment', seconds, async () => {
  const page = await asleepPage('Mumi', 'portrait', { depthM: 5, bed: ['desk', 'side'], dress: mesh => dollHead(mesh, 5) });
  try {
    const went = new Set<string>(); for (let i = 0; i < 260; i++) { const f = page.frame(i < 5 ? 'awake' : 'falling-asleep', 0.1); if (f.progress > 0) went.add(f.choice.split(':').at(-1)!); }
    assert.deepEqual([...went], ['side']);
  } finally { page.close(); }
});

test('the bundled models: their heads were clear of the desk already, and not one number of the pose changed', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One', 'VRM'] as const) {
    const page = await asleepPage(model, 'laptop', { bed: ['desk', 'side'] });
    try {
      for (let i = 0; i < 40; i++) page.frame('awake', 0.05); const rig = rigOf(page), input = { kind: 'desk', style: 'desk', side: 1, cameraYaw: 0 } as const;
      const now = placePose(rig, input), before = placePose({ ...rig, skull: null }, input), fk = forward(rig, now.local, now.centerOffset);
      assert.ok(skullOf(rig)!.length > 100); assert.equal(JSON.stringify([[...now.local], now.centerOffset, now.desk]), JSON.stringify([[...before.local], before.centerOffset, before.desk]), model);
      const low = skullLow(rig, fk.pos[rig.slot.head], fk.rot[rig.slot.head]) - now.desk!.center.y - now.desk!.height; assert.ok(low > 0 && !now.sunk, `${model}: ${low}`);
    } finally { page.close(); }
  }
});
