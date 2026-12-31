// The soft layer's part finders (src/stage/deform/parts/), on a synthetic body (nothing from a real model): each part selects only what
// it should, says "not found" with a reason when the model lacks what it needs, gives one weight to every point of one place, changes
// smoothly from point to point, and gives the same answer for an MMD mesh and a VRM-shaped model of the same body.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findParts, findSpot } from '../src/stage/deform/parts';
import type { ModelParts, PartSource, PartWeights } from '../src/stage/deform/parts';
import { ROLE_EYE, ROLE_HAIR, ROLE_HIGHLIGHT, roleOfName } from '../src/stage/deform/parts/roles';
import { asMmd, asVrmLike, synthBody, weightsByPlace, type BodyOptions, type Synth } from './helpers/synthetic-parts-body';

const parts = (options: BodyOptions = {}, edit?: (s: Synth) => void) => { const s = synthBody(options); edit?.(s); const { source } = asMmd(s); return { source, found: findParts(source), synth: s }; };

/** The weights of the points of `source` for which `pick(x, y, z, material)` holds. */
function pick(source: PartSource, weights: PartWeights, test: (x: number, y: number, z: number, material: string) => boolean): number[] {
  const out: number[] = [];
  source.meshes.forEach((mesh, m) => {
    const names = new Map<number, string>();
    for (const material of mesh.materials) for (const v of material.vertices) names.set(v, material.name);
    for (let v = 0; v < mesh.rest.length / 3; v++) if (test(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2], names.get(v) ?? '')) out.push(weights[m]?.[v] ?? 0);
  });
  return out;
}
/**
 * The steepest change of a weight per eye spacing over every edge of every mesh (a step or a crease shows as a large number): the weights
 * of neighbouring points may differ only as much as the distance between them allows. Points at one place (seams) must be equal.
 */
function steepest(source: PartSource, weights: PartWeights, unit: number): number {
  let worst = 0;
  source.meshes.forEach((mesh, m) => {
    const w = weights[m], index = mesh.mesh.geometry.index;
    if (!w || !index) return;
    for (let t = 0; t < index.count; t += 3) for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) {
      const i = index.getX(t + a), j = index.getX(t + b);
      const length = Math.hypot(mesh.rest[i * 3] - mesh.rest[j * 3], mesh.rest[i * 3 + 1] - mesh.rest[j * 3 + 1], mesh.rest[i * 3 + 2] - mesh.rest[j * 3 + 2]) / unit;
      const change = Math.abs(w[i] - w[j]);
      if (length < 1e-6) { assert.ok(change < 1e-6, 'the points of one place differ'); continue; }
      worst = Math.max(worst, change / length);
    }
  });
  return worst;
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const max = (a: number[]) => a.reduce((x, y) => Math.max(x, y), 0);
const min = (a: number[]) => a.reduce((x, y) => Math.min(x, y), 1);

test('the head: its frame, its pin, what it carries, how far hair hangs', () => {
  const { source, found } = parts();
  const head = found.head;
  assert.ok(head.part, head.why);
  assert.ok(head.sure >= 0.9, `sure ${head.sure}`);
  assert.equal(source.bones[head.part.frame.bone].name, '頭');
  assert.ok(Math.abs(head.part.frame.size - 2.2) < 0.3, `head width ${head.part.frame.size}`);
  assert.deepEqual(head.part.neck, [0, 15.8, 0]);
  const w = head.part.weights, hang = head.part.hang;
  assert.ok(mean(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && y > 17.3)) > 0.99, 'face skin is carried');
  assert.ok(mean(pick(source, w, (x, y, z, m) => m === 'Hair_HAIR')) > 0.9, 'hair is carried, physics hair too');
  assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y < 15.8)), 0, 'the torso is not');
  assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y > 15.8 && y < 16.1)), 0, 'the neck skin is 0 at the neck joint');
  assert.ok(max(pick(source, hang, (x, y, z, m) => m === 'Face_SKIN')) === 0, 'skin does not hang');
  const strand = pick(source, hang, (x, y, z, m) => m === 'Hair_HAIR' && x > 1.1 && z > -0.3 && y < 17.2); // the lock no physics bone moves
  assert.equal(max(pick(source, hang, (x, y, z, m) => m === 'Hair_HAIR' && z < -1.0 && Math.abs(x) < 0.3 && y < 17.0)), 0, 'what physics carries has no hang');
  const crown = pick(source, hang, (x, y, z, m) => m === 'Hair_HAIR' && y > 19.3);
  assert.ok(max(strand) > 0.9 && max(crown) < 0.05, `hang: tips ${max(strand)}, crown ${max(crown)}`);
});

