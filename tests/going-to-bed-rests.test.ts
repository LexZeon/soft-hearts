/**
 * What she rests on, round 13 (docs/claude/2026-12-28-sleepy-way-round13.md): her hands lie on the floor and on the desk instead of over it or in it, asleep
 * her back breathes and her arms stay, and she gets up by stages. On the page's own frame loop, measured on what is drawn.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, type Bone } from 'three';
import { BED_POSES, GOING_TO_BED_KNOBS, setGoingToBedOn, type BedPose } from '../shared/mood';
import { clothOf } from '../src/stage/sleep-cloth';
import type { SleepRig } from '../src/stage/sleep-postures';
import { injectUnderside, keepsLight, UNDERSIDE } from '../src/stage/sleep-shade';
import { DOWN, nextUp, restsOn } from '../src/stage/sleep-way-down';
import { atTheDesk, unexpected } from './helpers/at-the-desk';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;

/** The lowest and the middle of what is drawn of a hand, cm over the floor on a body of 160. */
function hand(page: Page, side: 'Left' | 'Right'): { low: number; mid: number } {
  const rig = rigOf(page), v = new Vector3(), wrist = page.drawn(`wrist${side}`)!, mine = new Set<Bone>(); wrist.traverse(b => mine.add(b as Bone)); page.scene.updateMatrixWorld(true);
  const size = rig.mesh.getWorldScale(new Vector3()).x * rig.height / 160, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y, high: number[] = [];
  for (const mesh of page.meshes) { mesh.skeleton.update(); const g = mesh.geometry, i = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight'); for (let k = 0; k < i.count; k++) if (w.getX(k) > 0.5 && mine.has(mesh.skeleton.bones[i.getX(k)])) { mesh.getVertexPosition(k, v); high.push((mesh.localToWorld(v).y - floor) / size); } }
  high.sort((a, b) => a - b); return { low: high[Math.floor(high.length * 0.02)], mid: high[Math.floor(high.length / 2)] };
}
test('the hand she lets herself down on lies on the floor: neither over it nor in it, going down and getting up', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as AsleepModel[]) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first('side') }), seen = { down: 0, up: 0 };
    try {
      const look = (p: number, way: 'down' | 'up') => { if (p < 1.3 || p > 1.5) return; const [a, b] = [hand(page, 'Left'), hand(page, 'Right')], h = a.mid < b.mid ? a : b; seen[way]++; assert.ok(h.low > -1.5 && h.low < 1.2 && h.mid < 4.5, `${model} ${way} p ${p.toFixed(2)}: ${h.low.toFixed(1)} cm at its lowest, ${h.mid.toFixed(1)} in its middle`); };
      for (let i = 0; i < 15 * 20; i++) look(page.frame(i < 15 ? 'awake' : 'falling-asleep', 1 / 15).progress, 'down');
      for (let i = 0; i < 15 * 12; i++) look(page.frame('awake', 1 / 15).progress, 'up');
      assert.ok(seen.down > 5 && seen.up > 3, JSON.stringify(seen));
    } finally { page.close(); }
  }
});

test('asleep at the desk her arms stay on it and only her back and her head go with her breath', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const { down } = await atTheDesk(model, 15, [28, 0, 0]), still = down.filter(f => f.p > 1.9995).slice(15), goes = (n: string) => { const y = still.map(f => f.joints[n].y); return Math.max(...y) - Math.min(...y); };
    assert.ok(still.length > 100); for (const n of ['wristLeft', 'wristRight', 'elbowLeft', 'elbowRight']) assert.ok(goes(n) < 0.5, `${model}: her ${n} goes ${goes(n).toFixed(1)} cm up and down`);
    assert.ok(goes('head') > 0.25, `${model}: she does breathe (${goes('head').toFixed(1)} cm)`);
  }
});

test('getting up: her elbow first, then she sits, then she stands; at the desk there is no elbow to rest on', () => {
  const { elbowRests, sitsUp } = GOING_TO_BED_KNOBS.down, to = (p: number, lies = true) => nextUp(p, lies, 0, elbowRests, sitsUp);
  assert.deepEqual([to(2), to(DOWN.elbow + elbowRests + 0.01), to(DOWN.elbow + elbowRests - 0.01), to(1 + sitsUp + 0.01), to(1 + sitsUp - 0.01), to(0.4)], [DOWN.elbow, DOWN.elbow, 1, 1, 0, 0]);
  assert.equal(to(2, false), 1); assert.equal(nextUp(1.9, true, 2, elbowRests, sitsUp), 2, 'going down it says nothing');
  assert.ok(restsOn(DOWN.other[0] + 0.1) > 0.02 && restsOn(DOWN.other[0] + 0.1, 0.17) === 0, 'a hand that does not reach the floor yet stays on her thigh longer');
});

test('no jump with a rest in it: up from her side at 60 and 30 fps', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['One', 60]] as const) {
    const { down, up } = await atTheDesk(model, fps, [16, 0.5, 14], 4.4, ['side', 'desk']), a = unexpected(down.filter(f => f.p > 0.05)), b = unexpected(up);
    assert.ok(up.at(-1)!.p < 0.02, 'she stands'); assert.ok(a.mm < (fps === 60 ? 2.6 : 8) && b.mm < (fps === 60 ? 2.2 : 7), `${model} ${fps} fps: down ${a.mm.toFixed(2)} mm (${a.at}), up ${b.mm.toFixed(2)} mm (${b.at})`);
  }
});

test('her underside is darker near the floor, most where it faces down, not at all when she is up', () => {
  assert.equal(keepsLight(0, -1, 0), 1); assert.equal(keepsLight(UNDERSIDE.high * 1.01, -1, 1), 1);
  assert.ok(keepsLight(0, -1, 1) < keepsLight(0, 1, 1) && keepsLight(0, 1, 1) < 1 && keepsLight(0.03, -1, 1) < keepsLight(0.1, -1, 1) && keepsLight(0, -1, 1) > 0.5);
  assert.equal(injectUnderside('void main() {}', 'void main() {}'), null, 'a shader without the places is left alone');
});

test('a sleeve is as thick as it is drawn, whichever way the file holds the arms out', seconds, async () => {
  for (const model of ['One', 'VRM'] as AsleepModel[]) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try { page.frame('asleep'); page.frame('asleep'); for (const side of ['Left', 'Right'] as const) { const by = clothOf(rigOf(page)).get(`forearm${side}`) ?? 1; assert.ok(by < 1.3, `${model}: her ${side} sleeve ${by.toFixed(2)} times her arm`); } } finally { page.close(); }
  }
});
