/**
 * Hands that are together stay together, and outside her clothes (docs/claude/2026-12-22-hand-in-hem.md, src/unbound/joined-hands.ts): the real
 * small-window frame loop on the three bundled models, and a made-up skeleton with other names and proportions for the models a user brings.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Bone, Quaternion, Vector3, type SkinnedMesh } from 'three';
import { handsRun, type HandsFrame } from '../scripts/dev/hand-in-hem/run';
import { CHAT, STAND_SCENES, chatIn, type CharacterId } from '../scripts/dev/i292-standing/cases';
import { STAND_TRACKED } from '../scripts/dev/i292-standing/loop';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { setStancePlay } from '../scripts/dev/i292-standing/switch';
import { substeps } from '../src/unbound/dynamics';
import { JoinedHands } from '../src/unbound/joined-hands';
import { LimbResidual } from '../src/unbound/limb-residual';

const DEG = 180 / Math.PI, OF = JoinedHands.of;
afterEach(() => { setStancePlay(null); JoinedHands.of = OF; });
const shown = (frames: readonly HandsFrame[]) => frames.filter(f => f.hands && f.t >= 2.5);
const IDLES = '../assets/bundled/100style/100style-idles/3ad1793831ecf4301fec98d4462e5470bd2ae2da/motions/idle/';

// Seed 1 throws an arm out in the quiet after her answer (from 30 s); the talk before it holds the idle's last arm turn, as the user saw it.
// Sad, her stance bends her waist and chest most: there her hands come nearest to her clothes (2026-12-22 review; it was given up just there).
const TALKS: readonly [model: 'gene' | 'mumi' | 'one', fps: number, stance: boolean, mood: string, who: CharacterId][] = [
  ['gene', 30, true, 'calm', 'neutral'], ['mumi', 30, false, 'calm', 'neutral'], ['mumi', 60, true, 'calm', 'neutral'], ['one', 30, true, 'calm', 'neutral'], ['one', 60, false, 'calm', 'neutral'],
  ['mumi', 60, true, 'sad', 'lively'], ['mumi', 30, true, 'sad', 'reserved'], ['one', 30, true, 'sad', 'lively'], ['one', 60, true, 'sad', 'neutral'], ['gene', 30, true, 'sad', 'lively'],
];
for (const [model, fps, stance, mood, who] of TALKS) test(`${model}, ${fps} fps, stance ${stance ? 'on' : 'off'}, ${mood}, ${who}: through a whole talk her clasped hands meet and none sinks into her clothes`, async () => {
  for (const seed of [undefined, 1]) {
    setStancePlay(stance);
    const frames = await handsRun(model, fps, chatIn(mood), { seed, every: 0.5, character: who }), step = unexpected(frames);
    for (const { t, hands } of shown(frames)) {
      assert.ok(hands!.gap < 3, `at ${t.toFixed(1)} s her hands are ${hands!.gap.toFixed(0)} mm apart (seed ${seed})`);
      for (const side of ['left', 'right'] as const) assert.ok(hands![side].deep < 4, `at ${t.toFixed(1)} s her ${side} hand is ${hands![side].deep.toFixed(0)} mm inside her clothes (seed ${seed})`);
    }
    assert.ok(step.worst < (fps === 60 ? 0.15 : 0.6), `${STAND_TRACKED[step.bone]} stepped ${step.worst.toFixed(3)}° at ${step.t.toFixed(1)} s (seed ${seed})`);
  }
});

test('the stance switched on and off all through the talk: no step in her arms (60 fps)', async () => {
  let on = true; setStancePlay(true);
  const step = unexpected(await handsRun('one', 60, { ...CHAT, before: t => { const want = Math.floor(t / 1.7) % 2 === 0; if (want !== on) setStancePlay(on = want); } }, { seed: 1, every: 60 }));
  assert.ok(step.worst < 0.15, `${STAND_TRACKED[step.bone]} stepped ${step.worst.toFixed(3)}° at ${step.t.toFixed(2)} s`);
});

test('hands that are apart are none of its business: a pose with hanging arms is the same to the last bit', async () => {
  const pose = new URL(`${IDLES}neutral-idle.vmd`, import.meta.url), script = { ...CHAT, seconds: 14 };
  const now = await handsRun('mumi', 30, script, { seed: 1, every: 60, pose });
  JoinedHands.of = () => null;
  const without = await handsRun('mumi', 30, script, { seed: 1, every: 60, pose });
  now.forEach((f, i) => f.turns.forEach((q, b) => assert.deepEqual(q.toArray(), without[i].turns[b].toArray(), `${STAND_TRACKED[b]} at ${f.t}`)));
});

test('folded arms keep where each hand rests: the idle does not turn them one by one', async () => {
  const frames = shown(await handsRun('mumi', 30, { ...STAND_SCENES.quiet, seconds: 40 }, { seed: 1, every: 0.5, pose: new URL(`${IDLES}arms-folded-idle.vmd`, import.meta.url) })).map(f => f.hands!.gap);
  assert.ok(Math.max(...frames) - Math.min(...frames) < 8, `the hands moved ${(Math.max(...frames) - Math.min(...frames)).toFixed(0)} mm against each other`);
});

/** A model as a user may bring it: English names, a twist bone in the forearm, long arms, no knuckles; `apart`: how far her hands are. `short`: arms this much shorter with whole hands (and knuckles) on them. */
function made(apart: number, short = 1) {
  const bone = (name: string, parent: Bone | null, at: [number, number, number]) => { const b = new Bone(); b.name = name; b.position.set(...at); parent?.add(b); return b; };
  const root = bone('root', null, [0, 0, 0]), hips = bone('Hips', root, [0, 1, 0]), spine = bone('Spine', root, [0, 1.02, 0]), chest = bone('Chest', spine, [0, 0.2, 0]), bones = [root, hips, spine, chest];
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const upper = bone(`${side}Arm`, chest, [0.17 * s, 0.2, 0]), elbow = bone(`${side}Elbow`, upper, [0.31 * s * short, 0, 0]), twist = bone(`${side}ForeTwist`, elbow, [0.12 * s * short, 0, 0]), wrist = bone(`${side}Wrist`, twist, [0.16 * s * short, 0, 0]);
    bones.push(upper, elbow, twist, wrist); if (short !== 1) bones.push(bone(`${side}HandMiddle1`, wrist, [0.09 * s, 0, 0]));
  }
  const mesh = { skeleton: { bones } } as unknown as SkinnedMesh, find = (name: string) => bones.find(b => b.name === name)!, clip = new Map<Bone, Quaternion>();
  // Both arms down and in front, by aiming each bone: elbow beside her, wrist before her navel.
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const upper = find(`${side}Arm`), elbow = find(`${side}Elbow`), along = new Vector3(s, 0, 0), to = new Vector3(0.05 * s, -0.95, 0.18).normalize(), hand = new Vector3(apart / 2 * s, -0.42 * short, 0.25 * short);
    upper.quaternion.setFromUnitVectors(along, to);
    const e = upper.position.clone().addScaledVector(to, 0.31 * short), fore = hand.sub(e).normalize();
    elbow.quaternion.copy(upper.quaternion).invert().multiply(new Quaternion().setFromUnitVectors(along, fore));
  }
  for (const b of bones) clip.set(b, b.quaternion.clone());
  root.updateMatrixWorld(true);
  return { mesh, root, find, clip };
}
const both = (k: number) => ({ left: { upper: { pitch: 0.2 * k, yaw: 0.3 * k, roll: 0.5 * k }, elbow: { pitch: -0.4 * k, yaw: 0, roll: 0.2 * k } }, right: { upper: { pitch: 0, yaw: 0.2 * k, roll: 0.3 * k }, elbow: { pitch: -0.6 * k, yaw: 0, roll: -0.3 * k } } });
/** The idle throws her arms out at 1 s and back past where they were at 1.6 s, her trunk leans at 3 s: what is shown per frame. */
function play(body: ReturnType<typeof made>, fps: number, { asked = 0.1, bend = 0.09 } = {}) {
  const { mesh, root, find, clip } = body, limbs = new LimbResidual(mesh), { count, h } = substeps(1 / fps), left = find('LeftWrist'), right = find('RightWrist'), at = (b: Bone) => b.getWorldPosition(new Vector3());
  const frames: { left: Vector3; right: Vector3; ahead: number; turns: Quaternion[] }[] = [], moved = ['LeftArm', 'RightArm', 'LeftElbow', 'RightElbow'].map(find);
  for (let i = 0; i < 6 * fps; i++) {
    const t = i / fps; for (const [b, q] of clip) b.quaternion.copy(q);
    limbs.set({ armRot: t > 1.6 ? both(-1) : t > 1 ? both(1.6) : undefined, torso: { pitch: t > 3 ? asked : 0, yaw: 0, roll: 0 } } as never);
    for (let k = 0; k < count; k++) limbs.advance(h);
    // The lean: her waist goes forward by `bend`, her chest as much again, her hips stay (what speaking and the stance do).
    const lean = bend * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, (t - 3) / 1.5)))) / 2, x = new Vector3(1, 0, 0);
    find('Spine').quaternion.multiply(new Quaternion().setFromAxisAngle(x, lean)); find('Chest').quaternion.multiply(new Quaternion().setFromAxisAngle(x, lean));
    limbs.apply((b, r) => b.quaternion.multiply(r), b => clip.get(b)!);
    root.updateMatrixWorld(true);
    const inWaist = find('Spine').worldToLocal(at(left).add(at(right)).multiplyScalar(0.5));
    frames.push({ left: at(left), right: at(right), ahead: inWaist.z, turns: moved.map(b => b.getWorldQuaternion(new Quaternion())) });
  }
  return frames;
}

