/**
 * I-308 sample 「她在全屏里怎么去睡」, round 6 (docs/claude/2026-12-24-sleepy-way.md): she lets herself down in stages instead of falling over like a
 * plank, never sits frozen, walks with her weight, and lies on a floor (its shadow, her cloth, her hair). On the page's own frame loop.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, ShaderChunk, Vector3, type BufferAttribute, type Material, type SkinnedMesh } from 'three';
import { BED_POSES, bedTimes, GOING_TO_BED_KNOBS, setGoingToBedOn, sleepyWay, type BedPose } from '../shared/mood';
import { BackWay } from '../src/unbound/gait-back';
import { SLEEP_ARRIVAL } from '../src/unbound/her/out-sleep';
import { UNITS_PER_M } from '../src/unbound/figure';
import { blockLimbs, darkAt, GROUND, injectSettled, posedLimbs, SettledCloth } from '../src/stage/sleep-ground';
import { DOWN, glide, leansOn, sameSide, shares } from '../src/stage/sleep-way-down';
import type { SleepRig } from '../src/stage/sleep-postures';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, first = (pose: BedPose) => [pose, ...BED_POSES.filter(p => p !== pose)], FPS = 30;
type Page = Awaited<ReturnType<typeof asleepPage>>;
const settledOn = (material: Material) => material.customProgramCacheKey().includes('soft-hearts-settled');
const sleepOf = (page: Page) => page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig }; getState(): { progress: number; back?: number; choice: string } };
const place = (page: Page, name: string) => page.drawn(name)!.getWorldPosition(new Vector3()).divideScalar(UNITS_PER_M);

test('down in stages: her hips first, a hand that stays where it was put, then her head; not all at once', seconds, async () => {
  for (const [model, pose] of [['Gene', 'side'], ['Mumi', 'side'], ['One', 'side'], ['VRM', 'side']] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) }), name = `${model} ${pose}`;
    try {
      const head: number[] = [], hips: number[] = [], hand: { left: Vector3; right: Vector3 }[] = [];
      for (let i = 0; i < FPS; i++) page.frame('awake', 1 / FPS);
      for (let i = 0; i < FPS * 24; i++) {
        const f = page.frame('falling-asleep', 1 / FPS); if (f.progress < 1) continue;
        page.scene.updateMatrixWorld(true); head.push(place(page, 'head').y); hips.push(place(page, 'lowerBody').y);
        if (leansOn(f.progress) > 0.999 && f.progress > 1.47) hand.push({ left: place(page, 'wristLeft'), right: place(page, 'wristRight') });
        if (f.progress > 1.9995) break;
      }
      const when = (v: number[], share: number) => v.findIndex(y => (v[0] - y) / (v[0] - v.at(-1)!) >= share) / FPS;
      // Off her heels her hips have only a hand's breadth to go: they are down once they are within 4 cm of where they stay, her head once it is.
      const down = (v: number[], by = 0.04) => v.findIndex(y => y - v.at(-1)! < by) / FPS, sat = down(hips);
      assert.ok(down(head) - sat > 0.5, `${name}: her head comes down after her hips (${sat.toFixed(2)} s, ${down(head).toFixed(2)} s)`);
      assert.ok(when(head, 0.9) - when(head, 0.1) > 1.8, `${name}: she takes her time (${(when(head, 0.9) - when(head, 0.1)).toFixed(2)} s)`);
      const moved = (['left', 'right'] as const).map(side => Math.max(...hand.map(h => h[side].distanceTo(hand[0][side])))), stands = moved[0] < moved[1] ? 'left' : 'right';
      assert.ok(hand.length > FPS * 0.25 && Math.min(...moved) < 0.045, `${name}: one hand stays about where it was put while the rest of her goes on (${moved.map(v => (v * 1000).toFixed(0)).join(' / ')} mm over ${hand.length} frames)`);
      assert.ok(hand.every(h => h[stands].y < 0.1), `${name}: and it is on the floor`);
    } finally { page.close(); }
  }
});

test('the way down is round everywhere: no corner in any stage, each stage done before the last one ends', () => {
  for (const keys of [6, 7]) {
  const h = 1 / 800, all = (p: number) => [...shares(p, keys), leansOn(p)], on = (n: number) => Array.from({ length: keys }, (_, k) => k < n ? 1 : 0);
  for (let p = h; p < 2 - h; p += h) all(p).forEach((v, k) => assert.ok(Math.abs(all(p + h)[k] - 2 * v + all(p - h)[k]) / h / h < 90, `share ${k} of ${keys} at ${p.toFixed(2)}`));
  assert.deepEqual(shares(0, keys), on(0)); assert.deepEqual(shares(2, keys), on(keys)); assert.deepEqual(shares(1, keys), on(2), 'sitting she is wholly on her knees');
  }
  assert.ok(leansOn(1) === 0 && leansOn(2) === 0 && leansOn(DOWN.hand) === 1);
});

test('a joint about half a turn from the next pose goes on the same way round, whatever sign its turns were written with', () => {
  const about = (deg: number, sign: number) => { const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), deg * Math.PI / 180); return new Map([[0, new Quaternion(q.x * sign, q.y * sign, q.z * sign, q.w * sign)]]); };
  const keys = sameSide([about(20, 1), about(95, -1), about(200, 1)]).map(m => m.get(0)!); let was = 0;
  for (let i = 0; i <= 60; i++) { const s = i / 60, q = glide(glide(glide(new Quaternion(), keys[0], 1), keys[1], Math.min(1, s * 2)), keys[2], Math.max(0, s * 2 - 1)), deg = 2 * Math.atan2(q.x, q.w) * 180 / Math.PI, now = (deg + 720) % 360; assert.ok(now >= was - 1e-6 && now - was < 25, `${was.toFixed(0)} -> ${now.toFixed(0)}`); was = now; }
  assert.ok(Math.abs(was - 200) < 1e-6);
});

test('sitting there about two seconds, never frozen: her head drops by steps, she comes up with a start, and lies down as it sinks again', seconds, async () => {
  for (const [model, pose] of [['Gene', 'side'], ['Mumi', 'desk'], ['One', 'side'], ['Mumi', 'side']] as const) for (const fps of [30, 60]) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, bed: first(pose) }), name = `${model} ${pose} ${fps} fps`;
    try {
      const all: { p: number; hips: number; head: Vector3; lean: number }[] = []; let stood = 0;
      for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
      const head = page.drawn('head')!, up = new Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new Quaternion()).invert());
      for (let i = 0; i < fps * 26; i++) {
        const f = page.frame('falling-asleep', 1 / fps), arrived = !f.walking && i > fps * 2; page.scene.updateMatrixWorld(true);
        if (arrived && f.progress < 0.02) stood++; if (f.progress > 1.3) break;
        all.push({ p: f.progress, hips: place(page, 'lowerBody').y, head: place(page, 'head'), lean: Math.acos(Math.min(1, up.clone().applyQuaternion(head.getWorldQuaternion(new Quaternion())).y)) * 180 / Math.PI });
      }
      // On her heels: her hips within 5 cm of as low as they come there (what you see as kneeling, its slow first and last moments too).
      const low5 = Math.min(...all.filter(v => v.p > 0.7 && v.p < 1.02).map(v => v.hips)) + 0.05, kneels = all.filter(v => v.p > 0.5 && v.p < 1.2 && v.hips < low5), sat = kneels.length, lean = kneels.map(v => v.lean), at = kneels.map(v => v.head);
      assert.ok(stood / fps < 4, `${name}: she does not stand on there (${(stood / fps).toFixed(1)} s)`);
      assert.ok(sat / fps > (pose === 'desk' ? 1 : 1.7) /* at the desk she leans over it at once */ && sat / fps < 2.5 /* 3.2 to 3.4 before round 11 */, `${name}: she sits ${(sat / fps).toFixed(1)} s`);
      const window = Math.round(fps * 0.5); let least = Infinity; for (let i = 0; i + window < at.length; i += 3) { const part = at.slice(i, i + window); least = Math.min(least, Math.max(...part.map(v => v.distanceTo(part[0])))); }
      assert.ok(least < Infinity && least > 0.006, `${name}: in any half second her head moves (${(least * 1000).toFixed(0)} mm at least)`);
      const low = Math.max(...lean), when = lean.indexOf(low), rest = lean.slice(when, when + Math.ceil(fps * 0.7)), start = low - Math.min(...rest);
      assert.ok(low - lean[0] > 12 && start > 20, `${name}: down by ${(low - lean[0]).toFixed(0)} deg, up again by ${start.toFixed(0)} within 0.7 s`);
      let halts = 0, held = false; for (let i = 2; i < when; i++) { const slow = (lean[i] - lean[i - 1]) * fps < 12; if (slow && !held && lean[i] < low - 5) halts++; held = slow; } assert.ok(halts >= 1, `${name}: by steps, not in one go (${halts})`);
    } finally { page.close(); }
  }
});

