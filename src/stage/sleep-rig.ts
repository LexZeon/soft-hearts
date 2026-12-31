/**
 * Her body as the sleep postures see it (sleep-postures.ts, which it was split out of for size): the standard slots, the rest positions, the
 * collision capsules, what she wears. Read once per model; nothing of the model is changed.
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import type { CollisionProxy, ProxySegment, StandardBone } from '../../shared/actions';
import { wearsSkirt } from './sleep-hem';

// ---------------------------------------------------------------- the rig

export interface RigBone { bone: Bone; name: string; parent: number; rest: Vector3 }
export interface RigCapsule { segment: ProxySegment; bone: number; a: Vector3; b: Vector3; radius: number }
/** The standard slots the postures write (each maps to one bone of the model, or is missing). */
export const SLEEP_SLOTS = ['center', 'groove', 'waist', 'upperBody', 'upperBody2', 'neck', 'head', 'lowerBody',
  'shoulderLeft', 'shoulderRight', 'armLeft', 'armRight', 'armTwistLeft', 'armTwistRight', 'elbowLeft', 'elbowRight',
  'wristTwistLeft', 'wristTwistRight', 'wristLeft', 'wristRight', 'legLeft', 'legRight', 'kneeLeft', 'kneeRight', 'ankleLeft', 'ankleRight'] as const satisfies readonly StandardBone[];
export type SleepSlot = typeof SLEEP_SLOTS[number];

export interface SleepRig {
  readonly mesh: SkinnedMesh;
  readonly bones: readonly RigBone[];
  /** Rig index per slot (-1 missing). */
  readonly slot: Readonly<Record<SleepSlot, number>>;
  readonly capsules: readonly RigCapsule[];
  /** Model height (rest bounds) and the floor (rest bounds bottom). */
  readonly height: number;
  readonly floorY: number;
  /** Rest directions (unit, model space) of the segments the postures aim or bend. */
  readonly restDir: Readonly<Partial<Record<SleepSlot, Vector3>>>;
  /** Grant children (付与, rotation, non-local) whose source the postures write: they follow by delta. */
  readonly grants: readonly { child: number; parent: number; ratio: number }[];
  /** She wears a skirt (sleep-hem.ts): her thighs stay under her, never toward the camera. */
  readonly skirt?: boolean;
  /** Her head's outermost points at rest (absent: read from the model, sleep-head.ts). */
  readonly skull?: readonly Vector3[] | null;
}

/** The slots a body needs before any lying or desk posture is tried (the seated doze needs only the spine and head). */
export const REQUIRED_SLOTS: readonly SleepSlot[] = ['center', 'upperBody', 'head', 'legLeft', 'legRight', 'kneeLeft', 'kneeRight', 'armLeft', 'armRight', 'elbowLeft', 'elbowRight'];

/** Rest (bind) positions from the skeleton's inverses (MMD bones carry no rest rotation). */
function restPositions(mesh: SkinnedMesh): Vector3[] {
  const matrix = new Matrix4();
  return mesh.skeleton.bones.map((bone, i) => {
    const inverse = mesh.skeleton.boneInverses[i];
    return inverse ? new Vector3().setFromMatrixPosition(matrix.copy(inverse).invert()) : bone.getWorldPosition(new Vector3());
  });
}

/**
 * The model as the postures see it. `slot(name)` is the profile's standard bone lookup; `proxy` the profile's collision
 * capsules (a body without them gets capsules estimated from its bones). Null when the spine or head is missing.
 */
