/**
 * Unbound U1 part 2: her feet on her floor (docs/claude/2026-11-12-unbound-u1-part2.md).
 *
 * The model's own leg IK does the bending: each foot's 足ＩＫ target is put where the gait (gait.ts, the one owner of contact)
 * says the ankle is, with the foot's yaw, and its つま先ＩＫ at rest under it (the foot flat on the floor). This module is the
 * only writer of those targets, and it writes them last: after the motion, the dynamics residuals, her place and the centre
 * offsets, right before the IK and grant solve. Nothing writes a leg after the solve (only hair/chest physics, which leave the
 * legs alone). Codex c228 §4: "IK 之后还会有 root/骨骼写入，所以需要'最终接触约束'合同".
 *
 * Also here: finding the bones (MMD names first, then common English), the COM proxy (balance.ts segments), and the reach
 * guard (if a hip ends up farther from its ankle target than the straight leg, the hips come down by just that much, smoothly,
 * instead of the foot coming off its point).
 */
import { Bone, Quaternion, Vector3, type SkinnedMesh } from 'three';
import { COM_SEGMENTS, centerOfMass, type FootSize, type Point2 } from './balance';
import type { FootState, GaitBody, ToeLever } from './gait';
import { figureBone } from './model/figure-bones';

interface Solver { update(): unknown }
/** The usual MMD knee range about its hinge (radians; Gene's own limits are −0.17..2.88). */
const KNEE_MIN = -0.17, KNEE_MAX = 2.88;
const AXIS_X = new Vector3(1, 0, 0);
export interface LegBones { ik: Bone; toeIk: Bone | null; hip: Bone; knee: Bone; ankle: Bone; toe: Bone | null }

/** Exact names first, then the standard part they stand for (I-152 step 2, model/figure-bones.ts). */
const byName = (mesh: SkinnedMesh, names: readonly string[]) => figureBone(mesh, names);
const LEG_NAMES = (side: '左' | '右') => ({
  ik: [`${side}足ＩＫ`, `${side}足IK`], toeIk: [`${side}つま先ＩＫ`, `${side}つま先IK`],
  hip: [`${side}足`], knee: [`${side}ひざ`], ankle: [`${side}足首`], toe: [`${side}足先`, `${side}つま先`],
});

/** Where the bones she stands with are, and the COM proxy. null when the model has no MMD leg IK (she then cannot plant). */
export class BodyRig {
  readonly legs: readonly [LegBones, LegBones];
  readonly center: Bone | null;
  private readonly segments: { a: Bone; b: Bone; share: number }[];
  private readonly a = new Vector3();
  private readonly b = new Vector3();

  /** Leg geometry from the bind pose (mesh-local units): the straight leg, the ankle's and hip's heights, the foot's length. */
  private readonly rest: { legLength: number; ankleY: number; hipY: number; toeLength: number | null };
  /** Each ankle's bind-pose turn against her mesh, [left, right]: what a square sole is built from (ContactOwner.writeAndSolve). */
  readonly ankleRest: readonly Readonly<Quaternion>[];
  /**
   * Each つま先ＩＫ's bind-pose offset under its 足ＩＫ, [left, right] (null: that leg has none). T-717: the one record of the toe
   * pivots: the contact owner rolls each toe target by it and the gait moves each ankle about it, so the two never disagree (the
   * gait used to read the left target as the motion had posed it, for both feet: a planted toe sank or floated ~9 mm).
   */
  readonly toeRest: readonly ({ position: Readonly<Vector3>; quaternion: Readonly<Quaternion> } | null)[];

  private constructor(readonly mesh: SkinnedMesh, legs: [LegBones, LegBones], center: Bone | null) {
    this.legs = legs; this.center = center;
    this.toeRest = legs.map(leg => leg.toeIk ? { position: leg.toeIk.position.clone(), quaternion: leg.toeIk.quaternion.clone() } : null);
    this.segments = COM_SEGMENTS.flatMap(s => {
      const a = byName(mesh, s.from), b = byName(mesh, s.to);
      return a && b && a !== b ? [{ a, b, share: s.share }] : [];
    });
    // Measured once, before any motion has played (find() is called on the freshly loaded mesh).
    mesh.updateMatrixWorld(true);
    const local = (bone: Bone) => mesh.worldToLocal(bone.getWorldPosition(new Vector3()));
    const facing = mesh.getWorldQuaternion(new Quaternion()).invert();
    this.ankleRest = legs.map(leg => facing.clone().multiply(leg.ankle.getWorldQuaternion(new Quaternion())));
    const ankle = local(legs[0].ankle), hip = local(legs[0].hip);
    const toe = legs[0].toeIk ? local(legs[0].toeIk) : legs[0].toe ? local(legs[0].toe) : null;
    this.rest = {
      legLength: Math.min(...legs.map(leg => local(leg.hip).distanceTo(local(leg.ankle)))),
      ankleY: ankle.y, hipY: hip.y, toeLength: toe ? Math.hypot(toe.x - ankle.x, toe.z - ankle.z) : null,
    };
  }

