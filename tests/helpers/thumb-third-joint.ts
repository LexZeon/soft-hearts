// Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947): the thumb's last joint. A right thumb
// 右親指０ → 右親指１ → RightThumb2 (or 右親指１ → 右親指２ → RightThumb3) whose last joint carries an English name, with a bare joint of the same
// number (右親指２ / 右親指３) hung alone on the wrist, and the controls Codex compared it with. Built on the same small two-armed body as round 3
// (hand-release-run.ts releaseRig). Used by tests/finger-ownership-thumb-third.test.ts and scripts/dev/finger-ownership-r4-probe.ts.
// Uses only APIs that existed before round 4, so the probe runs on an older checkout too. ui-zh-ok: MMD bone names below
import { Bone, type SkinnedMesh } from 'three';
import { ArmReach } from '../../src/unbound/arm-reach';
import { releaseRig } from './hand-release-run';

/**
 * alias-end: the last joint named RightThumbN, a bare joint of that number on the wrist (T-1945's row 2). alias-end-alone: the same with no bare
 * joint (the control). short: no last joint, the bare one on the wrist (T-1947 row 2). short-alone: its control. fork: two last joints named
 * RightThumbN under the middle, no bare one (a real tie). single: only the bare joint on the wrist (no chain anywhere: it stays a thumb).
 */
export const THIRD_KINDS = ['alias-end', 'alias-end-alone', 'short', 'short-alone', 'fork', 'single'] as const;
export type ThirdKind = typeof THIRD_KINDS[number];
export interface ThirdRig { mesh: SkinnedMesh; roles: Map<Bone, string> }

/** `start`: the thumb's first digit (0: 右親指０１２, 1: 右親指１２３). `loneFirst`: the bare joint is listed before the real thumb. */
export function thirdRig(start: 0 | 1, kind: ThirdKind, loneFirst = false): ThirdRig {
  const mesh = releaseRig(), bones = mesh.skeleton.bones, wrist = bones.find(b => b.name === '右手首')!;
  const made: Bone[] = [], roles = new Map<Bone, string>();
  const add = (parent: Bone, name: string, role: string, x: number, y: number, z: number) => { const b = new Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); made.push(b); roles.set(b, role); return b; };
  const label = (k: number) => '右親指' + '０１２３'[start + k];
  const lone = kind === 'alias-end' || kind === 'short' || kind === 'single';
  const addLone = () => { if (lone) add(wrist, label(2), 'lone', -0.22, -0.16, 0.2); };
  if (loneFirst) addLone();
  if (kind !== 'single') {
    const root = add(wrist, label(0), 'root', -0.2, -0.15, 0.3), mid = add(root, label(1), 'mid', -0.25, -0.1, 0.1);
    if (kind === 'alias-end' || kind === 'alias-end-alone' || kind === 'fork') add(mid, 'RightThumb' + (start + 2), 'end', -0.25, -0.1, 0.05);
    if (kind === 'fork') add(mid, 'RightThumb' + (start + 2), 'end2', -0.24, -0.12, 0.05);
  }
  if (!loneFirst) addLone();
  bones.push(...made);
  mesh.updateMatrixWorld(true);
  mesh.skeleton.calculateInverses();
  return { mesh, roles };
}

export interface ThirdVsign {
  /** Why the arm reach built no right hand (null: it did). */
  noSide: string | null;
  /** The thumb rows the hand shapes drive, by role. */
  thumbRows: string[] | null;
  receipt: string | null;
  /** Each added bone's peak local turn (degrees, 2 places) and the frames it was written, by role. */
  turned: Record<string, { peak: number; frames: number }>;
}

/** A V sign on the right hand for 54 frames at 30 Hz (the same time at `fps`), each frame from rest (as round 3's thumbVsign). */
export function thirdVsign(rig: ThirdRig, fps: number): ThirdVsign {
  const { mesh, roles } = rig, bones = mesh.skeleton.bones;
  const rest = bones.map(b => b.quaternion.clone()), reset = () => bones.forEach((b, i) => b.quaternion.copy(rest[i]));
  const reach = new ArmReach(mesh);
  const sides = (reach as unknown as { sides: { s: number; shapeJoints: { finger: number; bone: Bone }[] }[] }).sides;
  const right = sides.find(side => side.s === -1);
  const noSide = (reach as unknown as { noSide: Record<string, string> }).noSide.right ?? null;
  const thumbRows = right ? right.shapeJoints.filter(j => j.finger === 0).map(j => roles.get(j.bone) ?? j.bone.name) : null;
  const turned: Record<string, { peak: number; frames: number }> = {};
  for (const role of roles.values()) turned[role] = { peak: 0, frames: 0 };
  const frames = Math.round(54 * fps / 30);
  for (let f = 0; f < frames; f++) {
    reset();
    reach.set({ left: null, right: { pose: 'vsign', weight: 1, wave: 0 } });
    reach.advance(1 / fps);
    reach.apply(() => undefined);
    for (const [bone, role] of roles) {
      const deg = bone.quaternion.angleTo(rest[bones.indexOf(bone)]) * 180 / Math.PI;
      turned[role].peak = Math.max(turned[role].peak, deg); if (deg > 1e-4) turned[role].frames++;
    }
  }
  reset();
  for (const row of Object.values(turned)) row.peak = Number(row.peak.toFixed(2));
  const receipt = reach.receipts.get('right');
  return { noSide, thumbRows, receipt: receipt ? `${receipt.state}${receipt.reason ? '/' + receipt.reason : ''}` : null, turned };
}
