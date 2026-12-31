// Finger ownership round 3 (docs/claude/2026-12-20-finger-ownership.md「第三轮」; Codex T-1910, T-1920): a right thumb 右親指０ → (middle) →
// 右親指２ (or numbered 1–3) on a small synthetic two-armed body (hand-release-run.ts releaseRig), with a bare 右親指１ hung straight on the
// wrist beside it, and the variants Codex T-1920 tried. Used by tests/finger-ownership-off-chain.test.ts and scripts/dev/finger-ownership-r3-probe.ts.
// Uses only APIs that existed before round 3, so the probe runs on an older checkout too. ui-zh-ok: MMD bone names below
import { Bone, type SkinnedMesh } from 'three';
import { ArmReach } from '../../src/unbound/arm-reach';
import { releaseRig } from './hand-release-run';

/**
 * complete: the MMD thumb, no stray. english-middle: the middle named RightThumbN, the stray carries the standard name (T-1910). same-name:
 * the middle and the stray both carry it. short: english-middle without the last joint. two-chains: a second whole thumb chain whose middle
 * carries the standard name (a tie). stray-child: english-middle, the stray has a child of another name. second-stray-index: english-middle
 * and a bare 右人指１ on the wrist too. middle-missing: no middle at all, the last joint hangs on the first; the stray is the only bone of the name.
 */
export const THUMB_KINDS = ['complete', 'english-middle', 'same-name', 'short', 'two-chains', 'stray-child', 'second-stray-index', 'middle-missing'] as const;
export type ThumbKind = typeof THUMB_KINDS[number];
export interface ThumbRig { mesh: SkinnedMesh; root: Bone; mid: Bone | null; end: Bone | null; stray: Bone | null }

/** `start`: the thumb's first digit (0: 右親指０１２, 1: 右親指１２３). `strayFirst`: the stray is listed before the real thumb. */
export function thumbRig(start: 0 | 1, kind: ThumbKind, strayFirst = false): ThumbRig {
  const mesh = releaseRig(), bones = mesh.skeleton.bones, wrist = bones.find(b => b.name === '右手首')!;
  const made: Bone[] = [];
  const add = (parent: Bone, name: string, x: number, y: number, z: number) => { const b = new Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); made.push(b); return b; };
  const label = (k: number) => '右親指' + '０１２３'[start + k];
  let stray: Bone | null = null;
  const addStray = () => {
    if (kind === 'complete') return;
    if (kind === 'two-chains') { const other = add(add(wrist, 'RightThumb' + start, -0.2, -0.2, 0.32), label(1), -0.25, -0.1, 0.1); add(other, 'RightThumb' + (start + 2), -0.25, -0.1, 0.05); stray = other; return; }
    stray = add(wrist, label(1), -0.22, -0.16, 0.2);
    if (kind === 'stray-child') add(stray, 'helper', 0, -0.1, 0);
    if (kind === 'second-stray-index') add(wrist, '右人指１', -0.6, 0, 0.3);
  };
  if (strayFirst) addStray();
  const root = add(wrist, label(0), -0.2, -0.15, 0.3);
  const midName = kind === 'complete' || kind === 'same-name' ? label(1) : 'RightThumb' + (start + 1);
  const mid = kind === 'middle-missing' ? null : add(root, midName, -0.25, -0.1, 0.1);
  const end = kind === 'short' ? null : add(mid ?? root, label(2), -0.25, -0.1, 0.05);
  if (!strayFirst) addStray();
  bones.push(...made);
  mesh.updateMatrixWorld(true);
  mesh.skeleton.calculateInverses();
  return { mesh, root, mid, end, stray };
}

export interface ThumbVsign {
  /** The arm reach built the right hand; else why not (its 'missing' reason). */
  built: boolean; noSide: string | null;
  /** The thumb rows the hand shapes drive, by role (root / mid / end / stray) or name. */
  thumbRows: string[] | null;
  receipt: string | null;
  /** Peak local turn (degrees) and frames written, of the real middle and of the stray. */
  mid: { peak: number; frames: number } | 'none';
  stray: { peak: number; frames: number } | 'none';
}

/** A V sign on the right hand for 54 frames at 30 Hz (the same time at `fps`), each frame from rest. */
export function thumbVsign(rig: ThumbRig, fps: number): ThumbVsign {
  const { mesh, root, mid, end, stray } = rig, bones = mesh.skeleton.bones;
  const rest = bones.map(b => b.quaternion.clone()), reset = () => bones.forEach((b, i) => b.quaternion.copy(rest[i]));
  const reach = new ArmReach(mesh);
  const sides = (reach as unknown as { sides: { s: number; shapeJoints: { finger: number; bone: Bone }[] }[] }).sides;
  const right = sides.find(side => side.s === -1);
  const noSide = (reach as unknown as { noSide: Record<string, string> }).noSide.right ?? null;
  const role = (b: Bone) => b === root ? 'root' : b === mid ? 'mid' : b === end ? 'end' : b === stray ? 'stray' : b.name;
  const thumbRows = right ? right.shapeJoints.filter(j => j.finger === 0).map(j => role(j.bone)) : null;
  const watch = [mid, stray], peak = [0, 0], written = [0, 0];
  const frames = Math.round(54 * fps / 30);
  for (let f = 0; f < frames; f++) {
    reset();
    reach.set({ left: null, right: { pose: 'vsign', weight: 1, wave: 0 } });
    reach.advance(1 / fps);
    reach.apply(() => undefined);
    watch.forEach((b, i) => {
      if (!b) return;
      const deg = b.quaternion.angleTo(rest[bones.indexOf(b)]) * 180 / Math.PI;
      peak[i] = Math.max(peak[i], deg); if (deg > 1e-4) written[i]++;
    });
  }
  reset();
  const receipt = reach.receipts.get('right');
  const r = (v: number) => Number(v.toFixed(2));
  return { built: !!right, noSide, thumbRows, receipt: receipt ? `${receipt.state}${receipt.reason ? '/' + receipt.reason : ''}` : null,
    mid: mid ? { peak: r(peak[0]), frames: written[0] } : 'none', stray: stray ? { peak: r(peak[1]), frames: written[1] } : 'none' };
}