  static find(mesh: SkinnedMesh): BodyRig | null {
    const leg = (side: '左' | '右'): LegBones | null => {
      const n = LEG_NAMES(side);
      const ik = byName(mesh, n.ik), hip = byName(mesh, n.hip), knee = byName(mesh, n.knee), ankle = byName(mesh, n.ankle);
      if (!ik || !hip || !knee || !ankle) return null;
      // It must really be the IK that moves this ankle (the model's own IK list), not a bone that only shares the name.
      const iks = (mesh.geometry.userData as { MMD?: { iks?: { target: number; effector: number }[] } }).MMD?.iks ?? [];
      const bones = mesh.skeleton.bones;
      if (!iks.some(entry => bones[entry.target] === ik && bones[entry.effector] === ankle)) return null;
      return { ik, toeIk: byName(mesh, n.toeIk), hip, knee, ankle, toe: byName(mesh, n.toe) };
    };
    const left = leg('左'), right = leg('右');
    return left && right ? new BodyRig(mesh, [left, right], byName(mesh, ['センター', 'center', 'Center'])) : null;
  }

  /**
   * What the gait needs to know about her legs (meters): each foot's home is where the motion has its IK target now (her first
   * frame: she starts in the motion's own stance), the rest from the bind pose. The mesh must be placed.
   */
  gaitBody(unitsPerM: number, floorUnits: number): GaitBody {
    const m = 1 / unitsPerM, local = (bone: Bone) => this.mesh.worldToLocal(bone.getWorldPosition(new Vector3()));
    const home = this.legs.map(leg => { const p = local(leg.ik); return { x: p.x * m, z: p.z * m }; }) as [Point2, Point2];
    const toeLength = this.rest.toeLength !== null ? Math.max(0.05, this.rest.toeLength * m) : 0.12;
    const foot: FootSize = { heel: toeLength * 0.3, toe: toeLength, halfWidth: toeLength * 0.3 };
    // Each foot's lever about its toe from the bind pose (never a target the motion has moved), the same offsets the contact owner uses.
    const toes = this.toeRest.map(rest => rest ? { forward: rest.position.z * m, drop: -rest.position.y * m }
      : { forward: toeLength, drop: (this.rest.ankleY + floorUnits) * m }) as [ToeLever, ToeLever];
    // Heights above her floor: the mesh's own origin sits floorUnits above the floor.
    return { home, ankleHeight: (this.rest.ankleY + floorUnits) * m, legLength: this.rest.legLength * m, hipHeight: (this.rest.hipY + floorUnits) * m, foot, toe: toes[0], toes };
  }

  /** The COM proxy, world (scene units), or null when no segment was found. */
  com(out: Vector3): Vector3 | null {
    const points = this.segments.map(s => {
      s.a.getWorldPosition(this.a); s.b.getWorldPosition(this.b);
      return { a: { x: this.a.x, y: this.a.y, z: this.a.z }, b: { x: this.b.x, y: this.b.y, z: this.b.z }, share: s.share };
    });
    const c = centerOfMass(points);
    return c ? out.set(c.x, c.y, c.z) : null;
  }
}

/**
 * soleLift: how much of target.y the sole follow (T-761) added this frame (scene units). The toe pivot keeps the toe bone put; the
 * sole follow then lifts the whole foot so a shoe that reaches past the toe bone stays on the floor, so a test of a planted toe
 * takes this commanded lift out and measures the rest (C-520 peek follow-up, docs/claude/2026-12-14-codex-c520-t761.md).
 */
export interface FootReport { planted: boolean; pitch: number; target: Vector3; ankle: Vector3; toe: Vector3 | null; ikWorld: Vector3; soleLift: number }

export interface SoleFollow {
  lowestM(side: number): number;
  step(side: number): number | null;
  hopping: boolean;
  /** Her heels stay as high in the swing as on the floor (a turn in place): a foot carries its lift over, or it would be found missing one frame after landing. */
  carry?: boolean;
}

/**
 * The one writer of her foot targets. `mode`: 'ground' plants her feet where the gait says; 'motion' writes nothing, so a
 * motion's own foot IK plays as authored (for dances later, and the pass-through test).
 */
export class ContactOwner {
  private readonly lift = [0, 0];
  private readonly pending = [0, 0];
  /** Each foot's heel pitch when it was last down (rad). */
  private readonly leftPitch = [0, 0];
  private readonly applied = [0, 0];
  mode: 'ground' | 'motion' = 'ground';
  private readonly targets = [new Vector3(), new Vector3()];
  private readonly planted = [true, true];
  private readonly pitch = [0, 0];
  private readonly q = new Quaternion();
  private readonly parentQ = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly hipPoint = new Vector3();
  private written = false;

