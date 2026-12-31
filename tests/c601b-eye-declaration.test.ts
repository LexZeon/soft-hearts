// Codex T-1550 (2026-12-19, research on the bridge, read only), the follow-up to DeepSeek c601 #3 (docs/claude/2026-12-19-deepseek-c601-fixes.md
// "后续"): which wins when where an eye sits and what the model declares it to be disagree.
//  - A VRM mapping only one eye: its standard skeleton keeps a stand-in bone about 32 mm out on the other side. Her body sense counted it as an
//    eye, so bringing an eye to the lens with the camera on that side picked the stand-in (an empty place on her face). Now a stand-in is never
//    an eye: the model is one-eyed and the lens gets its real eye (model/eye-slots.ts FigureEyes).
//  - What an eye is (which bone turns as which eye, its inner and outer ranges, how much the head takes over) stays the model's declaration:
//    the same declaration at another place turns exactly the same way, and a right-sided bone declared left turns as the author's left eye.
// Rewritten from Codex's probe: a synthetic VRM 1.0 (inner 10°, outer 90°) whose humanoid eye fields are rewritten in memory, through the
// figure's real frame loop at 30 fps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Euler, Quaternion, Scene, Vector3 } from 'three';
import { vrmWithEyes as vrmWith, type EyePick as Pick } from './helpers/eye-declaration-vrm';
import { inertTextures } from './helpers/unbound-vrm';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { loadFigureBody } from '../src/unbound/model/figure-body';
import { UnboundFigure, UNITS_PER_M as U } from '../src/unbound/figure';
import { CLEAR_SIDE_M, eyePlacement, placedEyes } from '../src/unbound/model/eye-slots';
import { eyeLineNow } from '../src/unbound/motion/eye-line';
import { faceTurnSeen } from '../shared/unbound/arrival/screen-frame';
import { eyePoint } from '../src/unbound/motion/lens-align';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { PEEK_LENS } from '../src/unbound/director/peek-lens';
import { planPeek, NEUTRAL_MOOD } from '../shared/unbound/director';

const DEG = 180 / Math.PI;
interface Run { headYaw: number[]; eyeYaw: (number | null)[][]; oneEye: string | null; eyes: { left: unknown; right: unknown }; picks: { x: number; aim: string; point: unknown }[]; swap: boolean | null }
/** 132 frames at 30 fps: a look 20° to her left (eased in over 24 frames), then 20° to her right; the head's and each mapped eye's yaw (degrees). */
async function run(left: Pick, right: Pick): Promise<Run> {
  const bytes = vrmWith(left, right);
  const loaded = await loadFigureBody('memory.vrm', async () => { throw new Error('not MMD'); }, undefined, () => parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false }));
  const body = loaded.standard!, mesh = loaded.mesh, figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 });
  try {
    const head = body.model.bone('head')!, eyes = [body.model.bone('eyeLeft'), body.model.bone('eyeRight')];
    const turn = (b: Bone) => mesh.getWorldQuaternion(new Quaternion()).invert().multiply(b.getWorldQuaternion(new Quaternion()));
    figure.frame(0); body.present(0);
    const rest = [head, ...eyes].map(b => (b ? turn(b).invert() : null));
    const out: Run = { headYaw: [], eyeYaw: [], oneEye: null, eyes: { left: null, right: null }, picks: [], swap: null };
    const yaw = (q: Quaternion) => new Euler().setFromQuaternion(q, 'YXZ').y * DEG;
    for (let f = 0; f < 132; f++) {
      const eased = (1 - Math.cos(Math.PI * Math.min(((f % 66) + 1) / 24, 1))) / 2, y = f < 66 ? eased * 20 : 20 - 40 * eased;
      const h = { yaw: (y * 0.3) / DEG, pitch: 0, roll: 0 };
      figure.setPoseTargets({ ...REST_TARGETS, eyes: { yaw: y / DEG, pitch: 0 }, head: h, eyesUnder: { head: h, neck: REST_TARGETS.torso, torso: REST_TARGETS.torso } });
      figure.frame(1 / 30, 0);
      body.present(0);
      const headTurn = turn(head).multiply(rest[0]!);
      out.headYaw.push(yaw(headTurn));
      out.eyeYaw.push(eyes.map((e, i) => (e ? yaw(headTurn.clone().invert().multiply(turn(e).multiply(rest[i + 1]!))) : null)));
    }
    const sense = figure.sense!;
    out.oneEye = sense.oneEye ?? null; out.eyes = sense.eyes;
    out.swap = (figure as unknown as { eyeSet: { placement: { swap: boolean } | null } }).eyeSet.placement?.swap ?? null;
    for (const x of [-0.15, 0.15]) {
      const world = { home: { x: 0, z: 0 }, lens: { camera: { x, y: 1.55, z: 1 }, axis: { x: 0, y: 0, z: -1 } } };
      const plan = { ...planPeek(NEUTRAL_MOOD, () => 0.5), otherEye: false };
      const show = PEEK_LENS.begin({ type: 'start', plan, id: 'synthetic' } as never, world as never, sense) as unknown as { phase: string; eye: 'left' | 'right'; next: (...a: unknown[]) => unknown };
      for (let k = 0; k < 80 && show.phase === 'notice'; k++) show.next(1 / 30, world, sense, figure);
      out.picks.push({ x, aim: show.eye, point: eyePoint(sense.eyes, show.eye) });
    }
    return out;
  } finally { figure.dispose(); }
}

