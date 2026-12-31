/**
 * I-308 sample 「她在全屏里怎么去睡」, round 11 (docs/claude/2026-12-25-sleepy-way-round11.md): two ways to sleep only. Letting herself down and getting up
 * she always has something under her; asleep on her side a hand lies by her face and the other on the floor before her; she never turns over; you still
 * touch her; nothing of her pillow is left behind. On the page's own frame loop.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3, type Mesh } from 'three';
import { BED_POSES, setGoingToBedOn, type BedPose } from '../shared/mood';
import { posedLimbs } from '../src/stage/sleep-ground';
import { forward, placePose, type SleepRig } from '../src/stage/sleep-postures';
import type { Plan } from '../src/stage/sleep-plan';
import { BodyHit } from '../src/unbound/body-hit';
import { UNITS_PER_M } from '../src/unbound/figure';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';
import { otherBody, OTHER_BODIES } from './helpers/sleep-bodies';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 900_000 }, MODELS: readonly AsleepModel[] = ['Gene', 'Mumi', 'One', 'VRM'], CM = 160;
const first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;
const at = (page: Page, name: string) => page.drawn(name)!.getWorldPosition(new Vector3());

/** Each frame with her on her way between her knees and her pillow: how far her chest hangs out past what holds it, and how far she leans with neither hand nor elbow down (cm on 160). */
function support(page: Page): { short: number; bare: number; touch: Record<'hip' | 'elbow' | 'shoulder' | 'head', number> } {
  const sleep = page.her.sleep.sleep as unknown as { props: { worldToLocal(v: Vector3): Vector3 } }, rig = rigOf(page), limbs = posedLimbs(rig, sleep.props as never), seg = rig.capsules.map(c => c.segment as string), cm = CM / rig.height, SEAT = 14; page.scene.updateMatrixWorld(true);
  const low = (n: string) => { const l = limbs[seg.indexOf(n)]; return l ? (Math.min(l.a.y, l.b.y) - l.r - rig.floorY) * cm : Infinity; }, joint = (n: string) => sleep.props.worldToLocal(at(page, n)), high = (p: Vector3) => (p.y - rig.floorY) * cm;
  const hips = joint('lowerBody'), neck = joint('neck'), chest = joint('upperBody').lerp(neck, 0.6), axis = neck.clone().sub(hips).setY(0), lean = axis.length() * cm; axis.normalize();
  const shoulder = Math.min(low('upperArmLeft'), low('upperArmRight'), low('chest')), elbows = ['Left', 'Right'].map(s => joint(`elbow${s}`)), arms = [...['Left', 'Right'].map(s => joint(`wrist${s}`)), ...elbows].filter(p => high(p) < 10), knees = ['Left', 'Right'].map(s => joint(`knee${s}`)).filter(p => high(p) < 14);
  const touch = { hip: Math.min(low('pelvis'), low('thighLeft'), low('thighRight')), elbow: Math.min(...elbows.map(high)) - 4, shoulder, head: low('head') - 7 };
  if (lean < 14 || shoulder < 9) return { short: 0, bare: 0, touch };
  const out = (p: Vector3) => p.clone().sub(hips).dot(axis) * cm;
  return { short: out(chest) - Math.max(SEAT, ...[...arms, ...knees].map(out)), bare: arms.length ? 0 : lean, touch };
}
test('letting herself down she always has something under her: a hand or an elbow stands beneath her trunk while it is off the floor, and it comes down hip, elbow, shoulder, head', seconds, async () => {
  const FPS = 30;
  for (const model of MODELS) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first('side') }), touch: Record<string, number> = {}; let worst = 0, where = '', bare = 0;
    try {
      for (let i = 0; i < FPS * 24; i++) {
        const f = page.frame(i < FPS ? 'awake' : 'falling-asleep', 1 / FPS); if (f.progress < 1.05) continue; if (f.progress > 1.9995) break;
        const s = support(page); bare = Math.max(bare, s.bare); if (s.short > worst) { worst = s.short; where = f.progress.toFixed(2); }
        for (const [part, y] of Object.entries(s.touch)) if (y < 6) touch[part] ??= f.progress; else if (part === 'shoulder' || part === 'head') delete touch[part];
      }
      assert.ok(bare < 26, `${model}: she leans ${bare.toFixed(0)} cm out with neither a hand nor an elbow on the floor`);
      assert.ok(worst < 4, `${model}: her chest hangs ${worst.toFixed(0)} cm past what holds it (${where})`);
      assert.ok(touch.hip < touch.shoulder && touch.elbow <= touch.shoulder + 0.1 && touch.shoulder <= touch.head + 0.03, `${model}: hip, elbow, shoulder, head: ${JSON.stringify(touch)}`);
    } finally { page.close(); }
  }
});