  constructor(private readonly rig: BodyRig, private readonly unitsPerM: number, private readonly ik: Solver | null, private readonly grant: Solver | null) {}

  /** Bones this owner writes (callers save and restore them with their other residuals). */
  get bones(): Bone[] { return this.rig.legs.flatMap(leg => leg.toeIk ? [leg.ik, leg.toeIk] : [leg.ik]); }

  /**
   * The hips come down by just enough that every foot target is within `reachFactor` of its straight leg (smooth: a C¹ ramp
   * over a few millimetres, so the guard never starts with a jolt). Returns the drop (m). Call with the mesh placed and the
   * centre's offsets applied; it moves the centre bone and updates the matrices.
   */
  guardReach(feet: readonly FootState[], ankleHeightM: number, legLengthM: number, reachFactor = 0.995): number {
    const center = this.rig.center;
    if (this.mode !== 'ground' || !center) return 0;
    const k = this.unitsPerM, reach = legLengthM * reachFactor;
    this.rig.mesh.updateMatrixWorld(true);
    let need = -Infinity;
    for (let i = 0; i < 2; i++) {
      const hip = this.rig.legs[i].hip.getWorldPosition(this.hipPoint).divideScalar(k);
      const foot = feet[i], targetY = ankleHeightM + foot.lift;
      const horizontal = Math.hypot(hip.x - foot.x, hip.z - foot.z), vertical = hip.y - targetY;
      const within = Math.sqrt(Math.max(0, reach * reach - horizontal * horizontal));
      need = Math.max(need, vertical - within);
    }
    const w = 0.004, drop = need <= -w ? 0 : need >= w ? need : (need + w) ** 2 / (4 * w);
    if (drop > 0) { center.position.y -= drop * k; this.rig.mesh.updateMatrixWorld(true); }
    return drop;
  }

  private supportLift(side: number, foot: FootState, probe?: SoleFollow): number {
    if (probe && !probe.hopping) {
      if (foot.phase === 'planted') { this.leftPitch[side] = foot.pitch; return this.lift[side] = this.pending[side]; }
      // The lift is there because the raised heel points the shoe's tip down: as the heel comes down in the air, it goes with it.
      if (probe.carry && foot.phase === 'swing') return this.pending[side] = this.lift[side] * (this.leftPitch[side] > 1e-3 ? Math.min(1, Math.max(0, foot.pitch / this.leftPitch[side])) : 1);
      this.pending[side] = 0;
      const phase = foot.phase === 'swing' ? probe.step(side) : null;
      if (phase !== null && phase >= 0 && phase < .5) {
        const u = phase * 2;
        return this.lift[side] * (1 - u*u*u*(10 - 15*u + 6*u*u));
      }
    }
    this.pending[side] = this.lift[side] = 0;
    return 0;
  }

  /** Puts the IK targets where the feet are (world meters), last, then solves IK and grants. `square`: keep each sole exactly at its yaw. */
  writeAndSolve(feet: readonly FootState[], ankleHeightM: number, probe?: SoleFollow, square = false): void {
    const k = this.unitsPerM;
    this.written = this.mode === 'ground';
    if (this.written) {
      this.rig.mesh.updateMatrixWorld(true);
      this.rig.legs.forEach((leg, i) => {
        const foot = feet[i], sole = this.supportLift(i, foot, probe), target = this.targets[i].set(foot.x * k, (ankleHeightM + foot.lift + sole) * k, foot.z * k);
        this.applied[i] = sole * k;
        this.planted[i] = foot.phase === 'planted'; this.pitch[i] = foot.pitch;
        const parent = leg.ik.parent!;
        leg.ik.position.copy(parent.worldToLocal(target.clone()));
        parent.getWorldQuaternion(this.parentQ);
        leg.ik.quaternion.copy(this.parentQ.invert().multiply(this.q.setFromAxisAngle(this.up, foot.yaw)));
        // The toe target under the foot at its pitch (0: flat, as at rest; heel up: rolled about the toe, which stays put).
        const rest = this.rig.toeRest[i];
        if (leg.toeIk && rest) {
          leg.toeIk.position.copy(rest.position);
          if (foot.pitch) leg.toeIk.position.applyAxisAngle(AXIS_X, foot.pitch);
          leg.toeIk.quaternion.copy(rest.quaternion);
        }
      });
      this.rig.mesh.updateMatrixWorld(true);
      this.rig.legs.forEach((leg, i) => this.seed(leg, this.targets[i]));
    }
    this.rig.mesh.updateMatrixWorld(true);
    this.ik?.update();
    if (square && this.written) this.squareAnkles(feet);
    this.grant?.update();
    this.rig.mesh.updateMatrixWorld(true);
    if (!this.written || !probe || probe.hopping) {
      this.lift.fill(0); this.pending.fill(0);
    } else {
      // Observe once, after IK and grants. Subtract the signed residual from the lift already applied.
      for (let i = 0; i < 2; i++) if (this.planted[i]) {
        const y = probe.lowestM(i);
        const next = this.lift[i] - y;
        this.pending[i] = Math.abs(y) <= .025 && next > .00005 ? Math.min(.025, next) : 0;
      }
    }
  }

