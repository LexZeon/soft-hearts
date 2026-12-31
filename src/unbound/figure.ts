/**
 * Unbound U1: her body in the world (docs/claude/2026-11-12-unbound-u1-part1.md, -part2.md).
 *
 * Loaded the way the companion's stage loads her (src/stage/: loading manager, capped textures, VMD parser, motion fitting for a model that
 * is not the reviewed Gene, layered mixer, local hair/chest physics when on).
 *
 * Her place, heading, steps and hips come from the gait (gait.ts, the one owner of contact); her feet by the model's own leg IK (contact.ts,
 * written last). Residuals (breath, arms, lean, look, arm swing) go through dynamics.ts on top of the motion, restored before the mixer's
 * next update. The VMD is not filtered unless a style group is turned up (style-filter.ts, 0 by default).
 *
 * One frame, in order:
 *   physics restore → residual restore → mixer (no IK yet) → style filter (bypassed at 0) → gait and dynamics step →
 *   residuals → her place → hands on her body (the motion layer's afterBody) → reach guard → foot targets (last write) → IK and grants →
 *   COM measured → physics
 *
 * Units: the scene is in model units (one unit = MMD_UNIT_M meters: the mesh, its IK and physics keep their scale); camera, place and gait in meters.
 */
import { Bone, Box3, Euler, Quaternion, Vector3, type Camera, type SkinnedMesh } from 'three';
import { LayeredMmdAnimation, type MotionLayerClips } from '../stage/motion-layers';
import { relaxedArmRoll } from '../stage/procedural';
import type { DeformToolName, ModelPhysicsSettings } from '../../shared/stage';
import { MMD_UNIT_M, type Placement } from '../../shared/unbound/world';
import { BodyDynamics, BreathOscillator, MOTION_GROUPS, RotationSpring, substeps } from './dynamics';
import { measureShoeRoll } from './shoe-roll';
import { BodyRig, ContactOwner, type FootReport } from './contact';
import { BodyActs, handsWithPoint } from './body-acts/in-figure';
import type { TurnPose, TurnSpec } from './body-acts/turn';
import { Gait, type GaitBody, type GaitKnobs, type Stance } from './gait';
import { VmdStyleFilter } from './style-filter';
import { IntentLayer } from './intent-layer';
import { ArmReach } from './arm-reach';
import type { HandTargets } from './arm-reach-types';
import { softModelOf } from '../stage';
import type { MorphSlot } from '../../shared/actions';
import type { MouthBase, RoundMouth } from '../../shared/behaviors/part-mix/interface';
import { DEFAULT_GAIT_KNOBS } from './gait';
import type { BackWalk } from './gait-back';
import { REST_TARGETS, asksForGaze, movedSense, type BodySense, type PoseTargets } from './motion/generator';
import { toHerFrame, type V3 } from './motion/lens-align';
import { FigureGaze, type EyeHeadParams } from './figure-gaze'; // where she looks: eyes, head and upper body (E1)
import { ClipSwitchBridge } from './clip-switch';
import { figureBone, headBone } from './model/figure-bones';
import { FigureEyes } from './model/eye-slots'; // her eyes by side, where they are seen (T-1265)
import { measureFace } from './model/face-measure'; // I-192: her face for the arrival targets
import { FigureSoft, type FigurePhysics, type PinchNow, type StagePullHit, type StageView } from './figure-soft'; // the jelly, 拉她 and the soft layer (I-238)
import type { FaceGeometry } from '../../shared/unbound/arrival';

/** Scene units per meter. */
export const UNITS_PER_M = 1 / MMD_UNIT_M;

// Loading a model and its clips, and letting it go: model-load.ts (moved out 2026-12-08; the same names from here).
export { loadModel, loadClip, disposeModel, type LoadedModel } from './model-load';
import { disposeModel } from './model-load';

const findBone = figureBone; // exact names first, then the alias table (I-152 step 2)

/** Residual sizes (first picks, by eye in the preview). */
const LEAN_PER_M = 0.5;          // upper-body lean (rad) per meter of hip shift, the other way: her head stays over her feet
const ARM_SWING_RAD = 0.14;      // ≈ 8° each way at a full stride

/** What the figure measured on its last frame (meters, world), for the debug line and tests. */
/** I-154 batch 5: clips over her motion at the mixer's level (UnboundFigure.setMotionLayer). */
export interface FigureMotionLayer {
  restore(): void;
  beforeUpdate(delta: number): void;
  frame(delta: number): void;
  /** 0..1: how much of her arms it holds now. */
  readonly armsHeld: number;
  /**
   * Hands that rest on her body (叉腰): after the residuals move the body they ride on, before her feet and the grants. Required, so a
   * layer that wraps another (WindowUnderLayer, WalkMask) has to pass it on: dropping it left the contact unrun in the app (12-09).
   */
  afterBody(remember: (bone: Bone) => void): void;
}
export interface FigureReport {
  feet: FootReport[];
  com: { x: number; y: number; z: number } | null;
  comMargin: number | null;
  reachDrop: number;
  stance: string;
  steps: number;
}

/** Her model's bounds at rest (model units), as she is measured once when she is made. */
function figureBounds(mesh: SkinnedMesh): Box3 { mesh.updateMatrixWorld(true); return new Box3().setFromObject(mesh); }
/** Her height (model units) as UnboundFigure measures it; I-212: the page's first placement reads it before she is made (her-spot.ts). */
export function figureHeightUnits(mesh: SkinnedMesh): number { const bounds = figureBounds(mesh); return Math.max(1, bounds.max.y - bounds.min.y); }

