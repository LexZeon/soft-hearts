/**
 * Full-screen head stacking (docs/claude/2026-12-15-fullscreen-head-stacking.md): her procedural life, her learned idle and an owner's small
 * head move are three layers on one head, and they stack. Measured on the page's real frame loop (owners → her face over them → the idle
 * layer → her frame), on the bundled public Gene and the bundled Mumi, at 60 and 30 fps, over several seeds of her procedural life.
 *
 * Each layer's share is read by leaving that layer out of an otherwise identical run (same seed, same clock):
 *  - the owner's move: the head with the move against the same run without it, at the end of the move;
 *  - the idle's sway: the head with the idle against the same run without it, every frame while she stands.
 * Stacking means each share is the same whether her procedural life runs or not. Before the fix her life's own small head tilt was read as a
 * deliberate head action (a nod, a beat's tilt: lids-head.ts headHeld), so while it showed the idle's head and neck sway was cut to about half:
 * a 3° tilt took 5–7° off the head. Nothing may jump: each frame's unexpected step (R29c) stays what it is without her life.
 * HEAD_STACKING_REPORT=1 prints the numbers in the record.
 *
 * A VRM whose own range map keeps its eyes from holding a look (One; eye-reach.ts) holds it with the head instead (eye-head.ts holdReach):
 * with her life's look on, its head takes the part of the idle's sway that an MMD model's eyes hold against it (in the eye bones, which
 * this test does not read). That part is the look, not the idle being cut, so on such a model the idle's share may depart by what the
 * same run's eyes held with VRM_EYE_REACH off (within the head's timing, AHEAD_S either side), and by no more: unbounded, the head took the
 * whole of a 39° idle turn (docs/claude/2026-12-15-gaze-follows-real-head.md, follow-up 5).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Quaternion, type Bone, type SkinnedMesh } from 'three';
import { UnboundFigure } from '../src/unbound/figure';
import { UnboundIdleLayer, idleWanted } from '../src/unbound/motion/unbound-idle';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';
import { HerOutFace } from '../src/unbound/her/out-face';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { loadLivelinessForEngine } from '../src/stage';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';
import { standClip, max } from './helpers/unbound-gene';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { faceView } from './helpers/window-face-fixture';
import { heldHead, layFace } from '../src/unbound/her/face-goals';
import { NO_LIFE, withLife } from '../src/unbound/window-mode/window-proc-life';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import type { StandardBody } from '../src/unbound/model/standard-body';
import { VRM_EYE_REACH, holdReachOf } from '../src/unbound/eye-reach';
import { AHEAD_S } from '../src/unbound/eyes-against';

const REPORT = process.env.HEAD_STACKING_REPORT === '1';
const DEG = 180 / Math.PI;
const HOME = { xM: 0, depthM: 3 };
const SECONDS = 13;
/** The owner's small move (her own life's: a glance at you and a little tilt), from MOVE_AT to MOVE_END; its size (deg) as asked. */
const MOVE = { pitch: 0.06, yaw: 0.12, roll: 0.04 }, MOVE_AT = 5, MOVE_END = 7.5;
const MOVE_DEG = Math.hypot(MOVE.pitch, MOVE.yaw, MOVE.roll) * DEG;
/** Seeds of her procedural life (its seed key is her character id): each has her small tilts somewhere in the run. */
const SEEDS = ['face-test', 'seed-a', 'seed-b', 'seed-c'];
/** The bundled models: two MMD bodies (their bones rest unturned, so the same targets turn them alike) and a VRM on its standard skeleton. */
const MODELS: { name: string; kind: 'gene' | 'pmx' | 'vrm'; path?: string }[] = [{ name: 'Gene', kind: 'gene' }, { name: 'Mumi', kind: 'pmx', path: 'assets/bundled/mumi/model.pmx' },
  { name: 'One (VRM)', kind: 'vrm', path: 'assets/bundled/one/one.vrm' }];
/** Her upper body, its upper part, her neck, her head: MMD names, and the VRM's standard slots. */
const CHAIN = ['上半身', '上半身2', '首', '頭'], SLOTS = ['upperBody', 'upperBody2', 'neck', 'head'] as const;
const say = (line: string) => { if (REPORT) console.log(line); };

