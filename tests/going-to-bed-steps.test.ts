/**
 * I-308 sample 「她在全屏里怎么去睡」, round 7 (docs/claude/2026-12-24-sleepy-way.md): seen from in front she steps instead of shrinking, goes down one
 * knee at a time beside you, a hand over a yawn has its forearm upright before her, her eyes are shut once she lies, her hair falls from a bowed head.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { BED_POSES, setGoingToBedOn, type BedPose } from '../shared/mood';
import { hairBows, restHairOn, tipShare, type HairSurface } from '../src/stage/vrm-spring/hair-rest';
import { UNITS_PER_M } from '../src/unbound/figure';
import type { Gait } from '../src/unbound/gait';
import type { SleepyBody } from '../src/stage/sleepy-body';
import { asleepPage } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, first = (pose: BedPose) => [pose, ...BED_POSES.filter(p => p !== pose)];
type Page = Awaited<ReturnType<typeof asleepPage>>;
const place = (page: Page, name: string) => page.drawn(name)!.getWorldPosition(new Vector3()).divideScalar(UNITS_PER_M);
const layerOf = (page: Page) => (page.her.sleep.sleep as unknown as { sleepy: SleepyBody | null }).sleepy;

test('backing off she steps: her feet leave the floor, each lands its own way out, her knees bend; and nothing of it is left as she stops', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['One', 60]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, bed: first('side') }), name = `${model} ${fps} fps`;
    try {
      for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
      page.scene.updateMatrixWorld(true); const rest = [place(page, 'ankleLeft').y, place(page, 'ankleRight').y], stance = Math.abs(place(page, 'ankleLeft').x - place(page, 'ankleRight').x);
      const lifts = [0, 0], wides: number[] = []; let aside = 0, walked = false, last = 0;
      for (let i = 0; i < fps * 12; i++) {
        const f = page.frame('falling-asleep', 1 / fps); page.scene.updateMatrixWorld(true); if (f.progress > 0.001) break; if (!f.walking) { if (walked) last = Math.abs(page.figure.heading); continue; }
        walked = true; aside = Math.max(aside, Math.abs(page.figure.heading));
        const feet = [place(page, 'ankleLeft'), place(page, 'ankleRight')]; feet.forEach((p, k) => { lifts[k] = Math.max(lifts[k], p.y - rest[k]); });
        const [l, r] = (page.figure as unknown as { gait: Gait }).gait.footStates, h = page.figure.heading;
        if (l.phase === 'planted' && r.phase === 'planted') wides.push((l.x - r.x) * Math.cos(h) - (l.z - r.z) * Math.sin(h)); // both down, across her own body: the step itself does not count
      }
      assert.ok(Math.min(...lifts) > 0.05, `${name}: both feet come well off the floor (${lifts.map(v => (v * 1000).toFixed(0)).join(', ')} mm)`);
      const wide = wides.reduce((a, b) => a + b, 0) / wides.length;
      assert.ok(wide > stance + 0.03, `${name}: her feet land apart (${(wide * 100).toFixed(1)} cm, standing ${(stance * 100).toFixed(1)})`);
      assert.ok(aside > 0.25 && last < 0.09, `${name}: a little aside on her way, square to you at its end (${(aside * 57.3).toFixed(0)}, ${(last * 57.3).toFixed(0)} deg)`);
    } finally { page.close(); }
  }
});

test('going to her knees: one knee is down while the other is still up, and she is turned so that you see it', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first('side') });
    try {
      for (let i = 0; i < 30; i++) page.frame('awake', 1 / 30);
      let apart = 0, turned = 0;
      for (let i = 0; i < 30 * 20; i++) {
        const f = page.frame('falling-asleep', 1 / 30); page.scene.updateMatrixWorld(true);
        if (f.progress > 0.3 && f.progress < 0.8) apart = Math.max(apart, Math.abs(place(page, 'kneeLeft').y - place(page, 'kneeRight').y));
        if (f.progress > 0.99) { const across = place(page, 'legLeft').sub(place(page, 'legRight')); turned = Math.abs(Math.atan2(across.z, across.x)) * 180 / Math.PI; break; }
      }
      assert.ok(apart > 0.12, `${model}: one knee ${(apart * 100).toFixed(0)} cm above the other`);
      assert.ok(turned > 18 && turned < 70 /* she faces you more since round 13: then her way to the pillow is not past you */, `${model}: kneeling ${turned.toFixed(0)} deg aside`);
    } finally { page.close(); }
  }
});

test('lying down her eyes are shut', seconds, async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, bed: first('side') });
    try {
      for (let i = 0; i < 30; i++) page.frame('awake', 1 / 30); let down = false;
      for (let i = 0; i < 30 * 24 && !down; i++) { const f = page.frame('falling-asleep', 1 / 30), s = layerOf(page)?.state; if (f.progress > 1.9) { down = true; assert.ok(s && s.lids > 0.93, `${model}: lying, her lids are at ${s?.lids.toFixed(2)}`); } }
      assert.ok(down, `${model}: she lies`); let open = 1; // and they stay so while her head would come up between two nods
      for (let i = 0; i < 30 * 3; i++) { page.frame('falling-asleep', 1 / 30); if (i > 10) open = Math.min(open, layerOf(page)?.state.lids ?? 0); } assert.ok(open > 0.96, `${model}: lying there her lids come up to ${open.toFixed(2)}`);
    } finally { page.close(); }
  }
});

test('hair falls from a head that is only bowed while she goes to bed, and nowhere else', () => {
  const bow = (deg: number) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), deg * Math.PI / 180), mesh = {}, floor = [{} as HairSurface];
  assert.ok(tipShare(bow(28)) === 0 && tipShare(bow(28), true) > 0.8 && tipShare(bow(5), true) === 0);
  let was = 0; for (let d = 0; d <= 90; d++) { const s = tipShare(bow(d), true); assert.ok(s >= was - 1e-9 && s - was < 0.08); was = s; }
  restHairOn(mesh, floor); assert.equal(hairBows(mesh), false); restHairOn(mesh, floor, true); assert.equal(hairBows(mesh), true); restHairOn(mesh, []); assert.equal(hairBows(mesh), false);
});