  /**
   * A starting pose for the model's CCD IK. CCD barely moves a knee that is almost straight (the knee, the ankle and the target
   * are nearly on one line, so each knee step is close to zero), so a standing leg stops millimetres short. The two-bone answer
   * (Codex c228 §3: κ from the law of cosines) bends the knee about its own hinge (the model's limit axis, local x) to the right
   * hip-to-ankle distance, then turns the thigh the least way that points the leg at the target, keeping the knee's direction
   * from the motion. The model's CCD then runs from there with its own limits (and has almost nothing left to do).
   */
  private seed(leg: LegBones, target: Vector3): void {
    const a = leg.knee.position, b = leg.ankle.position; // rest offsets: knee in the thigh's frame, ankle in the shin's
    const hip = leg.hip.getWorldPosition(this.seedHip);
    const scale = leg.hip.getWorldScale(this.seedScale).x || 1;
    const d = hip.distanceTo(target) / scale;
    const P = a.y * b.y + a.z * b.z, Q = a.z * b.y - a.y * b.z;
    const C = (d * d - a.lengthSq() - b.lengthSq()) / 2 - a.x * b.x, R = Math.hypot(P, Q);
    if (R < 1e-9) return;
    // P cosθ + Q sinθ = C: the knee angles that give distance d; a forward bend (θ ≥ 0, the knee in front) in the knee's range.
    const phi = Math.atan2(Q, P), spread = Math.acos(Math.max(-1, Math.min(1, C / R)));
    const candidates = [phi + spread, phi - spread].map(t => Math.atan2(Math.sin(t), Math.cos(t))).filter(t => t >= KNEE_MIN && t <= KNEE_MAX);
    if (!candidates.length) return;
    const forward = candidates.filter(t => t >= 0);
    const theta = forward.length ? Math.min(...forward) : Math.max(...candidates);
    leg.knee.quaternion.setFromAxisAngle(AXIS_X, theta);
    leg.knee.updateMatrixWorld(true);
    // Aim the thigh: the least rotation taking hip→ankle onto hip→target.
    const ankle = leg.ankle.getWorldPosition(this.seedAnkle);
    const from = ankle.sub(hip).normalize(), to = this.seedTo.copy(target).sub(hip).normalize();
    const turn = this.seedTurn.setFromUnitVectors(from, to);
    const world = leg.hip.getWorldQuaternion(this.seedWorld);
    const parent = leg.hip.parent!.getWorldQuaternion(this.parentQ);
    leg.hip.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
    leg.hip.updateMatrixWorld(true);
  }
  private readonly seedHip = new Vector3();
  private readonly seedScale = new Vector3();
  private readonly seedAnkle = new Vector3();
  private readonly seedTo = new Vector3();
  private readonly seedTurn = new Quaternion();
  private readonly seedWorld = new Quaternion();

  /** The leg IK only aims ankle → toe, so a foot can roll about that slanted line while the hips go far round it: this sets the ankle
   *  to exactly the foot's yaw and heel pitch, before the grants copy it on. */
  private squareAnkles(feet: readonly FootState[]): void {
    this.rig.legs.forEach((leg, i) => {
      this.q.setFromAxisAngle(this.up, feet[i].yaw).multiply(this.seedTurn.setFromAxisAngle(AXIS_X, feet[i].pitch)).multiply(this.rig.ankleRest[i]);
      leg.ankle.quaternion.copy(leg.ankle.parent!.getWorldQuaternion(this.parentQ).invert().multiply(this.q));
      leg.ankle.updateMatrixWorld(true);
    });
  }

  /** After the frame: where each IK target and each ankle ended up (world scene units), for tests and the debug line. */
  report(): FootReport[] {
    return this.rig.legs.map((leg, i) => ({
      planted: this.written && this.planted[i], pitch: this.pitch[i],
      target: this.targets[i].clone(),
      ankle: leg.ankle.getWorldPosition(new Vector3()),
      toe: leg.toe ? leg.toe.getWorldPosition(new Vector3()) : null,
      ikWorld: leg.ik.getWorldPosition(new Vector3()),
      soleLift: this.written ? this.applied[i] : 0,
    }));
  }
}
