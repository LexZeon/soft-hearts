// The akimbo (叉腰) on the window engine's real frame loop (docs/claude/2026-12-08-akimbo-plan.md): her figure with the shipped idle, the
// clip layer (WindowClips: the action player, then the body contact) at the mixer's level, on three bodies: the public Gene (the clip as
// authored), the bundled Mumi (an MMD model through the stage's motion conversion) and the bundled One (a VRM through the standard body).
// Each frame records what is drawn: her arms' world turns, each palm's centre (the wrist and the four finger bases) and the hand's direction
// in her waist's frame. `contact: false` plays the same clip without saying which action it is (no contact: the clip as it was).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AnimationClip, Quaternion, Ray, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { parseVmdWith, type VmdDataTransform } from '../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { StageModelProfile } from '../../src/stage/model-profile';
import { StageMotionRetarget } from '../../src/actions/motion-retarget';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowClips, contactBody } from '../../src/unbound/window-mode/window-clips';
import { WindowUnderLayer } from '../../src/unbound/window-mode/window-under-layer';
import { WalkMask } from '../../src/unbound/her/walk-mask';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { UnboundFigure } from '../../src/unbound/figure';
import { HER_ACTION_SPECS } from '../../shared/actions/her-actions';
import { bundledMotionBytes } from './bundled-motions';
import { shippedIdle } from './unbound-idle-stream';
import { geneFigure } from './unbound-gene';
import { windowVrm } from './unbound-vrm';

export type AkimboModel = 'gene' | 'mumi' | 'one';
export const AKIMBO_FRAMES = HER_ACTION_SPECS['hands-on-hips'].durationFrames;
const DEG = 180 / Math.PI;
// ui-zh-ok: MMD bone names inside the model file, not interface text
const ARM = ['左腕', '左ひじ', '左手首', '右腕', '右ひじ', '右手首', '左人指１', '左中指２', '左親指１', '右人指１', '右中指２', '右親指１'];

export interface AkimboFrame {
  t: number;
  /** The clip's source frame (30 fps); -1 before it starts or after it ends. */
  source: number;
  arms: Quaternion[];
  /** (arms: the arm bones and three finger joints a side, world turns) Per side (left, right): the palm's centre (world) and the hand's direction wrist → middle knuckle in 上半身's frame. */
  palms: [Vector3, Vector3];
  hands: [Vector3, Vector3];
  contactWeight: number;
}
export interface AkimboRun {
  frames: AkimboFrame[];
  /** World heights of her hip joints and shoulder joints (standing), the palm's length (wrist → middle knuckle). */
  hipY: number; shoulderY: number; palm: number;
  /** The nearest distance (world) from a point to her body's triangles (arms, neck and head left out), drawn as now. */
  surfaceDistance(point: Vector3, outward?: Vector3): number;
  /** Her waist's middle (world, 上半身), for an outward direction. */
  centre: Vector3;
  close(): void;
}

function clipFor(mesh: SkinnedMesh, transform: VmdDataTransform | undefined): AnimationClip {
  const bytes = bundledMotionBytes('hands-on-hips');
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  const clip = builder.build(vmd, mesh);
  clip.duration = AKIMBO_FRAMES / 30;
  return clip;
}

/** Her figure and window body on `model`, settled; the clip and the mesh the engine drives. */
async function bodyOf(model: AkimboModel) {
  if (model === 'one') {
    const w = await windowVrm(new Uint8Array(readFileSync(new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
    return { mesh: w.standard.mesh, figure: w.figure, clip: clipFor(w.standard.mesh, w.standard.transform),
      frame: (dt: number) => w.body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false }), close: () => w.close() };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, modelPath: model === 'mumi' ? fileURLToPath(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url)) : undefined });
  const idle = await shippedIdle();
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  const mesh = fixture.mesh;
  const transform = model === 'mumi' ? new StageMotionRetarget(mesh, new StageModelProfile(mesh, { reviewed: false }).profile, { reviewed: false }).transform as VmdDataTransform : undefined;
  return { mesh, figure, clip: clipFor(mesh, transform),
    frame: (dt: number) => body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false }, dt), close: () => { body.dispose(); fixture.close(); } };
}