test('the hand she lets herself down on lands beside her pillow, not through it, and her forearm lies on the floor under her as she leans on it', seconds, async () => {
  for (const model of ['Mumi', 'Gene', 'One'] as const) for (const xM of [0.9, -0.6]) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, xM, bed: ['side', 'desk'] });
    try {
      for (let i = 0; i < 30 * 22; i++) if (page.frame('falling-asleep').progress > 1.3) break;
      const { plan } = (page.her.sleep.sleep as unknown as { body: { plan: Plan } }).body, hand = plan.down!.hand!, { center, width, depth, yaw } = plan.candidate.placed.pillow!, tall = rigOf(page).height;
      const rig = rigOf(page), key = plan.down!.keys[4], up = (forward(rig, key.local, key.offset).pos[rig.slot[`wrist${hand.side}`]].y - rig.floorY) / tall * CM; assert.ok(up > 1 && up < 9, `${model} ${xM}: on her elbow her wrist is ${up.toFixed(1)} cm off the floor`);
      for (const k of [0, 0.05, 0.1]) {
        const x = hand.at.x + hand.fingers.x * k * tall - center.x, z = hand.at.z + hand.fingers.z * k * tall - center.z;
        assert.ok(Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)) > width / 2 || Math.abs(x * Math.sin(yaw) + z * Math.cos(yaw)) > depth / 2, `${model} ${xM}: ${k} of her height along her hand is in the pillow`);
      }
    } finally { page.close(); }
  }
});

test('getting up is that way back: held all the way, no jump at 60 or 30 fps; woken by herself she takes longer than called', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['One', 60], ['VRM', 30]] as const) for (const pose of BED_POSES) {
    const names = ['head', 'wristLeft', 'wristRight', 'elbowLeft', 'elbowRight', 'lowerBody'], page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) }), trail: Vector3[][] = [], name = `${model} ${pose} ${fps} fps`; let most = 0, where = '', worst = 0, bare = 0, up = 0;
    try {
      for (let i = 0; i < fps * 2; i++) page.frame('asleep', 1 / fps);
      for (let i = 0; i < fps * 14; i++) {
        const f = page.frame('awake', 1 / fps); page.scene.updateMatrixWorld(true); trail.push(names.map(n => at(page, n))); if (trail.length > 3) trail.shift();
        if (trail.length === 3) names.forEach((n, k) => { const mm = trail[0][k].clone().add(trail[2][k]).addScaledVector(trail[1][k], -2).length() / UNITS_PER_M * 1000; if (mm > most) { most = mm; where = `${n} ${(i / fps).toFixed(2)} s p ${f.progress.toFixed(2)}`; } });
        if (f.progress > 0.05) up = i / fps; if (pose === 'side' && f.progress > 1.05 && f.progress < 1.98) { const s = support(page); worst = Math.max(worst, s.short); bare = Math.max(bare, s.bare); }
      }
      assert.ok(most < (fps === 60 ? 5 : 18), `${name}: ${most.toFixed(1)} mm (${where})`); assert.ok(up > (pose === 'side' ? 6 : 2.5) && up < 13 /* round 13: she rests on her elbow, and gets up over one foot (9 before) */, `${name}: up in ${up.toFixed(1)} s`);
      assert.ok(worst < 4 && bare < 26, `${name}: her chest hangs ${worst.toFixed(0)} cm past what holds it, ${bare.toFixed(0)} cm out on nothing`);
    } finally { page.close(); }
  }
  const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: first('side') });
  try {
    page.frame('asleep'); const body = (page.her.sleep.sleep as unknown as { body: { woken: boolean; p: { x: number } } }).body, times: number[] = [];
    for (const called of [true, false]) {
      for (let i = 0; i < 30 * 30 && !(i > 30 && body.p.x > 1.999); i++) page.frame('asleep', 1 / 30); let n = 0;
      while (body.p.x > 0.02 && n < 30 * 20) { const before = (page.her.sleep.sleep as unknown as { body: { lastW: number } }).body; Object.defineProperty(before, 'lastW', { configurable: true, get: () => called ? 0.6 : 0, set() {} }); page.frame('awake', 1 / 30); n++; } times.push(n / 30);
      for (let i = 0; i < 60; i++) page.frame('awake', 1 / 30);
    }
    assert.ok(times[1] > times[0] * 1.2, `called ${times[0].toFixed(1)} s, by herself ${times[1].toFixed(1)} s`);
  } finally { page.close(); }
});

