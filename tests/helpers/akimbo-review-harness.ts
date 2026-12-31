// Review harness for task AKIMBO (not part of the app): the window engine's real frame loop on the bundled models, with the akimbo
// action (and its body contact) at the mixer's level, recording more than the shipped helper does: the palm's side, the elbows, the
// fingers, the action's and the contact's weights, and the exact frame where an interruption happens. Built from
// tests/helpers/akimbo-run.ts so it runs the same body, idle and clip.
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
import { bodyContactFor, bodyContactWeight, HER_ACTION_SPECS } from '../../shared/actions';
import { buildHandRig, type HandRig } from '../../src/initiative/hand-rig';
import { waistMeasures } from '../../src/initiative/waist-measure';
import { bundledMotionBytes } from './bundled-motions';
import { shippedIdle } from './unbound-idle-stream';
import { geneFigure } from './unbound-gene';
import { windowVrm } from './unbound-vrm';

export type ReviewModel = 'gene' | 'mumi' | 'one';
export const AKIMBO_FRAMES = HER_ACTION_SPECS['hands-on-hips'].durationFrames;
const DEG = 180 / Math.PI;
// ui-zh-ok: MMD bone names inside the model file, not interface text
const ARM = ['左腕', '左ひじ', '左手首', '右腕', '右ひじ', '右手首', '左人指１', '左中指２', '左親指１', '右人指１', '右中指２', '右親指１'];

export interface ReviewFrame {
  i: number;
  t: number;
  /** The clip's source frame (30 fps); -1 before it starts or after it ends. */
  source: number;
  active: boolean;
  actionWeight: number;
  contactWeight: number;
  /** The contact envelope alone (before × the action's weight). */
  envelope: number;
  arms: Quaternion[];
  palms: [Vector3, Vector3];
  hands: [Vector3, Vector3];
  /** The palm's own normal (rest palm turned by the wrist), world. */
  palmNormals: [Vector3, Vector3];
  elbows: [Vector3, Vector3];
  /** Each side's four finger bases (world). */
  fingerBases: [Vector3[], Vector3[]];
  /** Each side's four finger tips (world). */
  fingerTips: [Vector3[], Vector3[]];
  /** Each side's thumb tip (its tip bone, or its last joint carried on by 0.85 of the last segment as that joint carries it; world). */
  thumbTips: [Vector3, Vector3];
  /** Each side's thumb from its first joint to its tip, in her upper body's frame (as `hands`; +z forward), unit. */
  thumbs: [Vector3, Vector3];
  /** Each side's four fingers' middle joints (joint 2, joint 3; world). */
  fingerMids: [Vector3[][], Vector3[][]];
  /** The centre of the waist frame (上半身 origin), world. */
  centre: Vector3;
  /** Outward unit vector on each side in the waist frame, world. */
  out: [Vector3, Vector3];
  /** The same in her upper body's own frame (上半身 local, as `hands` and `thumbs` are; AKIMBO5 F27). */
  outLocal: [Vector3, Vector3];
  torso: number;
  hipY: number;
  /**
   * Only on the frames `surfaceAt` picks: how far each part of the hands is off her surface as drawn on that very frame (palm lengths;
   * negative: inside her). A tip bone the model lacks is the last joint carried on by 0.85 of the last segment, as that joint carries it.
   */
  surface?: { palms: [number, number]; bases: [number[], number[]]; tips: [number[], number[]]; thumbs: [number, number]; mids: [number[][], number[][]] };
  /** How many times her waist had been measured in this process when the frame was done (waist-measure.ts waistMeasures). */
  measures: number;
}

export interface ReviewRun {
  frames: ReviewFrame[];
  mesh: SkinnedMesh;
  clips: WindowClips;
  rigs: [HandRig, HandRig];
  /** World heights of her hip joints and shoulder joints (standing), the palm's length (wrist → middle knuckle). */
  hipY: number;
  shoulderY: number;
  palm: number;
  centre: Vector3;
  surfaceDistance(point: Vector3, outward?: Vector3): number;
  /** The closest point on her body (excluded bones left out) to `point`, world. */
  closest(point: Vector3): Vector3;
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

async function bodyOf(model: ReviewModel) {
  // A dev probe may name another VRM (REVIEW_VRM, read only) in One's place.
  if (model === 'one') {
    const w = await windowVrm(new Uint8Array(readFileSync(process.env.REVIEW_VRM ?? new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
    return { mesh: w.standard.mesh, figure: w.figure, clip: () => clipFor(w.standard.mesh, w.standard.transform),
      frame: (dt: number) => w.body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false }), close: () => w.close() };
  }
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, modelPath: model === 'mumi' ? fileURLToPath(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url)) : undefined });
  const idle = await shippedIdle();
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  const mesh = fixture.mesh;
  const transform = model === 'mumi' ? new StageMotionRetarget(mesh, new StageModelProfile(mesh, { reviewed: false }).profile, { reviewed: false }).transform as VmdDataTransform : undefined;
  return { mesh, figure, clip: () => clipFor(mesh, transform),
    frame: (dt: number) => body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false }, dt), close: () => { body.dispose(); fixture.close(); } };
}