export class UnboundFigure {
  /** Her height in model units (at rest) and the offset that puts her soles on the floor. */
  readonly heightUnits: number;
  readonly floorUnits: number;
  readonly head: Bone | null;
  private readonly animation: LayeredMmdAnimation;
  private readonly clipSwitch: ClipSwitchBridge;
  private readonly dynamics = new BodyDynamics();
  private readonly breath = new BreathOscillator();
  private readonly chest: Bone | null;
  private readonly center: Bone | null;
  private readonly arms: { bone: Bone; elbow: Bone | null; roll: number; side: 1 | -1 }[] = [];
  private readonly eyes: Bone[];
  private readonly eyeSet: FigureEyes;
  private readonly saved = new Map<Bone, { quaternion: Quaternion; position: Vector3 }>();
  private readonly euler = new Euler();
  private readonly turn = new Quaternion();
  private soleProbe?: (side: number) => number;
  private readonly shoes: GaitBody['shoeRoll'];
  private readonly rig: BodyRig | null;
  private readonly contact: ContactOwner | null;
  private readonly style: VmdStyleFilter;
  private readonly lean = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  private readonly gaze: FigureGaze;
  private readonly neck: Bone | null;
  private readonly armSwing = new RotationSpring({ ...MOTION_GROUPS.arms, eased: true });
  private gait: Gait | null = null;
  private gaitBody: GaitBody | null = null;
  private readonly pending: { goal: Placement; facing: { x: number; z: number } | null; knobs: Partial<GaitKnobs>; stance: Stance };
  private start: Placement;
  private breathStrength = 0.5;
  private armsOwned = false;
  private physics: FigurePhysics | null = null;
  /** Everything soft about her: the jelly, 拉她, the soft layer (figure-soft.ts); called at its places in the frame. */
  private readonly soft: FigureSoft;
  private disposed = false;
  private framed = false;
  private lastReport: FigureReport | null = null;
  private readonly comPoint = new Vector3();
  /** U2: generated motion (layer 2's PoseTargets) through its springs (intent-layer.ts). */
  private readonly intent: IntentLayer;
  private walkOverride: number | null = null;
  private heldStance: 'left' | 'right' | null = null;
  private briskOverride = false;
  private facingOverride = '';
  private readonly pivot: Bone | null;
  /** How tall one of her eyes is (m; null: unknown). */
  readonly eyeSizeM: number | null;
  /** I-192: her face for the arrival targets (model/face-measure.ts; null: not measurable, the director falls back to her height). */
  readonly face: FaceGeometry | null;
  /** How much of a look her eye bones take (figure-gaze.ts). */
  get eyeTurnGain(): number { return this.gaze.eyeTurnGain; }
  private lastSense: BodySense | null = null;
  /** I-154 batch 3: a whole-body layer after her feet and before physics (the window's sleep body); its bones are remembered, put back next frame. */
  private overlay: ((remember: (bone: Bone) => void, delta: number) => void) | null = null;
  /** Something that carries her body along (her small window dragged: window-mode/window-inertia.ts): after the body and a pull, before her feet. */
  private ride: ((remember: (bone: Bone) => void) => void) | null = null;
  setRide(layer: ((remember: (bone: Bone) => void) => void) | null): void { this.ride = layer; }
  setOverlay(layer: ((remember: (bone: Bone) => void, delta: number) => void) | null): void { this.overlay = layer; }
  /**
   * I-154 batch 5: one-shot clips over her motion at the mixer's level (the window's chat gesture, her actions, automatic body motions:
   * window-mode/window-clips.ts). It puts back its writes before the mixer (after the residuals come off), may change the mixer's bindings just
   * before its update, writes right after it, and says how much of her arms it holds (they stay up under it).
   */
  private motionLayer: FigureMotionLayer | null = null;
  setMotionLayer(layer: FigureMotionLayer | null): void { this.motionLayer = layer; }
  /** Batch 5: her motion layers' bindings, for an automatic body motion in the same mixer (src/stage/behavior-body.ts). */
  behaviorBodyBindings(options: { allowBaseProjection?: boolean } = {}) { return this.animation.getBehaviorBodyBindings(options); }
  /** Showcase (docs/claude/2026-11-14-lapwing-showcase.md): her hands reaching (arm-reach.ts), and whether the walk's own look turns head and eyes (on unless a performance owns them). */
  private readonly reach: ArmReach;
  private gaitLook = true;

