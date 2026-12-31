/**
 * I-308 sample 「每晚换一种睡姿」, round 5 (docs/claude/2026-12-24-sleepy-way.md): lying down her legs lie on the floor, on each other or on her
 * pillow, whatever her build.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, type BufferAttribute, type Matrix4, type Object3D, type SkinnedMesh } from 'three';
import { BED_POSES, setFallingAsleepOn } from '../shared/mood';
import { UNITS_PER_M } from '../src/unbound/figure';
import { BED_STYLES } from '../src/stage/sleep-styles';
import { softModelOf } from '../src/stage/deform/models';
import { SettledCloth, UnderCloth } from '../src/stage/sleep-ground';
import { AT } from '../src/stage/sleep-cloth-map';
import { restLegs } from '../src/stage/sleep-legs';
import { forward, placePose, posedPoint, type PlacedPose, type SleepRig } from '../src/stage/sleep-postures';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';
import { otherBody, OTHER_BODIES } from './helpers/sleep-bodies';

const MODELS: readonly AsleepModel[] = ['Gene', 'Mumi', 'One', 'VRM'], seconds = { timeout: 600_000 }, LYING = BED_POSES.filter(p => BED_STYLES[p].kind === 'lie');
const rigOf = (page: Awaited<ReturnType<typeof asleepPage>>) => { page.frame('asleep'); page.frame('asleep'); return (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig; };

/** How far her shins and feet hang above whatever is under them (share of her height, the worst of both legs at the lower end of the shin; her heel and the floor's own give take about 0.02), and how deep a leg is in the floor. */
function hanging(rig: SleepRig, placed: PlacedPose): { gap: number; under: number } {
  const fk = forward(rig, placed.local, placed.centerOffset), limbs = rig.capsules.filter(c => /^(thigh|shin)/.test(c.segment)).map(c => ({ segment: c.segment, a: posedPoint(rig, fk, c.bone, c.a), b: posedPoint(rig, fk, c.bone, c.b), r: c.radius }));
  let gap = 0, under = 0; const q = new Vector3();
  for (const shin of limbs.filter(l => l.segment.startsWith('shin'))) {
    const ankle = shin.a.distanceTo(fk.pos[rig.slot[`ankle${shin.segment.slice(4)}` as 'ankleLeft']]) < shin.b.distanceTo(fk.pos[rig.slot[`ankle${shin.segment.slice(4)}` as 'ankleLeft']]) ? shin.a : shin.b;
    let nearest = ankle.y - shin.r - rig.floorY; const stood = rig.capsules.find(c => c.segment === shin.segment)!; under = Math.max(under, Math.min(0, Math.min(stood.a.y, stood.b.y) - stood.radius - rig.floorY) - nearest); // a stout leg is as deep in the floor as she stands
    for (const other of limbs) if (other.segment.slice(-4) !== shin.segment.slice(-4)) for (let k = 0; k <= 10; k++) nearest = Math.min(nearest, q.copy(other.a).lerp(other.b, k / 10).distanceTo(ankle) - other.r - shin.r);
    const pillow = placed.pillow; if (pillow && Math.hypot(ankle.x - pillow.center.x, ankle.z - pillow.center.z) < Math.max(pillow.width, pillow.depth) / 2) nearest = Math.min(nearest, ankle.y - shin.r - pillow.center.y - pillow.height);
    gap = Math.max(gap, nearest);
  }
  return { gap: gap / rig.height, under: under / rig.height };
}