test('on her side: the lower hand by her face on the pillow, the upper on the floor before her, neither wrist folded, on any build', seconds, async () => {
  for (const model of MODELS) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try {
      page.frame('asleep'); page.frame('asleep'); const rig = rigOf(page);
      for (const [name, by] of Object.entries(OTHER_BODIES)) for (const side of [1, -1] as const) {
        const body = otherBody(rig, by), placed = placePose(body, { kind: 'lie', side, cameraYaw: 0, style: 'side' }), { pos, rot } = forward(body, placed.local, placed.centerOffset), s = body.slot, down = side < 0 ? 'Right' : 'Left', up = side < 0 ? 'Left' : 'Right', cm = CM / body.height, who = `${model} ${name} ${side}`;
        if (s.wristLeft < 0 || s.wristRight < 0) continue;
        const wrist = (n: string) => pos[s[`wrist${n}` as 'wristLeft']], elbow = (n: string) => pos[s[`elbow${n}` as 'elbowLeft']], high = (p: Vector3) => (p.y - body.floorY) * cm, face = placed.head.center, neck = pos[s.neck], hips = pos[s.lowerBody], toHead = neck.clone().sub(hips).setY(0).normalize(), along = (p: Vector3) => p.clone().sub(neck).dot(toHead) * cm;
        if (!name.startsWith('short')) assert.ok(wrist(down).clone().sub(face).setY(0).length() < placed.head.radius * 2.6 && wrist(down).z > face.z, `${who}: her lower hand is before her face, ${(wrist(down).clone().sub(face).setY(0).length() / placed.head.radius).toFixed(1)} head radii away`);
        assert.ok(high(wrist(up)) < (name.startsWith('short') || name.startsWith('big') ? 14 : 9) && along(wrist(up)) < 2 && wrist(up).z > neck.z + 0.04 * body.height, `${who}: her upper hand ${high(wrist(up)).toFixed(0)} cm up, ${along(wrist(up)).toFixed(0)} cm past her neck`);
        for (const n of [down, up]) { const w = s[`wrist${n}` as 'wristLeft'], e = s[`elbow${n}` as 'elbowLeft'], along = body.restDir[`elbow${n}` as 'elbowLeft']!, bend = along.clone().applyQuaternion(rot[w]).angleTo(along.clone().applyQuaternion(rot[e])) * 180 / Math.PI, palm = new Vector3(n === 'Left' ? -0.4 : 0.4, -1, 0).applyQuaternion(rot[w]).normalize(); assert.ok(bend < (name.startsWith('short') || name.startsWith('big') ? 80 : 62), `${who}: her ${n} wrist is bent ${bend.toFixed(0)} deg`); if (name === 'as she is') assert.ok(palm.y < -0.3, `${who}: her ${n} palm lies on what is under it (${palm.y.toFixed(2)}; -1: flat), her thumb not in the air`); assert.ok(high(elbow(n)) < 29, `${who}: her ${n} elbow ${high(elbow(n)).toFixed(0)} cm up`); }
      }
    } finally { page.close(); }
  }
});

