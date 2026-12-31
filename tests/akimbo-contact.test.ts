// 叉腰 (docs/claude/2026-12-08-akimbo-plan.md): on the window engine's real frame loop, her hands rest on her own waist on every body
// (the public Gene with the clip as authored, the bundled Mumi through the MMD conversion, the bundled One through the VRM standard
// body), come and go without a jump at 60 and 30 fps, give way with the action, and a body the contact cannot fit keeps the clip as it was.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh } from 'three';
import { BodyContactLayer } from '../src/initiative';
import { BODY_CONTACTS, bodyContactFor, bodyContactWeight } from '../shared/actions';
import { armSteps, palmSteps, runAkimbo, type AkimboModel, type AkimboRun } from './helpers/akimbo-run';

const runs = new Map<string, Promise<AkimboRun>>();
const run = (model: AkimboModel, fps: number, contact: boolean, yieldAt?: number) => {
  const key = `${model}/${fps}/${contact}/${yieldAt ?? ''}`;
  let found = runs.get(key);
  if (!found) runs.set(key, found = runAkimbo(model, fps, { contact, yieldAt }));
  return found;
};
test.after(async () => { for (const r of runs.values()) (await r).close(); });

/** The frames where the hand rests (the contact's data, f60–f92; AKIMBO5 F29: this stopped at f88), each palm's height as a share of her hip → shoulder. */
const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];
const held = (r: AkimboRun) => r.frames.filter(f => f.source >= HOLD_FROM && f.source <= HOLD_TO);
const share = (r: AkimboRun, y: number) => (y - r.hipY) / (r.shoulderY - r.hipY);

for (const fps of [60, 30, 10]) for (const model of ['gene', 'mumi', 'one'] as const) {
  test(`叉腰 on ${model} at ${fps} fps: both palms rest on the side of her waist, fingers back along her side round her waist, not hanging by her hips`, async () => {
    const r = await run(model, fps, true);
    const frames = held(r);
    assert.ok(frames.length > 0.8 * fps, 'the hold is drawn');
    assert.ok(frames.some(f => f.source > HOLD_TO - 4), `the end of the hold is drawn (to f${HOLD_TO})`);
    for (const f of frames) for (const k of [0, 1]) {
      const at = share(r, f.palms[k].y);
      assert.ok(at > 0.22 && at < 0.42, `${model} f${f.source.toFixed(0)} palm ${k} at ${at.toFixed(3)} of hip → shoulder (her waist is ~0.25–0.4)`);
      assert.ok(f.hands[k].z < -0.6 && f.hands[k].y < -0.3 && f.hands[k].y > -0.85, `${model} hand ${k} lies back along her side, a little down (round 4: not hanging down by her hip): ${f.hands[k].toArray().map(v => v.toFixed(2))}`);
      assert.ok(f.contactWeight > 0.999, 'the contact is fully on while the hand rests');
    }
    const mid = frames[Math.floor(frames.length / 2)];
    for (const k of [0, 1]) {
      const outward = mid.palms[k].clone().sub(r.centre).setY(0);
      const gap = r.surfaceDistance(mid.palms[k], outward) / r.palm;
      // The palm's centre is about half a hand's thickness off her surface (her idle sways her hips under it a little): on it, not sunk
      // into her. Not hovering beside her is measured on the hand's own mesh, part by part (tests/akimbo-fingers.test.ts with
      // tests/helpers/hand-gap.ts): a glove or a cuff rests the palm's bones farther out (round 6; AKIMBO6 F34).
      assert.ok(gap > -0.1, `${model} palm ${k} is ${gap.toFixed(3)} palm lengths from her surface`);
    }
  });
}

test('叉腰 on Gene without the contact (the clip as authored) is what was wrong: palms at her hip joints, fingers hanging', async () => {
  const r = await run('gene', 60, false), f = held(r)[20];
  for (const k of [0, 1]) {
    assert.ok(share(r, f.palms[k].y) < 0.1, 'the clip alone leaves the palm at the hip joint');
    assert.ok(f.hands[k].y < -0.9, 'and the fingers hang down');
  }
});

