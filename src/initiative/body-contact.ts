/**
 * Her hands on her own body during an action (docs/claude/2026-12-08-akimbo-plan.md; shared/actions/body-contact.ts says which action
 * touches where). 叉腰 is a clip of joint angles authored on Gene; on another body (longer arms, a wider waist, a coat) the same angles
 * leave the hand off her waist. This layer reaches the contact itself, on every model, from its own bones and its own surface:
 *
 *  1. Once per model: her waist is measured on her own mesh as drawn (waist-measure.ts), in the frame of 上半身 (so it rides with her
 *     idle's lean and breath), at the contact's height between her hip and shoulder joints, and her side along the whole hand's line.
 *     `prepare()` does it ahead (window-clips.ts calls it in idle time once she is shown, 12-09 "F5": the measure skins every vertex once,
 *     12–16 ms on One, and a frame that does it stutters); an action that starts before that measures on the spot, with the same result.
 *     The measures are kept per contact for this layer's model (a new model gets a new layer).
 *  2. Every frame: the hand laid on her side (side-surface.ts): the hits re-placed by her hips' sway, the plane through them, the palm's
 *     centre on it, the hand leaning out and rolling as her surface does (12-09 "F3": a fixed direction put One's fingertips a palm's
 *     length into her widening hip); the wrist's goal follows; the arm reaches it by the analytic two-bone solve (arm-two-bone.ts, shared
 *     with I-087's reach), the elbow out to her side and a little back; never stretched (a goal past 97% of the arm stops short).
 *  3. The arm is blended from what the action shows toward that, by the contact's weight × the action's own weight: the contact's
 *     smootherstep envelope over the clip's frames (where the clip itself moves the arms), and the action's fade in, fade out and yield.
 *     Both are continuous, so the hand eases onto her waist and away; it never jumps. When the action gives way, the contact goes with it.
 *
 * Where it sits: after the action player and after the figure's residuals that move the body the hand rests on (breath, lean, gaze and
 * the idle's springs turn 上半身2 and carry the arms; a hand placed before them drifted 0.4–0.6 palm lengths off its target, 12-09), before
 * her feet, the grants and physics (window-clips.ts afterBody, UnboundFigure.frame). It writes the bones the action writes (腕, ひじ, 手捩,
 * 手首, and the fingers when the contact gives them a shape), blended from what is shown there now; the figure puts them back next frame.
 * Quiet fallback: a model without the arm bones, 上半身, both legs, or enough of a skinned body at the waist gets the clip as authored.
 */
