/**
 * Onto the desk and up from it (I-308 sample, round 12, docs/claude/2026-12-26-sleepy-way-round12.md): what one saw before was two arms held out over
 * nothing while the desk slid in under them, and a spring from both knees to her feet. Drawn on the page's own loop.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type BufferAttribute, type SkinnedMesh } from 'three';
import { setGoingToBedOn } from '../shared/mood';
import { Layers, SettledCloth } from '../src/stage/sleep-ground';
import type { SleepRig } from '../src/stage/sleep-postures';
import { atTheDesk, unexpected, type DeskFrame } from './helpers/at-the-desk';
import { asleepPage } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
const rigOf = (page: Awaited<ReturnType<typeof asleepPage>>): SleepRig => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;
const seconds = { timeout: 240_000 };
/** How long she is between two places of the way (s). */
const spent = (frames: readonly DeskFrame[], from: number, to: number, fps: number) => frames.filter(f => f.p > from && f.p < to).length / fps;

for (const model of ['Gene', 'Mumi', 'One', 'VRM'] as const) test(`${model}: her hands are on the desk whenever she leans on it, down and up, and nothing of her goes through it`, seconds, async () => {
  const { down, up, choice } = await atTheDesk(model, 30, [15, 1, 13]);
  assert.equal(choice.split(':').at(-1), 'desk'); assert.ok(down.at(-1)!.p > 1.95 && up.at(-1)!.p < 0.02, `down ${down.at(-1)!.p}, up ${up.at(-1)!.p}`);
  for (const [name, frames] of [['down', down], ['up', up]] as const) {
    // From where the lean needs them until they are the pose's own: over its top, a hand's thickness from it.
    for (const f of frames) if (f.p > 1.38 && f.p < 1.62) for (const side of ['Left', 'Right'] as const) assert.ok(f.over[side] !== null && f.over[side]! < 12, `${model} ${name} p ${f.p.toFixed(2)}: her ${side} wrist is ${f.over[side] === null ? 'not over the desk' : `${f.over[side]!.toFixed(1)} cm over it`}`);
    // Before they are on it her hands stay by her: never out before her at the height of her shoulders.
    for (const f of frames) if (f.p > 1 && f.p < 1.38) for (const side of ['Left', 'Right'] as const) { const w = f.joints[`wrist${side}`], e = f.joints[`elbow${side}`]; assert.ok(w.y < f.joints.head.y - 20 && e.y < f.joints.head.y - 12, `${model} ${name} p ${f.p.toFixed(2)}: her ${side} hand is up in the air`); }
    const worst = frames.reduce((a, b) => b.through > a.through ? b : a); assert.ok(worst.through < 2.7 /* a puffy sleeve sinks in under her forearm (Gene 2.5); asleep it went 4.2 in with each breath */, `${model} ${name} p ${worst.p.toFixed(2)}: ${worst.through.toFixed(1)} cm of her ${worst.what}`);
    // One knee after the other, whichever way: at half of it one is on the floor, the other well over it.
    const half = frames.reduce((a, b) => Math.abs(b.p - 0.6) < Math.abs(a.p - 0.6) ? b : a), low = Math.min(half.knees.Left, half.knees.Right), high = Math.max(half.knees.Left, half.knees.Right); assert.ok(low < 16 && high - low > 10, `${model} ${name}: her knees at half of it, ${low.toFixed(0)} and ${high.toFixed(0)} cm`);
  }
  // Called: she sits a moment, then gets up; she does not spring.
  const sits = spent(up, 0.94, 1.06, 30), stands = spent(up, 0.06, 0.94, 30); assert.ok(sits > 0.9 && sits < 3 && stands > 3 && stands < 7 /* one foot out first, bent over it: round 13 (3.5 to 4 before, and she sprang up) */, `${model}: she sits ${sits.toFixed(1)} s and stands up in ${stands.toFixed(1)} s`);
});

test('no jump onto the desk or up from it, at 60 and at 30 fps', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['VRM', 60]] as const) {
    const { down, up } = await atTheDesk(model, fps, [15, 0.5, 13]), on = unexpected(down.filter(f => f.p > 0.05)), off = unexpected(up);
    // (Going down the largest is a nod of her head.) A step no jump makes is a quarter at twice the frames. Mumi's foot comes to the floor as she kneels: 4.9 to 7.3 mm at 30 fps by which frame it falls in, under 2.0 at 60.
    assert.ok(on.mm < (fps === 60 ? 2.6 : 8) && off.mm < (fps === 60 ? 1.3 : 5), `${model} ${fps} fps: down ${on.mm.toFixed(2)} mm (${on.at}), up ${off.mm.toFixed(2)} mm (${off.at})`);
  }
});

test('what is worn under something else is told from what goes over it', () => {
  const ring = (radius: number, low: number, high: number, layers: Layers, of: number) => { const out: { p: Vector3; of: number }[] = []; for (let y = low; y <= high; y += 0.02) for (let a = 0; a < 48; a++) { const p = new Vector3(Math.sin(a / 48 * 2 * Math.PI) * radius, y, Math.cos(a / 48 * 2 * Math.PI) * radius); layers.add(p, of); out.push({ p, of }); } return out; };
  const layers = new Layers(1.6), points = [...ring(0.12, -0.15, 0.1, layers, 1) /* a shirt's tail */, ...ring(0.14, -0.6, 0.06, layers, 2) /* a skirt */, ...ring(0.16, -0.08, 0.12, layers, 3) /* a jumper over both */];
  assert.deepEqual([...layers.inner(points)], [1]);
});

test('Mumi: nothing worn inside her skirt is pushed out of it as cloth', seconds, async () => {
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: ['desk', 'side'] });
  try {
    page.frame('asleep'); page.frame('asleep'); const cloth = new SettledCloth(rigOf(page)) as unknown as { meshes: { mesh: SkinnedMesh; hem: BufferAttribute }[]; dispose(): void }, layers = new Layers(rigOf(page).height), points: { p: Vector3; of: number }[] = [];
    for (const { mesh, hem } of cloth.meshes) {
      const { index, groups } = mesh.geometry, at = mesh.geometry.getAttribute('position'), hips = rigOf(page).bones[rigOf(page).slot.lowerBody].rest, seen = new Set<number>();
      for (const g of groups) for (let i = g.start; i < g.start + g.count; i++) { const v = index!.getX(i); if (hem.getY(v) !== -1 || seen.has(v)) continue; seen.add(v); const p = new Vector3().fromBufferAttribute(at, v).sub(hips); layers.add(p, g.materialIndex!); points.push({ p, of: g.materialIndex! }); }
    }
    cloth.dispose(); assert.ok(points.length > 200, `${points.length} points of cloth`); assert.deepEqual([...layers.inner(points)], []);
  } finally { page.close(); }
});