export function buildSleepRig(mesh: SkinnedMesh, slot: (name: StandardBone) => Bone | null | undefined, proxy?: CollisionProxy | null, floorY?: number): SleepRig | null {
  const bones = mesh.skeleton?.bones;
  if (!bones?.length) return null;
  const rest = restPositions(mesh), index = new Map<Bone, number>(bones.map((bone, i) => [bone, i]));
  const rig: RigBone[] = bones.map((bone, i) => ({ bone, name: bone.name, parent: bone.parent && index.has(bone.parent as Bone) ? index.get(bone.parent as Bone)! : -1, rest: rest[i] }));
  const slots = {} as Record<SleepSlot, number>;
  for (const name of SLEEP_SLOTS) { const bone = slot(name); slots[name] = bone && index.has(bone) ? index.get(bone)! : -1; }
  if (slots.head < 0 || slots.upperBody < 0 || slots.center < 0) return null;
  // Height and floor from her own joints (helper bones far away must not count): head joint to the lowest ankle, plus the
  // head above its joint and the foot below the ankle (Gene: 17.3 + 1.33 → 19.96).
  const feet = (['ankleLeft', 'ankleRight', 'kneeLeft', 'kneeRight'] as const).map(name => slots[name]).filter(i => i >= 0).map(i => rest[i].y);
  const headY = rest[slots.head].y, low = feet.length ? Math.min(...feet) : rest[slots.center].y * 0.1;
  const floor = Number.isFinite(floorY) ? floorY! : low - (headY - low) * 0.08;
  const height = Math.max(1, (headY - floor) * 1.15);
  // Rest directions: from a slot's joint to the next joint down the limb (or up the spine).
  const at = (name: SleepSlot) => slots[name] >= 0 ? rest[slots[name]] : null;
  const dir = (from: SleepSlot, to: SleepSlot | null, fallback: Vector3): Vector3 => {
    const a = at(from), b = to ? at(to) : null;
    const d = a && b ? b.clone().sub(a) : fallback.clone();
    return d.lengthSq() > 1e-10 ? d.normalize() : fallback.clone().normalize();
  };
  const restDir: Partial<Record<SleepSlot, Vector3>> = {
    upperBody: dir('upperBody', slots.upperBody2 >= 0 ? 'upperBody2' : 'neck', new Vector3(0, 1, 0)),
    armLeft: dir('armLeft', 'elbowLeft', new Vector3(1, -0.6, 0)), armRight: dir('armRight', 'elbowRight', new Vector3(-1, -0.6, 0)),
    elbowLeft: dir('elbowLeft', 'wristLeft', new Vector3(1, -0.6, 0)), elbowRight: dir('elbowRight', 'wristRight', new Vector3(-1, -0.6, 0)),
    legLeft: dir('legLeft', 'kneeLeft', new Vector3(0, -1, 0)), legRight: dir('legRight', 'kneeRight', new Vector3(0, -1, 0)),
    kneeLeft: dir('kneeLeft', 'ankleLeft', new Vector3(0, -1, 0)), kneeRight: dir('kneeRight', 'ankleRight', new Vector3(0, -1, 0)),
  };
  const capsules = proxyCapsules(proxy, slots, rest, height) ?? estimatedCapsules(slots, rest, height);
  // Grant children of what the postures write (rotation, non-local), in the helper's order.
  const written = new Set(SLEEP_SLOTS.map(name => slots[name]).filter(i => i >= 0));
  const grants: { child: number; parent: number; ratio: number }[] = [];
  const raw = (mesh.geometry?.userData?.MMD?.grants ?? []) as { index: number; parentIndex: number; ratio: number; affectRotation: boolean; isLocal: boolean }[];
  for (const grant of raw)
    if (grant.affectRotation && !grant.isLocal && Number.isFinite(grant.ratio) && bones[grant.index] && bones[grant.parentIndex]
      && (written.has(grant.parentIndex) || grants.some(g => g.child === grant.parentIndex)) && !written.has(grant.index))
      grants.push({ child: grant.index, parent: grant.parentIndex, ratio: grant.ratio });
  return { mesh, bones: rig, slot: slots, capsules, height, floorY: floor, restDir, grants, skirt: wearsSkirt(mesh) };
}

const SEGMENT_SLOT: Readonly<Record<ProxySegment, SleepSlot>> = {
  pelvis: 'lowerBody', abdomen: 'upperBody', chest: 'upperBody2', neck: 'neck', head: 'head',
  upperArmLeft: 'armLeft', forearmLeft: 'elbowLeft', handLeft: 'wristLeft', upperArmRight: 'armRight', forearmRight: 'elbowRight', handRight: 'wristRight',
  thighLeft: 'legLeft', shinLeft: 'kneeLeft', thighRight: 'legRight', shinRight: 'kneeRight',
};
function proxyCapsules(proxy: CollisionProxy | null | undefined, slots: Record<SleepSlot, number>, rest: Vector3[], height: number): RigCapsule[] | null {
  if (!proxy?.capsules?.length) return null;
  const out: RigCapsule[] = [];
  for (const capsule of proxy.capsules) {
    const name = SEGMENT_SLOT[capsule.segment];
    let bone = name ? slots[name] : -1;
    if (bone < 0 && name === 'upperBody2') bone = slots.upperBody;
    if (bone < 0 && name === 'lowerBody') bone = slots.center;
    if (bone < 0 || !(capsule.radius > 0)) continue;
    out.push({ segment: capsule.segment, bone, a: new Vector3(...capsule.a), b: new Vector3(...capsule.b), radius: Math.min(capsule.radius, height * 0.12) });
  }
  return out.some(c => c.segment === 'head') ? out : null;
}
/** Without a profile's proxy: segments between joints, radii as fractions of the height (Gene-like proportions). */
function estimatedCapsules(slots: Record<SleepSlot, number>, rest: Vector3[], height: number): RigCapsule[] {
  const out: RigCapsule[] = [];
  const seg = (segment: ProxySegment, from: SleepSlot, to: SleepSlot | null, radius: number, up = 0) => {
    const i = slots[from]; if (i < 0) return;
    const a = rest[i].clone(), b = to && slots[to] >= 0 ? rest[slots[to]].clone() : a.clone().add(new Vector3(0, up, 0));
    out.push({ segment, bone: i, a, b, radius: radius * height });
  };
  seg('head', 'head', null, 0.054, height * 0.05);
  seg('chest', slots.upperBody2 >= 0 ? 'upperBody2' : 'upperBody', 'neck', 0.045);
  seg('abdomen', 'upperBody', slots.upperBody2 >= 0 ? 'upperBody2' : 'neck', 0.05);
  for (const [s, side] of [['Left', 1], ['Right', -1]] as const) {
    void side;
    seg(`upperArm${s}`, `arm${s}`, `elbow${s}`, 0.04); seg(`forearm${s}`, `elbow${s}`, `wrist${s}`, 0.036);
    seg(`thigh${s}`, `leg${s}`, `knee${s}`, 0.035); seg(`shin${s}`, `knee${s}`, `ankle${s}`, 0.022);
  }
  return out;
}
