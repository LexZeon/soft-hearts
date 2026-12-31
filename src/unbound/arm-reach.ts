/**
 * Unbound showcase (docs/claude/2026-11-14-lapwing-showcase.md): her hands, generated live — a hand to her cheek, chin or mouth,
 * an open-palm wave beside her face, a small wave at her chest. No keyframes: a target point and a hand orientation per side,
 * each through its own springs (layer 3), then an analytic two-bone reach (upper arm, forearm) and the hand turned to the wanted
 * orientation, the forearm twist bone taking half of the twist. The result is blended with whatever the motion has by a weight
 * that eases in and out, so a hand rises from her side and goes back there; it never jumps.
 *
 * Not touching her face: the face points come from the model's own head (the vertices its head bone carries), so each target is a
 * few centimeters off that surface along its normal; `clearance()` measures the fingers against the same head (tests, preview).
 *
 * Written after the body's other residuals and before the leg IK (figure.ts), on bones the figure remembers and restores.
 */
import { Bone, Quaternion, Vector3, type SkinnedMesh } from 'three';
import { Spring, type SpringSpec } from './dynamics';
import { limbChain, limbChainFault } from '../../shared/foundation/bone-chain';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { measureHead, restPosition, type HeadShape } from './arm-reach-head';
import { chestFront, type ChestSource } from './chest-front';
import { measureArmHead, type ArmHeadSource } from './measured-arm-head';
import { aimProbe, markedAimCarried, type AimMark } from './aim-marks';
import { figureBone } from './model/figure-bones';
import { aimGoal, frameOf, type HandGoal } from './arm-reach-math';
import { gestureGoal } from './arm-reach-goal';
import { pointAtGoal } from './body-acts/point-goal';
import { HandReceipts, type HandMissingReason, type HandSide } from './arm-ability';
import { REACH_FINGERS as FINGERS, fingerNumbering, handMissingReason, handThumbJoints, thumbShapeRows } from './arm-finger-roots';
import { HandOwnership } from '../../shared/foundation/hand-ownership';
import { HANDOFF_ACCEL_M, HANDOFF_ARM_M, HANDOFF_TURN_ACCEL, HandHandoff, LET_GO_ACCEL_M, gestureTakesOver, holdTakesOver } from './arm-handoff';
import { FAR_M, nextPush } from './arm-reach-push';
import { HeadClearance, handSegments } from './arm-reach-clearance';
import { solveArm, type Side } from './arm-reach-side';
import { OffWorn } from './hand-off-worn';

export * from './arm-reach-types';
import type { HandPose, HandTarget, HandTargets } from './arm-reach-types';

const UNITS = 1 / MMD_UNIT_M;
const WEIGHT_SPRING: SpringSpec = { hz: 1.0, eased: true }; // round 5: up in about a second, so a 2–3 s hand beat reads
const POINT_SPRING: SpringSpec = { hz: 2.0, eased: true };
/**
 * The push off her face reaches the drawn hand through this, not through the point springs (wrist round 3): at their 2 Hz a hand closing in on
 * a turned head went 8.5 mm through her before the push arrived (Codex T-1864); at 7 Hz it is turned aside in time (0 crossings at 60 fps).
 * Faster still adds an unexpected step (R29d) with little more clearance; a lead on the closing speed was tried and dropped (30 and 60 fps
 * drifted 17 mm apart; docs/claude/2026-12-20-one-wrist-one-owner.md, round 3).
 */
const PUSH_SPRING: SpringSpec = { hz: 7, eased: true };
const AXIS_SPRING: SpringSpec = { hz: 2.2, eased: true };
/**
 * 'aim' follows a performer that already eases its arm: the weight, the hand's place and its turn follow it this closely (two springs
 * of 8 Hz in a row: about 40 ms behind), which keeps the count strokes and the reveal on time and still turns any jump into a move.
 * A side that was busy with another gesture (or behind the performer) first catches up at WEIGHT_SPRING, then tracks.
 */