test('how long she stands and sits follows the times her mood gave, only shorter', () => {
  const k = GOING_TO_BED_KNOBS.down, slow = bedTimes({ sitDelay: 6, sitDwell: 30 }), quick = bedTimes({ sitDelay: 1.5, sitDwell: 9 }), short = bedTimes({ sitDelay: 1, sitDwell: 1 });
  assert.ok(slow.sitDelay > quick.sitDelay && slow.sitDwell > quick.sitDwell, 'wound up she holds out longer');
  assert.ok(slow.sitDwell === k.satMaxS && short.sitDwell >= k.satMinS && short.sitDwell < quick.sitDwell && slow.sitDelay < 3);
});

test('she walks with her weight: over the foot she stands on, down onto it, more of it the sleepier she is, and never at once', () => {
  const mood = (m: object = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, A: 1, B: 0, M: 0, ...m }), way = (m: object = {}) => sleepyWay(mood(m), { size: 1, speed: 1 }, null, false, () => 0.5), K = GOING_TO_BED_KNOBS.sleepy;
  assert.ok(Math.abs(way().over - K.over) < 1e-9 && Math.abs(way().bobM - K.bobM) < 1e-9, 'very sleepy at her usual: the knobs');
  assert.ok(way({ A: 0.3 }).over < way().over && way({ A: 0.3 }).bobM < way().bobM, 'less sleepy, less of it');
  assert.ok(way({ N: 90 }).bobM < way().bobM && way({ E: 90 }).over > way().over, 'wound up she holds herself; settled she lets go');
  const plain = new BackWay(); plain.step(true, { yaw: Math.PI, distance: 2 }, 0, 0, 1 / 60); assert.equal(plain.over(0.45), 0.45); assert.equal(plain.bob(0.008), 0.008); assert.equal(plain.speed(1), 1, 'her plain walk is untouched');
  const back = new BackWay(), s = way(); back.set({ backM: 3, lastM: 1, speedMps: 0.38, stepM: 0.24, tired: { uneven: 0, lift: 1, kneesM: 0, over: s.over, bobM: s.bobM, random: () => 0.5 } });
  let was = back.over(0.45), least = 9, most = 0;
  for (let i = 0; i < 240; i++) { back.step(true, { yaw: Math.PI, distance: 2 }, 0, 0, 1 / 60, i % 60 < 30 ? (i % 60) / 30 : undefined); const now = back.over(0.45); assert.ok(now - was < 0.05, 'it comes in'); was = now; if (i > 120) { least = Math.min(least, back.speed(1)); most = Math.max(most, back.speed(1)); } }
  assert.ok(was > 0.9 && back.bob(0.008) > 0.02 && most > least * 1.25, `she goes in steps, not on wheels (${least.toFixed(2)}..${most.toFixed(2)})`);
});

