/**
 * Her hands on the way to bed in a wide skirt (I-308, docs/claude/2026-12-28-sleepy-way-round13.md): sleepy, her arms let go and hang, and that was
 * inside the skirt, from there until she sat; standing before it and coming back they were outside. A bundled model in a made-up skirt, on the page's
 * own loop; and on what she wears herself nothing of it is written.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type Bone, type BufferAttribute, type Vector4 } from 'three';
import { setGoingToBedOn } from '../shared/mood';
import { clothTopOf, settle } from '../src/stage/sleep-cloth-top';
import { GROUND, type SettledCloth } from '../src/stage/sleep-ground';
import type { SleepRig } from '../src/stage/sleep-postures';
import { hangingOf, skirtOf } from '../src/stage/sleepy-body';
import { UNITS_PER_M } from '../src/unbound/figure';
import { asleepPage } from './helpers/unbound-asleep-page';
import { dress, inSkirt, WIDE, type Skirt } from './helpers/wide-skirt';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page): SleepRig => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig, seconds = { timeout: 240_000 };
/** Hung on her legs as most skirts are, or stiff on her hips. */
const SKIRTS: Readonly<Record<string, Skirt>> = { 'a skirt that goes with her legs': { ...WIDE, legs: 0.7 }, 'a stiff one': WIDE };

interface Shader { meshes: { mesh: object; hem: BufferAttribute }[]; uniforms: { shLie: { value: Vector4 }; shLegA: { value: Vector4[] }; shLegB: { value: Vector4[] } } }
const shaderOf = (page: Page) => (page.her.sleep.sleep as unknown as { ground: { cloth: SettledCloth | null } | null }).ground?.cloth as unknown as Shader | null | undefined;
/** Where the shader lays a vertex of hers this frame. */
function laidIn(page: Page): (at: Vector3, vertex: number) => void {
  const cloth = shaderOf(page), hem = cloth?.meshes.find(m => m.mesh === page.meshes[0])?.hem; if (!cloth || !hem) return () => {};
  const { shLie, shLegA, shLegB } = cloth.uniforms; return (at, v) => settle(at, hem.getX(v), hem.getY(v), hem.getW(v), { lie: shLie.value, a: shLegA.value, b: shLegB.value });
}
/** From standing until she sits (or, `calledAt` this many seconds, is called back; `up`: from her knees until she stands again, after a night at her desk): how deep in the skirt the deepest joint of each hand is, how high her wrists are over it once she sits, how her wrists step (all mm). */
async function toHerKnees(model: 'Gene' | 'Mumi', skirt: Skirt, fps: number, calledAt = Infinity, up = false) {
  const page = await asleepPage(model, 'laptop', { xM: 0.5, depthM: 2.4, bed: up ? ['desk', 'side'] : ['side', 'desk'], dress: mesh => dress(mesh, skirt) }), mm = 1000 / UNITS_PER_M, out = { deep: 0, at: '', over: 0, step: 0, stepAt: '', walked: false, wide: 0, frames: 0 };
  try {
    const mesh = page.meshes[0], hands = (['Left', 'Right'] as const).map(side => { const all: Bone[] = []; page.drawn(`wrist${side}`)!.traverse(b => { if ((b as Bone).isBone) all.push(b as Bone); }); return all; }), trail: Vector3[][] = [[], []];
    if (up) { for (let i = 0; i < fps * 60 && !(page.frame(i < fps ? 'awake' : i < fps * 30 ? 'falling-asleep' : 'asleep', 1 / fps).progress > 1.9 && i > fps * 32); i++); }
    for (let i = 0; i < fps * 24; i++) {
      const f = page.frame(up || i < fps || i > fps * calledAt ? 'awake' : 'falling-asleep', 1 / fps); if (up ? f.progress < 0.02 : f.progress > 1.03 || i > fps * (calledAt + 3)) break; out.walked ||= f.walking; if (up ? f.progress > 1 : i < fps * 0.5) continue; page.scene.updateMatrixWorld(true); out.frames++;
      hands.forEach(([wrist], k) => { const t = trail[k]; t.push(wrist.getWorldPosition(new Vector3())); if (t.length > 3) t.shift(); if (t.length === 3) { const s = t[0].clone().add(t[2]).addScaledVector(t[1], -2).length() * mm; if (s > out.step) { out.step = s; out.stepAt = `${f.t.toFixed(2)} s, p ${f.progress.toFixed(2)}`; } } });
      if (i % Math.round(fps / 6)) continue;
      for (const [k, all] of hands.entries()) { const deep = Math.max(...inSkirt(mesh, all.map(b => b.getWorldPosition(new Vector3())), laidIn(page))) * mm; if (deep > out.deep) { out.deep = deep; out.at = `${f.t.toFixed(1)} s, p ${f.progress.toFixed(2)}, ${k ? 'right' : 'left'}`; } }
      const rig = rigOf(page), top = f.progress > 0.96 ? clothTopOf(rig) : null; if (top) for (const [wrist] of hands) { const at = rig.mesh.worldToLocal(wrist.getWorldPosition(new Vector3())); top.frame(at); out.over = Math.max(out.over, (at.y - top.top(at.x, at.z)) * rig.mesh.getWorldScale(new Vector3()).y * mm); }
    }
    out.wide = skirtOf(rigOf(page)); return out;
  } finally { page.close(); }
}