for (const fps of [60, 30]) test(`any model, ${fps} fps: the idle throws an arm out, her trunk bends: her joined hands go together, no nearer to her, and no step`, () => {
  const frames = play(made(0.1), fps), first = frames[0].left.distanceTo(frames[0].right), s = new Quaternion(), l = new Quaternion();
  let went = 0;
  frames.forEach((f, i) => {
    assert.ok(Math.abs(f.left.distanceTo(f.right) - first) < 1e-4, `${i / fps} s: ${f.left.distanceTo(f.right)} from ${first}`);
    assert.ok(f.ahead > frames[0].ahead - 0.008, `${(i / fps).toFixed(2)} s: her hands are ${((frames[0].ahead - f.ahead) * 1000).toFixed(1)} mm nearer to her waist`);
    if (i < 3 * fps) went = Math.max(went, f.left.distanceTo(frames[0].left));
    if (i > 1) f.turns.forEach((q, b) => {
      s.copy(q).multiply(frames[i - 1].turns[b].clone().invert()); l.copy(frames[i - 1].turns[b]).multiply(frames[i - 2].turns[b].clone().invert());
      assert.ok(s.angleTo(l) * DEG < (fps === 60 ? 0.15 : 0.6), `bone ${b} stepped ${(s.angleTo(l) * DEG).toFixed(3)}° at ${(i / fps).toFixed(2)} s`);
    });
  });
  assert.ok(went > 0.005 && went < 0.04, `they still live: ${(went * 1000).toFixed(0)} mm`);
});