import { Quaternion, Vector3, Matrix4, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { BODY_CONTACTS, bodyContactWeight, type BodyContact } from '../../shared/actions';
import { buildHandRig, ON_BODY, type HandRig, type HandShapeFinger } from './hand-rig';
import { thickWaist } from './hand-thickness';
import { frontRays } from './thumb-front';
import { solveTwoBoneArm, writeArm, type ArmScratch } from './arm-two-bone';
import { measureWaist, type WaistSection } from './waist-measure';
import { fitHand, handRows, middleCurls, type HandFit } from './side-surface';
import { digitShapes, thumbOpenTurn, thumbOpenings, type DigitShape } from './digit-shape';

export const BODY_CONTACT = Object.freeze({
  /** Half height of the band her waist is measured in, as a share of hip joint → shoulder joint. */
  band: 0.08,
  /** Where along the hand her surface is under the palm's centre (share of the palm's length from the wrist). */
  centre: 0.5,
  /** The elbow's bend direction in her waist's frame: outward, back, a little up. */
  pole: Object.freeze({ out: 1, fwd: -0.4, up: 0.15 }),
  /** Never stretched, never folded flat: the wrist's goal stays within these shares of the arm's length. */
  reachMax: 0.97, reachMin: 0.35,
});

/** Why a measure failed that her own body answered (the rays were cast): not tried again while this model is loaded. */
const SETTLED_FAILURES: ReadonlySet<string> = new Set(['no body at the waist', 'waist out of proportion']);

export interface BodyContactSource {
  /**
   * The meshes her body is drawn with (an MMD model: its own mesh; a VRM: its own meshes), the bones whose vertices are not her waist,
   * and (optional) the bones whose vertices ride her lower body in those meshes' skeleton (`roots` and under them, not under `not`).
   */
  body(): { meshes: readonly SkinnedMesh[]; excluded: readonly Object3D[]; lower?: { roots: readonly Object3D[]; not: readonly Object3D[] } | null;
    /** Each wrist among the drawn meshes' bones, where they are not the figure's (a VRM). */
    hands?: Partial<Record<'left' | 'right', Object3D | null>> } | null;
  /** How a bone is found by its MMD names (default: the exact name). */
  find?: (names: readonly string[]) => Bone | null;
}
export interface BodyContactInput { contact: BodyContact | null; /** The clip's source frame (30 fps). */ frame: number; /** The action's weight now (0..1). */ weight: number }
export interface BodyContactState {
  weight: number;
  /** null: not measured yet; false: this model gets the clip as authored (and why). */
  fitted: boolean | null; reason: string | null;
  sides: number;
  /** How many times this layer has measured her (once per contact kind; `prepare()` ahead of the action, or the action's first frame). */
  measures: number;
}
interface Side {
  rig: HandRig; side: 'left' | 'right'; palm: number; l1: number; l2: number;
  /** The four fingers' places across the hand (anchor-local units along the side's `across`, the middle finger 0), for their own bends. */
  fingers: { finger: HandShapeFinger; u: number }[];
  /** The fingers and the thumb as this model has them (digit-shape.ts): what the fit rests on her and turns at their roots. */
  digits: DigitShape[];
  /** The thumb's opening at its root and at its next joint (digit-shape.ts THUMB_OPEN, thumbOpenings): turns in the rig's rest frame, posed and written with ON_BODY. */
  open: Quaternion | null; next: Quaternion | null;
}
interface Fitted { anchor: Bone; lower: Bone | null; waist: WaistSection; sides: Side[]; contact: BodyContact }

const softBelow = (x: number, high: number, k: number) => { const d = (high - x) / k; return d > 30 ? x : high - k * Math.log1p(Math.exp(d)); };
const softAbove = (x: number, low: number, k: number) => -softBelow(-x, -low, k);

export class BodyContactLayer {
  /** Each contact kind measured on this model: what was fitted, or why it could not be. */
  private readonly fits = new Map<BodyContact, Fitted | string>();
  private last: BodyContact | null = null;
  /** The contact of the frame before (null between actions): a new one is an action's first frame. */
  private running: BodyContact | null = null;
  private measures = 0;
  private weight = 0;
  private readonly written = new Map<Bone, Quaternion>();
  private readonly q = new Quaternion();
  private readonly s: ArmScratch = { q1: new Quaternion(), q2: new Quaternion(), q3: new Quaternion(), q4: new Quaternion(), v: new Vector3(),
    m1: new Matrix4(), m2: new Matrix4(), align: Array.from({ length: 6 }, () => new Vector3()) };
  private readonly v = Array.from({ length: 13 }, () => new Vector3());
  private readonly relative = new Matrix4();
  private readonly plane: HandFit = { a: 0, b: 0, c: 0, bends: [] };
  private remember: ((bone: Bone) => void) | null = null;
  /** Test seam: each side's wanted palm centre (world) last frame. */
  readonly lastPalm: { left: Vector3 | null; right: Vector3 | null } = { left: null, right: null };

  constructor(private readonly mesh: SkinnedMesh, private readonly source: BodyContactSource) {}

  /** Puts back what the layer wrote last frame (call before the action player restores its own). */
  restore(): void {
    for (const [bone, base] of this.written) bone.quaternion.copy(base);
    this.written.clear();
  }

  /**
   * Measures her for the contacts not measured yet (default: every action's), between frames: her bones as last shown. Nothing is
   * written. An action's first frame then only reads what is kept.
   */
  prepare(contacts: readonly BodyContact[] = BODY_CONTACTS): void {
    for (const contact of contacts) if (!this.fits.has(contact)) this.fits.set(contact, this.fit(contact));
  }
  /** Every contact is measured (nothing left for prepare()). */
  prepared(contacts: readonly BodyContact[] = BODY_CONTACTS): boolean { return contacts.every(contact => this.fits.has(contact)); }

  /**
   * One frame, after the action player's and after whatever moves the body the hand rests on (its bones as shown now). `remember`: the
   * caller puts back what is written here (the figure's residuals, window-clips.ts afterBody); without it the layer remembers each bone
   * itself and `restore()` puts it back.
   */
  frame(input: BodyContactInput, remember?: (bone: Bone) => void): BodyContactState {
    this.written.clear();
    this.remember = remember ?? null;
    const contact = input.contact;
    this.lastPalm.left = this.lastPalm.right = null;
    if (!contact) { this.weight = 0; this.running = null; return this.getState(); }
    this.last = contact;
    // An action's first frame: a measure that failed before is tried once more (a passing failure must not turn the contact off for this
    // model for good, AKIMBO2 §7), then kept for the rest of the action (never every frame). What her own shape said after the rays were
    // cast (no body at the waist, out of proportion) stays said: trying it again would cost each action's first frame 5–13 ms (AKIMBO3).
    const kept = this.fits.get(contact);
    if (contact !== this.running && typeof kept === 'string' && !SETTLED_FAILURES.has(kept)) this.fits.delete(contact);
    this.running = contact;
    this.prepare([contact]);
    const fitted = this.fits.get(contact);
    const weight = Math.min(1, Math.max(0, bodyContactWeight(contact, input.frame) * (Number.isFinite(input.weight) ? input.weight : 0)));
    const ok = fitted && typeof fitted !== 'string' ? fitted : null;
    this.weight = ok ? weight : 0;
    if (!ok || !(weight > 1e-5)) return this.getState();
    for (const side of ok.sides) this.reach(ok, side, weight);
    return this.getState();
  }

  getState(): BodyContactState {
    const fitted = this.last ? this.fits.get(this.last) : undefined;
    return { weight: this.weight, fitted: fitted === undefined ? null : typeof fitted !== 'string', reason: typeof fitted === 'string' ? fitted : null,
      sides: fitted && typeof fitted !== 'string' ? fitted.sides.length : 0, measures: this.measures };
  }

  /** Measures her once per contact kind (her body does not change while a model is loaded): what was fitted, or why not. */
  private fit(contact: BodyContact): Fitted | string {
    this.measures++;
    try {
      const find = this.source.find;
      // ui-zh-ok: MMD bone names inside the model file, not interface text
      const bone = (names: string[]) => find ? find(names) : this.mesh.skeleton.bones.find(b => names.includes(b.name)) ?? null;
      // ui-zh-ok: MMD bone names inside the model file, not interface text
      const anchor = bone(['上半身']), hips = [bone(['左足']), bone(['右足'])], lowerBone = bone(['下半身']);
      if (!anchor || !hips[0] || !hips[1]) return 'no waist bones';
      const sides: Side[] = [];
      for (const side of ['left', 'right'] as const) {
        const rig = buildHandRig(this.mesh, { side, find });
        if (!rig?.upper || !rig.elbow || !rig.wrist) continue;
        // A bone collapsed onto another (or a NaN bind pose) has no arm to solve: the law of cosines divides by its 0 length.
        if (!(rig.upperLength > 0) || !(rig.foreLength > 0) || !Number.isFinite(rig.upperLength + rig.foreLength)) continue;
        const [open, next] = thumbOpenings(this.mesh, rig, rig.handLength / 2, BODY_CONTACT.centre, ON_BODY, find);
        sides.push({ rig, side, palm: rig.handLength / 2, l1: rig.upperLength, l2: rig.foreLength, fingers: fingerPlaces(this.mesh, rig),
          open: open ? thumbOpenTurn(rig, open) : null, next: next ? thumbOpenTurn(rig, next) : null,
          digits: digitShapes(this.mesh, rig, rig.handLength / 2, BODY_CONTACT.centre, ON_BODY, find, open, next) });
      }
      const body = this.source.body();
      if (!sides.length || !body) return sides.length ? 'no body mesh' : 'no arms';
      this.mesh.updateMatrixWorld(true);
      const local = (b: Object3D) => anchor.worldToLocal(b.getWorldPosition(new Vector3()));
      const hipY = (local(hips[0]).y + local(hips[1]).y) / 2;
      const shoulderY = sides.reduce((sum, side) => sum + local(side.rig.upper!).y, 0) / sides.length, torso = shoulderY - hipY;
      if (!(torso > 0)) return 'shoulders not above hips';
      const rig = sides[0].rig;
      const outOf = (side: 'left' | 'right') => { const found = sides.find(s => s.side === side); return found ? found.rig.out.clone() : null; };
      const palm = Math.max(...sides.map(side => side.palm));
      const finger = Math.max(...sides.map(side => fingerLength(this.mesh, side.rig, find))) || palm;
      const lower = lowerBone && body.lower && body.lower.roots.length ? { bone: lowerBone, roots: body.lower.roots, not: body.lower.not } : null;
      // The thumb's rows: its points as the two hands have them (left and right mirror each other; each side reads its own half). A thumb
      // the other hand's does not match point for point is left in its shape (not opened either: writeFingers opens only a fitted thumb,
      // AKIMBO4 F17).
      const thumbs = sides.map(side => side.digits.find(digit => digit.finger === 'thumb')).filter((x): x is DigitShape => !!x);
      // Both hands' thumbs must have the same points to share rows: with two different chains neither takes part (AKIMBO2 §7),
      // rather than keeping the shorter one against rows averaged with the longer one's.
      const thumbPoints = new Set(thumbs.map(x => x.points.length));
      const count = thumbs.length && thumbPoints.size === 1 ? thumbs[0].points.length : 0;
      const thumbRows = Array.from({ length: count }, (_, i) => ({ s: thumbs.reduce((sum, x) => sum + x.points[i].s, 0) / thumbs.length,
        u: thumbs.reduce((sum, x) => sum + Math.abs(x.points[i].u), 0) / thumbs.length }));
      // The finger rows read her at each finger's own place too (AKIMBO2 §7: a little finger 0.37 out read her at 0.29).
      const places = sides.flatMap(side => side.fingers.map(f => f.u));
      const hand = handRows(contact.hand.along, palm, finger, middleCurls(ON_BODY), { places, thumb: thumbRows });
      const first = hand.rows.findIndex(row => row.part === 'thumb');
      for (const side of sides) {
        const thumb = side.digits.find(digit => digit.finger === 'thumb');
        if (thumb && thumb.points.length !== count) side.digits = side.digits.filter(digit => digit !== thumb);
        else if (thumb) thumb.rows = thumb.points.map(() => first);
      }
      const measuredWaist = measureWaist({ meshes: body.meshes, excluded: body.excluded, anchor, fwd: rig.fwd.clone(), out: { left: outOf('left'), right: outOf('right') },
        y: hipY + contact.height * torso, band: BODY_CONTACT.band * torso, ahead: contact.ahead, hand, lower,
        // The thumb reads the front of her hip round her axis (thumb-front.ts, round 7).
        front: count ? frontRays(thumbRows, contact.hand.along, palm) : null });
      if (!measuredWaist) return 'no body at the waist';
      // Kept off her by what the hand's own mesh reaches there too (hand-thickness.ts: a thick glove or a cuff, round 6).
      const waist = thickWaist(measuredWaist, sides, body.meshes, body.hands ?? {}, BODY_CONTACT.centre);
      // A waist wider than twice her shoulders or thinner than a third of them is not a waist this can trust.
      const kept = sides.filter(side => {
        const measured = waist[side.side], shoulder = Math.abs(local(side.rig.upper!).dot(side.rig.out));
        return !!measured && measured.surface > shoulder / 3 && measured.surface < shoulder * 2;
      });
      if (!kept.length) return 'waist out of proportion';
      return { anchor, lower: lower ? lowerBone : null, waist, sides: kept, contact };
    } catch {
      return 'measure failed';
    }
  }

  private reach(fitted: Fitted, side: Side, weight: number): void {
    const { anchor, waist } = fitted, rig = side.rig, measured = waist[side.side]!;
    const [fwd, up, out, along, pads, palm, goal, U, F, K, pole, S] = this.v;
    const scale = this.mesh.getWorldScale(this.s.v).x;
    // A body scaled to nothing cannot be solved (the law of cosines would divide by 0 and write NaN); a collapsed arm never got a side (fit()).
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    if (![measured.surface, waist.y, waist.middle, waist.halfDepth].every(Number.isFinite)) return;
    // Her lower body's frame in 上半身's now: the surface under her fingers sways with her hips.
    anchor.updateWorldMatrix(true, false);
    let relative: Matrix4 | null = null;
    if (fitted.lower) { fitted.lower.updateWorldMatrix(true, false); relative = this.relative.copy(anchor.matrixWorld).invert().multiply(fitted.lower.matrixWorld); }
    const plane = fitHand(measured, relative, side.palm, (1 - BODY_CONTACT.centre) * side.palm, side.digits, this.plane, this.v[12]);
    if (!plane) return;
    // In her waist's frame (上半身 local): the palm's centre on the plane, the hand along it (leaning out as her side does), the pads facing her.
    fwd.copy(rig.fwd); up.set(0, 1, 0); out.copy(measured.out);
    along.copy(measured.along).addScaledVector(out, plane.b).normalize();
    pads.copy(out).addScaledVector(measured.along, -plane.b).addScaledVector(measured.across, -plane.c).normalize().negate();
    palm.copy(measured.centre).addScaledVector(out, plane.a);
    goal.copy(palm).addScaledVector(along, -BODY_CONTACT.centre * side.palm);
    // To the world: points by the bone's matrix, directions by its turn.
    const turn = anchor.getWorldQuaternion(this.q);
    this.lastPalm[side.side] = anchor.localToWorld(palm.clone());
    anchor.localToWorld(goal);
    for (const axis of [fwd, up, out, along, pads]) axis.applyQuaternion(turn);
    rig.upper!.getWorldPosition(S);
    goal.sub(S);
    const l1 = side.l1 * scale, l2 = side.l2 * scale, arm = l1 + l2, raw = goal.length();
    if (!(raw > 1e-9)) return;
    const d = softAbove(softBelow(raw, BODY_CONTACT.reachMax * arm, 0.02 * arm), BODY_CONTACT.reachMin * arm, 0.02 * arm);
    const dir = this.v[11].copy(goal).divideScalar(raw);
    goal.copy(dir).multiplyScalar(d);
    pole.set(0, 0, 0).addScaledVector(out, BODY_CONTACT.pole.out).addScaledVector(fwd, BODY_CONTACT.pole.fwd).addScaledVector(up, BODY_CONTACT.pole.up);
    solveTwoBoneArm(dir, goal, d, l1, l2, pole, U, F, up);
    K.crossVectors(U, F).normalize();
    writeArm(rig, U, K, F, along, pads, weight, (bone, local, w) => this.write(bone, local, w), this.s);
    if (fitted.contact.hand.fingers === 'on-body') this.writeFingers(rig, side, plane.bends, plane.distal ?? [], weight);
  }

  /**
   * The fingers toward the resting shape (rest-relative [curl, spread] per joint, as I-087's hand shapes), each of the four bent at its
   * knuckle as her surface under it leaves room (side-surface.ts), by the same weight; the thumb opened forward (digit-shape.ts).
   */
  private writeFingers(rig: HandRig, side: Side, bends: readonly number[], distal: readonly number[], weight: number): void {
    const [q1, q2, q3] = [this.s.q1, this.s.q2, this.s.q3];
    for (const joint of rig.joints) {
      const [c, s] = ON_BODY[joint.finger][Math.min(joint.index, 2)];
      // Each digit turns onto her: a finger curls along its length (its turn shared out among its joints, each about its own curl,
      // digit-shape.ts chain) and on past its knuckle where she falls away (distal-curl.ts), the thumb turns at its root about the axis
      // that swings its tip straight off her (the hand's rest frame).
      const at = side.digits.findIndex(digit => digit.finger === joint.finger), digit = at >= 0 ? side.digits[at] : null, bend = at >= 0 ? bends[at] ?? 0 : 0;
      const link = digit?.chain?.find(x => x.index === joint.index), wrap = digit?.wrap?.find(x => x.index === joint.index);
      // The thumb's joints past its root round it over her front (thumb-wrap.ts: its share of the wrap, a curl as the rig has it).
      const curl = (link?.share ?? 0) * bend + (link?.distal ?? 0) * (at >= 0 ? distal[at] ?? 0 : 0) + (wrap?.share ?? 0) * (at >= 0 ? distal[at] ?? 0 : 0);
      q1.setFromAxisAngle(joint.spread, s * Math.PI / 180).multiply(q2.setFromAxisAngle(joint.curl, c * Math.PI / 180 + curl));
      if (joint.finger === 'thumb' && joint.index === 0 && side.open && digit) q1.premultiply(side.open);
      if (joint.finger === 'thumb' && joint.index === 1 && side.next && digit) q1.premultiply(side.next);
      if (digit && !digit.chain && joint.index === 0 && bend) q1.premultiply(q3.setFromAxisAngle(digit.restAxis, bend));
      this.write(joint.bone, q1, weight);
    }
  }

  private write(bone: Bone, local: Quaternion, weight: number): void {
    if (this.remember) this.remember(bone);
    else if (!this.written.has(bone)) this.written.set(bone, bone.quaternion.clone());
    bone.quaternion.slerp(local, Math.min(1, Math.max(0, weight)));
  }

  dispose(): void { this.restore(); this.fits.clear(); this.last = null; }
}

/**
 * Each of the four fingers' place across the hand at rest (its knuckle against the middle finger's), along the side's `across` once the
 * hand lies on her: the rest palm turns onto the pads (facing her, −out) and the rest hand onto the hand's line, so the rest
 * palm × hand axis lands on −(out × along) = −across.
 */
function fingerPlaces(mesh: SkinnedMesh, rig: HandRig): { finger: HandShapeFinger; u: number }[] {
  const firsts = rig.joints.filter(joint => joint.index === 0 && joint.finger !== 'thumb');
  const rest = (bone: Bone) => {
    const i = mesh.skeleton.bones.indexOf(bone), inverse = i >= 0 ? mesh.skeleton.boneInverses[i] : null;
    return inverse ? new Vector3().setFromMatrixPosition(new Matrix4().copy(inverse).invert()) : null;
  };
  const middle = firsts.find(joint => joint.finger === 'middle'), origin = middle ? rest(middle.bone) : null;
  if (!origin) return [];
  const axis = new Vector3().crossVectors(rig.restPalm, rig.restHand).normalize();
  return firsts.flatMap(joint => { const at = rest(joint.bone); return at ? [{ finger: joint.finger, u: -at.sub(origin).dot(axis) }] : []; });
}

/**
 * The middle finger's length at rest (knuckle → tip; the tip bone when the model has one, else the last segment once more, a little
 * shorter), in the rig's units; 0 when it has no middle finger.
 */
function fingerLength(mesh: SkinnedMesh, rig: HandRig, find?: (names: readonly string[]) => Bone | null): number {
  const rest = (bone: Bone | null) => {
    const i = bone ? mesh.skeleton.bones.indexOf(bone) : -1, inverse = i >= 0 ? mesh.skeleton.boneInverses[i] : null;
    return inverse ? new Vector3().setFromMatrixPosition(new Matrix4().copy(inverse).invert()) : null;
  };
  const chain = rig.joints.filter(joint => joint.finger === 'middle').sort((x, y) => x.index - y.index).map(joint => rest(joint.bone));
  if (chain.length < 2 || chain.some(p => !p)) return 0;
  let length = 0;
  for (let j = 1; j < chain.length; j++) length += chain[j]!.distanceTo(chain[j - 1]!);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const name = `${rig.side === 'right' ? '右' : '左'}中指先`;
  const tipBone = find ? find([name]) : mesh.skeleton.bones.find(b => b.name === name) ?? null, tip = rest(tipBone);
  length += tip ? tip.distanceTo(chain[chain.length - 1]!) : 0.85 * chain[chain.length - 1]!.distanceTo(chain[chain.length - 2]!);
  return Number.isFinite(length) ? length : 0;
}