  /** A body whose own skeleton has no head surface (a VRM's standard body) gets one for the arm reach from the model registered under its mesh
   * (`softModelOf`, set by StandardBody.of): read here, in the one place that builds the reach, so no caller (window, full screen) can forget it (Codex T-753, T-756). */
  constructor(readonly mesh: SkinnedMesh, placement: Placement) {
    const bounds = figureBounds(mesh);
    this.heightUnits = Math.max(1, bounds.max.y - bounds.min.y);
    this.floorUnits = -bounds.min.y;
    this.soft = new FigureSoft(mesh);
    this.animation = new LayeredMmdAnimation(mesh);
    this.clipSwitch = new ClipSwitchBridge(mesh);
    this.head = headBone(mesh);
    this.neck = findBone(mesh, ['首', 'neck', 'Neck']);
    this.chest = findBone(mesh, ['上半身2', '上半身', 'spine', 'Spine', 'Chest']);
    this.center = findBone(mesh, ['センター', '全ての親', 'center', 'Center']);
    this.eyeSet = new FigureEyes(mesh, names => findBone(mesh, names)); this.eyes = this.eyeSet.list; this.eyeSizeM = this.eyeSet.sizeM;
    for (const [names, side] of [[['左腕', 'LeftArm', 'left_arm'], 1], [['右腕', 'RightArm', 'right_arm'], -1]] as const) {
      const bone = findBone(mesh, names), child = bone?.children.find((node): node is Bone => node instanceof Bone);
      if (bone && child) this.arms.push({ bone, elbow: findBone(mesh, side > 0 ? ['左ひじ', 'LeftForeArm'] : ['右ひじ', 'RightForeArm']), roll: relaxedArmRoll(child.position.x, child.position.y), side }); // ui-zh-ok: 模型里的骨骼名
    }
    // The leg IK and grants are solved here, after her feet are placed (the helper would solve them before).
    this.rig = BodyRig.find(mesh);
    this.shoes = this.rig ? measureShoeRoll(this.rig, UNITS_PER_M, bounds.min.y, read => { this.soleProbe = read; }) : undefined;
    const objects = this.animation.helper.objects.get(mesh) as { ikSolver?: { update(): unknown }; grantSolver?: { update(): unknown } } | undefined;
    this.animation.helper.enable('ik', false);
    this.animation.helper.enable('grant', false);
    this.solvers = { ik: objects?.ikSolver ?? null, grant: objects?.grantSolver ?? null };
    this.contact = this.rig ? new ContactOwner(this.rig, UNITS_PER_M, this.solvers.ik, this.solvers.grant) : null;
    this.style = new VmdStyleFilter(mesh);
    this.intent = new IntentLayer(mesh);
    this.reach = new ArmReach(mesh, softModelOf(mesh) ?? undefined);
    this.pivot = findBone(mesh, ['上半身', 'spine', 'Spine']);
    this.face = measureFace(mesh, this.head, this.eyes, MMD_UNIT_M);
    this.gaze = new FigureGaze(mesh, { chest: this.chest, neck: this.neck, head: this.head, eyes: this.eyes });
    // Her first appearance: at rest where she stands (no glide in from elsewhere).
    this.start = { ...placement };
    this.pending = { goal: { ...placement }, facing: null, knobs: {}, stance: 'both' };
    this.dynamics.begin('breath', 0);
    this.dynamics.begin('armsDown', 1);
    this.placeMesh(placement.xM, -placement.depthM, 0);
  }
  private readonly solvers: { ik: { update(): unknown } | null; grant: { update(): unknown } | null };

  get heightM(): number { return this.heightUnits * MMD_UNIT_M; }
  /** Where she is now, meters (world). */
  get placement(): Placement {
    const root = this.gait?.rootState;
    return root ? { xM: root.x, depthM: -root.z } : { ...this.pending.goal };
  }
  /** Facing (rad, 0 = toward the viewer's side of her world). */
  get heading(): number { return this.turnPose?.heading ?? this.gait?.rootState.heading ?? 0; }
  /** I-128 (body-acts/in-figure.ts): a turn where she stands, a point at your screen. turnAround false: not now (or no leg IK). */
  readonly acts = new BodyActs();
  turnAround(spec: TurnSpec): boolean {
    if (!this.gait || !this.contact || !this.gaitBody || !this.acts.turnAround(spec, this.gait, this.gaitBody)) return false;
    this.turnGoal = this.gait.goalPoint;
    return true;
  }
  private turnGoal = { x: 0, z: 0 };
  /** False only for a model that can never turn here (no leg IK). Before her first frame: not known, so true. */
  get canTurn(): boolean { return !this.gait || !!this.contact; }
  private turnPose: TurnPose | null = null;
  private asked: { hands?: HandTargets; eyes: { yaw: number; pitch: number } | null } = { eyes: null };
  /** Walking, turning or still settling her feet. */
  get moving(): boolean { return this.acts.turning || (this.gait?.moving ?? (this.pending.goal.xM !== this.start.xM || this.pending.goal.depthM !== this.start.depthM)); }
  /** Read-only, for the preview measurements: each eye bone's rotation against the head, in degrees (yaw about her up axis, pitch about her left-right axis). */
  eyeInHead(): { yaw: number; pitch: number }[] {
    const e = new Euler();
    return this.eyes.map(eye => { e.setFromQuaternion(eye.quaternion, 'YXZ'); return { yaw: e.y * 180 / Math.PI, pitch: e.x * 180 / Math.PI }; });
  }
  get walking(): boolean { return this.acts.turning || (this.gait?.walking ?? false); }
  /** Feet, COM and balance of the last frame (null before the first). */
  get report(): FigureReport | null { return this.lastReport; }
  /** The contact owner's mode ('motion' lets a motion's own foot IK play as authored). */
  setContactMode(mode: 'ground' | 'motion'): void { if (this.contact) this.contact.mode = mode; }
  /** The VMD style softening per group (0 = untouched, the default). */
  get styleFilter(): VmdStyleFilter { return this.style; }