test('her legs lie: no lower leg hangs in the air, none is in the floor, on any build', seconds, async () => {
  for (const model of MODELS) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try {
      const rig = rigOf(page);
      for (const [name, by] of Object.entries(OTHER_BODIES)) { const body = otherBody(rig, by); for (const style of LYING) for (const side of [1, -1] as const) {
        const h = hanging(body, placePose(body, { kind: 'lie', side, cameraYaw: 0, style }));
        // On her side the leg she lies on lies all along: her own thigh does not lever it up (it did, 3 to 7 cm on five of these).
        if (style === 'side' && !name.startsWith('long arms')) assert.ok(h.gap < (name === 'as she is' ? 0.0185 : 0.025) /* her knees drawn up more since round 13: 2 to 3 cm of 160, under cloth and in her own shadow */, `${model} ${name} ${side}: her lower leg ${(h.gap * 160).toFixed(1)} cm up on her side`);
        assert.ok(h.gap < 0.05, `${model} ${name} ${style} ${side}: a foot ${(h.gap * 160).toFixed(1)} cm up (of 160)`); assert.ok(h.under < 0.012, `${model} ${name} ${style} ${side}: ${(h.under * 160).toFixed(1)} cm in the floor`);
        // In a skirt her thighs go no farther from the way her hips point than the skirt goes with them.
        if (body.skirt) { const p = placePose(body, { kind: 'lie', side, cameraYaw: 0, style }), fk = forward(body, p.local, p.centerOffset), s = body.slot, down = new Vector3(0, -1, 0).applyQuaternion(fk.rot[s.lowerBody]);
          for (const [leg, knee] of [[s.legLeft, s.kneeLeft], [s.legRight, s.kneeRight]]) { const off = fk.pos[knee].clone().sub(fk.pos[leg]).angleTo(down) * 180 / Math.PI; assert.ok(off < 62 /* 52 until round 13: her skirt lies round a bent knee now */, `${model} ${name} ${style} ${side}: a thigh ${off.toFixed(0)} deg from her hips, in a skirt`); } }
      } }
      const bare = { ...rig, slot: { ...rig.slot, legLeft: -1, kneeLeft: -1, legRight: -1, kneeRight: -1 } }, fk = forward(rig, placePose(rig, { kind: 'lie', side: 1, cameraYaw: 0 }).local), spec = {};
      assert.deepEqual(restLegs(bare, spec, fk, (b, p) => posedPoint(rig, fk, b, p)).aim ?? {}, {}, 'a body without legs is left as it is');
    } finally { page.close(); }
  }
});

// The step that makes her comfortable rolled her hips: over a leg's length her feet went 5 cm into the floor, then hung over it (seen in the real app).
test('making herself comfortable she moves her head, her hands and her knees; her feet neither sink into the floor nor hang over it', seconds, async () => {
  setFallingAsleepOn(true);
  try {
    for (const model of ['Gene', 'Mumi', 'One'] as const) for (const xM of [0.9, -0.6]) {
      const page = await asleepPage(model, 'laptop', { depthM: 2.1, xM, bed: ['side', 'desk'] });
      try {
        const low: Record<string, [number, number]> = {}, knee: number[] = [], hips: Vector3[] = []; let settled = 0;
        for (let i = 0; i < 30 * 44; i++) {
          const f = page.frame(i < 15 ? 'awake' : 'falling-asleep'); if (f.progress > 1.98) settled++; if (settled < 15) continue;
          page.scene.updateMatrixWorld(true); const at = (name: string) => page.drawn(name)!.getWorldPosition(new Vector3()).divideScalar(UNITS_PER_M);
          for (const name of ['ankleLeft', 'ankleRight']) { const y = at(name).y, r = low[name] ??= [y, y]; r[0] = Math.min(r[0], y); r[1] = Math.max(r[1], y); }
          hips.push(at('lowerBody'));
          knee.push(at('kneeLeft').distanceTo(at('head')));
        }
        assert.ok(settled > 400, 'she lies');
        for (const [name, [a, b]] of Object.entries(low)) assert.ok(b - a < 0.015, `${model} ${xM} ${name}: ${((b - a) * 100).toFixed(1)} cm up and down`);
        const slid = Math.max(...hips.map(p => Math.hypot(p.x - hips[0].x, p.z - hips[0].z))); assert.ok(slid < 0.006, `${model} ${xM}: asleep she slides ${(slid * 100).toFixed(1)} cm over the floor`);
        assert.ok(Math.max(...knee) - Math.min(...knee) > 0.004, 'and she does move: a knee drawn up a little');
      } finally { page.close(); }
    }
  } finally { setFallingAsleepOn(null); }
});