test('she lies about where she stood, all of her on the screen and nothing slid back under her', seconds, async () => {
  for (const [model, pose] of [['Gene', 'side'], ['Mumi', 'side'], ['One', 'side']] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, bed: first(pose) });
    try {
      for (let i = 0; i < FPS * 24; i++) { const f = page.frame(i < FPS ? 'awake' : 'falling-asleep', 1 / FPS); if (f.progress > 1.9995) break; }
      const state = sleepOf(page).getState(); assert.ok((state.back ?? 1) <= SLEEP_ARRIVAL.lieBack + 0.2, `${model} ${state.choice}: ${(state.back ?? 1).toFixed(2)} of her height back`);
    } finally { page.close(); }
  }
});

test('the floor under her is dark where she touches it, darker the nearer, and no more than that far away', seconds, async () => {
  const ball = (y: number) => [{ a: new Vector3(-1, y, 0), b: new Vector3(1, y, 0), r: 0.5 }];
  assert.ok(darkAt(ball(0.5), 0, 0, 0) > darkAt(ball(1), 0, 0, 0) * 1.5 && darkAt(ball(1), 0, 0, 0) > darkAt(ball(3), 0, 0, 0) * 1.5, 'lower is darker');
  assert.ok(darkAt(ball(0.5), 0, 0, 0) <= GROUND.dark && darkAt(ball(0.5), 0, 0, 3) < 0.005 && darkAt([], 0, 0, 0) === 0);
  const desk = blockLimbs({ center: new Vector3(), width: 4, depth: 2, height: 1.5, yaw: 0.4 }, true); assert.ok(desk.filter(l => l.a.y - l.r < 0.01).length === 4, 'a desk stands on its feet');
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: first('side') });
  try {
    for (let i = 0; i < FPS; i++) page.frame('awake', 1 / FPS);
    const sheet = () => { let found = false; page.scene.traverse(o => { if (o.name === 'sleep-shadow' && o.visible) found = true; }); return found; };
    assert.equal(sheet(), false, 'awake there is none');
    for (let i = 0; i < FPS * 24; i++) page.frame('falling-asleep', 1 / FPS);
    assert.equal(sheet(), true); const rig = sleepOf(page).rigCache.rig, limbs = posedLimbs(rig, rig.mesh), chest = place(page, 'upperBody').multiplyScalar(UNITS_PER_M); rig.mesh.worldToLocal(chest);
    assert.ok(darkAt(limbs, rig.floorY, chest.x, chest.z) > 0.4, 'under her chest it is dark');
    for (let i = 0; i < FPS * 12; i++) page.frame('awake', 1 / FPS); assert.equal(sheet(), false, 'up again it is gone');
  } finally { page.close(); }
  // The host hands no order for the night while its switch is off; the page's own copy of that switch says nothing (it is on here).
  const off = await asleepPage('Mumi', 'laptop', { depthM: 4.4 });
  try {
    let sheets = 0; for (let i = 0; i < FPS * 20; i++) off.frame(i < FPS ? 'awake' : 'falling-asleep', 1 / FPS); off.scene.traverse(o => { if (o.name === 'sleep-shadow') sheets++; });
    assert.equal(sheets, 0, 'off: no floor of hers at all'); assert.ok(off.meshes.every(m => ([] as Material[]).concat(m.material).every(v => !settledOn(v))), 'and her cloth is not touched');
  } finally { off.close(); }
});
test('the floor is there by what the host hands her, whatever the page knows of the switch', seconds, async () => {
  setGoingToBedOn('night', false);
  const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: first('side') });
  try { let found = false; for (let i = 0; i < FPS * 20; i++) page.frame(i < FPS ? 'awake' : 'falling-asleep', 1 / FPS); page.scene.traverse(o => { found ||= o.name === 'sleep-shadow' && o.visible; }); assert.ok(found); }
  finally { setGoingToBedOn('night', true); page.close(); }
});