test('cheeks: the soft front of the face on each side, and nothing else', () => {
  const { source, found } = parts();
  const cheeks = found.cheeks;
  assert.ok(cheeks.part, cheeks.why);
  assert.deepEqual(cheeks.part.map(c => c.side), [-1, 1]);
  assert.ok(cheeks.sure >= 0.9, `sure ${cheeks.sure}`);
  for (const cheek of cheeks.part) {
    assert.ok(cheek.center[0] * cheek.side > 0.3 && cheek.center[1] > 16.9 && cheek.center[1] < 17.6 && cheek.center[2] > 0.6, `centre ${cheek.center}`);
    assert.ok(cheek.radius > 0.2 && cheek.radius < 1.2, `radius ${cheek.radius}`);
    const w = cheek.weights, mine = (x: number) => x * cheek.side > 0;
    assert.ok(mean(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && mine(x) && Math.abs(x) > 0.5 && Math.abs(x) < 0.7 && y > 17.1 && y < 17.4 && z > 0.8)) > 0.5, 'the cheek is soft');
    assert.equal(max(pick(source, w, (x, y, z, m) => !mine(x) && m === 'Face_SKIN')), 0, 'only its own side');
    assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && mine(x) && Math.hypot(Math.abs(x) - 0.45, y - 17.95) < 0.25)), 0, 'not at the eye');
    assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && y > 18.2)), 0, 'not above the eye, nor at the brows');
    assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && Math.abs(x) < 0.12)), 0, 'not at the nose bridge and the mouth midline');
    assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && z < 0.1)), 0, 'not the back or the side of the head');
    assert.ok(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && y < 16.68)) < 0.005, 'the chin end is pinned');
    assert.ok(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' && y < 16.75)) < 0.05, 'and it comes in softly from there');
    for (const material of ['Hair_HAIR', 'Ear_SKIN', 'EyeIris_EYE', 'Body_SKIN']) assert.equal(max(pick(source, w, (x, y, z, m) => m === material)), 0, material);
  }
});

test('cheeks: a layer carried by other bones than the head (a lock on physics, a collar on the neck) gets nothing', () => {
  const { source, found } = parts({ locks: true });
  assert.ok(found.cheeks.part, found.cheeks.why);
  for (const cheek of found.cheeks.part) for (const lock of ['Lock_A', 'Lock_B']) assert.equal(max(pick(source, cheek.weights, (x, y, z, m) => m === lock)), 0, lock);
  assert.ok(max(pick(source, found.cheeks.part[1].weights, (x, y, z, m) => m === 'Face_SKIN' && x > 0.5 && x < 0.7 && y > 17.1 && y < 17.4)) > 0.5, 'the face under them is still soft');
});

test('cheeks: left and right agree, and they are smooth from point to point', () => {
  const { source, found } = parts();
  const [right, left] = found.cheeks.part!;
  const byPlace = (w: PartWeights) => weightsByPlace(source, w);
  const l = byPlace(left.weights), r = byPlace(right.weights);
  let worst = 0;
  for (const [key, value] of l) {
    const [material, at] = key.split('@'), [x, y, z] = at.split(',').map(Number);
    if (material !== 'Face_SKIN') continue;
    const mirror = r.get(`${material}@${-x === 0 ? 0 : -x},${y},${z}`);
    if (mirror !== undefined) worst = Math.max(worst, Math.abs(mirror - value));
  }
  assert.ok(worst < 0.03, `mirror difference ${worst}`);
  // Smooth: no step, no crease; the weight changes at most as fast as the model's own distances allow.
  const rate = Math.max(steepest(source, left.weights, 0.9), steepest(source, right.weights, 0.9));
  assert.ok(rate < 8, `steepest change ${rate} per eye spacing`);
});