/**
 * The akimbo at `fps`: 0.5 s of her idle, the action, then 0.8 s after it. `yieldAt`: the action gives way (a touch, typing) at this source
 * frame (R29d: smoothly).
 */
export async function runAkimbo(model: AkimboModel, fps: number, options: { contact: boolean; yieldAt?: number; probe?: (bone: (name: string) => Bone, source: number) => void }): Promise<AkimboRun> {
  const b = await bodyOf(model);
  const clips = new WindowClips(b.mesh, () => 0);
  // Wrapped as the app wraps them (out-motions.ts, window-own-life.ts): a wrapper that drops a hook drops it here too (12-09).
  b.figure.setMotionLayer(new WalkMask().over(new WindowUnderLayer([]).over(clips), b.mesh));
  const bone = (name: string) => b.mesh.skeleton.bones.find(x => x.name === name) as Bone;
  const arms = ARM.map(bone);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const anchor = bone('上半身'), wrists = [bone('左手首'), bone('右手首')], bases = ['左', '右'].map(side => ['人指１', '中指１', '薬指１', '小指１'].map(n => bone(side + n)));
  const frames: AkimboFrame[] = [];
  const start = Math.round(0.5 * fps), total = start + Math.round((AKIMBO_FRAMES / 30 + 0.8) * fps);
  let started = false;
  for (let i = 0; i <= total; i++) {
    const dt = i ? 1 / fps : 0;
    if (i === start) started = clips.action.play({ id: `akimbo-${model}-${fps}`, action: options.contact ? 'hands-on-hips' : null, clip: b.clip, mode: 'arms', durationS: AKIMBO_FRAMES / 30 });
    const state = clips.action.getState();
    clips.actionGate = { yield: options.yieldAt !== undefined && state.active && state.sourceFrame >= options.yieldAt, cut: false };
    b.frame(dt);
    b.mesh.updateMatrixWorld(true);
    const after = clips.action.getState(), turn = anchor.getWorldQuaternion(new Quaternion()).invert();
    const palms = [0, 1].map(k => [wrists[k], ...bases[k]].reduce((sum, x) => sum.add(x.getWorldPosition(new Vector3())), new Vector3()).divideScalar(5)) as [Vector3, Vector3];
    const hands = [0, 1].map(k => bases[k][1].getWorldPosition(new Vector3()).sub(wrists[k].getWorldPosition(new Vector3())).applyQuaternion(turn).normalize()) as [Vector3, Vector3];
    frames.push({ t: i / fps, source: after.active ? after.sourceFrame : -1, arms: arms.map(x => x.getWorldQuaternion(new Quaternion())), palms, hands, contactWeight: clips.contact.getState().weight });
    options.probe?.(bone, after.active ? after.sourceFrame : -1);
  }
  if (!started) throw Error('the akimbo did not start');
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const y = (name: string) => bone(name).getWorldPosition(new Vector3()).y;
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const palm = wrists[0].getWorldPosition(new Vector3()).distanceTo(bases[0][1].getWorldPosition(new Vector3()));
  const body = contactBody(b.mesh)!;
  return { frames, hipY: (y('左足') + y('右足')) / 2, shoulderY: (y('左腕') + y('右腕')) / 2, palm,
    centre: anchor.getWorldPosition(new Vector3()),
    surfaceDistance: (point, outward) => surfaceDistance(body.meshes, body.excluded, point, outward), close: () => { clips.dispose(); b.figure.setMotionLayer(null); b.close(); } };
}

/**
 * Nearest distance from `point` to the triangles of `meshes` whose vertices' heaviest bones are not under `excluded`, as drawn now; negative
 * when the point is inside her (a ray from it straight out to `outward` crosses her surface an odd number of times).
 */
