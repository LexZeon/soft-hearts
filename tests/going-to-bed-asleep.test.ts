/**
 * I-308 sample 「她在全屏里怎么去睡」, round 11 (docs/claude/2026-12-25-sleepy-way-round11.md): asleep she breathes and stirs a little, and never turns
 * over. On the page's own frame loop, minutes of it; in a file of its own because it is the slow one.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BED_POSES, setGoingToBedOn, type BedPose } from '../shared/mood';
import type { SleepRig } from '../src/stage/sleep-postures';
import { asleepPage } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 900_000 }, CM = 160;
const first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;
const at = (page: Page, name: string) => page.drawn(name)!.getWorldPosition(new Vector3());

test('asleep for six minutes, restless or calm: she breathes, a hand or her head stirs now and then, and she never turns over', seconds, async () => {
  for (const [model, pose, habit] of [['Gene', 'side', 1], ['Mumi', 'side', 0], ['One', 'desk', 1]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) }), name = `${model} ${pose}`, FPS = 15;
    try {
      page.frame('asleep'); const body = (page.her.sleep.sleep as unknown as { body: { habit: number; lastAsleep: string | null; counts: { asleep: number } } }).body; Object.defineProperty(body, 'habit', { configurable: true, get: () => habit, set() {} });
      for (let i = 0; i < FPS * 40; i++) page.frame('asleep', 1 / FPS); page.scene.updateMatrixWorld(true);
      const across = () => at(page, 'armLeft').sub(at(page, 'armRight')).normalize(), was = across(), hand = [at(page, 'wristLeft'), at(page, 'wristRight')], chest = at(page, 'neck'), kinds = new Set<string>(), size = rigOf(page).height * rigOf(page).mesh.getWorldScale(new Vector3()).x / CM; let turned = 0, hands = 0, breath = 0, lifted = 0;
      for (let i = 0; i < FPS * 360; i++) {
        page.frame('asleep', 1 / FPS); if (body.lastAsleep) kinds.add(body.lastAsleep); if (i % 5) continue; page.scene.updateMatrixWorld(true);
        turned = Math.max(turned, across().angleTo(was) * 180 / Math.PI); breath = Math.max(breath, at(page, 'neck').distanceTo(chest) / size); [at(page, 'wristLeft'), at(page, 'wristRight')].forEach((p, k) => { hands = Math.max(hands, p.distanceTo(hand[k]) / size); lifted = Math.max(lifted, Math.abs(p.y - hand[k].y) / size); });
      }
      assert.ok(turned < 9, `${name}: her shoulders turn ${turned.toFixed(1)} deg`); assert.ok(kinds.size >= 2 && ![...kinds].some(k => /turn|curl|hug|arm-out/.test(k)), `${name}: ${[...kinds].join()}`);
      assert.ok(hands > 0.8 && hands < 7 && lifted < (pose === 'desk' ? 3.5 : 2), `${name}: a hand drawn in by ${hands.toFixed(1)} cm, off what it lies on by ${lifted.toFixed(1)}`); assert.ok(breath > 0.05 && breath < 4, `${name}: her breath ${breath.toFixed(2)} cm`);
    } finally { page.close(); }
  }
});