export interface ReviewOptions {
  contact: boolean;
  /** 0.5–1, as the action player takes it. */
  rate?: number;
  /** The source frame at which the action gate yields (a touch, typing). */
  yieldAt?: number;
  /** The source frame at which `stopAll()` is called while the window is visible (a cut, not the smooth yield). */
  stopAt?: number;
  /** One frame of this many seconds at this loop index (a throttled window coming back). */
  longDt?: { at: number; dt: number };
  /** Start the same action a second time once the first is over (a new id). */
  replay?: boolean;
  /** Extra seconds after the clip to keep recording. */
  afterS?: number;
  /**
   * The frames on which to measure the hands against her surface while she is drawn so (ReviewFrame.surface). Measuring after the run
   * compares every frame with her last pose: she sways in the world while the hand rides her, so that reads a drift that is not there.
   */
  surfaceAt?: (frame: ReviewFrame) => boolean;
  /**
   * Her waist measured ahead, as the window does (window-clips.ts): the clips get an idle schedule whose tasks run between frames, as a
   * page's idle callbacks do. Without it there is no idle in node and the action's first frame measures on the spot.
   */
  measureAhead?: boolean;
  /** Called after each frame with the live layer (for tests that poke at bones), and her surface as drawn on that frame. */
  probe?: (frame: ReviewFrame, bone: (name: string) => Bone, surface: { distance(point: Vector3, outward?: Vector3): number; closest(point: Vector3): Vector3 },
    clips: WindowClips) => void;
}