  /** The companion's motion layers (pose / gesture / expression); null clips mean breath only. */
  setClips(clips: MotionLayerClips, legacy: boolean, options: { unseen?: boolean } = {}): void {
    this.restoreResiduals();
    // `unseen`: framed but not drawn yet (the window's first motions, before she fades in; window-stage.ts): as before her first frame.
    const bridged = this.framed && options.unseen !== true;
    if (bridged) this.clipSwitch.switch(() => this.animation.setClips(clips, { legacy })); // shown: bridged, never a jump (clip-switch.ts)
    else { this.clipSwitch.restore(); this.animation.setClips(clips, { legacy }); }
    this.armsOwned = !!clips.pose || (!legacy && !!clips.gesture);
    // Before her first frame the arms simply start where the motion has them; later changes ease.
    if (!bridged) this.dynamics.begin('armsDown', this.armsOwned ? 0 : 1);
  }
  /** Targets only: where she should stand. She walks there. */
  place(placement: Placement): void {
    if (!Number.isFinite(placement.xM) || !Number.isFinite(placement.depthM)) return;
    this.pending.goal = { ...placement };
    this.gait?.setGoal(placement.xM, -placement.depthM);
  }
  /** I-297 (floor-crossing.ts, unseen): another screen's metres: she stands at `at` in the same pose and goes on to `goal`. */
  changeFloor(at: Placement, goal: Placement = at): void {
    const was = this.placement, dx = at.xM - was.xM, dz = was.depthM - at.depthM;
    this.acts.reset(); this.turnPose = null; // I-128: a turn does not cross screens
    if (this.gait) { this.gait.changeFloor(dx, dz); this.hidePhysics(); } else this.start = { ...at };
    if (this.lastSense) this.lastSense = movedSense(this.lastSense, dx, dz);
    this.place(goal);
  }
  /** Who she turns to when she is not walking somewhere (the viewer's eye, world meters on her floor). */
  faceToward(point: { x: number; z: number } | null): void { this.pending.facing = point ? { ...point } : null; if (!this.facingOverride) this.gait?.setFacingPoint(point); }
  /**
   * The scene's walk. A walk of hers at a pace of its own (walkOverride, from the pose targets) keeps that pace while this is written again:
   * the scene's is what she returns to (12-04: a scene that only changed the physics settings put a 0.5 m/s walk at the scene's 0.7).
   */
  setGait(knobs: Partial<GaitKnobs>): void {
    Object.assign(this.pending.knobs, knobs);
    this.gait?.setKnobs(this.walkOverride == null ? knobs : { ...knobs, speedMps: this.walkOverride });
  }
  /** The scene's stance: both feet, or standing on one (the other lifted once her weight is over the support foot). Waits while a pull holds a leg. */
  setStance(stance: Stance): void { this.pending.stance = stance; if (!this.heldStance) this.gait?.setStance(stance); }
  /**
   * A pull has one of her legs: her weight on the other foot until it lets go (null: the scene's stance again). Kept apart from the scene's
   * stance, so a scene applied again meanwhile does not put the held foot down (12-04, the same refresh as above).
   */
  holdStance(stance: 'left' | 'right' | null): void { this.heldStance = stance; this.gait?.setStance(stance ?? this.pending.stance); }
  /**
   * U2, the one input from layer 2 (a generator's PoseTargets, docs/claude/2026-11-12-unbound-peek.md): goals only. Her place goes
   * to the gait (she walks), the rest to the intent layer's springs; nothing here writes a bone.
   */
  setPoseTargets(targets: PoseTargets): void {
    this.intent.set(targets);
    this.reach.set(targets.hands);
    this.gaze.target = asksForGaze(targets) ? { yaw: targets.eyes.yaw, pitch: targets.eyes.pitch } : null;
    this.asked = { hands: targets.hands, eyes: this.gaze.target };
    this.gaze.setRecenter(targets.gazeRecenter);
    if (targets.place && Number.isFinite(targets.place.x) && Number.isFinite(targets.place.z)) this.gait?.setGoal(targets.place.x, targets.place.z);
    if (targets.hop) this.gait?.hop(targets.hop); // U2 E2: a new id starts a hop when she stands still; the same id again is ignored
    const facing = targets.facing && Number.isFinite(targets.facing.x) && Number.isFinite(targets.facing.z) ? targets.facing : null;
    const facingKey = facing ? `${facing.x.toFixed(4)},${facing.z.toFixed(4)}` : '';
    if (facingKey !== this.facingOverride) { this.facingOverride = facingKey; this.gait?.setFacingPoint(facing ?? this.pending.facing); }
    const speed = targets.walkSpeedMps, brisk = targets.walkBrisk === true;
    if (speed !== this.walkOverride || brisk !== this.briskOverride) {
      this.walkOverride = speed; this.briskOverride = brisk;
      this.gait?.setKnobs({ speedMps: speed ?? this.pending.knobs.speedMps ?? DEFAULT_GAIT_KNOBS.speedMps, brisk });
    }
  }
  /** Back to no generated motion at all (the residuals ease out to nothing). */
  clearPoseTargets(): void { this.setPoseTargets({ ...REST_TARGETS }); }
  /** What her body measured on the last frame (world meters), for the director and its generator. */
  get sense(): BodySense | null { return this.lastSense; }
  /** The intent layer has her upright and on her heels again (eyes and face may still be easing). */
  get intentIdle(): boolean { return this.intent.settled; }
  /** U2 E2: how far her arms are raised (0..1), and her hips' hop lift (m), as realized now. */
  get armsRaised(): number { return this.intent.armsRaised; }
  get hopLift(): number { return this.gait?.hopLift ?? 0; }
  /** Showcase: the walk's own look off (a performance owns head and eyes), slot morphs as the page's profile verified them, the fingers' clearance (m). */
  setGaitLook(on: boolean): void { this.gaitLook = on; }
  /** Showcase: her own eye-head balance (e.g. a three-quarter head that keeps more of a held look in the eyes). Starts the coordinator over. */
  setGazeParams(params: Partial<EyeHeadParams>): void { this.gaze.setParams(params); }
  setSlotMorphs(map: Partial<Record<MorphSlot, number>> | null): void { this.intent.setSlotMorphs(map); }
  /** I-175: her mouth's eased "lip-sync owns the opening" (mouth.ts) and the base shape her face wrote last (intent-layer.ts). */
  setMouthTalk(talk: number, roundMouth?: RoundMouth): void { this.intent.setMouthTalk(talk, roundMouth); }
  get mouthBase(): MouthBase { return this.intent.mouthBase; }
  get handClearance(): number | null { return this.reach.clearance(); }
  get handsUp(): number { return this.reach.raised; }
  /** Codex T-261: her arm reach can write every pose (a VRM's standard body cannot). Per side and pose, and each hand's receipt: `hands` (arm-ability.ts). */
  get armsCan(): boolean { return this.reach.available; }
  get hands(): Pick<ArmReach, 'can' | 'noHand' | 'receipts' | 'active' | 'shoulder'> { return this.reach; }
  canAim(wrist: Bone, mark: Parameters<ArmReach['canAim']>[1]): boolean { return this.reach.canAim(wrist, mark); }
  setBreath(strength: number): void { if (Number.isFinite(strength)) this.breathStrength = Math.min(1, Math.max(0, strength)); }
  /** 「测试：待机定格」: her pose layer crossfades by `weight` to its first frame, held (../stage/motion-layers.ts). */
  holdPose(weight: number): void { this.animation.holdPose(weight); }
  /** T-790 prototype (window-mode/window-listening.ts): the mixer's clock rate (her stand's loop, an automatic body motion): 0 holds them where they are. */
  setActionClock(rate: number): void { this.actionClock = Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1; }
  private actionClock = 1;
  /** 待机定格's two knobs as they are (tests, read only): the gait's standing-shift knob and the playing stand's weight (both 1 when not held). */
  get stanceHold(): { standShift: number; pose: number | null } { return { standShift: this.pending.knobs.standShift ?? 1, pose: this.animation.poseWeight }; }
  attachPhysics(physics: FigurePhysics | null): void { this.physics?.dispose(); this.physics = physics; }
  get hasPhysics(): boolean { return !!this.physics; }
  /** Nothing is drawn (I-154 window mode, hidden): physics pauses, the soft layers clear; the next frame resumes. */
  hidePhysics(): void { this.physics?.setVisible(false); this.soft.hide(); }
  /** Step 1B: the physics budget follows the quality tier (in place; no rebuild). */
  configurePhysics(settings: ModelPhysicsSettings): void { this.physics?.configure(settings); }
  /** I-147, I-238: the model's lab tuning for the jelly and the soft layer. */
  configureJelly(settings: ModelPhysicsSettings): void { this.soft.configure(settings); }
  /** I-256: the touch input's pinch and its view, for the soft layer (read only). */
  setPinch(pinch: PinchNow | null, view: StageView | null): void { this.soft.setPinch(pinch, view); }
  get softState() { return this.soft.state; }
  /** I-256: how far the held cheek went in the pinch that just ended (0–1); null: none. */
  pinchStrength(): number | null { return this.soft.pinchStrength(); }
  trySoft(tool: 'any' | 'poke' | DeformToolName, side: 1 | -1 = 1): boolean { return this.soft.tryOut(tool, side); }
  /** The settings page 「软软的」 (src/stage/deform/soft-report.ts): look at the model for the soft layer, and what was found. */
  lookSoft(): void { this.soft.look(); }
  softReport() { return this.soft.report(); }
  /** The soft layer's puff, read only: what her face does that swells the cheeks, and the cheek-puff action's shape. */
  setPuff(face: Parameters<FigureSoft['setPuff']>[0]): void { this.soft.setPuff(face); }
  setPuffAction(puff: number, pout = 0): void { this.soft.setPuffAction(puff, pout); }
  /** The soft layer's box (src/stage/deform/box/), read only: what her face and mood show that gives her head and chest a little shape. */
  setSoftFace(face: Parameters<FigureSoft['setFace']>[0]): void { this.soft.setFace(face); }
  /** The cheek-puff action may be done by the soft layer here (it is on, the puff is on, her cheeks were found). */
  get softPuffReady(): boolean { return this.soft.puffReady; }
  /** The soft layer's press (贴): how much closer the director brings her face now (m) and the camera; how much closer it may (m, 0: none). */
  setSoftPress(closerM: number, camera: Camera | null): void { this.soft.setPress(closerM, camera); }
  softPressReachM(): number { return this.soft.pressReachM(); }
  /** A same-model character change reuses this figure. */
  cutSoftPress(): void { this.soft.cutPress(); }
  /** Where the press's glass fog forms now (figure-soft.ts); null: none, wipe it. */
  softPressFog(): ReturnType<FigureSoft['pressFog']> { return this.soft.pressFog(); }