test('one place, one weight: seams and a layer drawn over the face (blush) agree', () => {
  const { source, found } = parts({ blush: true });
  const sets = (w: PartWeights) => {
    const at = new Map<string, number[]>();
    source.meshes.forEach((mesh, m) => {
      for (let v = 0; v < mesh.rest.length / 3; v++) {
        const key = [0, 1, 2].map(k => Math.round(mesh.rest[v * 3 + k] * 1e4)).join(',');
        at.set(key, [...at.get(key) ?? [], w[m]?.[v] ?? 0]);
      }
    });
    return at;
  };
  const checks: PartWeights[] = [found.head.part!.weights, ...found.cheeks.part!.map(c => c.weights)];
  let layered = 0;
  for (const w of checks) for (const list of sets(w).values()) {
    if (list.length > 1) layered++;
    assert.ok(Math.max(...list) - Math.min(...list) < 1e-6, `weights at one place differ: ${list}`);
  }
  assert.ok(layered > 300, 'the test has seams and the blush layer to check');
  assert.ok(max(pick(source, found.cheeks.part![1].weights, (x, y, z, m) => m === 'Blush')) > 0.5, 'the blush layer moves with the cheek');
});

test('not found, with the reason: no head bone, no eyes, a face on a physics bone', () => {
  const noHead = parts({ noHeadBone: true }).found;
  assert.equal(noHead.head.part, null); assert.equal(noHead.head.sure, 0); assert.match(noHead.head.why, /头骨/);
  assert.equal(noHead.cheeks.part, null); assert.match(noHead.cheeks.why, /头骨/);
  const noEyes = parts({ noEyes: true, noBlink: true }).found;
  assert.equal(noEyes.cheeks.part, null); assert.match(noEyes.cheeks.why, /眼睛/);
  assert.equal(noEyes.eyes.part, null);
  const noFace = parts({ faceOnPhysics: true }).found;
  assert.equal(noFace.cheeks.part, null); assert.match(noFace.cheeks.why, /皮肤|下巴|头宽|脸/);
  assert.equal(noFace.head.part, null);
  for (const missing of [noHead, noEyes, noFace]) for (const key of ['head', 'cheeks'] as const) assert.equal(missing[key].sure, 0);
});

test('torso: the rib cage and the shoulders, fading to the belly, the neck and the arms', () => {
  const { source, found } = parts();
  assert.ok(found.torso.part, found.torso.why);
  const w = found.torso.part.weights;
  assert.equal(source.bones[found.torso.part.frame.bone].name, '上半身2');
  assert.ok(mean(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y > 13 && y < 14.8 && Math.abs(x) < 0.5 && Math.abs(z) > 0.3)) > 0.8, 'ribs');
  assert.ok(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y < 12.0 && Math.abs(x) < 1)) < 0.05, 'the belly is not');
  assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y > 16.1 && Math.abs(x) < 0.6)), 0, 'the neck is not');
  assert.ok(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && y > 15.3 && y < 15.5 && Math.abs(x) < 0.2 && z > 0)) < 0.6, 'fading to 0 up the neck');
  assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Body_SKIN' && Math.abs(x) > 2.2 && y > 14.5 && y < 16.5)), 0, 'the arms are not');
  assert.equal(max(pick(source, w, (x, y, z, m) => m === 'Face_SKIN' || m === 'Hair_HAIR')), 0, 'the head is not');
  assert.ok(steepest(source, w, 0.9) < 3, `steepest change ${steepest(source, w, 0.9)} per eye spacing`);
});

test('torso: strictly 0 at the hips and below', () => {
  const { source, found } = parts();
  assert.equal(max(pick(source, found.torso.part!.weights, (x, y) => y <= 11.5)), 0);
});

test('torso: a coat or a bust bone hung on the upper body follows; no arm bone, no torso', () => {
  const coat = parts({}, s => {
    const upper2 = s.bones.findIndex(b => b.name === '上半身2');
    const coatBone = s.bones.length; s.bones.push({ name: 'コート1', parent: upper2, pos: [0, 13.2, 0.4], physics: true });
    // A patch of the chest points moved onto the coat bone.
    for (let i = 0; i < s.pos.length / 3; i++) if (s.material[i] === s.materials.indexOf('Body_SKIN') && s.pos[i * 3 + 1] > 13.5 && s.pos[i * 3 + 1] < 14.0 && s.pos[i * 3 + 2] > 0.3) { s.bone[i * 4] = coatBone; s.weight.splice(i * 4, 4, 1, 0, 0, 0); }
  });
  assert.ok(max(pick(coat.source, coat.found.torso.part!.weights, (x, y, z) => y > 13.55 && y < 13.95 && z > 0.35 && Math.abs(x) < 0.4)) > 0.7, 'the coat on a physics child of the chest moves with the chest');
  const none = parts({}, s => { s.bones.find(b => b.name === '左腕')!.name = 'unknown1'; }).found.torso;
  assert.equal(none.part, null); assert.match(none.why, /左上臂骨/);
});