/** eyes: the look given to her eyes (rad, figure.gazeShown); short: the model's eyes cannot hold a look (eye-reach.ts holdReachOf). */
interface Run { t: number[]; head: Quaternion[]; chain: Quaternion[][]; eyes: { yaw: number; pitch: number }[]; short: boolean }

async function load(model: typeof MODELS[number]): Promise<{ mesh: SkinnedMesh; standard: StandardBody | null; bones: Bone[]; close(): void }> {
  if (model.kind === 'vrm') {
    const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile(model.path!)));
    return { mesh: standard.mesh, standard, bones: SLOTS.map(slot => standard.model.bone(slot)!), close: () => standard.dispose() };
  }
  const fixture = model.kind === 'pmx' ? await loadPmxForTargets(model.path!) : await loadPublicGeneForTargets();
  return { mesh: fixture.mesh, standard: null, bones: CHAIN.map(name => fixture.mesh.skeleton.bones.find(b => b.name === name)!), close: () => fixture.close() };
}

async function run(model: typeof MODELS[number], fps: number, opts: { life: boolean; idle: boolean; move: boolean; seed: string }): Promise<Run> {
  const loaded = await load(model), { mesh, standard, bones } = loaded;
  const reviewed = model.kind === 'gene', measured = measureWindowModel(mesh, standard, reviewed);
  const figure = new UnboundFigure(mesh, HOME);
  if (!standard) figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false);
  figure.setBreath(0.5);
  figure.faceToward({ x: 0, z: 0.55 });
  const shipped = await shippedIdle();
  const idleLayer = new UnboundIdleLayer(async heightM => opts.idle ? createBundledIdle(heightM, shipped, 11) : null);
  idleLayer.attach(figure, figure.heightM);
  await new Promise(resolve => setImmediate(resolve));
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const face = new HerOutFace(random);
  if (opts.life) face.loadLife(await loadLivelinessForEngine());
  face.attach({ body: figure, mesh, profile: measured.profile, painter: measured.painter, reviewed, standard: !!standard, vrm: standard, url: model.path ?? 'gene' });
  const view = faceView({ primary: 'happy', companion: 'comfortable', characterId: opts.seed });
  const out: Run = { t: [], head: [], chain: [], eyes: [], short: holdReachOf(mesh) !== null };
  let lastKey = '', clock = 1_000_000;
  try {
    for (let frame = 0; frame <= Math.round(fps * SECONDS); frame++) {
      const t = frame / fps, dt = frame ? 1 / fps : 0;
      clock += dt * 1000;
      const move = opts.move && t >= MOVE_AT && t < MOVE_END ? MOVE : null, key = JSON.stringify(move);
      if (key !== lastKey) { lastKey = key; face.wrap(idleLayer.wrap(figure)).setPoseTargets({ ...REST_TARGETS, ...(move ? { head: move } : {}) } as PoseTargets); }
      face.setMood(view);
      const faced = face.frame(dt, idleLayer.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, nowMs: clock });
      idleLayer.frame(dt, idleWanted({ performing: faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }));
      figure.frame(dt);
      standard?.present(dt); // a VRM's own skeleton follows the figure's (window-body.ts)
      mesh.updateMatrixWorld(true);
      out.t.push(t);
      out.chain.push(bones.map(b => b.getWorldQuaternion(new Quaternion())));
      out.eyes.push(figure.gazeShown.eyes);
      const chain = out.chain.at(-1)!; out.head.push(chain[1].clone().invert().multiply(chain[3])); // her neck and head, on her upper body
    }
  } finally { face.attach(null); measured.painter?.dispose(); figure.dispose(); loaded.close(); }
  return out;
}

/** The same run with VRM_EYE_REACH off (the eyes, not the head, hold the look against the idle). */
async function eyesHold(model: typeof MODELS[number], fps: number, opts: Parameters<typeof run>[2]): Promise<Run> {
  VRM_EYE_REACH.on = false;
  try { return await run(model, fps, opts); } finally { VRM_EYE_REACH.on = true; }
}
/**
 * Per frame (deg): how much of the idle's sway her eyes held against it with VRM_EYE_REACH off (with the idle against without it, life on),
 * the most within AHEAD_S either side. Zeros for a model whose eyes hold a look themselves.
 */
