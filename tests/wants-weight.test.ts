/**
 * 吃醋、好奇时她站得住 (I-312, 2026-12-27: everybody who saw the fourth round saw her about to fall: hips past her foot, both legs slanted). On every frame,
 * as she changes legs too: the weight of her head, chest and hips is between her two feet with room to spare, and the leg that carries her is near upright.
 * Measured by the loop itself (scripts/dev/i292-standing/loop.ts weightOver), not by the code that holds her. The window's own frame loop, 30 and 60 fps, the
 * three bundled models and two kinds a user brings: no leg IK, and legs close together under a narrow skirt.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, type Bone } from 'three';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { carrying, weightRun, type WeightRun } from '../scripts/dev/wants-you/weight';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { figureBone } from '../src/unbound/model/figure-bones';
import { WindowWants } from '../src/unbound/window-mode/window-wants';
import { hipRoom, withinRoom } from '../src/unbound/her/leg-room';
import { limbsTaken } from '../src/unbound/her/wants-stand';
import { wornBy } from '../src/stage';
import { JoinedHands } from '../src/unbound/joined-hands';
import { listenBody } from './helpers/window-listen-run';
import type { GeneEdit } from './helpers/unbound-gene';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const FROM = 0.5, STEP = { 30: 0.6, 60: 0.3 } as Record<number, number>;
/** The longest she is short of `least` mm to the edge of her soles, all ways round (s): one foot in the air for its one soft step. */
const short = (f: readonly StandFrame[], least: number, fps: number) => { let run = 0, most = 0; for (const x of f) { run = x.weight.hull !== null && x.weight.hull < least ? run + 1 : 0; most = Math.max(most, run); } return most / fps; };
function stands({ frames, legs }: WeightRun, what: string, fps: number, inside = 14): void {
  const f = frames.filter(x => x.t >= FROM), out = f.reduce((a, x) => x.weight.inside < a.weight.inside ? x : a), lean = f.reduce((a, x) => carrying(x) > carrying(a) ? x : a);
  assert.ok(legs.some((l, i) => i && l.leg && l.leg !== legs[i - 1].leg), `${what}: she changes legs in this time`);
  assert.ok(out.weight.inside >= inside, `${what}: her weight is ${out.weight.inside.toFixed(1)} mm within her feet at ${out.t.toFixed(1)} s`);
  assert.ok(carrying(lean) <= 4.5, `${what}: the leg that carries her leans ${carrying(lean).toFixed(1)}° at ${lean.t.toFixed(1)} s`);
  assert.ok(short(f, 10, fps) < 0.75, `${what}: ${short(f, 10, fps).toFixed(2)} s at the edge of her soles`);
  assert.ok(unexpected(f).worst < STEP[fps], `${what}: step ${JSON.stringify(unexpected(f))}`);
}

/** It is still to be seen in the small window, by her head first; and no further than she can: at 41° and 18° (Gene), or a coat slanted as one board, she was about to go over (2026-12-27, seen cold). */
function tips({ frames }: WeightRun, what: string): void {
  const f = frames.filter(x => x.t > 2), head = Math.max(...f.map(x => Math.abs(x.headTilt))), shoulders = Math.max(...f.map(x => Math.abs(x.shoulderTilt))), over = Math.min(...f.map(x => x.weight.head));
  assert.ok(head > 12 && shoulders > 4, `${what}: she tips her head and shoulders ${head} ${shoulders}`); assert.ok(head < 28 && shoulders < 14, `${what}: and not over: ${head} ${shoulders}`); assert.ok(over > -30, `${what}: her head is ${(-over).toFixed(0)} mm past her foot`);
}
/** How far each heel is up over its own toes, against her first frame (mm). */
const heels = (f: readonly StandFrame[]) => [0, 1].map(i => { const up = (x: StandFrame) => x.feet[3 * i + 1] - x.feet[3 * i + 7]; return Math.max(...f.filter(x => x.t > 2).map(x => up(x) - up(f[0]))); });

