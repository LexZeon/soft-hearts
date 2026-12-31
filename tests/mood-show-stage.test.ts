/**
 * 心情看得出来 on her real body (docs/claude/2026-12-23-mood-show.md): the small window's own frame loop on the three bundled models, before and
 * after. It is seen, nothing jumps, her feet and her hands stay as they were; and shoulders on made-up skeletons, for models a user brings.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Bone, Quaternion, Vector3, type SkinnedMesh } from 'three';
import { setStanceOn } from '../shared/behaviors/stance';
import { handsRun, type HandsFrame } from '../scripts/dev/hand-in-hem/run';
import { cardOf, HURT_MODELS, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { footDrift, unexpected } from '../scripts/dev/i292-standing/stats';
import { Shoulders } from '../src/unbound/shoulders';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { sceneView, type SceneName } from './helpers/mood-show-scene';

const DEG = 180 / Math.PI, HEAD = 5; // STAND_TRACKED
afterEach(() => setMoodShowOn(false));
/** Calm, the state from 2 s, calm again from 13 s. */
async function run(model: HurtModel, scene: SceneName, on: boolean, fps = 30): Promise<HandsFrame[]> {
  setMoodShowOn(on); setStanceOn(true);
  const calm = sceneView(cardOf(model), 'calm', `stage-${model}`), view = sceneView(cardOf(model), scene, `stage-${model}`);
  try { return await handsRun(model, fps, { seconds: 18, view: t => t < 2 || t > 13 ? calm : view }, { every: 1 }); } finally { setMoodShowOn(false); }
}
const shown = (f: readonly HandsFrame[]) => f.filter(x => x.t > 5 && x.t < 13);
const mean = (f: readonly HandsFrame[], of: (x: HandsFrame) => number) => shown(f).reduce((s, x) => s + of(x), 0) / shown(f).length;
const headSpeed = (f: readonly HandsFrame[], fps: number) => { let v = 0; for (let i = 1; i < f.length; i++) if (f[i].t > 1) v = Math.max(v, f[i].turns[HEAD].angleTo(f[i - 1].turns[HEAD]) * DEG * fps); return v; };

const SEEN: Record<string, (before: HandsFrame[], after: HandsFrame[]) => boolean> = {
  sad: (b, a) => mean(a, f => f.headPitch) > mean(b, f => f.headPitch) + 10,
  bored: (b, a) => mean(a, f => Math.abs(f.headTilt)) > mean(b, f => Math.abs(f.headTilt)) + 2.5,
  shy: (b, a) => mean(a, f => f.headPitch) > mean(b, f => f.headPitch) + 6 && Math.abs(mean(a, f => f.headYaw) - mean(b, f => f.headYaw)) > 5,
};
for (const model of HURT_MODELS) for (const scene of ['sad', 'bored', 'shy'] as const) test(`${model}, ${scene}: seen on her body, in and out in one move; feet and hands as they were`, async () => {
  const before = await run(model, scene, false), after = await run(model, scene, true);
  assert.ok(SEEN[scene](before, after), `pitch ${mean(before, f => f.headPitch).toFixed(1)} → ${mean(after, f => f.headPitch).toFixed(1)}, yaw ${mean(before, f => f.headYaw).toFixed(1)} → ${mean(after, f => f.headYaw).toFixed(1)}`);
  assert.ok(unexpected(after.filter(f => f.t > 1)).worst < unexpected(before.filter(f => f.t > 1)).worst + 0.06, `unexpected step ${unexpected(after.filter(f => f.t > 1)).worst.toFixed(3)}°`);
  assert.ok(headSpeed(after, 30) < 75, `head ${headSpeed(after, 30).toFixed(0)}°/s`);
  assert.ok(Math.abs(footDrift(after) - footDrift(before)) < 0.5, 'her feet stay where they were');
  const hands = (f: HandsFrame[], of: (h: NonNullable<HandsFrame['hands']>) => number) => Math.max(...shown(f).filter(x => x.hands).map(x => of(x.hands!)));
  assert.ok(hands(after, h => h.gap) < hands(before, h => h.gap) + 2 && Math.max(hands(after, h => h.left.deep), hands(after, h => h.right.deep)) < 1, 'her hands stay together and outside her clothes');
  for (const f of after) assert.ok(Math.abs(f.headYaw) < 62 && f.headPitch < 40, 'her face stays to be seen');
});