  // ---- step 5 拉她 (src/unbound/pull-input.ts drives these; the layer is src/stage/pull/) --------------------------------------
  /** The piece of her under the window point (CSS px), or null. */
  pullHit(view: StageView, x: number, y: number): StagePullHit | null { return this.soft.pullHit(view, x, y, this.heightUnits); }
  pullStart(hit: StagePullHit, view: StageView): boolean { return this.soft.pullStart(hit, view); }
  pullTo(view: StageView, x: number, y: number): void { this.soft.pulling.to(view, x, y); }
  pullEnd(): void { this.soft.pullEnd(); }
  /** The soft layer's half of a press on her (looks only): taken? the hand, let go (figure-soft.ts). */
  softPress(view: StageView, x: number, y: number): boolean { return this.soft.pressBody(view, x, y); }
  /** The soft stretch of the press just taken (CSS px; null: none). */
  softSpanPx(): number | null { return this.soft.bodySpan(); }
  softHand(view: StageView, x: number, y: number): void { this.soft.handTo(view, x, y); }
  softLetGo(): void { this.soft.letGo(); }
  setPullStance(stance: { compliance: number; pace: number } | null): void { this.soft.pulling.setStance(stance); }
  get pullEngaged(): boolean { return this.soft.pulling.engaged; }
  get pullState() { return this.soft.pulling.getState(); }
  /** The pull as her body shows it, meters on her floor (x across, z toward you); zero when settled. */
  pullShownM(): { x: number; z: number } { const v = this.soft.pulling.shownPull(new Vector3()); return { x: v.x / UNITS_PER_M, z: v.z / UNITS_PER_M }; }
  /** Where her root is now (m on her floor). */
  get rootM(): { x: number; z: number } { const r = this.gait?.rootState; return r ? { x: r.x, z: r.z } : { x: this.pending.goal.xM, z: -this.pending.goal.depthM }; }
  /** Her goal and root speed now (m, m/s on her floor; I-209 step 3: the stage keeps the goal clear of the others). */
  get goalM(): { x: number; z: number } { return this.gait?.goalPoint ?? { x: this.pending.goal.xM, z: -this.pending.goal.depthM }; }
  get velocityM(): { x: number; z: number } { return this.gait?.velocity ?? { x: 0, z: 0 }; }
  /** I-308: a way behind her is gone facing you (gait-back.ts); null: as ever. */
  backAway(ask: BackWalk | null): void { this.gait?.setBackWalk(ask); }
  /** Step 5c: walk toward this point (m on her floor). Only the gait's goal: it alone moves her feet, at her walking speed at most. */
  followTo(point: { x: number; z: number }): void { if (Number.isFinite(point.x) && Number.isFinite(point.z)) this.gait?.setGoal(point.x, point.z); }

