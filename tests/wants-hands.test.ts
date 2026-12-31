/**
 * 吃醋时两只手和长外套 (I-312, 2026-12-27, after the fifth round was seen cold): white sleeves crossed over a white jacket were read as a broken arm, the two
 * hands went through each other on their way, and a long coat stood out at her hip as a corner. The window's own frame loop on the bundled models.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3, type Bone } from 'three';
import { weightRun } from '../scripts/dev/wants-you/weight';
import { wornBy } from '../src/stage';
import { gownOf } from '../src/stage/worn';
import { HAND_CURL, HandCurl } from '../src/unbound/hand-curl';
import { JoinedHands } from '../src/unbound/joined-hands';
import { figureBone } from '../src/unbound/model/figure-bones';
import { listenBody } from './helpers/window-listen-run';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
interface Arm { s: Vector3; e: Vector3; w: Vector3; hand: Vector3; tip: Vector3 }
interface Seen { hold: number; hang: number; joined: number; arms: [Arm, Arm] }
/** Both arms as they are written on every frame, in the frame of the bone they hang from. */
async function arms(model: 'gene' | 'mumi' | 'one', state: 'jealous' | 'curious' | 'eased', seconds: number): Promise<Seen[]> {
  const was = JoinedHands.prototype.apply, seen: Seen[] = [];
  JoinedHands.prototype.apply = function (this: JoinedHands, ...a) {
    was.apply(this, a); const own = this as unknown as { read(i: number, out: Arm): void; turned: [Arm, Arm] }, copy = (x: Arm): Arm => ({ s: x.s.clone(), e: x.e.clone(), w: x.w.clone(), hand: x.hand.clone(), tip: x.tip.clone() });
    own.read(0, own.turned[0]); own.read(1, own.turned[1]); seen.push({ hold: this.asked.hold ?? 0, hang: this.asked.hang ?? 0, joined: this.joined, arms: [copy(own.turned[0]), copy(own.turned[1])] });
  };
  try { await weightRun(model, state, 30, seconds); } finally { JoinedHands.prototype.apply = was; }
  return seen;
}
const between = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): number => { let least = Infinity; for (let i = 0; i <= 16; i++) for (let k = 0; k <= 16; k++) least = Math.min(least, a.clone().lerp(b, i / 16).distanceTo(c.clone().lerp(d, k / 16))); return least; };

test('wide sleeves: she takes no hold of the other arm (it was one white band with a hand out of nowhere): both hang at her sides, apart, and come together again when she is made up with', async () => {
  const jealous = await arms('gene', 'jealous', 12), late = jealous.slice(8 * 30);
  for (const x of late) {
    const [l, r] = x.arms, shoulders = l.s.distanceTo(r.s), size = l.s.distanceTo(l.e) + l.e.distanceTo(l.w);
    assert.ok(x.hold === 0 && x.hang > 0.9, JSON.stringify({ hold: x.hold, hang: x.hang }));
    assert.ok(l.w.distanceTo(r.w) > 0.95 * shoulders, `her hands are ${(l.w.distanceTo(r.w) / shoulders).toFixed(2)} of her shoulders apart`); assert.ok(l.s.distanceTo(l.w) > 0.85 * size, 'her arm hangs');
  }
  const eased = await arms('gene', 'eased', 20); assert.ok(eased.at(-1)!.hang < 0.05 && eased.at(-1)!.arms[0].w.distanceTo(eased.at(-1)!.arms[1].w) < 0.65 * eased.at(-1)!.arms[0].s.distanceTo(eased.at(-1)!.arms[1].s), 'together again');
  for (const x of await arms('gene', 'curious', 6)) assert.ok(x.hang < 0.02, 'curious: her hands stay together');
});

test('the hand that takes hold goes over the other one, not through it', async () => {
  for (const model of ['mumi', 'one'] as const) {
    let before = 0, least = Infinity, passed = 0;
    for (const x of await arms(model, 'jealous', 8)) {
      const way = Math.abs(x.hold * x.joined), i = x.hold > 0 ? 0 : 1, mine = x.arms[i], other = x.arms[1 - i];
      if (way > before && way > 0.35 && way < 0.75) { passed++; least = Math.min(least, Math.min(between(mine.w, mine.tip, other.w, other.tip), between(mine.w, mine.tip, other.e, other.w)) / mine.w.distanceTo(mine.tip)); } before = way;
    }
    assert.ok(passed > 5 && least > 0.42, `${model}: as near as ${least.toFixed(2)} of a hand in ${passed} frames (0.2 when both went at once)`);
  }
});

