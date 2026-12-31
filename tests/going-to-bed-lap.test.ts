/**
 * Her free hand while she lets herself down on the other one, and while she comes up on it again (docs/claude/2026-12-28-sleepy-way-round13.md): it lies
 * on her skirt, her coat, her trousers, not in them; it goes over her knee, not through it; and it never flicks. On the page's own frame loop,
 * measured on what is drawn.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Bone as BoneNode, Quaternion, Vector3, Vector4, type Bone } from 'three';
import { BED_POSES, setGoingToBedOn } from '../shared/mood';
import { clothTopOf, settle } from '../src/stage/sleep-cloth-top';
import { injectSettled, SettledCloth } from '../src/stage/sleep-ground';
import { Eased, HandsEase } from '../src/stage/sleep-hand-ease';
import type { SleepRig } from '../src/stage/sleep-postures';
import { handInCloth } from './helpers/hand-in-cloth';
import { asleepPage } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, side = ['side', ...BED_POSES.filter(p => p !== 'side')] as const;
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;
/** Awake, down on her side, asleep a moment, up again. */
const phase = (t: number) => t < 0.5 ? 'awake' as const : t < 17 ? 'falling-asleep' as const : t < 17.5 ? 'asleep' as const : 'awake' as const;

test('the hand she does not lean on lies on what she wears, going down and getting up: not in it, not over it', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4, bed: side }), seen = { down: [] as number[], up: [] as number[] }, gaps: number[] = [];
    try {
      for (let i = 0; i < 27 * 30; i++) {
        const t = i / 30, p = page.frame(phase(t), 1 / 30).progress; if (i % 4 || p < 1.03 || p > 1.4) continue;
        const h = handInCloth(page, 'Left')!, way = t < 17 ? 'down' : 'up'; assert.ok(h, 'her cloth is laid'); seen[way].push(h.deep);
        assert.ok(h.deep < 14, `${model} ${way} p ${p.toFixed(2)}: ${h.deep.toFixed(0)} mm in it (${JSON.stringify(h.of)})`); if (p < 1.3 && h.over < Infinity) gaps.push(h.over);
      }
      assert.ok(seen.down.length > 8 && seen.up.length > 5, JSON.stringify(seen)); const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      assert.ok(mean < 14 && Math.max(...gaps) < 32, `${model}: ${mean.toFixed(0)} mm over it, ${Math.max(...gaps).toFixed(0)} at most`);
    } finally { page.close(); }
  }
});

test('that hand, its fingers too, goes from her lap to the floor and back without a jump', seconds, async () => {
  for (const [model, fps, most] of [['Gene', 60, 8], ['Mumi', 60, 8], ['One', 30, 24]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4, bed: side });
    try {
      const watched = [page.drawn('elbowLeft')!, page.drawn('wristLeft')!]; page.drawn('wristLeft')!.traverse(b => { if ((b as Bone).isBone && !b.children.some(c => (c as Bone).isBone)) watched.push(b as Bone); });
      let was: Vector3[][] = [], worst = 0, at = '';
      for (let i = 0; i < 27 * fps; i++) {
        const p = page.frame(phase(i / fps), 1 / fps).progress; page.scene.updateMatrixWorld(true); was = [...was, watched.map(b => b.getWorldPosition(new Vector3()))].slice(-3); if (was.length < 3 || p < 1 || p > 1.6) continue;
        const mm = 1600 / (rigOf(page).mesh.getWorldScale(new Vector3()).x * rigOf(page).height); watched.forEach((b, k) => { const d = was[2][k].clone().add(was[0][k]).addScaledVector(was[1][k], -2).length() * mm; if (d > worst) { worst = d; at = `${b.name} p ${p.toFixed(2)} ${i / fps < 17 ? 'down' : 'up'}`; } });
      }
      assert.ok(worst < most, `${model} ${fps} fps: ${worst.toFixed(1)} mm at ${at}`);
    } finally { page.close(); }
  }
});

