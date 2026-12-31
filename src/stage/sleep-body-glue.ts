/** I-078: the stage glue of the sleep body (sleep-body.ts, which re-exports it): its input from the stage's own state, and her reach with the props. */
import { Vector3, type Bone, type Camera, type Object3D, type SkinnedMesh } from 'three';
import type { CollisionProxy } from '../../shared/actions';
import type { StandardBone } from '../../shared/actions';
import type { MoodView } from '../../shared/mood';
import { normalizedHormones, sleepHabitScale } from '../../shared/behaviors/sleep-body/schedule';
import type { SleepBody, SleepBodyInput } from './sleep-body';
import { buildSleepRig, type SleepRig } from './sleep-postures';
import { ON_THE_FLOOR_LINE } from './sleep-framing';
import type { StrayBox } from './stray-pixels';

const finite = (v: number) => (Number.isFinite(v) ? v : 0);

export interface SleepBodyStageArgs {
  mesh: SkinnedMesh;
  rigCache: { mesh: SkinnedMesh; rig: SleepRig | null } | undefined;
  profile: { bone(slot: StandardBone): Bone | undefined; profile?: { collision?: CollisionProxy | null } | null } | null | undefined;
  baseY: number;
  view: MoodView | null | undefined;
  /** The capability card's 能做睡姿 (the same switch as I-024's head-only sleep pose). */
  sleepPose: boolean;
  camera: Camera;
  width: number;
  height: number;
  scene: Object3D;
  /** A higher owner holds her body. */
  yielding: boolean;
  /** Someone is busy with her (typing, speech, a touch, a reply, a chat gesture, a reaction, a camera or window move). */
  busy: boolean;
  /** I-078 第 2 步: the user's hand is on her head or cheek now. */
  touched?: boolean;
  /** I-078 第 3 步: the active card's 睡相 as stored (0 calm … 100 restless; absent = the middle). */
  sleepHabit?: unknown;
  /** Full screen: her floor is the bottom of the screen (sleep-framing.ts ON_THE_FLOOR_LINE). */
  onFloorLine?: boolean;
  /** Full screen: where she sleeps is still being looked for (SleepBodyInput.undecided). */
  undecided?: boolean;
}
/** The layer's input from the stage's own state (the rig is built once per mesh, from the profile's slots and capsules). */
export function sleepBodyInput(args: SleepBodyStageArgs): SleepBodyInput & { rigCache: { mesh: SkinnedMesh; rig: SleepRig | null } } {
  const { mesh, view, camera } = args, fatigue = view?.fatigue, snapshot = view?.snapshot;
  const rigCache = args.rigCache?.mesh === mesh ? args.rigCache
    : { mesh, rig: args.profile ? buildSleepRig(mesh, slot => args.profile!.bone(slot), args.profile.profile?.collision, args.baseY) : null };
  const allowed = !!fatigue && args.sleepPose && view?.expressions === true && (snapshot?.intensity?.posture ?? 0) > 0;
  camera.updateMatrixWorld?.();
  const e = camera.matrixWorld.elements, fov = (camera as { fov?: number }).fov ?? 0;
  const viewKey = `${[e[0], e[2], e[8], e[10], e[12], e[13], e[14]].map(v => v.toFixed(2)).join(',')}|${fov}|${args.width}x${args.height}`;
  return { rigCache, owner: mesh, rig: rigCache.rig, phase: typeof fatigue?.phase === 'string' ? fatigue.phase : null, A: finite(fatigue?.A ?? 0), F: finite(fatigue?.F ?? 0),
    hormones: snapshot && view?.parameters ? normalizedHormones(snapshot.values, view.parameters.baseline) : undefined,
    allowed, yielding: args.yielding, free: !args.busy, view: { camera, width: args.width, height: args.height }, viewKey, scene: args.scene,
    W: finite(fatigue?.W ?? 0), touched: args.touched === true, night: fatigue?.bed ?? null, undecided: args.undecided, edge: args.onFloorLine ? ON_THE_FLOOR_LINE : undefined, habit: sleepHabitScale(args.sleepHabit) };
}

/** The stray-pixel sentinel's reach (stray-pixels.ts boneReach) widened by the props while they show (so a pillow is not a stray block). */
export function widenStrayReach(box: StrayBox | null, body: SleepBody | undefined, camera: Camera, width: number, height: number): StrayBox | null {
  const corners = box && body ? body.propCorners() : [];
  if (!box || !corners.length) return box;
  const out = { ...box }, p = new Vector3();
  for (const corner of corners) {
    p.set(corner.x, corner.y, corner.z).project(camera);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.z < -1 || p.z > 1) continue;
    const px = (p.x + 1) / 2 * width, py = (p.y + 1) / 2 * height;
    out.minX = Math.min(out.minX, px); out.maxX = Math.max(out.maxX, px); out.minY = Math.min(out.minY, py); out.maxY = Math.max(out.maxY, py);
  }
  return out;
}
