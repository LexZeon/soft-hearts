// The hold's handoff on bodies that are not like the bundled ones (docs/claude/2026-12-15-hold-handoff.md): a small synthetic two-armed body
// built in several shapes (MMD names, English names, extra twist bones, no fingers, no wrist, ten times larger, a third the size), driven
// straight through the engine's ArmReach: a big wave on the right hand, from 1.2 s the hold reaching in (its presence easing 0..1 over 1 s, the
// wave waiting to come down), from 1.5 s held (or not: the old way; or no wave at all: the clean hold), optionally let go of later. Every
// length is in the arm's own length (upper arm + forearm, as built), so the same checks hold at any size.
import { Float32BufferAttribute, Quaternion, SphereGeometry, Vector3, type Bone, type SkinnedMesh } from 'three';
import { standardMesh } from '../../src/unbound/model/standard-skeleton';
import { ArmReach, type HandTarget } from '../../src/unbound/arm-reach';
import { substeps } from '../../src/unbound/dynamics';

export type SkeletonShape = 'mmd' | 'english' | 'twists' | 'no-fingers' | 'no-wrist' | 'large' | 'small';
export const SKELETON_SHAPES: readonly SkeletonShape[] = ['mmd', 'english', 'twists', 'no-fingers', 'no-wrist', 'large', 'small'];

/** The body, its right wrist (null: none) and its right arm's length (world units, upper arm + forearm). */
export function skeleton(shape: SkeletonShape): { mesh: SkinnedMesh; wrist: Bone | null; arm: number } {
  const k = shape === 'large' ? 10 : shape === 'small' ? 1 / 3 : 1, english = shape === 'english';
  const specs: Parameters<typeof standardMesh>[0][number][] = [];
  const bone = (name: string, parent: number, x: number, y: number, z = 0) => specs.push({ name, slot: null, finger: null, parent, position: new Vector3(x * k, y * k, z * k) } as never) - 1;
  bone(english ? 'Spine' : '上半身', -1, 0, 13); bone(english ? 'Head' : '頭', 0, 0, 16); // ui-zh-ok: MMD bone names
  for (const [jp, en, d] of [['左', 'Left', 1], ['右', 'Right', -1]] as const) { // ui-zh-ok: MMD bone names
    const name = (mmd: string, eng: string) => (english ? `${en}${eng}` : `${jp}${mmd}`);
    const upper = bone(name('腕', 'Arm'), 0, 1.65 * d, 14); // ui-zh-ok: MMD bone names
    const upperTwist = shape === 'twists' ? bone(name('腕捩', 'ArmTwist'), upper, 2.8 * d, 13.25) : upper; // ui-zh-ok: MMD bone names
    const elbow = bone(name('ひじ', 'ForeArm'), upperTwist, 4 * d, 12.5); // ui-zh-ok: MMD bone names
    const foreTwist = shape === 'twists' ? bone(name('手捩', 'WristTwist'), elbow, 5 * d, 11.75) : elbow; // ui-zh-ok: MMD bone names
    if (shape === 'no-wrist') continue;
    const wrist = bone(name('手首', 'Hand'), foreTwist, 6 * d, 11); // ui-zh-ok: MMD bone names
    if (shape === 'no-fingers') continue;
    (['人', '中', '薬', '小'] as const).forEach((finger, i) => { // ui-zh-ok: MMD bone names
      const eng = ['Index', 'Middle', 'Ring', 'Pinky'][i];
      let parent = wrist;
      ['１', '２', '３'].forEach((n, j) => { parent = bone(english ? `${en}Hand${eng}${j + 1}` : `${jp}${finger}指${n}`, parent, (6.6 + 0.23 * j) * d, 10.55 - 0.14 * j, (i - 1.5) * 0.19); }); // ui-zh-ok: MMD bone names
    });
  }
  const mesh = standardMesh(specs, []);
  const geometry = new SphereGeometry(k, 24, 16).translate(0, 16 * k, 0), skin = Array.from({ length: geometry.attributes.position.count }, () => [1, 0, 0, 0]).flat();
  for (const key of ['skinIndex', 'skinWeight']) geometry.setAttribute(key, new Float32BufferAttribute(skin, 4));
  mesh.geometry = geometry;
  mesh.updateMatrixWorld(true);
  const wrist = mesh.skeleton.bones.find(b => b.name === (english ? 'RightHand' : '右手首')) ?? null; // ui-zh-ok: MMD bone name
  const at = (b: Bone) => b.getWorldPosition(new Vector3());
  const upper = mesh.skeleton.bones.find(b => b.name === (english ? 'RightArm' : '右腕'))!, elbow = mesh.skeleton.bones.find(b => b.name === (english ? 'RightForeArm' : '右ひじ'))!; // ui-zh-ok: MMD bone names
  const arm = at(upper).distanceTo(at(elbow)) + (wrist ? at(elbow).distanceTo(at(wrist)) : 0);
  return { mesh, wrist, arm };
}