test('what her hand is laid on is the shader\'s own sum: change one, change both (scripts/dev/i308-bed/settle-check.ts runs them side by side)', () => {
  const all = injectSettled('#include <common>\nvoid main() {\n#include <project_vertex>\n}')!, sum = all.slice(all.indexOf('float shLow'), all.indexOf('transformed +='));
  assert.equal(createHash('sha256').update(sum).digest('hex').slice(0, 16), '5eb3f5e27f4707ac');
  // And what it does to a point: off, nothing; on, cloth that stood out comes down to her leg but not into it, and nothing goes under the floor.
  const v = (x: number, y: number, z: number, w: number) => new Vector4(x, y, z, w), a = [v(0, 1, 0, 0.1), v(0, 1, 0, 0.1), v(0, 1, 1, 0.1), v(9, 1, 0, 0.1), v(9, 1, 1, 0.1)], b = [v(0, 1, 0, 1.2), v(0, 1, 1, 1.2), v(0, 0.1, 0.4, 1.2), v(9, 1, 1, 1.2), v(9, 0.1, 0.4, 1.2)];
  const laid = (share: number, y = 1.5) => { const p = new Vector3(0, y, 0.7); settle(p, 1, -1, 0, { lie: v(0, share, 0.004, share), a, b }); return p; };
  assert.deepEqual(laid(0).toArray(), [0, 1.5, 0.7]); assert.ok(laid(1).y < laid(0.5).y && laid(0.5).y < 1.5 && laid(1).y > 1.1, `${laid(1).y}`); assert.ok(laid(1, -0.3).y > -0.01);
  // Every part of the sum, on this side: the numbers it gave when the two were run side by side.
  let seed = 5; const r = (from: number, to: number) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * seed / 2147483647; }, moved = [[1, -1, 0], [1, -1, -1], [1, 0, 0], [0.2, 0.3, 0.8], [0, -1, 0]].map(([x, y, w]) => { let n = 0; for (let i = 0; i < 60; i++) { const p = new Vector3(r(-0.3, 0.3), r(-0.1, 1.5), r(-0.3, 1.3)), was = p.clone(); settle(p, x, y, w, { lie: v(0, 0.9, 0.004, 0.8), a, b }); n += p.distanceTo(was); } return +(n / 60).toFixed(5); });
  assert.deepEqual(moved, [0.15764, 0.39807, 0.15536, 0.06866, 0.00186]);
});

test('her cloth can be asked for where it is only while it is laid', seconds, async () => {
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4 });
  try {
    page.frame('awake'); page.frame('awake'); const rig = rigOf(page); assert.ok(clothTopOf(rig) === null, 'no night of its own: nothing is read');
    const cloth = new SettledCloth(rig), top = clothTopOf(rig)!, knee = rig.mesh.worldToLocal(rig.bones[rig.slot.kneeLeft].bone.getWorldPosition(new Vector3())); assert.ok(top); top.frame(knee);
    assert.ok(top.top(knee.x, knee.z) > knee.y - rig.height * 0.02, 'as high as her skirt where her knee is'); assert.equal(top.top(knee.x + rig.height * 9, knee.z) < 0, true);
    cloth.dispose(); assert.ok(clothTopOf(rig) === null, 'let go with it'); // not assert.equal: printing a whole model ends the process
  } finally { page.close(); }
});

test('a hand takes hold and lets go as fast at any frame rate, and lying still it is where it was put', () => {
  const run = (fps: number) => { const bone = new BoneNode(), ease = new HandsEase([bone]), one = new Eased(0.05), to = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1), touched = new Set<Bone>(), out: number[] = []; let n = 0;
    for (let i = 0; i <= fps * 2; i++) { bone.quaternion.identity(); ease.begin(); if (i) bone.quaternion.copy(to); ease.end(1 / fps, b => touched.add(b)); n = one.to(i ? 1 : 0, 1 / fps); if (i % (fps / 10) === 0) out.push(2 * Math.acos(Math.min(1, bone.quaternion.w))); }
    assert.ok(touched.has(bone) && Math.abs(n - 1) < 1e-6); return out; };
  const [slow, fast] = [run(30), run(120)]; assert.equal(slow[0], 0); assert.ok(Math.abs(slow.at(-1)! - 1) < 1e-6); assert.ok(slow[1] > 0.1 && slow[1] < 0.9, `${slow[1]}`);
  slow.forEach((v, i) => assert.ok(Math.abs(v - fast[i]) < 0.13, `${i}: ${v} ${fast[i]}`));
});