test('the hand that lets go sets out first, and the one that takes hold comes after it', async () => {
  for (const [model, least] of [['mumi', 0.2], ['one', 0.55]] as const) {
    const seen = await arms(model, 'jealous', 7), last = seen.at(-1)!, from = seen.findIndex(x => Math.abs(x.hold * x.joined) > 1e-4) - 1, i = last.hold > 0 ? 0 : 1;
    const gone = (k: number, x: Seen) => { const start = seen[from].arms[k].w, line = last.arms[k].w.clone().sub(start); return x.arms[k].w.clone().sub(start).dot(line) / line.lengthSq(); };
    const half = seen.slice(from).find(x => gone(i, x) >= 0.45)!, other = gone(1 - i, half); assert.ok(other > least, `${model}: the one that hangs has gone ${other.toFixed(2)} of its way as the other is half way`);
  }
});

test('the arm that hangs is the one over the hip that is out; a long coat is not lifted at that hip', async () => {
  for (const model of ['mumi', 'one'] as const) {
    const was = JoinedHands.prototype.apply, holds: number[] = []; JoinedHands.prototype.apply = function (this: JoinedHands, ...a) { was.apply(this, a); holds.push(this.asked.hold ?? 0); };
    let run; try { run = await weightRun(model, 'jealous', 30, 10); } finally { JoinedHands.prototype.apply = was; }
    const f = run.frames.at(-1)!; assert.ok(Math.abs(holds.at(-1)!) > 0.9 && holds.at(-1)! * f.weight.leg < 0, `${model}: holds ${holds.at(-1)} on leg ${f.weight.leg}`);
    if (model === 'one') { const tilt = Math.max(...run.frames.filter(x => x.t > 2).map(x => Math.abs(x.pelvisTilt))); assert.ok(tilt < 6, `her hip is up ${tilt.toFixed(1)}° under the coat (10 stood out as a corner)`); }
  }
  const of = async (model: 'gene' | 'mumi' | 'one') => { const g = await listenBody(model); try { return wornBy(g.mesh).gown; } finally { g.close(); } };
  assert.equal(await of('gene'), 0); assert.ok(await of('mumi') < 0.3, 'a skirt to her knees'); assert.equal(await of('one'), 1); assert.ok(gownOf(0) === 0 && gownOf(9) === 1 && gownOf(1.3) > 0 && gownOf(1.3) < 1);
});

test('a hand by itself has the fingers of one: closed toward its palm, never back; the shapes are from her own hand, and a hand without fingers is left alone', async () => {
  for (const model of ['gene', 'mumi', 'one'] as const) {
    const g = await listenBody(model);
    try {
      const curl = HandCurl.of(g.mesh), rotate = (bone: Bone, q: Quaternion) => { bone.quaternion.multiply(q); }, at = (name: string) => figureBone(g.mesh, [name])!.getWorldPosition(new Vector3());
      assert.deepEqual([...curl.count], [12, 12], model);
      for (const [i, side] of (['左', '右'] as const).entries()) { // ui-zh-ok: MMD bone names inside the model file, not interface text
        const look = (amount: number, shape: keyof typeof HAND_CURL) => { g.mesh.skeleton.pose(); curl.apply(i as 0 | 1, shape, amount, rotate); g.mesh.updateMatrixWorld(true); return { wrist: at(`${side}手首`), root: at(`${side}中指１`), end: at(`${side}中指３`), first: at(`${side}人指１`), last: at(`${side}小指１`) }; }; // ui-zh-ok: MMD bone names inside the model file, not interface text
        const open = look(0, 'fist'), fist = look(1, 'fist'), rest = look(1, 'rest'), back = open.last.clone().sub(open.first).cross(open.root.clone().sub(open.wrist)).multiplyScalar(i ? 1 : -1).normalize(), long = open.root.distanceTo(open.end);
        const down = (x: typeof open) => x.end.clone().sub(open.end).dot(back) / long;
        assert.ok(down(fist) < -0.5, `${model} ${side}: to the palm ${down(fist).toFixed(2)}`); assert.ok(down(rest) < -0.1 && down(rest) > down(fist), `${model} ${side}: a little at rest`); assert.ok(fist.end.distanceTo(fist.wrist) < 0.92 * open.end.distanceTo(open.wrist));
      }
      const last = figureBone(g.mesh, ['左小指３'])!, was = last.name; last.name = 'gone'; const parent = last.parent!; parent.remove(last); // ui-zh-ok: MMD bone names inside the model file, not interface text
      try { const less = HandCurl.of(g.mesh).count; assert.ok(less[0] <= 12 && less[1] === 12); } finally { parent.add(last); last.name = was; }
    } finally { g.close(); }
  }
});