  /** One frame (see the order at the top). */
  frame(delta: number, physicsDelta = delta): void {
    if (this.disposed) return;
    this.framed = true;
    this.physics?.restore();
    this.soft.restore(); // last frame's follow-through (it ran after the residuals, so it comes off before them)
    this.restoreResiduals();
    this.motionLayer?.restore();
    this.clipSwitch.restore();
    this.motionLayer?.beforeUpdate(delta * this.actionClock);
    this.animation.helper.update(delta * this.actionClock);
    this.clipSwitch.frame(delta);
    this.motionLayer?.frame(delta);
    const { count, h } = substeps(delta);
    if (this.style.active) this.style.apply(count, h, bone => this.remember(bone));
    if (!this.gait) this.beginGait();
    const gait = this.gait!;
    const act = this.acts.step(delta, this.lastSense), turn = this.turnPose = act.turn; // I-128: a turn owns her feet, heading and hips; the gait waits
    if (!turn) { gait.setTiptoe(this.intent.tiptoe); gait.step(delta); }
    this.dynamics.target('breath', this.breath.step(delta) * this.breathStrength * this.intent.breath);
    this.dynamics.target('armsDown', this.armsOwned ? 0 : 1 - (this.motionLayer?.armsHeld ?? 0));
    this.dynamics.step(delta);
    const pelvis = turn?.pelvis ?? gait.pelvis, turnLeft = turn ? 0 : gait.turnLeft;
    if (turn) this.gaze.target = null; // her head has its own part in the turn (the spot); the gaze comes back after it
    if (act.point) {
      this.gaze.target = act.point.done ? this.asked.eyes : act.point.eyes; // eyes first; the head follows through the gaze's own split
      this.reach.set(act.point.done ? this.asked.hands : handsWithPoint(this.asked.hands, act.point.hands));
    }
    this.lean.target(0, 0, pelvis.lateral * LEAN_PER_M);
    // E1: where she looks (a target from layer 2, else where she is going) → eyes, head and upper body, per sub-step.
    const travel = FigureGaze.travel(this.gaitLook ? turnLeft : 0); // showcase: the performance gives the gaze itself
    this.armSwing.target(gait.armSwing * ARM_SWING_RAD, 0, 0);
    for (let i = 0; i < count; i++) {
      this.gaze.step(h, travel, this.intent.eyesLag);
      this.lean.advance(h); this.armSwing.advance(h); this.intent.advance(h); this.reach.advance(h);
    }

    // Residuals on top of the motion (restored next frame).
    const breath = this.dynamics.value('breath');
    this.rotate(this.chest, breath * 0.012, 0, 0);
    if (!this.lean.idle) this.rotateBy(this.chest, this.lean.quaternion(this.turn), false);
    this.gaze.apply((bone, rotation) => this.rotateBy(bone, rotation, false));
    const showOff = this.soft.trialTurn(delta); // 「试一下」 of the soft layer's box: she turns her head twice herself
    if (showOff !== 0) this.rotate(this.head ?? this.neck, 0, showOff, 0);
    const leanIn = this.soft.trialLean(delta); // the press's 「试一下」: she leans in to the glass herself
    if (leanIn !== 0) this.rotate(this.chest, leanIn, 0, 0);
    const down = this.dynamics.value('armsDown');
    if (down > 1e-4) for (const arm of this.arms) this.rotate(arm.bone, 0, 0, arm.roll * down);
    if (!this.armSwing.idle) {
      const swing = this.armSwing.value.x;
      // Pre-multiplied (her left-right axis): a hanging arm swings forward for −x on her left, +x on her right.
      for (const arm of this.arms) this.rotateBy(arm.bone, this.turn.setFromAxisAngle(AXIS_X, -swing * arm.side), true);
    }
    this.intent.apply((bone, rotation) => this.rotateBy(bone, rotation, false), bone => this.saved.get(bone)?.quaternion ?? bone.quaternion); // U2
    this.acts.pose((bone, x, y, z) => this.rotate(bone, x, y, z), { chest: this.chest, neck: this.neck, head: this.head, arms: this.arms }, turn, this.motionLayer?.armsHeld);
    if (this.center) {
      this.remember(this.center);
      const k = UNITS_PER_M, extra = this.intent.pelvis;
      this.center.position.x += (pelvis.lateral + extra.lateral) * k;
      this.center.position.y += (pelvis.vertical + extra.vertical) * k + breath * this.heightUnits * 0.0015;
      this.center.position.z += (pelvis.forward + extra.forward) * k;
    }
    const at = gait.rootState, root = turn ? { x: at.x + turn.moved.x, z: at.z + turn.moved.z, heading: turn.heading } : at, feet = turn?.feet ?? gait.footStates;
    this.placeMesh(root.x, root.z, root.heading);
    if (this.reach.active) { this.mesh.updateMatrixWorld(true); this.reach.apply(bone => this.remember(bone)); } // showcase: hands, after the body they ride on
    if (this.soft.pulling.engaged) this.soft.framePull(bone => this.remember(bone), delta, this.heightUnits); // step 5: after the body it rides on, before her feet (the lean moves her weight; the gait steps)
    this.ride?.(bone => this.remember(bone));
    if (this.motionLayer) { this.mesh.updateMatrixWorld(true); this.motionLayer.afterBody(bone => this.remember(bone)); }

    // Her feet, last: the reach guard may lower her hips a little; then the only write of the foot targets, then IK.
    let reachDrop = 0;
    if (this.contact && this.gaitBody) {
      for (const bone of this.contact.bones) this.remember(bone);
      reachDrop = this.contact.guardReach(feet, this.gaitBody.ankleHeight, this.gaitBody.legLength);
      // Do not lift the feet on entry into a stationary pose. Once walking, keep the last support through braking.
      this.contact.writeAndSolve(feet, this.gaitBody.ankleHeight, this.soleProbe && (turn || gait.walking || gait.stepCount > 0) ? {
        lowestM: this.soleProbe, step: i => (turn ? turn.swing[i] : gait.soleStep(i)), hopping: gait.hopPhase !== null, carry: !!turn,
      } : undefined, !!turn);
    } else {
      this.mesh.updateMatrixWorld(true);
      this.solvers.ik?.update(); this.solvers.grant?.update();
      this.mesh.updateMatrixWorld(true);
    }
    const com = this.rig?.com(this.comPoint) ?? null;
    const comM = com ? { x: com.x / UNITS_PER_M, y: com.y / UNITS_PER_M, z: com.z / UNITS_PER_M } : null;
    gait.setCom(comM ? { x: comM.x, z: comM.z } : null);
    this.lastReport = { feet: this.contact?.report() ?? [], com: comM, comMargin: gait.comMargin(), reachDrop, stance: gait.stance, steps: gait.stepCount };
    this.lastSense = this.measureSense(gait, root);
    if (turn?.done) { this.turnPose = null; const goal = gait.goalPoint; gait.changeFloor(turn.moved.x, turn.moved.z); if (goal.x !== this.turnGoal.x || goal.z !== this.turnGoal.z) gait.setGoal(goal.x, goal.z); /* a walk asked while she turned keeps its own place */ this.pending.goal = { xM: gait.goalPoint.x, depthM: -gait.goalPoint.z }; } // she ends nearer: the gait's whole state goes there, nothing of her moves
    if (this.overlay) { this.mesh.updateMatrixWorld(true); this.overlay(bone => this.remember(bone), delta); this.mesh.updateMatrixWorld(true); }

    this.soft.frame(delta, breath, gait.hopLift); // after the final pose, before physics
    this.physics?.setVisible(true);
    this.physics?.frame(physicsDelta);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics?.dispose(); this.physics = null;
    this.soft.dispose();
    this.clipSwitch.dispose();
    this.animation.dispose();
    this.mesh.removeFromParent();
    disposeModel(this.mesh);
  }