test('you still touch her as she lies there: her hip, her legs and her chest are found, and the part beneath', seconds, async () => {
  for (const [model, pose] of [['Gene', 'side'], ['Mumi', 'side'], ['One', 'side'], ['VRM', 'side']] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      const hit = new BodyHit(), mesh = page.figure.mesh; hit.measure(mesh);
      for (let i = 0; i < 40; i++) page.frame('asleep'); page.scene.updateMatrixWorld(true); page.camera.updateMatrixWorld(true);
      const camera = page.camera, w = globalThis.innerWidth, h = globalThis.innerHeight, focal = h / 2 / Math.tan((camera as { fov?: number }).fov! * Math.PI / 360); hit.update(mesh, camera, w, h, ahead => focal / ahead);
      const screen = (v: Vector3) => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }; };
      for (const [name, spot, part] of [['hip', at(page, 'lowerBody'), /下半身|hips|腰|センター|足|leg|spine|上半身/i], ['thigh', at(page, 'legLeft').lerp(at(page, 'kneeLeft'), 0.5), /足|leg|ひざ|knee/i], ['chest', at(page, 'upperBody'), /上半身|spine|chest|腕|arm|下半身|hips|腰/i]] as const) {
        const p = screen(spot); assert.ok(hit.distance(p.x, p.y) <= 0, `${model} ${pose}: her ${name} is on her (${hit.distance(p.x, p.y).toFixed(0)} px)`);
        assert.ok(hit.names(hit.nearest(p.x, p.y)!.bone!).some(n => part.test(n)), `${model} ${pose}: ${name}: ${hit.names(hit.nearest(p.x, p.y)!.bone!).slice(0, 3)}`);
      }
    } finally { page.close(); }
  }
});

const things = (page: Page) => { const out: Mesh[] = []; page.scene.traverse(o => { if (o.name === 'sleep-pillow' || o.name === 'sleep-desk' || o.name === 'sleep-shadow') out.push(o as Mesh); }); return out; };
test('nothing is left behind: another character or the small window, and the switch off while she sleeps', seconds, async () => {
  for (const pose of BED_POSES) {
    const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      for (let i = 0; i < 60; i++) page.frame('asleep'); assert.ok(things(page).some(t => t.name === (pose === 'side' ? 'sleep-pillow' : 'sleep-desk')) && things(page).some(t => t.name === 'sleep-shadow'), `${pose}: there while she sleeps`);
      assert.ok(!things(page).some(t => /blanket/.test(t.name))); const freed = new Set<unknown>(), made: Mesh[] = []; for (const t of things(page)) t.traverse(o => { if ((o as Mesh).geometry) made.push(o as Mesh); }); for (const m of made) m.geometry.addEventListener('dispose', () => freed.add(m)); assert.ok(made.length >= 2);
      page.her.detach(); assert.equal(things(page).length, 0, `${pose}: another character, or none (her page of the full screen itself goes with its window)`); assert.equal(freed.size, made.length, 'and every one of them freed: her pillow or her desk, and what darkens the floor');
    } finally { page.close(); }
  }
  const options: { depthM: number; bed?: BedPose[] } = { depthM: 4.4, bed: first('side') }, page = await asleepPage('Mumi', 'laptop', options);
  try {
    for (let i = 0; i < 60; i++) page.frame('asleep'); options.bed = undefined; setGoingToBedOn('night', false); setGoingToBedOn('way', false);
    for (let i = 0; i < 30 * 3; i++) page.frame('asleep'); assert.ok(things(page).filter(t => t.name === 'sleep-pillow').length <= 1);
    for (let i = 0; i < 30 * 16; i++) page.frame('awake'); assert.equal(things(page).filter(t => t.name !== 'sleep-shadow' || t.visible).length, 0, 'up again, with the switch off');
  } finally { setGoingToBedOn('way', true); setGoingToBedOn('night', true); page.close(); }
});