test('30 and 60 frames a second draw the same', async () => {
  const a = await run('mumi', 'sad', true), b = await run('mumi', 'sad', true, 60);
  assert.ok(Math.abs(mean(a, f => f.headPitch) - mean(b, f => f.headPitch)) < 0.6 && Math.abs(headSpeed(a, 30) - headSpeed(b, 60)) < 4);
  assert.ok(unexpected(b.filter(f => f.t > 1)).worst < 0.2);
});

/** A skeleton as a user may bring it: other names and lengths, the arm behind a helper bone, the clip's pose in it. */
function made(shoulderName: string | null) {
  const bone = (name: string, parent: Bone | null, at: [number, number, number]) => { const b = new Bone(); b.name = name; b.position.set(...at); parent?.add(b); return b; };
  const root = bone('root', null, [0, 0, 0]), chest = bone('Chest', root, [0, 1.2, 0]), head = bone('Head', chest, [0, 0.35, 0]), bones = [root, chest, head];
  chest.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.12);
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const top = shoulderName ? bone(`${side}${shoulderName}`, chest, [0.03 * s, 0.2, 0]) : chest, helper = bone(`${side}Helper`, top, [0.05 * s, 0, 0]), arm = bone(`${side}Arm`, helper, [0.06 * s, 0, 0]), wrist = bone(`${side}Wrist`, arm, [0.5 * s, 0, 0]);
    arm.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), -1.2 * s); bones.push(helper, arm, wrist); if (shoulderName) bones.push(top);
  }
  root.updateMatrixWorld(true);
  return { root, mesh: { skeleton: { bones } } as unknown as SkinnedMesh, at: (name: string) => { const b = bones.find(x => x.name === name)!; return { p: b.getWorldPosition(new Vector3()), q: b.getWorldQuaternion(new Quaternion()) }; } };
}
function shrug(m: ReturnType<typeof made>, goal: { up: number; forward: number }) {
  const s = new Shoulders(m.mesh); s.set(goal); for (let i = 0; i < 240 * 3; i++) s.advance(1 / 240);
  s.apply((b, r) => b.quaternion.multiply(r), (b, out) => { out.identity(); for (let x = b.parent; x; x = x.parent) out.premultiply(x.quaternion); return out; });
  m.root.updateMatrixWorld(true); return s;
}
test('shoulders on any skeleton: both go up as far as asked, the arms only ride along; none without a shoulder bone', () => {
  const was = made('Shoulder'), now = made('Shoulder'), tall = 1.55 * 1.14; shrug(now, { up: 0.01, forward: 0.008 });
  for (const side of ['Left', 'Right']) {
    const a = was.at(`${side}Arm`), b = now.at(`${side}Arm`), w = now.at(`${side}Wrist`).p.sub(was.at(`${side}Wrist`).p), moved = b.p.clone().sub(a.p);
    assert.ok(moved.y > 0.007 * tall && moved.y < 0.012 * tall, `${side} up ${moved.y / tall}`); assert.ok(moved.z > 0.005 * tall, `${side} forward ${moved.z / tall}`);
    assert.ok(a.q.angleTo(b.q) * DEG < 0.1, 'the arm keeps its pose'); assert.ok(w.distanceTo(moved) < 1e-3, 'her hand rides along: what is together stays together');
  }
  const none = made(null), bare = made(null); const s = shrug(bare, { up: 0.01, forward: 0.01 });
  assert.ok(bare.at('LeftArm').p.distanceTo(none.at('LeftArm').p) < 1e-9); assert.ok(s);
});
test('shoulders at rest cost nothing and change nothing', () => { const m = made('Shoulder'), s = shrug(m, { up: 0, forward: 0 }); assert.ok(s.idle); assert.ok(m.at('LeftArm').q.angleTo(made('Shoulder').at('LeftArm').q) < 1e-9); });