export async function runReview(model: ReviewModel, fps: number, options: ReviewOptions): Promise<ReviewRun> {
  const b = await bodyOf(model);
  const rate = Math.min(1, Math.max(0.5, options.rate ?? 1));
  const clip = b.clip();
  const idleTasks: (() => void)[] = [];
  const clips = new WindowClips(b.mesh, () => 0, options.measureAhead ? task => { idleTasks.push(task); return () => { idleTasks.length = 0; }; } : null);
  // Wrapped as the app wraps them (out-motions.ts, window-own-life.ts): a wrapper that drops a hook drops it here too (12-09).
  b.figure.setMotionLayer(new WalkMask().over(new WindowUnderLayer([]).over(clips), b.mesh));
  const bone = (name: string) => b.mesh.skeleton.bones.find(x => x.name === name) as Bone;
  const arms = ARM.map(bone);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const anchor = bone('上半身'), wrists = [bone('左手首'), bone('右手首')], elbows = [bone('左ひじ'), bone('右ひじ')];
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const bases = [0, 1].map(k => ['人指１', '中指１', '薬指１', '小指１'].map(n => bone((k ? '右' : '左') + n)));
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const tips = [0, 1].map(k => ['人指先', '中指先', '薬指先', '小指先'].map(n => bone((k ? '右' : '左') + n)));
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const lastJoints = [0, 1].map(k => ['人指', '中指', '薬指', '小指'].map(n => [bone((k ? '右' : '左') + n + '２'), bone((k ? '右' : '左') + n + '３')]));
  /**
   * A finger's tip, world: its tip bone, or its last joint carried on by 0.85 of the last segment as that joint carries it (its own
   * turn too, as its mesh turns: round 7, Mumi's thumb curled at its last joint while the tip carried on straight read it 0.18 palm lengths
   * from where its mesh is; the bones rest unturned, so the segment is the joint's own offset from its parent).
   */
  const carriedOn = (last: Bone) => last.localToWorld(last.position.clone().multiplyScalar(0.85));
  const tipOf = (k: number, j: number): Vector3 => {
    if (tips[k][j]) return tips[k][j].getWorldPosition(new Vector3());
    const [two, three] = lastJoints[k][j];
    if (!two || !three) return new Vector3(NaN, NaN, NaN);
    return carriedOn(three);
  };
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const thumbTipBones = [0, 1].map(k => bone((k ? '右' : '左') + '親指先'));
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const thumbJoints = [0, 1].map(k => [bone((k ? '右' : '左') + '親指１'), bone((k ? '右' : '左') + '親指２')]);
  /** A thumb's tip, world: its tip bone, or its last joint carried on by 0.85 of the last segment as above (Mumi has no thumb tip bone). */
  const thumbOf = (k: number): Vector3 => {
    if (thumbTipBones[k]) return thumbTipBones[k].getWorldPosition(new Vector3());
    const [one, two] = thumbJoints[k];
    if (!one || !two) return new Vector3(NaN, NaN, NaN);
    return carriedOn(two);
  };
  const surfaceBody = contactBody(b.mesh)!;
  let palmLength = 0;
  const rigs: [HandRig, HandRig] = [buildHandRig(b.mesh, { side: 'left' })!, buildHandRig(b.mesh, { side: 'right' })!];
  const outs: [Vector3, Vector3] = [rigs[0].out.clone(), rigs[1].out.clone()];
  const frames: ReviewFrame[] = [];
  const start = Math.round(0.5 * fps), after = options.afterS ?? 0.8;
  const total = start + Math.round(((AKIMBO_FRAMES / 30 / rate) * (options.replay ? 2 : 1) + after) * fps);
  let started = false, replayed = false, stopped = false;
  for (let i = 0; i <= total; i++) {
    const dt = i ? (options.longDt && options.longDt.at === i ? options.longDt.dt : 1 / fps) : 0;
    for (const task of idleTasks.splice(0)) task(); // between frames: the page is idle
    if (i === start || (options.replay && replayed === false && i > start && !clips.action.active)) {
      if (i !== start) replayed = true;
      if (clips.action.play({ id: `review-${model}-${fps}-${i}`, action: options.contact ? 'hands-on-hips' : null, clip, mode: 'arms',
        durationS: AKIMBO_FRAMES / 30, rate })) started = true;
    }
    const state = clips.action.getState();
    if (options.yieldAt !== undefined && state.active && state.sourceFrame >= options.yieldAt) clips.actionGate = { yield: true, cut: false };
    if (options.stopAt !== undefined && state.active && state.sourceFrame >= options.stopAt && !stopped) { stopped = true; clips.stopAll(); }
    b.frame(dt);
    b.mesh.updateMatrixWorld(true);
    const after2 = clips.action.getState(), turn = anchor.getWorldQuaternion(new Quaternion()).invert();
    const palm = (k: number) => [wrists[k], ...bases[k]].reduce((sum, x) => sum.add(x.getWorldPosition(new Vector3())), new Vector3()).divideScalar(5);
    const palms = [palm(0), palm(1)] as [Vector3, Vector3];
    const hands = [0, 1].map(k => bases[k][1].getWorldPosition(new Vector3()).sub(wrists[k].getWorldPosition(new Vector3())).applyQuaternion(turn).normalize()) as [Vector3, Vector3];
    const palmNormals = [0, 1].map(k => rigs[k].restPalm.clone().applyQuaternion(wrists[k].getWorldQuaternion(new Quaternion())).normalize()) as [Vector3, Vector3];
    const centre = anchor.getWorldPosition(new Vector3());
    const hipY = (bone('左足').getWorldPosition(new Vector3()).y + bone('右足').getWorldPosition(new Vector3()).y) / 2;
    const shoulderY = (bone('左腕').getWorldPosition(new Vector3()).y + bone('右腕').getWorldPosition(new Vector3()).y) / 2;
    const outWorld = outs.map((o, k) => o.clone().applyQuaternion(anchor.getWorldQuaternion(new Quaternion())).normalize()) as [Vector3, Vector3];
    const frame: ReviewFrame = { i, t: i / fps, source: after2.active ? after2.sourceFrame : -1, active: after2.active,
      actionWeight: after2.weight, contactWeight: clips.contact.getState().weight,
      envelope: options.contact ? bodyContactWeight(bodyContactFor('hands-on-hips')!, after2.sourceFrame) : 0,
      // World turns of the arm bones and three finger joints, as the shipped helper records them.
      arms: arms.map(x => x.getWorldQuaternion(new Quaternion())), palms, hands, palmNormals,
      elbows: [elbows[0].getWorldPosition(new Vector3()), elbows[1].getWorldPosition(new Vector3())],
      fingerBases: [bases[0].map(x => x.getWorldPosition(new Vector3())), bases[1].map(x => x.getWorldPosition(new Vector3()))],
      fingerTips: [[0, 1, 2, 3].map(j => tipOf(0, j)), [0, 1, 2, 3].map(j => tipOf(1, j))],
      thumbTips: [thumbOf(0), thumbOf(1)],
      thumbs: [0, 1].map(k => thumbOf(k).sub(thumbJoints[k][0]?.getWorldPosition(new Vector3()) ?? new Vector3(NaN, NaN, NaN)).applyQuaternion(turn).normalize()) as [Vector3, Vector3],
      fingerMids: [0, 1].map(k => lastJoints[k].map(([two, three]) => [
        two ? two.getWorldPosition(new Vector3()) : new Vector3(NaN, NaN, NaN),
        three ? three.getWorldPosition(new Vector3()) : new Vector3(NaN, NaN, NaN)])) as [Vector3[][], Vector3[][]],
      centre, out: outWorld, outLocal: [outs[0].clone(), outs[1].clone()], torso: shoulderY - hipY, hipY, measures: waistMeasures() };
    if (options.surfaceAt?.(frame)) {
      palmLength ||= wrists[0].getWorldPosition(new Vector3()).distanceTo(bases[0][1].getWorldPosition(new Vector3()));
      const off = (p: Vector3, k: number) => surfaceDistance(surfaceBody.meshes, surfaceBody.excluded, p, outWorld[k]) / palmLength;
      frame.surface = { palms: [off(palms[0], 0), off(palms[1], 1)], bases: [frame.fingerBases[0].map(p => off(p, 0)), frame.fingerBases[1].map(p => off(p, 1))],
        tips: [frame.fingerTips[0].map(p => off(p, 0)), frame.fingerTips[1].map(p => off(p, 1))],
        thumbs: [off(frame.thumbTips[0], 0), off(frame.thumbTips[1], 1)],
        mids: [frame.fingerMids[0].map(pair => pair.map(p => off(p, 0))), frame.fingerMids[1].map(pair => pair.map(p => off(p, 1)))] };
    }
    frames.push(frame);
    options.probe?.(frame, bone, { distance: (point, outward) => surfaceDistance(surfaceBody.meshes, surfaceBody.excluded, point, outward),
      closest: point => closestPoint(surfaceBody.meshes, surfaceBody.excluded, point) }, clips);
  }
  if (!started) throw Error('the akimbo did not start');
  const body = contactBody(b.mesh)!;
  const y = (name: string) => bone(name).getWorldPosition(new Vector3()).y;
  const palm = wrists[0].getWorldPosition(new Vector3()).distanceTo(bases[0][1].getWorldPosition(new Vector3()));
  return { frames, mesh: b.mesh, clips, rigs, hipY: (y('左足') + y('右足')) / 2, shoulderY: (y('左腕') + y('右腕')) / 2, palm,
    centre: anchor.getWorldPosition(new Vector3()),
    surfaceDistance: (point, outward) => surfaceDistance(body.meshes, body.excluded, point, outward),
    closest: point => closestPoint(body.meshes, body.excluded, point), close: () => { clips.dispose(); b.figure.setMotionLayer(null); b.close(); } };
}