for (const fps of [60, 30]) test(`any model, ${fps} fps: however far her waist and chest bend while she talks (sad), her hands come no nearer to her`, () => {
  const frames = play(made(0.1), fps, { bend: 0.14 }), near = frames[0].ahead - Math.min(...frames.map(f => f.ahead));
  assert.ok(near < 0.01, `${(near * 1000).toFixed(1)} mm nearer`);
});

test('any model: arms far shorter than usual, her hands as big as ever: hands that hold each other are still told, and stay together', () => {
  // Hands across each other: their middles far apart for so short a forearm.
  const body = made(0.02, 0.55), at = (f: { left: Vector3; right: Vector3 }) => f.left.distanceTo(f.right), frames = play(body, 30);
  assert.ok(Math.max(...frames.map(at)) - Math.min(...frames.map(at)) < 0.002, `${((Math.max(...frames.map(at)) - Math.min(...frames.map(at))) * 1000).toFixed(1)} mm against each other`);
});

test('any model: a clip with turns a hair off unit length (32-bit) does not make her hands twitch', () => {
  const body = made(0.17); for (const q of body.clip.values()) q.set(q.x * 1.000002, q.y * 1.000002, q.z * 1.000002, q.w * 1.000002);
  const { mesh, root, find, clip } = body, limbs = new LimbResidual(mesh), { count, h } = substeps(1 / 60), was: Quaternion[] = [];
  // Her hands nearly together: their turns are then part way between two (all the way, it is a copy). The idle's turn goes slowly through nothing,
  // so the two come within the few tenths of a degree slerp would take for one turn.
  let worst = 0, last = 0;
  for (let i = 0; i < 480; i++) {
    for (const [b, q] of clip) b.quaternion.copy(q);
    limbs.set({ armRot: both(0.06 * Math.cos(i / 60)) } as never); for (let k = 0; k < count; k++) limbs.advance(h);
    limbs.apply((b, r) => b.quaternion.multiply(r), b => clip.get(b)!); root.updateMatrixWorld(true);
    const now = find('LeftElbow').quaternion.clone().normalize(), moved = was.length ? now.angleTo(was.at(-1)!) * DEG : 0;
    if (i > 100) worst = Math.max(worst, Math.abs(moved - last)); was.push(now); last = moved;
  }
  assert.ok(worst < 0.03, `${worst.toFixed(3)}°`);
});