for (const [name, skirt] of Object.entries(SKIRTS)) for (const model of ['Mumi', 'Gene'] as const) test(`${model} in ${name}: walking back, and down until she sits, no hand is in it`, seconds, async () => {
  const r = await toHerKnees(model, skirt, 30); assert.ok(r.walked && r.frames > 60, 'she did not walk'); assert.ok(r.wide > 0.9);
  assert.ok(r.deep < 6, `${r.deep.toFixed(0)} mm in her skirt at ${r.at}`); assert.ok(r.over < 85, `her wrist ${r.over.toFixed(0)} mm over her lap as she sits: held in the air`); assert.ok(r.step < 9, `an uneven step of ${r.step.toFixed(1)} mm at ${r.stepAt}`);
});

test('called back a moment after she let her arms hang: out of it all the way back to where they were', seconds, async () => {
  const r = await toHerKnees('Gene', SKIRTS['a stiff one'], 60, 1.6); assert.ok(r.deep < 6, `${r.deep.toFixed(0)} mm in her skirt at ${r.at}`); assert.ok(r.step < 4.5, `an uneven step of ${r.step.toFixed(1)} mm at ${r.stepAt}`);
});

test('getting up again from her desk: her hands are over the skirt until she stands', seconds, async () => {
  for (const model of ['Mumi', 'Gene'] as const) { const r = await toHerKnees(model, SKIRTS['a skirt that goes with her legs'], 30, Infinity, true); assert.ok(r.frames > 60, 'she did not get up'); assert.ok(r.deep < 6, `${model}: ${r.deep.toFixed(0)} mm in her skirt at ${r.at}`); assert.ok(r.step < 9, `${model}: an uneven step of ${r.step.toFixed(1)} mm at ${r.stepAt}`); }
});

test('no jump of a hand on the way out of the skirt at 60 fps: a quarter of the step at 30', seconds, async () => {
  const r = await toHerKnees('Gene', SKIRTS['a skirt that goes with her legs'], 60); assert.ok(r.step < 2.4, `${r.step.toFixed(2)} mm at ${r.stepAt}`);
});

test('her legs in a wide skirt stay before the far side of it as she walks back: what is under cloth is not drawn as if it were behind the lining; in what the bundled models wear, as far as ever', seconds, async () => {
  for (const wide of [true, false]) {
    const page = await asleepPage('Mumi', 'laptop', { xM: 0.5, depthM: 2.4, bed: ['side'], ...(wide ? { dress: mesh => dress(mesh, SKIRTS['a stiff one']) } : {}) });
    try {
      for (let i = 0; i < 30 * 4; i++) page.frame(i < 30 ? 'awake' : 'falling-asleep', 1 / 30); const rig = rigOf(page), size = rig.height * rig.mesh.getWorldScale(new Vector3()).y, { y, w } = shaderOf(page)!.uniforms.shLie.value; assert.equal(y, 0, 'she stands');
      if (!wide) { assert.equal(w, 1); continue; }
      const push = GROUND.behind * w, at = rig.bones[rig.slot.legLeft].bone.getWorldPosition(new Vector3()).lerp(rig.bones[rig.slot.kneeLeft].bone.getWorldPosition(new Vector3()), 0.5), thick = rig.capsules.find(c => c.segment === 'thighLeft')!.radius / rig.height;
      const back = new Vector3(0, 0, -1).transformDirection(page.drawn('lowerBody')!.matrixWorld), room = inSkirt(page.meshes[0], [at], undefined, back)[0] / size - thick;
      assert.ok(room > 0.06 && push < room / 2, `pushed ${push.toFixed(3)} of her height, room ${room.toFixed(3)}`);
    } finally { page.close(); }
  }
});

test('what the bundled models wear is not in the way of a hanging arm: nothing is written for it', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One', 'VRM'] as const) { const page = await asleepPage(model, 'laptop', { bed: ['side'] }); try { for (let i = 0; i < 20; i++) page.frame('awake', 0.05); assert.ok(hangingOf(rigOf(page)).armLeft); assert.equal(skirtOf(rigOf(page)), 0, model); } finally { page.close(); } }
});