test('what lies under cloth is known by where the cloth ends round her: all of it a little above the hem, none below it, none where a coat stands open', () => {
  const cloth = new UnderCloth(1), at = (deg: number, y: number, r = 1) => new Vector3(Math.sin(deg * Math.PI / 180) * r, y, Math.cos(deg * Math.PI / 180) * r);
  for (let deg = -180; deg < 180; deg += 5) { if (Math.abs(deg) < 40) continue; cloth.add(at(deg, 0)); cloth.add(at(deg, -0.3)); }
  assert.equal(cloth.share(at(90, -0.1, 0.4)), 1, 'under the skirt'); assert.equal(cloth.share(at(90, -0.31, 0.4)), 0, 'below its hem');
  assert.equal(cloth.share(at(90, 0.05, 0.4)), 0, 'above its waist'); assert.equal(cloth.share(at(0, -0.1, 0.4)), 0, 'where it is open');
  let was = 0; for (let y = -0.3; y < -0.2; y += 0.001) { const s = cloth.share(at(90, y, 0.4)); assert.ok(s >= was && s - was < 0.07, 'no step at the hem'); was = s; }
});

test('a cape over her arm goes where that arm goes, a lapel or a jacket does not; what is under a skirt is known, a little past its hem too, and the skirt is kept out of her legs', seconds, async () => {
  for (const [model, cape, skirt] of [['Gene', true, false], ['Mumi', false, true], ['One', false, true]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try {
      const rig = rigOf(page), cloth = new SettledCloth(rig) as unknown as { meshes: { mesh: SkinnedMesh; hem: BufferAttribute; worn?: BufferAttribute }[]; uniforms: { shArm: { value: Matrix4[] } }; frame(space: unknown, share: number): void; dispose(): void }, sides = [0, 0]; let out = 0, past = 0, low = 0;
      page.scene.updateMatrixWorld(true); cloth.frame(page.scene, 1); const arms = ['Left', 'Right'].map(s => rig.capsules.find(c => c.segment === `upperArm${s}`)!), p = new Vector3(), a = new Vector3(), b = new Vector3();
      for (const { hem, worn } of cloth.meshes) for (let v = 0; v < hem.count; v++) {
        const over = hem.getZ(v); if (over) sides[over > 0 ? 0 : 1]++;
        if (Math.abs(over) > 0.99) { // wholly the arm's: as far from it now, wherever it is, as cloth on a sleeve is
          assert.ok(hem.getX(v) === 0 && hem.getY(v) === 0, 'of her trunk, not of her legs'); const c = arms[over > 0 ? 0 : 1], bone = rig.bones[c.bone];
          const size = page.scene.localToWorld(b.set(0, 1, 0)).distanceTo(page.scene.localToWorld(a.set(0, 0, 0))) * rig.mesh.getWorldScale(new Vector3()).x;
          p.fromBufferAttribute(worn!, v).applyMatrix4(cloth.uniforms.shArm.value[over > 0 ? 0 : 1]); a.copy(c.a).sub(bone.rest).applyMatrix4(bone.bone.matrixWorld); b.copy(c.b).sub(bone.rest).applyMatrix4(bone.bone.matrixWorld);
          const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(b.clone().sub(a)) / b.distanceToSquared(a))); assert.ok(p.distanceTo(a.lerp(b, t)) < 2.6 * c.radius * size, 'over her arm as she lies');
        }
        if (hem.getY(v) < 0) { out++; assert.ok(hem.getW(v) <= 0, 'cloth is not skin (under 0: how much of it hangs below her knee)'); low += Number(hem.getW(v) < -0.9); } if (hem.getW(v) > 0.9 && hem.getY(v) < 0.1) past++;
      }
      assert.ok(cape ? Math.max(...sides) > 100 && Math.min(...sides) === 0 : Math.max(...sides) === 0, `${model}: ${sides} points over an arm`); if (model === 'One') assert.ok(low > 100, `${low} points of a long coat below her knee`); assert.ok(skirt ? out > 400 && past > 40 : out === 0 && past === 0, `${model}: ${out} points of cloth over legs, ${past} of a leg a little below the hem`); cloth.dispose();
      assert.ok(cloth.meshes.every(({ mesh }) => !mesh.geometry.getAttribute(AT)), 'nothing left behind');
    } finally { page.close(); }
  }
});