  /** Her gait starts from the pose the motion has on her first frame: feet where they are, facing the viewer. */
  private beginGait(): void {
    const start = this.start, facing = this.pending.facing;
    const heading = facing ? Math.atan2(facing.x - start.xM, facing.z + start.depthM) : 0;
    this.placeMesh(start.xM, -start.depthM, heading);
    let feet: [{ x: number; z: number; yaw: number }, { x: number; z: number; yaw: number }] | undefined;
    if (this.rig) {
      this.gaitBody = this.rig.gaitBody(UNITS_PER_M, this.floorUnits);
      if (this.shoes) this.gaitBody.shoeRoll = this.shoes;
      const world = (bone: Bone) => bone.getWorldPosition(new Vector3()).divideScalar(UNITS_PER_M);
      feet = this.rig.legs.map(leg => { const p = world(leg.ik); return { x: p.x, z: p.z, yaw: heading }; }) as typeof feet;
    }
    const body: GaitBody = this.gaitBody ?? { home: [{ x: 0.07, z: 0 }, { x: -0.07, z: 0 }], ankleHeight: 0.1, legLength: 0.75, hipHeight: 0.85, foot: { heel: 0.04, toe: 0.12, halfWidth: 0.035 }, toe: { forward: 0.12, drop: 0.1 } };
    const gait = this.gait = new Gait(body, { x: start.xM, z: -start.depthM, heading }, feet);
    gait.setKnobs(this.pending.knobs);
    gait.setFacingPoint(facing);
    gait.setStance(this.heldStance ?? this.pending.stance);
    gait.setGoal(this.pending.goal.xM, -this.pending.goal.depthM);
  }