test('a VRM mapping only its right eye is one-eyed: bringing an eye to the lens never picks the stand-in on her left (camera on either side)', async () => {
  const r = await run('-', 'R');
  assert.equal(r.oneEye, 'right', 'one-eyed, its real eye on her right');
  assert.equal(r.eyes.left, null, 'the stand-in is no eye she has');
  for (const pick of r.picks) {
    assert.equal(pick.aim, 'right', `camera at x ${pick.x}: the lens gets her real eye (before: the stand-in when the camera is on her left)`);
    assert.ok(pick.point, `camera at x ${pick.x}: that eye has a place`);
  }
});

test('what an eye is stays the model\'s declaration: the same declaration at another place turns the same way; declared left or right turns differently', async () => {
  const declaredLeftOnRight = await run('R', '-'), declaredLeftOnLeft = await run('L', '-'), declaredRight = await run('-', 'R');
  // Motion: the same declaration at either place, frame for frame (the body sense putting the eye on the side it sits on changes nothing here).
  for (let f = 0; f < 132; f++) {
    assert.ok(Math.abs(declaredLeftOnRight.headYaw[f] - declaredLeftOnLeft.headYaw[f]) < 1e-6, `F${f} head ${declaredLeftOnRight.headYaw[f]} / ${declaredLeftOnLeft.headYaw[f]}`);
    assert.ok(Math.abs(declaredLeftOnRight.eyeYaw[f][0]! - declaredLeftOnLeft.eyeYaw[f][0]!) < 1e-6, `F${f} eye`);
  }
  // Declared left: a look to her left is outward (90°), the head takes little; declared right: inward (10°), the head takes more (Codex: 14.02° / 25.71°).
  const left65 = declaredLeftOnRight.headYaw[65], right65 = declaredRight.headYaw[65];
  assert.ok(Math.abs(left65 - 14.02) < 0.05 && Math.abs(right65 - 25.71) < 0.05, `F65 head yaw: declared left ${left65.toFixed(3)}°, declared right ${right65.toFixed(3)}°`);
  // The body sense still puts that eye on the side it sits on (her head frame faces forward: DeepSeek c601 #3) and keeps it one-eyed.
  assert.equal(declaredLeftOnRight.oneEye, 'right');
  assert.equal(declaredLeftOnLeft.oneEye, 'left');
});

test('two eyes declared the other way round: motion by declaration, her head frame by place; an eye on her middle keeps its declared side', async () => {
  const swapped = await run('R', 'L'), straight = await run('L', 'R');
  assert.equal(swapped.swap, true, 'the frame puts them back');
  assert.equal(straight.swap, false);
  const middle = await run('C', '-');
  assert.equal(middle.oneEye, 'left', 'on her middle: its declaration keeps the side');
});

test('one eye near her middle on the side its name does not say: its name keeps the side, and her head frame still faces forward', () => {
  for (const yaw of [0, 0.6]) for (const [name, xMm] of [['left', -2], ['right', 2], ['left', -4], ['right', 4]] as const) {
    const scene = new Scene(), head = new Bone();
    head.position.set(0, 1.5 * U, 0); head.rotation.y = yaw; scene.add(head); scene.updateMatrixWorld(true);
    const p = head.localToWorld(new Vector3((xMm / 1000) * U, 0, 0.1 * U)).divideScalar(U), eye = { x: p.x, y: p.y, z: p.z };
    const named = name === 'left' ? { left: eye, right: null } : { left: null, right: eye };
    const placement = eyePlacement(named, name, head, U)!, read = placedEyes(named, name, head, U, placement);
    const clear = Math.abs(xMm) / 1000 >= CLEAR_SIDE_M, sits = xMm > 0 ? 'left' : 'right';
    assert.equal(placement.side, clear ? sits : name, `${name} at ${xMm} mm: ${clear ? 'its place' : 'its name'} decides`);
    const line = eyeLineNow({ eyes: read.eyes, ...read.one })!;
    assert.ok(Math.abs(faceTurnSeen(line)! - yaw) < 1e-9, `${name} at ${xMm} mm, yaw ${yaw}: her face turn ${faceTurnSeen(line)}`);
  }
});