async function heldByEyes(model: typeof MODELS[number], fps: number, seed: string, short: boolean, frames: number): Promise<number[]> {
  if (!short) return new Array(frames).fill(0);
  const all = await eyesHold(model, fps, { life: true, idle: true, move: true, seed }), bare = await eyesHold(model, fps, { life: true, idle: false, move: true, seed });
  const held = all.eyes.map((e, i) => Math.hypot(e.yaw - bare.eyes[i].yaw, e.pitch - bare.eyes[i].pitch) * DEG), span = Math.round(AHEAD_S * fps);
  return held.map((_, i) => max(held.slice(Math.max(0, i - span), i + span + 1)));
}
/** One layer's share of the head at frame i: how the head is turned with that layer against the same run without it (a world rotation). */
const share = (withIt: Run, without: Run, i: number) => withIt.head[i].clone().multiply(without.head[i].clone().invert());
const frameAt = (r: Run, t: number) => r.t.findIndex(x => x >= t - 1e-9);
/** The largest unexpected step (R29c, deg) of the chain between two times: how far a frame's step departs from the previous one. */
function surprise(r: Run, from: number, to: number): number {
  let worst = 0; const a = new Quaternion(), b = new Quaternion();
  for (let i = 2; i < r.t.length; i++) {
    if (r.t[i] < from || r.t[i] > to) continue;
    for (let k = 0; k < CHAIN.length; k++) {
      a.copy(r.chain[i][k]).multiply(r.chain[i - 1][k].clone().invert());
      b.copy(r.chain[i - 1][k]).multiply(r.chain[i - 2][k].clone().invert());
      worst = Math.max(worst, a.angleTo(b) * DEG);
    }
  }
  return worst;
}

test('who holds her head: a nod or a show does; her procedural life\'s drift and small tilt do not (they stack with the idle\'s sway)', () => {
  const ZERO = { pitch: 0, yaw: 0, roll: 0 }, tilt = { pitch: 0, yaw: 0, roll: -0.05 }; // a 3° tilt of hers
  const face = { expr: {}, exprNamed: {}, head: ZERO, torso: ZERO, gaze: { allowed: true, x: 0, y: 0, pull: 1, eyeYaw: 0, eyePitch: 0, strength: 1 }, softLids: 0 } as unknown as WindowFaceFrame;
  const life = { ...NO_LIFE, active: true, head: tilt };
  const lived = withLife(face, life);
  assert.equal(lived.head.roll, -0.05, 'her tilt is still on her head');
  assert.deepEqual(heldHead(lived), ZERO, 'and holds nothing');
  assert.equal(layFace({ ...REST_TARGETS }, lived).headHeld, undefined, 'the idle keeps all its sway under it');
  const nod = { ...face, head: { pitch: 0.12, yaw: 0, roll: 0 } } as WindowFaceFrame, both = withLife(nod, life);
  assert.ok((layFace({ ...REST_TARGETS }, both).headHeld ?? 0) > 0.9, 'a nod under her tilt still holds her head');
  const shown = withLife(face, { ...life, show: { ...NO_LIFE.show, head: { pitch: 0.12, yaw: 0, roll: 0 } } });
  assert.ok((layFace({ ...REST_TARGETS }, shown).headHeld ?? 0) > 0.9, 'so does a 惊喜 / 害羞 show (a deliberate move that rides her life)');
});