function surfaceDistance(meshes: readonly SkinnedMesh[], excluded: readonly object[], point: Vector3, outward?: Vector3): number {
  let best = Infinity, crossings = 0;
  const ray = outward ? new Ray(point.clone(), outward.clone().normalize()) : null, hit = new Vector3();
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), closest = new Vector3();
  for (const mesh of meshes) {
    const g = mesh.geometry, pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    if (!pos || !si || !sw) continue;
    mesh.updateMatrixWorld(true);
    const ok = new Uint8Array(pos.count), placed = new Float32Array(pos.count * 3), v = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      let k0 = -1, w0 = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > w0) { w0 = w; k0 = si.getComponent(i, k); } }
      let out = false; for (let n: { parent: unknown } | null = mesh.skeleton.bones[k0] ?? null; n; n = n.parent as never) if (excluded.includes(n)) { out = true; break; }
      if (out) continue;
      mesh.getVertexPosition(i, v); mesh.localToWorld(v);
      ok[i] = 1;
      placed[i * 3] = v.x; placed[i * 3 + 1] = v.y; placed[i * 3 + 2] = v.z;
    }
    const index = g.index, count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const ia = index ? index.getX(t) : t, ib = index ? index.getX(t + 1) : t + 1, ic = index ? index.getX(t + 2) : t + 2;
      if (!ok[ia] || !ok[ib] || !ok[ic]) continue;
      a.fromArray(placed, ia * 3); b.fromArray(placed, ib * 3); c.fromArray(placed, ic * 3);
      closestOnTriangle(point, a, b, c, closest);
      best = Math.min(best, closest.distanceTo(point));
      if (ray && ray.intersectTriangle(a, b, c, false, hit)) crossings++;
    }
  }
  return crossings % 2 ? -best : best;
}
/** The closest point of triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p: Vector3, a: Vector3, b: Vector3, c: Vector3, out: Vector3): Vector3 {
  const ab = b.clone().sub(a), ac = c.clone().sub(a), ap = p.clone().sub(a);
  const d1 = ab.dot(ap), d2 = ac.dot(ap);
  if (d1 <= 0 && d2 <= 0) return out.copy(a);
  const bp = p.clone().sub(b), d3 = ab.dot(bp), d4 = ac.dot(bp);
  if (d3 >= 0 && d4 <= d3) return out.copy(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return out.copy(a).addScaledVector(ab, d1 / (d1 - d3));
  const cp = p.clone().sub(c), d5 = ab.dot(cp), d6 = ac.dot(cp);
  if (d6 >= 0 && d5 <= d6) return out.copy(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return out.copy(a).addScaledVector(ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return out.copy(b).addScaledVector(c.clone().sub(b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
  return out.copy(a).addScaledVector(ab, v).addScaledVector(ac, w);
}

/** Per frame (from the second), the largest turn of any arm bone from the frame before (°), and R29c's unexpected step (°). */
export function armSteps(frames: readonly AkimboFrame[]): { step: number[]; surprise: number[] } {
  const step: number[] = [], surprise: number[] = [];
  const s = new Quaternion(), l = new Quaternion(), inv = new Quaternion();
  for (let i = 1; i < frames.length; i++) {
    step.push(Math.max(...frames[i].arms.map((q, k) => q.angleTo(frames[i - 1].arms[k]) * DEG)));
    if (i < 2) continue;
    let worst = 0;
    for (let k = 0; k < frames[i].arms.length; k++) {
      s.copy(frames[i].arms[k]).multiply(inv.copy(frames[i - 1].arms[k]).invert());
      l.copy(frames[i - 1].arms[k]).multiply(inv.copy(frames[i - 2].arms[k]).invert());
      worst = Math.max(worst, s.angleTo(l) * DEG);
    }
    surprise.push(worst);
  }
  return { step, surprise };
}
/** Per frame, the palms' largest move from the frame before and its change from the move before (both in palm lengths). */
export function palmSteps(frames: readonly AkimboFrame[], palm: number): { step: number[]; surprise: number[] } {
  const step: number[] = [], surprise: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    step.push(Math.max(...[0, 1].map(k => frames[i].palms[k].distanceTo(frames[i - 1].palms[k]))) / palm);
    if (i >= 2) surprise.push(Math.max(...[0, 1].map(k => frames[i].palms[k].clone().sub(frames[i - 1].palms[k]).sub(frames[i - 1].palms[k].clone().sub(frames[i - 2].palms[k])).length())) / palm);
  }
  return { step, surprise };
}