export const AIM_TRACK: SpringSpec = { hz: 8, eased: true };
/** The weight counts as caught up with the performer within this. */
const AIM_CAUGHT = 0.02;
/** A hand counts as down (its reach weight) below this: a new gesture may start fresh. */
const ARM_DOWN = 0.01;
/** The hold's handoff draws the hold whole until the reach's presence is this close to whole. */
const HELD_WHOLE = 0.999;


// The one lookup of every arm writer and of her body (shared/foundation/bone-lookup.ts): the exact name, else the part it stands for, so a PMX
// with renamed bones (RightArm, RightHand, RightIndex1) has the arms its performers find too (2026-12-14, DeepSeek C-552's naming note).
const find = (mesh: SkinnedMesh, name: string) => figureBone(mesh, [name]);
/** Goals of her own trunk: they need her bones only, no face. */
const isWave = (pose: HandPose | undefined): boolean => pose === 'wave-big' || pose === 'wave-small' || pose === 'chest';
/** A hand that is down keeps nothing of its last gesture: its springs start where the next goal is, its push and its blend's way afresh. */
const settle = (side: Side): void => { side.at = null; side.started = false; side.twistAngle = null; side.push = 0; side.pushSeen.reset(0); side.ways.clear(); };

export class ArmReach {
  private readonly sides: Side[] = [];
  /** A hand the constructor built no side for, and why (the 'missing' receipt's reason). */
  private readonly noSide: Partial<Record<HandSide, HandMissingReason>> = {};
  private readonly head: Bone | null;
  private readonly chest: Bone | null;
  private readonly shape: HeadShape | null;
  /** I-313: the front of her chest, read the first time a hand goes there (chest-front.ts). */
  private offWorn: OffWorn | null | undefined; private chestAt: Vector3 | null = null; private chestSource: ChestSource | null = null;
  /** The hand's clearance against her own triangles (arm-reach-clearance.ts). */
  private readonly clear: HeadClearance | null;
  private targets: HandTargets = { left: null, right: null };
  private readonly v = { a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3(), e: new Vector3() };
  private readonly q = { a: new Quaternion(), b: new Quaternion(), c: new Quaternion() };

  /** The head surface came from the model's own skin through `source`, not from this skeleton's geometry (a VRM's standard body has none). */
  private readonly measuredOnly: boolean;