/** Nearest distance from `point` to the triangles of `meshes` whose vertices' heaviest bones are not under `excluded`, as drawn now; negative
 * when the point is inside her (a ray from it straight out to `outward` crosses her surface an odd number of times). */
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

function closestPoint(meshes: readonly SkinnedMesh[], excluded: readonly object[], point: Vector3): Vector3 {
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), closest = new Vector3(), best = new Vector3(Infinity, Infinity, Infinity);
  let distance = Infinity;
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
      ok[i] = 1; placed[i * 3] = v.x; placed[i * 3 + 1] = v.y; placed[i * 3 + 2] = v.z;
    }
    const index = g.index, count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const ia = index ? index.getX(t) : t, ib = index ? index.getX(t + 1) : t + 1, ic = index ? index.getX(t + 2) : t + 2;
      if (!ok[ia] || !ok[ib] || !ok[ic]) continue;
      a.fromArray(placed, ia * 3); b.fromArray(placed, ib * 3); c.fromArray(placed, ic * 3);
      closestOnTriangle(point, a, b, c, closest);
      const d = closest.distanceToSquared(point);
      if (d < distance) { distance = d; best.copy(closest); }
    }
  }
  return best;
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
export function armSteps(frames: readonly ReviewFrame[]): { step: number[]; surprise: number[] } {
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
export function palmSteps(frames: readonly ReviewFrame[], palm: number): { step: number[]; surprise: number[] } {
  const step: number[] = [], surprise: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    step.push(Math.max(...[0, 1].map(k => frames[i].palms[k].distanceTo(frames[i - 1].palms[k]))) / palm);
    if (i >= 2) surprise.push(Math.max(...[0, 1].map(k => frames[i].palms[k].clone().sub(frames[i - 1].palms[k]).sub(frames[i - 1].palms[k].clone().sub(frames[i - 2].palms[k])).length())) / palm);
  }
  return { step, surprise };
}