test('eyes: the highlights, from the hide shape or the small patches; neither: not found', () => {
  const byShape = parts({ noHighlight: 'morph' }).found.eyes;
  assert.ok(byShape.part, byShape.why);
  assert.deepEqual(byShape.part.map(e => e.side), [1, -1]);
  assert.ok(byShape.sure >= 0.85);
  const patches = parts().found.eyes;
  assert.ok(patches.part, patches.why);
  assert.ok(patches.sure > 0 && patches.sure < byShape.sure, 'the patches are the less sure way');
  for (const found of [byShape, patches]) {
    const { source } = parts({ noHighlight: found === byShape ? 'morph' : undefined });
    for (const eye of found.part!) {
      const w = eye.highlight;
      assert.ok(Math.abs(eye.center[0] - eye.side * 0.53) < 0.1 && Math.abs(eye.center[1] - 18.02) < 0.1, `centre ${eye.center}`);
      assert.ok(eye.size > 0 && eye.size < 0.3, `size ${eye.size}`);
      assert.ok(pick(source, w, (x, y, z, m) => m === 'EyeIris_EYE' && z > 0.985 && x * eye.side > 0 && Math.abs(x * eye.side - 0.53) < 0.06 && Math.abs(y - 18.02) < 0.06).every(v => v === 1), 'every highlight point is 1');
      assert.equal(max(pick(source, w, (x, y, z, m) => m !== 'EyeIris_EYE')), 0, 'only eye points');
      assert.equal(max(pick(source, w, (x, y, z, m) => m === 'EyeIris_EYE' && z < 0.985)), 0, 'not the iris disc');
    }
  }
  const oneSided = parts({ noHighlight: 'one' }).found.eyes;
  assert.equal(oneSided.part, null); assert.match(oneSided.why, /一边/);
  const none = parts({ noHighlight: 'none' }).found.eyes;
  assert.equal(none.part, null); assert.equal(none.sure, 0); assert.match(none.why, /高光|小片/);
});

test('eyes: lights that are materials of their own, over a coarse iris, are found by their name and their place; a cheek\'s, the nose\'s, a hidden spare are not', () => {
  const { source, found } = parts({ eyeRig: 'layered' });
  const eyes = found.eyes, light = (m: string) => m === '目光' || m === '目光2';
  assert.ok(eyes.part, eyes.why);
  assert.match(eyes.why, /单独材质/);
  assert.ok(eyes.sure > 0.55 && eyes.sure < 0.9, 'surer than the patches, less sure than the shape that hides them');
  assert.deepEqual(eyes.part.map(e => e.side), [1, -1]);
  for (const eye of eyes.part) {
    const mine = pick(source, eye.highlight, (x, _y, _z, m) => light(m) && x * eye.side > 0);
    assert.equal(mine.length, 16 + 15, 'the dot and the arc: the arc is over 0.4 of the iris across, the dot has more than a quarter of its points');
    assert.ok(mine.every(v => v === 1), 'every point of both');
    assert.equal(max(pick(source, eye.highlight, (_x, _y, _z, m) => !light(m))), 0, 'nothing else: not the iris, not the cheek\'s light, not the nose\'s');
    assert.equal(max(pick(source, eye.highlight, x => x * eye.side < 0)), 0, 'not the other eye\'s');
    assert.ok(Math.abs(eye.center[0] - eye.side * 0.49) < 0.06 && Math.abs(eye.center[1] - 18.05) < 0.06, `centre ${eye.center}`);
  }
  // the same lights deep in the head (a spare set a model hides there) are not over the eye: not found, and the iris is not taken for one
  const behind = parts({ eyeRig: 'layered-behind' }).found.eyes;
  assert.equal(behind.part, null, behind.why); assert.match(behind.why, /单独材质/);
  // one eye's alone is not enough
  const oneSided = parts({ eyeRig: 'layered' }, s => { const names = ['目光', '目光2'].map(n => s.materials.indexOf(n)); for (let i = 0; i < s.pos.length / 3; i++) if (names.includes(s.material[i]) && s.pos[i * 3] < 0) s.pos[i * 3 + 2] -= 0.6; }).found.eyes;
  assert.equal(oneSided.part, null, oneSided.why);
});