test('her cloth sinks onto her legs and nothing of her goes through the floor: only cloth is taken, and off, every material is as it was', seconds, async () => {
  const source = `#include <common>\nvoid main() {\n${ShaderChunk.begin_vertex}\n#include <project_vertex>\n}`, changed = injectSettled(source)!;
  assert.ok(changed.includes('shHemOff') && changed.indexOf('shLie.y > 0.0') > 0 && changed.indexOf('shLie.y > 0.0') < changed.indexOf('#include <project_vertex>') && injectSettled(changed) === changed && injectSettled('void main() {}') === null);
  assert.match(changed, /shOver \* max\(shLie\.y, shLie\.w\)/, 'a cape goes with her arm from the time she walks off, not only once she lies: her sleeve came through it'); assert.match(changed, /mix\(shStood, shAt\.y, shLie\.y\)/, 'and falls only as she lies');
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4 });
  try {
    page.frame('asleep'); page.frame('asleep');
    const rig = sleepOf(page).rigCache.rig, before = page.meshes.map(m => ([] as unknown[]).concat(m.material).map(v => (v as { onBeforeCompile: unknown }).onBeforeCompile));
    const cloth = new SettledCloth(rig), { meshes } = cloth as unknown as { meshes: { mesh: SkinnedMesh; hem: BufferAttribute }[] }, all = meshes.flatMap(({ hem }) => [...hem.array]);
    assert.ok(page.meshes.some(m => ([] as Material[]).concat(m.material).some(settledOn)));
    assert.ok(all.some(v => v > 0.9), 'her skirt stands off her legs');
    for (const { mesh: m, hem } of meshes) { const at = m.geometry.getAttribute('position'); const ys = [...Array(at.count).keys()].map(i => at.getY(i)), low = Math.min(...ys), high = Math.max(...ys); if (high - low < rig.height * 0.8) continue;
      ys.forEach((y, i) => { if (y > low + (high - low) * 0.72) assert.ok(hem.getX(i) === 0 && hem.getY(i) === 0, 'and nothing of her chest, her arms or her head goes with it'); }); }
    cloth.dispose(); assert.ok(page.meshes.every(m => ([] as Material[]).concat(m.material).every(v => !settledOn(v))));
    page.meshes.forEach((m, k) => ([] as unknown[]).concat(m.material).forEach((v, j) => assert.equal((v as { onBeforeCompile: unknown }).onBeforeCompile, before[k][j])));
  } finally { page.close(); }
});

