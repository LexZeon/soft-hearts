/**
 * A wide skirt laid on her legs as she kneels and lies (I-308, docs/claude/2026-12-28-sleepy-way-round13.md): her legs were drawn so far back that the
 * far side of the skirt, right behind them, came out in front of them in patches; and what she wears under it was not laid with it and stood out
 * through it. A bundled model in a made-up skirt with another under it, on the page's own loop; what she wears herself is laid as it was.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type BufferAttribute, type Vector4 } from 'three';
import { setGoingToBedOn } from '../shared/mood';
import { settle } from '../src/stage/sleep-cloth-top';
import { GROUND, injectSettled, type SettledCloth } from '../src/stage/sleep-ground';
import type { SleepRig } from '../src/stage/sleep-postures';
import { asleepPage } from './helpers/unbound-asleep-page';
import { dress, WIDE } from './helpers/wide-skirt';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
type Page = Awaited<ReturnType<typeof asleepPage>>;
interface Shader { meshes: { mesh: object; hem: BufferAttribute }[]; uniforms: { shLie: { value: Vector4 }; shBehind: { value: number }; shLegA: { value: Vector4[] }; shLegB: { value: Vector4[] } } }
const seconds = { timeout: 240_000 }, sleepOf = (page: Page) => page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig }; ground: { cloth: SettledCloth | null } }, shaderOf = (page: Page) => sleepOf(page).ground.cloth as unknown as Shader;
/** How far back what is wholly under cloth is drawn (share of her height). */
const back = (page: Page) => shaderOf(page).uniforms.shBehind.value * 0.0025 * shaderOf(page).uniforms.shLie.value.w;
const COUNT = 33 * 13, SKIRT = { ...WIDE, legs: 0.7 }, UNDER = { ...SKIRT, waist: 0.24, flare: 0.68 };

for (const model of ['Mumi', 'Gene'] as const) test(`${model} in a wide skirt with another under it, on her knees and lying: her legs are before the far side of it, and the under one is inside it`, seconds, async () => {
  const page = await asleepPage(model, 'laptop', { xM: 0.5, depthM: 2.4, bed: ['side', 'desk'], dress: mesh => { dress(mesh, UNDER); dress(mesh, SKIRT); } });
  try {
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 26; i++) {
      const f = page.frame(i < 30 ? 'awake' : 'falling-asleep', 1 / 30), when = f.progress > 0.9 && f.progress < 1.1 ? 'kneeling' : f.progress > 1.98 ? 'lying' : ''; if (!when || i % 10) continue; seen.add(when);
      const { rig } = sleepOf(page).rigCache, mesh = page.meshes[0], cloth = shaderOf(page), { hem } = cloth.meshes.find(m => m.mesh === mesh)!, { shLie, shLegA, shLegB } = cloth.uniforms, size = rig.height * mesh.getWorldScale(new Vector3()).y;
      const thin = Math.min(...rig.capsules.filter(c => /^(thigh|shin)/.test(c.segment)).map(c => c.radius)) / rig.height; assert.ok(back(page) > 0.01 && back(page) < 2 * thin, `${when}: drawn ${back(page).toFixed(3)} of her height back, her leg is ${(2 * thin).toFixed(3)} thick`);
      // Where each point of both is laid: its way to the nearer leg.
      mesh.skeleton.update(); page.scene.updateMatrixWorld(true); const total = mesh.geometry.getAttribute('position').count, away = (v: number) => {
        const p = mesh.localToWorld(mesh.getVertexPosition(v, new Vector3())); settle(p, hem.getX(v), hem.getY(v), hem.getW(v), { lie: shLie.value, a: shLegA.value, b: shLegB.value });
        return Math.min(...[1, 2, 3, 4].map(k => { const a = new Vector3().copy(shLegA.value[k] as never), d = new Vector3().copy(shLegB.value[k] as never).sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq())); return p.distanceTo(a.addScaledVector(d, t)); })) / size;
      };
      let out = 0, all = 0; for (let v = 0; v < COUNT; v++) { const inner = total - 2 * COUNT + v, outer = total - COUNT + v; if (hem.getX(outer) < 0.5) continue; all++; if (away(inner) > away(outer) + GROUND.near * GROUND.under) out++; }
      assert.ok(all > 200); assert.ok(out < all * 0.03, `${when}: ${out} of ${all} points of what she wears under it stand out through it`);
    }
    assert.deepEqual([...seen], ['kneeling', 'lying']);
  } finally { page.close(); }
});

test('what is worn under it is drawn a little behind it, and before her legs', () => {
  const shader = injectSettled('#include <common>\nvoid main() {\n#include <project_vertex>\n}')!, [, from, share] = /shDeep = shHemOff\.y < (-[\d.]+) \? ([\d.]+) :/.exec(shader)!; assert.ok(Number(from) > -1.5 && Number(from) < -1); assert.ok(Number(share) > 0 && Number(share) < 1);
});

test('what the bundled models wear: her legs as far back as ever, nothing laid another way', seconds, async () => {
  for (const model of ['Mumi', 'Gene', 'One'] as const) {
    const page = await asleepPage(model, 'laptop', { bed: ['side'] });
    try {
      for (let i = 0; i < 20; i++) page.frame('awake', 0.05); assert.equal(Math.fround(shaderOf(page).uniforms.shBehind.value), 120, model);
      for (const { hem } of shaderOf(page).meshes) for (let v = 0; v < hem.count; v++) assert.ok(hem.getY(v) >= -1, model);
    } finally { page.close(); }
  }
});