for (const model of ['gene', 'mumi', 'one'] as const) test(`${model}: jealous or curious, her weight is over her feet and one leg carries it, on every frame`, async () => {
  for (const fps of [30, 60]) {
    const jealous = await weightRun(model, 'jealous', fps, 34); stands(jealous, `${model} jealous ${fps}`, fps);
    tips(jealous, `${model} ${fps}`);
    const up = heels(jealous.frames); // the leg that hangs loose; under a skirt her knee would come through it
    if (model === 'gene') assert.ok(Math.min(...up) > 20, `the loose heel is up: ${up}`); else assert.ok(Math.max(...up) < 1, `${model}: no heel is up under a skirt: ${up}`);
    if (model === 'one') { const lean = Math.max(...jealous.frames.filter(x => x.t > 3 && x.weight.hull !== null).map(carrying)); assert.ok(lean < 2.6, `under a long coat the leg that has her stands straighter still: ${lean.toFixed(1)}°`); }
  }
  stands(await weightRun(model, 'curious', 30, 34), `${model} curious`, 30);
});

test('somebody beside her has her face, not her weight: she turns to them and leans as she does by herself, over the leg that has her', async () => {
  for (const model of ['gene', 'mumi', 'one'] as const) for (const [there, fps] of [[0.6, 30], [-0.6, 30], [0.6, 60]] as const) {
    const what = `${model} ${fps}, somebody at ${there}`, run = await weightRun(model, 'jealous', fps, 34, undefined, undefined, there); stands(run, what, fps); tips(run, what);
    const late = run.legs.slice(2 * fps), to = late.filter(x => x.turn * there > 0).length / late.length; assert.ok(to > 0.98, `${what}: her face is toward them ${(100 * to).toFixed(0)} % of the time`);
    assert.ok(late.some(x => x.side * there < 0) && late.at(-1)!.side * late.at(-1)!.leg > 0.9, `${what}: and her side is her leg's`);
  }
});
test('somebody beside her in full screen, where she stands on both feet near together: she leans less toward them, her head over her feet', async () => {
  for (const model of ['gene', 'mumi', 'one'] as const) for (const there of [0.6, -0.6]) {
    const f = (await weightRun(model, 'jealous', 30, 24, undefined, undefined, there, false)).frames.filter(x => x.t > 2), most = (g: (x: StandFrame) => number) => Math.max(...f.map(x => Math.abs(g(x)))), over = Math.min(...f.map(x => x.weight.head));
    assert.ok(over > -30, `${model} ${there}: her head is ${(-over).toFixed(0)} mm past her foot`); assert.ok(most(x => x.shoulderTilt) < 14 && most(x => x.headTilt) > 12, `${model} ${there}: ${most(x => x.shoulderTilt)} ${most(x => x.headTilt)}`); assert.ok(unexpected(f).worst < STEP[30]);
  }
});
test('they walk past her, or leave: her face goes after them without a step', async () => {
  for (const fps of [30, 60]) for (const later of [-0.6, null]) { const run = await weightRun('gene', 'jealous', fps, 16, undefined, undefined, t => t < 6 ? 0.6 : later), step = unexpected(run.frames.filter(x => x.t >= FROM)); assert.ok(step.worst < STEP[fps], `${fps} ${later}: ${JSON.stringify(step)}`); }
});

const legBones = /足|ひざ|つま先/, legIk = /足ＩＫ$|つま先ＩＫ$/; // ui-zh-ok: MMD bone names inside the model file, not interface text
const narrow: GeneEdit = data => { let n = 0; for (const b of data.bones) if (legBones.test(b.name)) { b.position[0] *= 0.4; n++; } assert.ok(n > 8); };
const noIk: GeneEdit = data => { let n = 0; for (const b of data.bones as { name: string; ik?: unknown }[]) { if (legIk.test(b.name)) b.name = `gone${n++}`; delete b.ik; } assert.equal(n, 4); };
test('a model with its legs close together under a narrow skirt: the same', async () => {
  for (const state of ['jealous', 'eased'] as const) for (const fps of [30, 60]) stands(await weightRun('gene', state, fps, 34, narrow), `narrow ${state} ${fps}`, fps, 10);
});
test('a model whose legs nobody solves: her hips stay over her feet, her upper body says it, and not as one bend at her waist', async () => {
  for (const fps of [30, 60]) {
    const f = (await weightRun('gene', 'jealous', fps, 34, noIk)).frames.filter(x => x.t >= FROM), calm = (await weightRun('gene', 'calm', fps, 34, noIk)).frames.filter(x => x.t >= FROM), most = (g: (x: StandFrame) => number, of = f) => Math.max(...of.map(x => Math.abs(g(x))));
    assert.ok(most(x => x.hipX) <= most(x => x.hipX, calm) + 1, 'nothing of it moves her hips'); assert.ok(most(x => x.shoulderTilt) < 14, `shoulders ${most(x => x.shoulderTilt)}`); assert.ok(Math.min(...f.map(x => x.weight.head)) > 0, 'her head stays over her feet'); assert.ok(most(x => x.headTilt) > 18, 'her head tips');
    assert.ok(Math.min(...f.map(x => x.weight.inside)) >= 20); assert.ok(unexpected(f).worst < STEP[fps]);
  }
});