  constructor(private readonly mesh: SkinnedMesh, source?: ArmHeadSource) {
    this.head = find(mesh, '頭');
    this.chest = find(mesh, '上半身2') ?? find(mesh, '上半身');
    // Whose finger each bone is, once for this model (2026-12-20, hand-ownership.ts): a finger name finds only a bone of its own hand.
    const hands = new HandOwnership(mesh.skeleton.bones);
    for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
      const upper = find(mesh, `${prefix}腕`), elbow = find(mesh, `${prefix}ひじ`), wrist = find(mesh, `${prefix}手首`), bones = mesh.skeleton.bones;
      // Each finger from the bone on the wrist, as the model numbers it (DeepSeek c598 #6: a finger numbered from 0; arm-finger-roots.ts); null: unreadable.
      const numbered = wrist ? FINGERS.map(f => fingerNumbering(bones, wrist, find(mesh, `${prefix}${f}１`))) : [];
      const [index, middle, , little] = numbered.map(n => n?.root ?? null);
      // The middle root is the only one that may be missing (Codex T-718): the palm is then estimated between the index and little roots.
      // Another numbering (中指1) is a different naming, not a missing bone: that side is left alone. ui-zh-ok: PMX bone name, not UI text
      // One reason per side, in a stable order, the same whichever finger carries the fault (arm-finger-roots.ts handMissingReason; DeepSeek c606, c607 #6).
      const why = handMissingReason(hands, prefix, { upper, elbow, wrist }, numbered);
      if (why || !upper || !elbow || !wrist || !index || !little) { this.noSide[s === 1 ? 'left' : 'right'] = why ?? 'no-arm-chain'; continue; }
      // T-718: only one arm by these names, each joint under the one before; else the side is left alone. The knuckles hang under this wrist by
      // construction now (a finger name finds only a bone of this hand: hand-ownership.ts), so a helper of the same name elsewhere no longer counts.
      // Round 3 of finger ownership: a name another bone shares (a twin of the wrist's name under her chest) is said as unclear names, as the card says it.
      const fault = limbChainFault(bones, upper, elbow, wrist);
      if (fault) { this.noSide[s === 1 ? 'left' : 'right'] = fault === 'shared-name' ? 'finger-names-unclear' : 'nonstandard-chain'; continue; }
      const rest = (bone: Bone) => restPosition(mesh, bone);
      const l1 = rest(elbow).distanceTo(rest(upper)), l2 = rest(wrist).distanceTo(rest(elbow));
      // MMD bones rest with no rotation of their own, so local axes are model axes at rest.
      const knuckle = middle ? rest(middle) : rest(index).lerp(rest(little), 0.5);
      const fingerLocal = knuckle.clone().sub(rest(wrist)).normalize();
      const acrossLocal = rest(little).sub(rest(index)).normalize();
      const palmLocal = new Vector3().crossVectors(fingerLocal, acrossLocal).normalize();
      // The pads face down in an A-pose (−y); flip if the cross came out the other way.
      if (palmLocal.y > 0) palmLocal.negate();
      const sound = Number.isFinite(l1 + l2) && Math.min(l1, l2) > 1e-5 && palmLocal.lengthSq() > 0.99;
      const fingerSlots = FINGERS.flatMap((f, k) => numbered[k]!.digits.map((d, joint) => ({ bone: find(mesh, `${prefix}${f}${d}`), joint })));
      const fingerBones = fingerSlots.flatMap(slot => slot.bone ? [slot.bone] : []), fingerJoints = fingerSlots.flatMap(slot => slot.bone ? [slot.joint] : []);
      const tips = ['人指先', '中指先', '小指先', '親指先', '中指２', '人指２'].map(n => find(mesh, `${prefix}${n}`)).filter((b): b is Bone => !!b);
      // The thumb's own joints, lowest number first, whatever its numbering (DeepSeek c601 #6, c603 #4; arm-finger-roots.ts thumbJoints), the last
      // joint's fallback only among this hand's finger bones (round 4, Codex T-1945: a bare joint on the wrist is off the chain there too).
      const thumb = handThumbJoints(hands, s === 1 ? 'left' : 'right', name => find(mesh, name));
      // T-1301: a finger with no tip bone (先) ends at its last joint; measure that too, or such a hand is measured at two knuckles and its last joints go into her unseen.
      for (const [k, f] of ['親指', ...FINGERS].entries()) {
        if (find(mesh, `${prefix}${f}先`)) continue;
        const last = k === 0 ? thumb.at(-1)?.bone : [...numbered[k - 1]!.digits].reverse().map(d => find(mesh, `${prefix}${f}${d}`)).find((bone): bone is Bone => !!bone);
        if (last && !tips.includes(last)) tips.push(last);
      }
      // Wrist round 3: every segment of the hand, finger by finger from the wrist (the thumb first), each to its tip bone where it has one.
      // ui-zh-ok: PMX bone names inside the model file (tip suffix), not interface text
      const tipOf = (f: string) => find(mesh, `${prefix}${f}先`);
      const hand = handSegments(wrist, [thumb.map(j => j.bone), ...FINGERS.map((f, k) => numbered[k]!.digits.map(d => find(mesh, `${prefix}${f}${d}`)).filter((b): b is Bone => !!b))],
        ['親指', ...FINGERS].map(tipOf), tips); // ui-zh-ok: PMX bone name (thumb), not interface text
      const spring3 = (spec: SpringSpec): [Spring, Spring, Spring] => [new Spring(spec), new Spring(spec), new Spring(spec)];
      const upperRest = rest(elbow).sub(rest(upper)), foreRest = rest(wrist).sub(rest(elbow));
      const hinge = new Vector3().crossVectors(foreRest.clone().normalize(), new Vector3(0, 0, 1)).normalize();
      const curlAxis = new Vector3().crossVectors(fingerLocal, palmLocal).normalize();
      // Round 11: per-joint axes for the hand shapes (each joint's own direction × the palm normal / the across direction).
      const shapeJoints: Side['shapeJoints'] = [];
      const towardIndex = acrossLocal.clone().negate();
      ['親指', ...FINGERS].forEach((name, finger) => {
        // Each found bone keeps its own joint (T-1106): a missing middle joint must not hand the last joint the middle one's shape. The thumb by its
        // own joints, rows from its first (DeepSeek c603 #4: a thumb numbered 1-3 skipped its last joint and took the rows one off).
        const found = finger === 0 ? thumbShapeRows(thumb) : numbered[finger - 1]!.digits.map((d, joint) => ({ bone: find(mesh, `${prefix}${name}${d}`) ?? find(mesh, `${prefix}${name}${'０１２３'.indexOf(d)}`), joint }));
        const chain = found.flatMap(slot => slot.bone ? [slot.bone] : []), joints = found.flatMap(slot => slot.bone ? [slot.joint] : []);
        const tipBone = find(mesh, `${prefix}${name}先`);
        chain.forEach((bone, k) => {
          const next = chain[k + 1] ?? tipBone, from = rest(bone), joint = joints[k];
          const dir = next ? rest(next).sub(from) : k > 0 ? from.clone().sub(rest(chain[k - 1])) : fingerLocal.clone();
          if (dir.lengthSq() < 1e-12) return;
          dir.normalize();
          const curl = dir.clone().cross(palmLocal).normalize(), spread = dir.clone().cross(towardIndex).normalize();
          if (curl.lengthSq() < 0.5 || spread.lengthSq() < 0.5) return;
          shapeJoints.push({ bone, finger, joint, curl, spread, ...(finger === 0 ? { dir } : {}) });
        });
      });
      // Codex T-1103: the palm from the knuckle found by name above (fingerBones is filtered, so a place in it is not the middle root on a
      // hand missing a joint: an index without its last joint made the middle's second joint the palm, 19.8 mm off; roots only: 30.8 mm).
      const palmRest = knuckle.clone().sub(rest(wrist)).multiplyScalar(0.55).addScaledVector(palmLocal, 0.01 * UNITS);
      // A twist bone is written only where it sits in this arm's own chain (upper → 腕捩 → elbow, elbow → 手捩 → wrist), as the performers'
      // rigs require; a helper bone found by its name elsewhere (an English-named one through the alias table) is left alone (DeepSeek C-560).
      const twistUpper = find(mesh, `${prefix}腕捩`), twist = find(mesh, `${prefix}手捩`);
      const twistUpperOwn = twistUpper && limbChain(bones, upper, twistUpper, elbow) ? twistUpper : null, twistOwn = twist && limbChain(bones, elbow, twist, wrist) ? twist : null;
      // Every bone this hand may write, for the hold's handoff (arm-handoff.ts): the arm, the fingers, the thumb.
      const drawn = [...new Set([upper, twistUpperOwn, elbow, twistOwn, wrist, ...fingerBones, ...shapeJoints.filter(j => j.finger === 0).map(j => j.bone)].filter((b): b is Bone => !!b))];
      this.sides.push({ s, upperRest, foreRest, hinge, curlAxis, upper, twistUpper: twistUpperOwn, elbow, twist: twistOwn, wrist, l1, l2, fingerLocal, acrossLocal, palmLocal, fingerBones, fingerJoints, tips, hand,
        weight: new Spring(WEIGHT_SPRING), point: spring3(POINT_SPRING), frame: new Quaternion(), frameGoal: new Quaternion(), pose: null, wave: 0, slide: 0, high: 0, bend: 0, at: null, started: false, twistAngle: null, push: 0, pushSeen: new Spring(PUSH_SPRING), ways: new Map(), offset: { x: 0, y: 0, z: 0 }, roll: 0, shapeJoints, handAxes: [towardIndex.clone().addScaledVector(fingerLocal, -towardIndex.dot(fingerLocal)).normalize(), fingerLocal, palmLocal],
        aim: null, fingers: null, tracking: false, palmRest, inferred: !middle, sound, handoff: new HandHandoff(drawn, wrist, HANDOFF_ARM_M / Math.max(1e-6, l1 + l2)), following: false, asked: 0, holding: false, drawnSince: 0 });
    }
    const own = this.head ? measureHead(mesh, this.head) : null;
    this.measuredOnly = !own && !!source;
    this.shape = own ?? (this.head && source && this.chest ? measureArmHead(mesh, this.head, source) : null);
    this.clear = this.shape ? new HeadClearance(this.shape) : null;
    this.chestSource = source ?? null;
  }

  /**
   * Codex T-820 (high five), 2026-12-14 (hold, pinky): this wrist can carry the aim `mark` (that performer's marked aim on a side this reach
   * drives). False: the offer is not begun on this hand, so no click target ever shows on a hand that stays down (aim-marks.ts).
   */
  canAim(wrist: Bone, mark: AimMark): boolean {
    const side = this.sides.find(s => s.wrist === wrist);
    return !!side && side.sound && this.mayDrive(side, 'aim', aimProbe(mark));
  }

  /**
   * 2026-12-15 (Codex T-1080, T-1086): per side and gesture pose, whether this hand would carry such a request on this model: the same rule
   * advance applies (mayDrive), read before anything is asked. A side this reach did not find cannot. arm-ability.ts reads it for every pose.
   */
  can(side: HandSide, pose: HandPose): boolean {
    const found = this.sides.find(s => s.s === (side === 'left' ? 1 : -1));
    return !!found && this.mayDrive(found, pose);
  }
  /** Why the constructor built no side for this hand (undefined: it did). */
  noHand(side: HandSide): HandMissingReason | undefined { return this.noSide[side]; }
  /** Where this shoulder is now (scene units); null: no such arm. */
  shoulder(side: HandSide): Vector3 | null { return this.sides.find(s => s.s === (side === 'left' ? 1 : -1))?.upper.getWorldPosition(new Vector3()) ?? null; }
  /** What each side did with its latest request: wrote it (at least one frame), still waits, or refused it (arm-ability.ts). */
  readonly receipts = new HandReceipts();

  /** Both arms found (each with a measured palm) and the head measured. */
  get available(): boolean { return !this.measuredOnly && this.sides.length === 2 && !!this.shape && this.sides.every(side => !side.inferred); }
  /**
   * A wave needs only the bones: her shoulder, chest and head height (no cheek, hair or clearance from the face's surface), so a
   * hand whose palm is estimated, or a body whose head surface cannot be measured (a VRM's standard skeleton carries no vertices),
   * may still wave; every other goal waits for a measured head and a measured palm (Codex T-733, T-718).
   */
  private mayDrive(side: Side, pose: HandPose | undefined, request?: HandTarget | null): boolean {
    if (pose === 'point' && request?.at && side.sound && !!this.chest) return true; // I-128: pointing far from her face needs only the arm
    if ((pose === 'hush' || pose === 'pinky') && !side.shapeJoints.some(j => j.finger === (pose === 'hush' ? 1 : 4) && j.joint === 0)) return false; // the finger that says it
    if (this.shape && !this.measuredOnly && !side.inferred) return true;
    if (isWave(pose) && !!this.head && !!this.chest && side.sound) return true;
    // A head measured from the model's own skin (Codex T-753, T-756) carries the games' marked aims (rock-paper-scissors, give, the hand reach's
    // high five, hold and pinky) on a hand whose palm is measured: one mark per aim with its finger rule (aim-marks.ts). No face goal, no mixed
    // goal: those still need a head surface of the skeleton's own.
    if (!this.measuredOnly || !this.shape || side.inferred || !side.sound || pose !== 'aim') return false;
    return !request || markedAimCarried(request);
  }
  /** The higher hand's weight as realized now (0..1). */
  get raised(): number { return this.sides.reduce((m, side) => Math.max(m, side.weight.value), 0); }
  /** Anything to write this frame. */
  get active(): boolean { return this.sides.some(side => side.weight.value > 1e-4 || side.weight.target > 0 || side.handoff.running); }

  set(targets: HandTargets | undefined): void { this.targets = targets ?? { left: null, right: null }; }

  /** Time since the arms were last written (s): the handoff's frame step. */
  private sinceApply = 0;

  advance(h: number): void {
    this.sinceApply += h;
    // A hand the arm layer built no side for cannot be asked at all: say so (missing, with the constructor's reason), not the refusal of a side that exists (arm-ability.ts).
    for (const hand of ['left', 'right'] as const) {
      if (!this.sides.some(side => side.s === (hand === 'left' ? 1 : -1))) this.receipts.request(hand, this.targets[hand]?.pose ?? null, false, this.noSide[hand] ?? 'no-arm-chain');
    }
    for (const side of this.sides) {
      const request = side.s === 1 ? this.targets.left : this.targets.right;
      // A request this hand may not carry out is not taken (a successor that is blocked lets the wave before it fade).
      const may = request && this.mayDrive(side, request.pose, request) ? request : null;
      this.receipts.request(side.s === 1 ? 'left' : 'right', request?.pose ?? null, !!may);
      // One on its way down begins nothing: only a hand already carrying its pose eases it out (Codex T-1176: a hold let go of while the beat's hand still came down).
      let t = may && (!may.leaving || (side.pose === may.pose && side.started)) ? may : null;
      // One on its way down that the hand never caught up with (its weight still easing in): the hand was never there, so it is not eased out
      // of it (that went on lifting it toward the request's own presence: Codex T-1219, a hold let go of a frame after its first write).
      if (t?.leaving && !side.tracking && side.handoff.ready) { this.comeDown(side); t = null; }
      side.weight.target = t ? Math.min(1, Math.max(0, t.weight)) : 0;
      side.asked = side.weight.target; side.holding = !!t && t.pose === 'aim' && !!t.held && !t.leaving;
      // One gesture at a time per hand: a different one waits until this hand is down (a palm turning over in the air would
      // have to twist the forearm through a half turn). Down, the next one starts fresh from where its own goal is.
      // Except the hold (you took her hand while it still carries another gesture): it takes the hand over from where it is drawn (arm-handoff.ts).
      if (t && holdTakesOver(t, side.pose, side.started && side.weight.value > ARM_DOWN, side.handoff.ready)) {
        side.pose = t.pose; side.started = false; side.twistAngle = null; side.push = 0; side.tracking = true;
        side.weight.reset(1); side.following = side.handoff.begin();
      } else if (t && gestureTakesOver(t, side.pose, side.started && side.weight.value > ARM_DOWN, side.handoff.ready)) {
        // Any other gesture likewise (wrist round 3): from where the hand is drawn, its weight going on from where it is (arm-handoff.ts).
        side.pose = t.pose; side.started = false; side.twistAngle = null; side.push = 0;
        side.handoff.begin(true, HANDOFF_ACCEL_M, HANDOFF_TURN_ACCEL);
      } else if (t && side.pose !== null && t.pose !== side.pose && side.weight.value > ARM_DOWN) side.weight.target = 0;
      else if (t && t.pose !== side.pose) {
        side.pose = t.pose; side.started = false; side.twistAngle = null; side.drawnSince = 0;
        // An aim on a free arm whose performer is only beginning: tracked from the start (both start at rest). Otherwise caught up first.
        side.tracking = t.pose === 'aim' && t.weight <= 0.05 && side.weight.value < ARM_DOWN;
      }
      if (!t && side.weight.value < ARM_DOWN) { side.started = false; side.twistAngle = null; }
      if (t && t.pose === side.pose) {
        side.wave = Math.min(1, Math.max(-1, t.wave));
        side.slide = Number.isFinite(t.slide) ? Math.min(1, Math.max(0, t.slide!)) : 0;
        side.high = Number.isFinite(t.high) ? Math.min(1, Math.max(0, t.high!)) : 0;
        const o = t.offset, c = (v: number) => (Number.isFinite(v) ? Math.min(0.04, Math.max(-0.04, v)) : 0);
        side.offset = o ? { x: c(o.x), y: c(o.y), z: c(o.z) } : { x: 0, y: 0, z: 0 };
        side.roll = Number.isFinite(t.roll) ? Math.min(0.4, Math.max(-0.4, t.roll!)) : 0;
        if (t.pose === 'aim') { side.aim = t.aim ?? side.aim; side.fingers = t.fingers ?? null; }
        side.bend = Number.isFinite(t.bend) ? t.bend! : 0;
        side.at = t.pose === 'point' && t.at && Number.isFinite(t.at.x + t.at.y + t.at.z) ? t.at : null;
      }
      // 'aim' (I-154 batch 4): track the performer once caught up; anything else (or nothing) uses the usual springs again.
      const aiming = !!t && t.pose === 'aim' && side.pose === 'aim';
      if (!aiming) side.tracking = false;
      else if (!side.tracking && Math.abs(side.weight.value - side.weight.target) < AIM_CAUGHT && Math.abs(side.weight.velocity.v) < 0.5) side.tracking = true;
      side.weight.retune(side.tracking ? AIM_TRACK : WEIGHT_SPRING);
      for (const spring of side.point) spring.retune(side.pose === 'aim' ? AIM_TRACK : POINT_SPRING);
      side.weight.advance(h);
      // All the way down and nothing asked or handed over: the next gesture starts afresh (Codex T-1887: this was only cleared while drawing,
      // and an idle figure draws nothing, so the last touch's push stayed and the next raise went toward a goal pushed out by it).
      if (!(side.weight.value > 1e-4) && !(side.weight.target > 0) && !side.handoff.running) settle(side);
      if (side.started) {
        for (const spring of side.point) spring.advance(h);
        side.pushSeen.advance(h);
        side.frame.slerp(side.frameGoal, 1 - Math.exp(-2 * Math.PI * (side.pose === 'aim' ? AIM_TRACK.hz : AXIS_SPRING.hz) * h));
      }
    }
  }

  /**
   * Writes the arms (call with every world matrix current). `remember(bone)` before a bone is changed (the figure restores it).
   */
  apply(remember: (bone: Bone) => void): void {
    if (!this.head) return;
    const dt = this.sinceApply;
    this.sinceApply = 0;
    for (const side of this.sides) {
      // The hold's handoff: the hold whole under the offset, until both the offset and the reach's own presence are done (then the springs go on
      // from 1, which is where the request is).
      if (side.following && !(side.pose === 'aim' && side.holding && (side.handoff.running || side.asked < HELD_WHOLE))) {
        side.following = false;
        // Let go before that (Codex T-1219): the hand is not eased out of a hold it never had whole. It comes down from where it is drawn,
        // by a handoff of its own to the motion underneath (the arm layer writes nothing on this hand any more).
        if (!side.holding) this.comeDown(side);
      }
      if (side.following) side.weight.carry(1, 0);
      this.draw(side, remember, dt);
      side.handoff.frame(dt, remember);
      side.drawnSince++;
    }
  }

  /** The hand comes down from where it is drawn: a handoff of its own to the motion underneath (this layer writes nothing on it any more). */
  private comeDown(side: Side): void {
    // The way it moved over the last two frames is carried on, unless this layer switched its gesture between them (that step is no motion).
    // No two drawn frames to carry on from (DeepSeek c600 #1): the hand eases out of its pose by its weight, as any gesture does, from where it is drawn.
    if (!side.handoff.begin(side.drawnSince >= 2, LET_GO_ACCEL_M)) { side.following = false; side.tracking = false; side.weight.target = 0; return; }
    side.pose = null; side.started = false; side.twistAngle = null; side.push = 0; side.tracking = false; side.following = false;
    side.weight.reset(0);
  }

  /** One hand: its goal, the springs started there the first time, the arm solved and blended in by the weight (call order: apply). */
  private draw(side: Side, remember: (bone: Bone) => void, dt: number): void {
    const w = side.weight.value;
    if (!(w > 1e-4) && !(side.weight.target > 0)) { settle(side); return; }
    const goal = this.goal(side);
    if (!goal) return;
    // The springs start where the goal is the first time (the weight eases the arm in from the motion's own pose).
    const set3 = (springs: [Spring, Spring, Spring], v: Vector3) => { springs[0].target = v.x; springs[1].target = v.y; springs[2].target = v.z; };
    if (!side.started) {
      side.started = true;
      const reset3 = (springs: [Spring, Spring, Spring], v: Vector3) => { springs[0].reset(v.x); springs[1].reset(v.y); springs[2].reset(v.z); };
      reset3(side.point, goal.point); side.frame.copy(frameOf(goal.finger, goal.normal)); side.pushSeen.reset(side.push); side.ways.clear();
    }
    set3(side.point, goal.point); side.pushSeen.target = side.push; side.frameGoal.copy(frameOf(goal.finger, goal.normal));
    if (!(w > 1e-4)) return;
    const read = (springs: [Spring, Spring, Spring], out: Vector3) => out.set(springs[0].value, springs[1].value, springs[2].value);
    // Spring values are in the chest's frame (so a lean or a turn carries the hand along); back to world here.
    const chestQ = this.chest ? this.chest.getWorldQuaternion(this.q.c) : this.mesh.getWorldQuaternion(this.q.c);
    const shoulder = side.upper.getWorldPosition(new Vector3());
    const point = read(side.point, new Vector3());
    if (goal.away) point.addScaledVector(goal.away, side.pushSeen.value / MMD_UNIT_M);
    point.applyQuaternion(chestQ).add(shoulder);
    const finger = new Vector3(1, 0, 0).applyQuaternion(side.frame).applyQuaternion(chestQ).normalize();
    const normal = new Vector3(0, 1, 0).applyQuaternion(side.frame).applyQuaternion(chestQ);
    normal.addScaledVector(finger, -normal.dot(finger)).normalize();
    solveArm(side, point, finger, normal, goal.pole.applyQuaternion(chestQ), w, goal.curl, remember, goal.shape);
    // The first-write rule: only a frame that wrote this pose with its own target above zero counts (T-1169: not another pose's residual tail).
    if (side.pose && side.weight.target > 0) this.receipts.wrote(side.s === 1 ? 'left' : 'right', side.pose);
    // Never into her face (round 4: a palm on the cheek once went 1.8 cm in): measured on the hand's segments as drawn, the hand is
    // pushed out along the pose's own way off her face by what is missing on top of what it already has (through PUSH_SPRING, so it moves,
    // never jumps), and eases back slowly by the second once there is room (arm-reach-push.ts, wrist round 3).
    if (side.pose !== 'wave-big' && side.pose !== 'wave-small' && side.pose !== 'chest' && side.pose !== 'aim' && !side.at && w > 0.3) side.push = nextPush(side.push, this.sideClearance(side, FAR_M), dt, side.pushSeen.value);
  }

  /**
   * The hand against her head (m): the smallest margin of any hand segment to her surface (negative: inside; arm-reach-clearance.ts). null when
   * no hand is up.
   */
  clearance(): number | null {
    let best: number | null = null;
    for (const side of this.sides) {
      if (!(side.weight.value > 0.05)) continue;
      const c = this.sideClearance(side);
      if (c !== null && (best === null || c < best)) best = c;
    }
    return best;
  }
  /** This hand's margin to her surface (m) as drawn now; a reading past `beyondM` comes back as `beyondM` (arm-reach-clearance.ts). */
  private sideClearance(side: Side, beyondM = Infinity): number | null {
    return this.clear && this.head ? this.clear.measure(this.head, side.hand, beyondM) : null;
  }

  /** The goal for this side now, in the chest frame relative to the shoulder (point, units) and the hand axes there. */
  private goal(side: Side): HandGoal | null {
    const pose = side.pose;
    if (pose === 'point' && side.at) return this.chest ? pointAtGoal(side, side.at, this.chest, side.slide, side.bend) : null; // I-128
    if (!pose || !this.mayDrive(side, pose)) return null;
    if (pose === 'aim') { const goal = aimGoal(side), off = side.aim?.off ?? 0; if (goal && off > 0 && this.chest) (this.offWorn === undefined ? this.offWorn = OffWorn.of(this.mesh) : this.offWorn)?.swing(goal, side.s, this.chest, side.upper.getWorldPosition(new Vector3()), off); return goal; }
    return gestureGoal(side, pose, this.shape!, this.head!, this.chest, this.mesh, pose === 'chest' && this.chest ? this.chestAt ??= chestFront(this.mesh, this.chest, side.upper, this.chestSource) : undefined);
  }
}