for (const model of MODELS) for (const fps of [60, 30]) {
  test(`full-screen ${model.name}, ${fps} fps: her procedural life, her idle and an owner's small head move stack on every seed; nothing jumps`, async () => {
    const off = { all: await run(model, fps, { life: false, idle: true, move: true, seed: 'off' }), still: await run(model, fps, { life: false, idle: true, move: false, seed: 'off' }),
      bare: await run(model, fps, { life: false, idle: false, move: true, seed: 'off' }) };
    const end = frameAt(off.all, MOVE_END - 0.5), from = frameAt(off.all, 1), lines: string[] = [], failed: string[] = [];
    const check = (ok: boolean, message: string) => { if (!ok) failed.push(message); };
    const ownerOff = share(off.all, off.still, end).angleTo(new Quaternion()) * DEG;
    const idleOff = off.all.t.map((_, i) => share(off.all, off.bare, i));
    const surpriseOff = surprise(off.all, 1, SECONDS);
    assert.ok(Math.abs(ownerOff - MOVE_DEG) < 1, `${model.name}: the owner's move shows at its size without her life (${ownerOff.toFixed(2)}° of ${MOVE_DEG.toFixed(2)}°)`);
    for (const seed of SEEDS) {
      const on = { all: await run(model, fps, { life: true, idle: true, move: true, seed }), still: await run(model, fps, { life: true, idle: true, move: false, seed }),
        bare: await run(model, fps, { life: true, idle: false, move: true, seed }) };
      // The owner's move, with her life on: the same size.
      const ownerOn = share(on.all, on.still, end).angleTo(new Quaternion()) * DEG;
      check(Math.abs(ownerOn - ownerOff) < 0.5, `${model.name} ${seed}: the owner's move with her life ${ownerOn.toFixed(2)}° (without ${ownerOff.toFixed(2)}°)`);
      // The idle's sway, with her life on: the same, every frame she stands (her life's own head moves add to it; they do not cut it).
      const apart = on.all.t.map((_, i) => i < from ? 0 : share(on.all, on.bare, i).angleTo(idleOff[i]) * DEG);
      const idleSize = max(idleOff.slice(from).map(q => q.angleTo(new Quaternion()) * DEG));
      // Measured against what she would show (an allowance of 0.5° and a tenth of the idle's share at that frame: the layers' rotations do not commute exactly).
      const held = await heldByEyes(model, fps, seed, off.all.short, on.all.t.length);
      const over = apart.map((a, i) => a - 0.5 - 0.1 * idleOff[i].angleTo(new Quaternion()) * DEG - held[i]), k = over.reduce((best, v, i) => v > over[best] ? i : best, from), worstOver = over[k], worst = apart[k], at = on.all.t[k];
      check(idleSize > 2, `${model.name}: the idle sways her head (${idleSize.toFixed(2)}°)`);
      check(worstOver <= 0, `${model.name} ${seed}: her idle's sway under her life departs ${worst.toFixed(2)}° at ${at.toFixed(2)} s from without it (its share there ${(idleOff[k].angleTo(new Quaternion()) * DEG).toFixed(2)}°, held by the eyes ${held[k].toFixed(2)}°)`);
      // Her life shows (it moves her head), and nothing jumps.
      const lifeShows = max(on.all.t.map((_, i) => i < from ? 0 : on.all.head[i].angleTo(off.all.head[i]) * DEG));
      check(lifeShows > 0.3, `${model.name} ${seed}: her life moves her head (${lifeShows.toFixed(2)}°)`);
      const surpriseOn = surprise(on.all, 1, SECONDS), limit = fps === 60 ? 0.5 : 1.0;
      check(surpriseOn < Math.max(limit, surpriseOff * 1.5), `${model.name} ${seed}: unexpected step ${surpriseOn.toFixed(3)}° (without her life ${surpriseOff.toFixed(3)}°)`);
      lines.push(`${seed}: owner ${ownerOn.toFixed(2)}° idle apart at most ${max(apart).toFixed(3)}° (worst over its allowance ${worstOver.toFixed(3)}°) life ${lifeShows.toFixed(2)}° surprise ${surpriseOn.toFixed(3)}°`);
    }
    say(`  ${model.name} ${fps} fps · owner without life ${ownerOff.toFixed(2)}° (asked ${MOVE_DEG.toFixed(2)}°) · idle size ${max(idleOff.slice(from).map(q => q.angleTo(new Quaternion()) * DEG)).toFixed(2)}° · surprise without life ${surpriseOff.toFixed(3)}° · ` + lines.join(' · '));
    assert.deepEqual(failed, []);
  });
}