test('her pillow is there as she begins to kneel, and she kneels without her foot kicking up', seconds, async () => {
  for (const model of MODELS) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, xM: 0.3, bed: first('side') });
    try {
      const FPS = 60, stood = { Left: 0, Right: 0 }, up = { Left: 0, Right: 0 }; let late = -1;
      for (let i = 0; i < 20; i++) page.frame('awake', 1 / FPS); page.scene.updateMatrixWorld(true);
      const rig = rigOf(page), size = page.figure.mesh.getWorldScale(new Vector3()).x * rig.height, ankle = (side: string) => at(page, `ankle${side}`).y / size * CM;
      for (const side of ['Left', 'Right'] as const) stood[side] = ankle(side);
      for (let i = 0; i < FPS * 16; i++) {
        const f = page.frame('falling-asleep', 1 / FPS), body = (page.her.sleep.sleep as unknown as { body: { getState(): { props: { pillow: number } | null } } }).body; page.scene.updateMatrixWorld(true);
        if (late < 0 && body.getState().props?.pillow! > 0.05) late = f.progress;
        // The foot she steps back with, until that knee is down: her heel comes up over her toes, her foot is not thrown up behind her.
        if (f.progress > 0.01 && f.progress < 0.45) for (const side of ['Left', 'Right'] as const) up[side] = Math.max(up[side], ankle(side) - stood[side]);
        if (f.progress > 0.9) break;
      }
      const kick = Math.max(up.Left, up.Right); assert.ok(late >= 0 && late < 0.08, `${model}: there as she begins to kneel (${late.toFixed(2)} of her way down)`); assert.ok(kick < 5.8, `${model}: her foot comes ${kick.toFixed(1)} cm up as she kneels`);
    } finally { page.close(); }
  }
});

test('woken half way down, and sleepy again half way up: she turns round where she is without a jump, and it ends as it should', seconds, async () => {
  const fps = 60;
  for (const [model, pose] of [['Gene', 'side'], ['One', 'desk']] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) }), trail: Vector3[][] = [], names = ['head', 'wristLeft', 'wristRight', 'elbowLeft', 'elbowRight']; let most = 0, where = '', p = 0, now = 0;
    const see = (phase: 'awake' | 'falling-asleep', s: number, until?: () => boolean) => { for (let i = 0; i < fps * s; i++) {
      p = page.frame(phase, 1 / fps).progress; page.scene.updateMatrixWorld(true); now += 1 / fps; trail.push(names.map(n => at(page, n))); if (trail.length > 3) trail.shift();
      if (trail.length === 3) names.forEach((n, k) => { const mm = trail[0][k].clone().add(trail[2][k]).addScaledVector(trail[1][k], -2).length() / rigOf(page).height * CM * 10; if (mm > most) { most = mm; where = `${n} ${phase} ${now.toFixed(2)} s p ${p.toFixed(2)}`; } });
      if (until?.()) return true;
    } return !until; };
    try {
      see('awake', 1); assert.ok(see('falling-asleep', 28, () => p > 1.55), `${model}: half way down`); assert.ok(see('awake', 9, () => p < 1.3), `${model}: up again`);
      assert.ok(see('falling-asleep', 28, () => p > 1.999), `${model}: asleep after all`); see('awake', 14); assert.ok(p < 0.01); assert.equal(things(page).filter(t => t.name !== 'sleep-shadow' || t.visible).length, 0);
      assert.ok(most < 6, `${model}: ${most.toFixed(1)} mm (${where})`);
    } finally { page.close(); }
  }
});