test('a name says a thing is a light only as a hint: the eye\'s, the hair\'s and a cheek\'s all carry the word', () => {
  for (const name of ['目光', '目光2', 'ハイライト', 'ﾊｲﾗｲﾄ', 'Eye_Highlight', 'eye_hilight', '高光', 'catchlight']) assert.ok(roleOfName(name) & ROLE_HIGHLIGHT, name);
  for (const name of ['目', '目白', '瞳', 'Face_SKIN', '頬', 'light_blue_ribbon']) assert.equal(roleOfName(name) & ROLE_HIGHLIGHT, 0, name);
  assert.ok(roleOfName('髪ハイライト') & ROLE_HAIR, 'the hair\'s light is hair too (the eye finder leaves it)');
  assert.equal(roleOfName('目光') & ROLE_EYE, ROLE_EYE, 'and what it was before');
});

test('loose hair and cloth: only what no physics bone moves, fixed at the top and free at the bottom', () => {
  const { source, found } = parts({ skirt: 'named' });
  assert.ok(found.loose.part, found.loose.why);
  const hair = found.loose.part.find(p => p.kind === 'hair')!, skirt = found.loose.part.find(p => p.kind === 'skirt')!;
  assert.ok(hair && skirt, found.loose.part.map(p => p.kind).join());
  const lock = (x: number, y: number, z: number, m: string) => m === 'Hair_HAIR' && x > 1.1 && z > -0.3;
  assert.ok(max(pick(source, hair.weights, (x, y, z, m) => lock(x, y, z, m))) > 0.9, 'the left lock has no physics bone');
  assert.ok(max(pick(source, hair.weights, (x, y, z, m) => m === 'Hair_HAIR' && x < -1.1 && y < 17.6 && z > -0.3)) < 0.1, 'the right lock end is on a physics bone');
  assert.ok(max(pick(source, hair.weights, (x, y, z, m) => m === 'Hair_HAIR' && z < -1.0 && Math.abs(x) < 0.3 && y < 17.0)) < 0.1, 'the back strand is on a physics bone');
  assert.equal(max(pick(source, hair.weights, (x, y, z, m) => m !== 'Hair_HAIR')), 0, 'only hair');
  const top = max(pick(source, hair.hang, (x, y, z, m) => lock(x, y, z, m) && y > 18.5)), bottom = max(pick(source, hair.hang, (x, y, z, m) => lock(x, y, z, m) && y < 17.2));
  assert.ok(top < 0.2 && bottom > 0.8, `hang: top ${top}, bottom ${bottom}`);
  assert.ok(mean(pick(source, skirt.weights, (x, y, z, m) => m === 'Skirt_CLOTH')) > 0.95 && max(pick(source, skirt.weights, (x, y, z, m) => m !== 'Skirt_CLOTH')) === 0);
  assert.ok(max(pick(source, skirt.hang, (x, y) => y < 7.5)) > 0.9 && max(pick(source, skirt.hang, (x, y, z, m) => m === 'Skirt_CLOTH' && y > 11)) < 0.1, 'the hem is free, the waist is fixed');
});

test('loose cloth: a skirt on a physics bone is not loose; an unnamed skirt is found by its shape and told as the least sure', () => {
  const physical = parts({ skirt: 'physics' }).found.loose;
  assert.ok(physical.part!.every(p => p.kind !== 'skirt'), 'a physics skirt is the model\'s own');
  assert.match(physical.why, /裙摆/);
  const unnamed = parts({ skirt: 'unnamed' }).found.loose;
  const skirt = unnamed.part!.find(p => p.kind === 'skirt');
  assert.ok(skirt, unnamed.why);
  assert.ok(unnamed.sure <= 0.5, `sure ${unnamed.sure}`);
  assert.equal(parts({ skirt: 'none' }).found.loose.part!.some(p => p.kind === 'skirt'), false);
});

test('a spot: one connected piece inside the radius, smooth, never the layer behind it', () => {
  const { source } = parts({ sleeve: true });
  const point: [number, number, number] = [3.5, 15.4, 0.5]; // on the sleeve's top, over the arm tube
  const spot = findSpot(source, { point, radius: 0.8 });
  assert.ok(spot.part, spot.why);
  assert.equal(source.bones[spot.part.bone].name, '左腕');
  const w = spot.part.weights;
  const sleeve = pick(source, w, (x, y, z, m) => m === 'Sleeve_CLOTH');
  assert.ok(max(sleeve) > 0.95 && sleeve.filter(v => v > 0).length > 10, 'the sleeve is taken');
  assert.equal(max(pick(source, w, (x, y, z, m) => m !== 'Sleeve_CLOTH')), 0, 'the arm tube a hair behind it is not');
  assert.equal(max(pick(source, w, (x, y, z) => Math.hypot(x - point[0], y - point[1], z - point[2]) >= 0.8)), 0, 'nothing past the radius');
  assert.ok(steepest(source, w, 0.9) < 6, `steepest change ${steepest(source, w, 0.9)} per eye spacing`);
  assert.equal(findSpot(source, { point: [30, 30, 30], radius: 0.8 }).part, null, 'far from the model: nothing');
  assert.equal(findSpot(source, { point, radius: 0 }).part, null);
});