for (const model of ['gene', 'one'] as const) for (const fps of [60, 30]) {
  test(`叉腰 on ${model} at ${fps} fps: the hands go on and come off her waist with no step larger than the clip's own`, async () => {
    const before = await run(model, fps, false), after = await run(model, fps, true);
    const a0 = armSteps(before.frames), a1 = armSteps(after.frames);
    const p0 = palmSteps(before.frames, before.palm), p1 = palmSteps(after.frames, after.palm);
    const max = (xs: number[]) => Math.max(...xs);
    // Measured (2026-12-09, arm and finger joints): Gene 60 fps step 1.61° → 2.48°, unexpected 0.061° → 0.105°; One 30 fps 8.27° → 8.46°, 1.13° → 1.58°.
    // The hand turns from the clip's hanging hand to lie back along her side while the clip brings it up (about 150°/s at the most): a
    // larger step, still smooth (the unexpected step is what a jump would show).
    // The contact now starts at f30, where the clip's hand is clear of her hip (see body-contact.ts): the same move over fewer frames, so
    // the palm's largest step grows (Gene 60 fps 0.040 → 0.095, 30 fps 0.080 → 0.189 palm lengths); a jump would be near a whole palm.
    assert.ok(max(a1.step) <= max(a0.step) * 1.7 + 0.3, `arm step ${max(a0.step).toFixed(2)}° → ${max(a1.step).toFixed(2)}°`);
    assert.ok(max(a1.surprise) <= max(a0.surprise) * 1.5 + 0.3 * 60 / fps, `unexpected arm step ${max(a0.surprise).toFixed(3)}° → ${max(a1.surprise).toFixed(3)}°`);
    assert.ok(max(p1.step) <= max(p0.step) * 2.2 + 0.02, `palm step ${max(p0.step).toFixed(3)} → ${max(p1.step).toFixed(3)} palm lengths`);
    assert.ok(max(p1.surprise) <= max(p0.surprise) * 1.8 + 0.01 * 60 / fps, `unexpected palm step ${max(p0.surprise).toFixed(4)} → ${max(p1.surprise).toFixed(4)}`);
    // The contact's weight never jumps: it rises and falls along the envelope × the action's own weight.
    for (let i = 1; i < after.frames.length; i++) assert.ok(Math.abs(after.frames[i].contactWeight - after.frames[i - 1].contactWeight) < 3 / fps, `weight step at frame ${i}`);
    const last = after.frames.at(-1)!;
    assert.equal(last.contactWeight, 0, 'off once the action is over');
  });
}

test('叉腰 that gives way mid-hold (a touch, typing): the contact lets go with the action, smoothly, and is gone when it is', async () => {
  for (const fps of [60, 30]) {
    const r = await run('gene', fps, true, 70), base = await run('gene', fps, false, 70);
    const a = armSteps(r.frames), a0 = armSteps(base.frames);
    assert.ok(Math.max(...a.surprise) <= Math.max(...a0.surprise) * 1.5 + 0.3 * 60 / fps, `${fps} fps unexpected step on yield ${Math.max(...a0.surprise).toFixed(3)}° → ${Math.max(...a.surprise).toFixed(3)}°`);
    const after = r.frames.filter(f => f.source < 0 && f.t > 1.5);
    assert.ok(after.length > 0 && after.every(f => f.contactWeight === 0), 'no contact once the action has given way');
    let falling = 0;
    for (let i = 1; i < r.frames.length; i++) if (r.frames[i].contactWeight < r.frames[i - 1].contactWeight - 1e-9) falling++;
    assert.ok(falling >= 0.15 * fps, `${fps} fps: the weight falls over ${falling} frames, not at once`);
  }
});

test('the contact data: only the akimbo has one, its envelope is smooth and inside the clip', () => {
  assert.equal(bodyContactFor('wave'), null);
  assert.equal(bodyContactFor(null), null);
  const c = bodyContactFor('hands-on-hips')!;
  assert.ok(c && BODY_CONTACTS.includes(c));
  assert.equal(bodyContactWeight(c, 0), 0);
  assert.equal(bodyContactWeight(c, 70), 1);
  assert.equal(bodyContactWeight(c, 140), 0);
  assert.equal(bodyContactWeight(c, Number.NaN), 0);
  let worst = 0;
  for (let f = 1; f < 141; f += 0.25) worst = Math.max(worst, Math.abs(bodyContactWeight(c, f) - bodyContactWeight(c, f - 0.25)));
  assert.ok(worst < 0.02, `no jump in the envelope (largest change per quarter frame ${worst.toFixed(4)})`);
});

test('a body the contact cannot fit (no skinned waist) keeps the clip as it was, and says why', () => {
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const names = ['センター', '上半身', '左足', '右足', '左肩', '左腕', '左ひじ', '左手首', '右肩', '右腕', '右ひじ', '右手首', '首'];
  const bones = names.map(name => Object.assign(new Bone(), { name }));
  const [center, upper, legL, legR, shL, armL, elL, wrL, shR, armR, elR, wrR, neck] = bones;
  center.add(upper, legL, legR); upper.add(shL, shR, neck); shL.add(armL); armL.add(elL); elL.add(wrL); shR.add(armR); armR.add(elR); elR.add(wrR);
  upper.position.set(0, 11, 0); legL.position.set(1, 10, 0); legR.position.set(-1, 10, 0); neck.position.set(0, 5, 0);
  shL.position.set(0.5, 4, 0); armL.position.set(1, 0, 0); elL.position.set(1.5, -2, 0); wrL.position.set(0.5, -2, 0);
  shR.position.set(-0.5, 4, 0); armR.position.set(-1, 0, 0); elR.position.set(-1.5, -2, 0); wrR.position.set(-0.5, -2, 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 0, 0], 3));
  geometry.setAttribute('skinIndex', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(center); mesh.bind(new Skeleton(bones)); mesh.updateMatrixWorld(true);
  const layer = new BodyContactLayer(mesh, { body: () => ({ meshes: [mesh], excluded: [armL, armR, neck] }) });
  const before = bones.map(b => b.quaternion.clone());
  layer.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
  const state = layer.getState();
  assert.equal(state.fitted, false);
  assert.ok(state.reason, 'it says why');
  assert.ok(bones.every((b, i) => b.quaternion.equals(before[i])), 'no bone was written');
  const none = new BodyContactLayer(mesh, { body: () => null });
  none.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
  assert.equal(none.getState().reason, 'no body mesh');
  assert.ok(bones.every((b, i) => b.quaternion.equals(before[i])));
});