test('her skin under a skirt is drawn in while she sits and lies, and only then; a model that wears its trousers as its body keeps them', seconds, async () => {
  for (const [model, some] of [['Mumi', true], ['One', true], ['Gene', false]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try {
      const cloth = new SettledCloth(rigOf(page)) as unknown as { meshes: { mesh: SkinnedMesh; hem: BufferAttribute }[]; dispose(): void }; let drawn = 0, both = 0;
      for (const { hem } of cloth.meshes) for (let v = 0; v < hem.count; v++) if (hem.getY(v) > 0.5) { drawn++; if (hem.getX(v) > 0.5) both++; }
      assert.ok(some ? drawn > 250 : drawn === 0, `${model}: ${drawn} points under cloth`); assert.equal(both, 0, `${model}: skin is not cloth`); cloth.dispose();
    } finally { page.close(); }
  }
});

// A public VRoid sample in wide trousers: their lowest ring hung on her feet, and stood round her ankles like a tent once she lay.
test('the lowest ring of a long hem that hangs on her feet settles with the rest of it; her boots stay as they are', seconds, async () => {
  const page = await asleepPage('One', 'laptop', { depthM: 4 });
  try {
    const rig = rigOf(page), cloth = () => new SettledCloth(rig) as unknown as { meshes: { mesh: SkinnedMesh; hem: BufferAttribute }[]; dispose(): void }, model = softModelOf(rig.mesh)!, ankle = model.bone('ankleLeft')!, ankles = new Set([ankle, model.bone('ankleRight')!]), ofFoot = (b: Object3D | null): boolean => !!b && (ankles.has(b as typeof ankle) || ofFoot(b.parent));
    const mostly = (mesh: SkinnedMesh, v: number) => { const i = mesh.geometry.getAttribute('skinIndex'), w = mesh.geometry.getAttribute('skinWeight'); let most = 0; for (let k = 1; k < 4; k++) if (w.getComponent(v, k) > w.getComponent(v, most)) most = k; return mesh.skeleton.bones[i.getComponent(v, most)]; };
    const before = cloth(); let boots = 0, sunk = 0; const ring: [number, number][] = [];
    before.meshes.forEach(({ mesh, hem }, m) => { const p = mesh.geometry.getAttribute('position'); let low = Infinity; for (let v = 0; v < hem.count; v++) if (hem.getX(v) > 0.99 && !ofFoot(mostly(mesh, v))) low = Math.min(low, p.getY(v));
      let boot = true; for (let v = 0; v < hem.count; v++) if (hem.getX(v) > 0.99 && p.getY(v) > low + 0.3) boot = false; // the coat hangs from above her knee; a boot's top and its buckles do not
      for (let v = 0; v < hem.count; v++) { if (ofFoot(mostly(mesh, v))) { boots++; if (hem.getX(v) !== 0) sunk++; } else if (!boot && hem.getX(v) > 0.99 && p.getY(v) < low + 0.02) ring.push([m, v]); } });
    before.dispose(); assert.ok(boots > 100 && sunk === 0, `${sunk} of ${boots} points of her boots would sink`); assert.ok(ring.length > 10, `${ring.length} points at the hem`);
    for (const [m, v] of ring) { const { mesh } = before.meshes[m]; mesh.geometry.getAttribute('skinIndex').setXYZW(v, mesh.skeleton.bones.indexOf(ankle), 0, 0, 0); mesh.geometry.getAttribute('skinWeight').setXYZW(v, 1, 0, 0, 0); }
    const after = cloth(), settle = ring.filter(([m, v]) => after.meshes[m].hem.getX(v) > 0.9).length; after.dispose();
    assert.ok(settle > ring.length * 0.9, `${settle} of ${ring.length} points at the hem settle`);
  } finally { page.close(); }
});