test('any model: a deep bend she means (coming close to look at you, a bow): her hands stay with her, they do not go out before her face', () => {
  const talk = play(made(0.1), 60).at(-1)!, close = play(made(0.1), 60, { asked: 0.31 }).at(-1)!, start = play(made(0.1), 60, { asked: 0.31 })[0];
  assert.ok(talk.ahead - close.ahead > 0.005, `${((talk.ahead - close.ahead) * 1000).toFixed(1)} mm`);
  assert.ok(close.ahead < start.ahead + 0.01);
});

for (const fps of [60, 30]) test(`any model, ${fps} fps: a look asks the pair up to her chest: both hands go as one, by the way asked, fingers up, no step; and all the way back`, () => {
  const { mesh, root, find, clip } = made(0.1), limbs = new LimbResidual(mesh), { count, h } = substeps(1 / fps), at = (n: string) => find(n).getWorldPosition(new Vector3()), frames: { left: Vector3; right: Vector3; turn: Quaternion }[] = [];
  for (let i = 0; i < 7 * fps; i++) {
    for (const [b, q] of clip) b.quaternion.copy(q);
    limbs.set({ handsPair: i / fps > 1 && i / fps < 4 ? { side: 0.05, up: 0.3, out: 0.02, tip: 0.8 } : undefined } as never); for (let k = 0; k < count; k++) limbs.advance(h);
    limbs.apply((b, r) => b.quaternion.multiply(r), b => clip.get(b)!); root.updateMatrixWorld(true); frames.push({ left: at('LeftWrist'), right: at('RightWrist'), turn: find('LeftWrist').getWorldQuaternion(new Quaternion()) });
  }
  const first = frames[0], top = frames[Math.round(3.9 * fps)], end = frames.at(-1)!, gap = first.left.distanceTo(first.right);
  for (const f of frames) assert.ok(Math.abs(f.left.distanceTo(f.right) - gap) < 1e-3, `${f.left.distanceTo(f.right)} from ${gap}`);
  assert.ok(top.left.y - first.left.y > 0.1 && top.right.y - first.right.y > 0.1, `up ${top.left.y - first.left.y}`); assert.ok(top.turn.angleTo(first.turn) > 0.6, `turned ${top.turn.angleTo(first.turn)}`); assert.ok(end.left.distanceTo(first.left) < 1e-3);
  for (let i = 2; i < frames.length; i++) { const step = frames[i].left.clone().sub(frames[i - 1].left).sub(frames[i - 1].left.clone().sub(frames[i - 2].left)).length(); assert.ok(step < (fps === 60 ? 0.0006 : 0.0025), `${(step * 1000).toFixed(2)} mm at ${(i / fps).toFixed(2)} s`); }
});

test('any model: hands that are apart are not called together by a look that asks the pair somewhere', () => {
  const { mesh, clip } = made(0.7), limbs = new LimbResidual(mesh), start = [...clip].map(([b]) => b.quaternion.toArray());
  limbs.set({ handsPair: { side: 0, up: 0.3, out: 0, tip: 0.8 } } as never); for (let i = 0; i < 240; i++) limbs.advance(1 / 240); limbs.apply((b, r) => b.quaternion.multiply(r), b => clip.get(b)!);
  assert.deepEqual([...clip].map(([b]) => b.quaternion.toArray()), start);
});

test('any model: arms that hang free take the idle one by one, as before', () => {
  const now = play(made(0.7), 30); JoinedHands.of = () => null; const before = play(made(0.7), 30);
  now.forEach((f, i) => f.turns.forEach((q, b) => assert.deepEqual(q.toArray(), before[i].turns[b].toArray())));
});

for (const fps of [60, 30]) test(`any model, ${fps} fps: a knuckle bone that sits at the wrist (an odd rig or import) counts as no knuckle: her hands stay together, never NaN`, () => {
  const odd = made(0.02, 0.999), none = made(0.02, 0.999);
  for (const name of ['LeftHandMiddle1', 'RightHandMiddle1']) { odd.find(name).position.set(0, 0, 0); none.find(name).name = `zz${name.length}`; }
  const frames = play(odd, fps), gaps = frames.map(f => f.left.distanceTo(f.right)), came = frames[0].ahead - Math.min(...frames.map(f => f.ahead));
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.002, `her hands stayed together (spread ${((Math.max(...gaps) - Math.min(...gaps)) * 1000).toFixed(1)} mm)`);
  assert.ok(came < 0.01, `no nearer to her waist (${(came * 1000).toFixed(1)} mm)`);
  play(none, fps).forEach((f, i) => f.turns.forEach((q, b) => assert.deepEqual(q.toArray(), frames[i].turns[b].toArray())));
});