test('her head on the desk: her hair hangs down round it, it does not stand out behind her as if in the wind', seconds, async () => {
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: first('desk') });
  try {
    for (let i = 0; i < FPS * 24; i++) page.frame(i < FPS ? 'awake' : 'falling-asleep', 1 / FPS);
    page.scene.updateMatrixWorld(true);
    const rig = sleepOf(page).rigCache.rig, head = rig.slot.head, ways: number[] = [];
    rig.bones.forEach((b, i) => { if (!/hair/i.test(b.bone.name)) return; const next = rig.bones.find(c => c.parent === i && c.rest.distanceTo(b.rest) > rig.height * 0.005); if (!next || next.rest.y - b.rest.y > -0.35 * next.rest.distanceTo(b.rest)) return;
      const way = next.bone.getWorldPosition(new Vector3()).sub(b.bone.getWorldPosition(new Vector3())).normalize(), stiff = next.rest.clone().sub(b.rest).normalize().transformDirection(rig.bones[head].bone.matrixWorld); ways.push(stiff.y - way.y); });
    assert.ok(ways.length > 6, `${ways.length} strands`); assert.ok(ways.reduce((a, b) => a + b, 0) / ways.length > 0.12, `lower than her head alone would hold them (${(ways.reduce((a, b) => a + b, 0) / ways.length).toFixed(2)})`);
  } finally { page.close(); }
});