const AIM = { upper: { x: -0.3, y: -0.7, z: 0.4 }, fore: { x: -0.1, y: 0.2, z: 1 }, hand: { x: 0, y: 0.1, z: 1 }, palm: { x: 0.9, y: -0.3, z: 0 } };
const ease = (x: number) => { const s = Math.min(1, Math.max(0, x)); return s * s * s * (10 - 15 * s + 6 * s * s); };

export type HoldMode = 'now' | 'before' | 'clean';
export interface HoldRun {
  /** Frame of the grab, of the let-go (null: held to the end). */
  grab: number; release: number | null;
  /** The right wrist every frame in arm lengths from its rest (x, y, z), null on a body without one. */
  path: ([number, number, number] | null)[];
  /** The first frame the hold was written on the right hand (-1: never). */
  firstHold: number;
  /** Every bone every frame (for frame-by-frame comparisons). */
  bones: string[];
}

/** One run at `fps`: `mode` as above; `release` (s) lets go (the reach eases back from where its presence is, marked leaving). */
export function runSkeleton(shape: SkeletonShape, fps: number, mode: HoldMode, release: number | null = null, seconds = 4.5): HoldRun {
  const { mesh, wrist, arm } = skeleton(shape), reach = new ArmReach(mesh), { h, count } = substeps(1 / fps);
  const rest = wrist ? wrist.getWorldPosition(new Vector3()) : null;
  const grab = Math.round(1.5 * fps), from = Math.round(1.2 * fps), back = release === null ? null : Math.round(release * fps);
  const path: HoldRun['path'] = [], bones: string[] = [];
  let firstHold = -1, presenceAtBack = 0;
  try {
    for (let f = 0; f <= Math.round(seconds * fps); f++) {
      const t = f / fps;
      let right: HandTarget | null = null;
      if (f < from) right = mode === 'clean' ? null : { pose: 'wave-big', weight: 1, wave: Math.sin(2 * Math.PI * 1.2 * t) };
      else if (back !== null && f >= back) {
        if (f === back) presenceAtBack = ease((back - from) / fps);
        const w = presenceAtBack * (1 - ease((f - back) / fps));
        right = w > 1e-5 ? { pose: 'aim', hold: true, leaving: true, weight: w, wave: 0, aim: AIM } as HandTarget : null;
      } else right = { pose: 'aim', hold: true, weight: ease((f - from) / fps), wave: 0, aim: AIM, ...(mode === 'now' && f >= grab ? { held: true } : {}) } as HandTarget;
      reach.set({ left: null, right });
      for (let i = 0; i < count; i++) reach.advance(h);
      const saved = new Map<Bone, Quaternion>();
      mesh.updateMatrixWorld(true);
      if (reach.active) reach.apply(b => { if (!saved.has(b)) saved.set(b, b.quaternion.clone()); });
      mesh.updateMatrixWorld(true);
      const r = reach.receipts.get('right');
      if (firstHold < 0 && r?.pose === 'aim' && r.state === 'wrote') firstHold = f;
      if (wrist && rest) { const p = wrist.getWorldPosition(new Vector3()).sub(rest).divideScalar(arm); path.push([p.x, p.y, p.z]); } else path.push(null);
      bones.push(mesh.skeleton.bones.map(b => b.quaternion.toArray().map(v => v.toFixed(9)).join(',')).join(';'));
      for (const [b, q] of saved) b.quaternion.copy(q);
    }
  } finally { mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  return { grab, release: back, path, firstHold, bones };
}

const len = (p: [number, number, number]) => Math.hypot(p[0], p[1], p[2]);
const gap = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Arm lengths from rest at frame f. */
export const fromRest = (run: HoldRun, f: number) => len(run.path[f]!);
/** The wrist's largest second difference (arm lengths) from frame `from` on. */
export function worstStep(run: HoldRun, from: number): number {
  let m = 0;
  for (let f = Math.max(2, from); f < run.path.length; f++) { const [a, b, c] = [run.path[f]!, run.path[f - 1]!, run.path[f - 2]!]; m = Math.max(m, Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1], a[2] - 2 * b[2] + c[2])); }
  return m;
}
/** The first frame from which the wrist stays within `within` arm lengths of the clean hold. */
export function reachedAt(run: HoldRun, clean: HoldRun, within = 0.02): number {
  let at = run.path.length - 1;
  for (let f = at; f >= 0 && gap(run.path[f]!, clean.path[f]!) < within; f--) at = f;
  return at;
}