test('MMD and VRM-shaped sources of the same body give the same parts', () => {
  const s = synthBody({ skirt: 'named', noHighlight: 'morph' });
  const a = asMmd(s).source, b = asVrmLike(s).source;
  const pa = findParts(a), pb = findParts(b);
  const same = (x: ModelParts[keyof ModelParts], y: ModelParts[keyof ModelParts], label: string) => {
    assert.equal(!!x.part, !!y.part, `${label}: ${x.why} | ${y.why}`);
    assert.ok(Math.abs(x.sure - y.sure) < 0.05, `${label} sure ${x.sure} ${y.sure}`);
  };
  for (const key of ['head', 'cheeks', 'torso', 'eyes', 'loose'] as const) same(pa[key], pb[key], key);
  const compare = (wa: PartWeights, wb: PartWeights, label: string) => {
    const ma = weightsByPlace(a, wa), mb = weightsByPlace(b, wb, 12.5);
    let worst = 0, n = 0;
    for (const [key, value] of ma) {
      // The place, to a thousandth of a unit; a point on a rounding edge may sit in the next cell in the other build.
      const [material, at] = key.split('@'), [x, y, z] = at.split(',').map(Number);
      let other: number | undefined;
      for (let dx = -1; dx <= 1 && other === undefined; dx++) for (let dy = -1; dy <= 1 && other === undefined; dy++) for (let dz = -1; dz <= 1 && other === undefined; dz++) other = mb.get(`${material}@${x + dx},${y + dy},${z + dz}`);
      assert.ok(other !== undefined, `${label}: no ${key}`);
      worst = Math.max(worst, Math.abs(other! - value)); n++;
    }
    assert.ok(n > 1000 && worst < 0.01, `${label}: ${n} places, worst ${worst}`);
  };
  compare(pa.head.part!.weights, pb.head.part!.weights, 'head');
  compare(pa.head.part!.hang, pb.head.part!.hang, 'hang');
  pa.cheeks.part!.forEach((c, i) => compare(c.weights, pb.cheeks.part![i].weights, `cheek ${c.side}`));
  compare(pa.torso.part!.weights, pb.torso.part!.weights, 'torso');
  pa.eyes.part!.forEach((e, i) => compare(e.highlight, pb.eyes.part![i].highlight, `eye ${e.side}`));
  pa.loose.part!.forEach((l, i) => { compare(l.weights, pb.loose.part![i].weights, `loose ${l.kind}`); compare(l.hang, pb.loose.part![i].hang, `hang ${l.kind}`); });
  // The same frames, in the root's own space (a VRM's is in metres).
  assert.ok(Math.abs(pa.head.part!.frame.size - pb.head.part!.frame.size * 12.5) < 1e-3);
  const na = pa.head.part!.neck, nb = pb.head.part!.neck;
  assert.ok(na.every((v, i) => Math.abs(v - nb[i] * 12.5) < 1e-3));
});

test('every weight is 0..1, per mesh and per point; the answer is computed once per source', () => {
  const { source, found } = parts({ skirt: 'named' });
  const all: PartWeights[] = [found.head.part!.weights, found.head.part!.hang, found.torso.part!.weights, ...found.cheeks.part!.map(c => c.weights), ...found.eyes.part!.map(e => e.highlight),
    ...found.loose.part!.flatMap(l => [l.weights, l.hang])];
  for (const weights of all) {
    assert.equal(weights.length, source.meshes.length);
    weights.forEach((w, m) => { if (w) { assert.equal(w.length, source.meshes[m].rest.length / 3); assert.ok(w.every(v => v >= 0 && v <= 1 && Number.isFinite(v))); } });
  }
  assert.equal(findParts(source), findParts(source), 'cached');
  assert.notEqual(findParts(asMmd(synthBody()).source), findParts(source));
});