test('how far her hips may go is read off her: none without legs or hold, less where her feet are near together; and it is held back softly, never past it', async () => {
  const g = await listenBody('gene');
  try {
    g.mesh.updateMatrixWorld(true); const room = hipRoom(g.mesh, 0)!; assert.ok(room.low < 0 && room.high > 0, JSON.stringify(room)); assert.equal(hipRoom(g.mesh, 0, false), null); assert.equal(hipRoom(g.mesh, NaN), null);
    const hip = figureBone(g.mesh, ['左足首'])!, was = hip.position.clone(); hip.position.add(new Vector3(-0.4, 0, 0)); g.mesh.updateMatrixWorld(true); assert.ok(hipRoom(g.mesh, 0)!.high < room.high - 0.005, 'that foot nearer the middle: less room to it'); hip.position.copy(was); // ui-zh-ok: MMD bone names inside the model file, not interface text
    let last = -1; for (let asked = -0.2; asked <= 0.2; asked += 0.001) { const got = withinRoom(asked, 0, room, 1); assert.ok(got <= room.high + 0.004 && got >= room.low - 0.004, `${asked} → ${got}`); assert.ok(got >= last - 1e-9, 'more asked is never less'); last = got; assert.ok(Math.abs(withinRoom(asked, 0, room, 0) - asked) < 1e-12, 'none of it held back while the look is not on'); }
  } finally { g.close(); }
});

test('jealous, one hand takes hold of her other arm and lets go again when she is made up with; hands that are apart stay apart', async () => {
  const seen: { hold: number; joined: number }[] = [], was = JoinedHands.prototype.apply;
  JoinedHands.prototype.apply = function (this: JoinedHands, ...a) { was.apply(this, a); seen.push({ hold: this.asked.hold ?? 0, joined: this.joined }); };
  try {
    await weightRun('mumi', 'jealous', 30, 8); assert.ok(Math.abs(seen.at(-1)!.hold) > 0.97, `she holds her arm, all the way (part of the way her hand is inside the sleeve): ${JSON.stringify(seen.at(-1))}`); seen.length = 0;
    await weightRun('mumi', 'eased', 30, 20); assert.ok(Math.abs(seen.at(-1)!.hold) < 0.05, `and lets go: ${JSON.stringify(seen.at(-1))}`); seen.length = 0;
    await weightRun('mumi', 'curious', 30, 6); assert.ok(Math.abs(seen.at(-1)!.hold) < 0.02, 'curious: both hands stay together');
  } finally { JoinedHands.prototype.apply = was; }
});

test('the arm she has taken is the one she keeps for a while, though her weight goes over to her other leg just then', async () => {
  const wants = WindowWants.prototype.apply, hands = JoinedHands.prototype.apply, seen: number[] = []; let t = 0;
  WindowWants.prototype.apply = function (this: WindowWants, dt, view, gates, ...rest) { if (this.active) t += dt; wants.call(this, dt, view, { ...gates, leg: t < 1.8 || t > 12 ? 1 : -1 }, ...rest); };
  JoinedHands.prototype.apply = function (this: JoinedHands, ...a) { hands.apply(this, a); seen.push(this.asked.hold ?? 0); };
  try { await weightRun('mumi', 'jealous', 30, 14); } finally { WindowWants.prototype.apply = wants; JoinedHands.prototype.apply = hands; }
  const at = seen.findIndex(h => Math.abs(h) > 0.5), first = Math.sign(seen[at]); let other = seen.findIndex((h, i) => i > at && Math.sign(h) === -first); if (other < 0) other = seen.length;
  assert.ok(at > 0 && (other - at) / 30 > 4.5, `she keeps it ${((other - at) / 30).toFixed(1)} s`); assert.ok(other < seen.length, 'and then goes with her weight');
});