  private placeMesh(x: number, z: number, heading: number): void {
    this.mesh.position.set(x * UNITS_PER_M, this.floorUnits, z * UNITS_PER_M);
    this.mesh.rotation.set(0, heading, 0);
    this.mesh.updateMatrixWorld(true);
  }
  private remember(bone: Bone): void {
    if (!this.saved.has(bone)) this.saved.set(bone, { quaternion: bone.quaternion.clone(), position: bone.position.clone() });
  }
  private rotate(bone: Bone | null, x: number, y: number, z: number): void {
    if (!bone) return;
    this.remember(bone);
    bone.quaternion.multiply(this.turn.setFromEuler(this.euler.set(x, y, z)));
  }
  /** Post-multiplied: in the bone's own frame; pre-multiplied: in its parent's frame. */
  private rotateBy(bone: Bone | null, rotation: Quaternion, pre: boolean): void {
    if (!bone) return;
    this.remember(bone);
    if (pre) bone.quaternion.premultiply(rotation); else bone.quaternion.multiply(rotation);
  }
  /** E1, for tests and the developer view: whether the last look target was let go (too far round: she looks where she is going). */
  get gazeReleased(): boolean { return this.gaze.released; }
  /** I-169, developer mode's gaze readout (read only; figure-gaze.ts). */
  get gazeShown(): FigureGaze['shown'] { return this.gaze.shown; }

  /** Her eyes, head and lean pivot after IK (world meters), and the same in her own frame. */
  private measureSense(gait: Gait, root: { x: number; z: number; heading: number }): BodySense {
    const at = (bone: Bone | null, offset?: Vector3): V3 | null => {
      if (!bone) return null;
      // An eye: its visible centre, carried by the head (the eye bone's parent), so her own saccades do not move the point she aligns.
      const p = (offset && bone.parent ? bone.parent.localToWorld(this.senseVector.copy(bone.position).add(offset)) : bone.getWorldPosition(this.senseVector)).divideScalar(UNITS_PER_M);
      return { x: p.x, y: p.y, z: p.z };
    };
    // The eyes as you see them (each eye's visible centre, moving with the eye bone), not the bones' pivots; by side (eye-slots.ts).
    const { eyes, line, one } = this.eyeSet.read(at, this.head, UNITS_PER_M), head = at(this.head), pivot = at(this.pivot);
    const local = (p: V3) => toHerFrame({ x: p.x - root.x, y: p.y, z: p.z - root.z }, root.heading);
    const frame = line && pivot ? { eyes: { left: local(line.left), right: local(line.right) }, pivot: local(pivot) } : null;
    const p = this.intent.pelvis;
    return { root, moving: gait.moving, stepping: gait.stepping, eyes, head, frame, ...(frame ? one : {}), tiptoeRise: gait.tiptoeRise, eyeSizeM: this.eyeSizeM, face: this.face, offsets: { lateral: p.lateral, forward: p.forward, up: p.vertical + gait.tiptoeLift }, gaitToCome: gait.toCome,
      // The margin over a two-foot support only: in a step the COM is meant to pass outside the one foot down (that is walking, not a wobble).
      hop: { phase: gait.hopPhase, id: gait.lastHopRequest, landed: gait.hopsDone }, comMargin: gait.footStates.every(f => f.phase === 'planted') ? gait.comMargin() : null };
  }
  private readonly senseVector = new Vector3();
  private restoreResiduals(): void {
    this.intent.restore();
    for (const [bone, value] of this.saved) { bone.quaternion.copy(value.quaternion); bone.position.copy(value.position); }
    this.saved.clear();
  }
}

const AXIS_X = new Vector3(1, 0, 0);