test('patted, she keeps hold of her arm until she is made up with: she does not let go and take it again', async () => {
  const wants = WindowWants.prototype.apply, hands = JoinedHands.prototype.apply, seen: number[] = []; let t = 0;
  WindowWants.prototype.apply = function (this: WindowWants, dt, view, gates, ...rest) { if (this.active) t += dt; wants.call(this, dt, view, { ...gates, leg: 1, touched: t > 6 && t % 1.5 < 0.9 }, ...rest); };
  JoinedHands.prototype.apply = function (this: JoinedHands, ...a) { hands.apply(this, a); if (t > 6) seen.push(Math.abs(this.asked.hold ?? 0)); };
  try { await weightRun('mumi', 'jealous', 30, 13); } finally { WindowWants.prototype.apply = wants; JoinedHands.prototype.apply = hands; }
  assert.ok(seen.length > 100 && Math.min(...seen) > 0.9, `${Math.min(...seen)}`);
});

/** Her hanging hand (knuckles and finger tips) from the bone of the nearer thigh, over that thigh's length: the least of a whole run. */
async function handFromThigh(model: 'gene' | 'mumi' | 'one', fps: number, edit?: GeneEdit): Promise<number> {
  const was = JoinedHands.prototype.apply; let least = Infinity, held = 0;
  JoinedHands.prototype.apply = function (this: JoinedHands, ...a) {
    was.apply(this, a); const hold = this.asked.hold ?? 0, both = (this.asked.hang ?? 0) > 0.6; if (Math.abs(hold) < 0.6 && !both) return; held++;
    const own = this as unknown as { arms: { wrist: Bone; knuckle: Bone | null }[]; legs: { legs: [Bone, Bone][] } | null };
    const at = (b: Bone) => new Vector3().setFromMatrixPosition(b.matrixWorld);
    for (const arm of both ? own.arms : [own.arms[hold > 0 ? 1 : 0]]) { arm.wrist.updateWorldMatrix(true, true); const knuckle = at(arm.knuckle!), tip = knuckle.clone().multiplyScalar(2).sub(at(arm.wrist));
    for (const [hip, knee] of own.legs!.legs) { const from = at(hip), line = at(knee).sub(from); for (const p of [knuckle, tip]) { const t = Math.min(1, Math.max(0, p.clone().sub(from).dot(line) / line.lengthSq())); least = Math.min(least, p.distanceTo(from.clone().addScaledVector(line, t)) / line.length()); } } }
  };
  try { await weightRun(model, 'jealous', fps, 40, edit); } finally { JoinedHands.prototype.apply = was; }
  assert.ok(held > 500, `${model}: she held her arm ${held} frames`); return least;
}
test('the hand that hangs beside her never sinks into her leg, however she leans over', async () => {
  for (const model of ['gene', 'mumi', 'one'] as const) { const least = await handFromThigh(model, 30); assert.ok(least > 0.22, `${model}: ${least.toFixed(2)} of her thigh from its bone`); }
  const thin = await handFromThigh('gene', 60, narrow); assert.ok(thin > 0.22, `legs close together: ${thin.toFixed(2)}`);
});

test('what she wears is read from her own shape: a skirt or a gown over her thighs, wide sleeves', async () => {
  const of = async (model: 'gene' | 'mumi' | 'one') => { const g = await listenBody(model); try { return wornBy(g.mesh); } finally { g.close(); } };
  const gene = await of('gene'), mumi = await of('mumi'), one = await of('one');
  assert.equal(gene.thighs, false); assert.equal(mumi.thighs, true); assert.equal(one.thighs, true); assert.ok(gene.sleeve > mumi.sleeve && mumi.sleeve > one.sleeve && one.sleeve > 0.1 && gene.thigh > 0.1 && gene.thigh < 0.25, JSON.stringify({ gene, mumi, one }));
});

test('full screen: whatever else has her body has her arms and hips too', () => {
  assert.equal(limbsTaken({}), false); assert.equal(limbsTaken({ acts: [{ active: false }, { active: false }] }), false);
  for (const held of [{ performing: true }, { games: true }, { asleep: true }, { acts: [{ active: false }, { active: true }] }]) assert.equal(limbsTaken(held), true, JSON.stringify(held));
});
