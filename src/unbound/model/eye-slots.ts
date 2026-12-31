/**
 * Her eyes, kept by side (T-1265, docs/claude/2026-12-15-gaze-follows-real-head.md; the figure's eye measurements moved here from figure.ts).
 *
 * The figure used to keep the eyes it found as a list and read its first as the left: a model with only a right eye reported that eye as
 * her left, and every eye-on-the-lens move then aimed the wrong side of her face. The eyes are kept by side now (`left`, `right`, either
 * null). A one-eyed model has no second eye to measure her eye line from (where to stand, how far to lean for the peek: lens-align.ts), so
 * for those measurements only the missing eye is the real one mirrored across her head's own middle (the head bone's local x turned
 * round): her eye line and its middle come out where a two-eyed face would have them, and the eye brought to the lens is always her real
 * one (`BodySense.oneEye`). A model with no eye bones has no eye to bring anywhere: no eye line, as before.
 *
 * Pure apart from three.js maths; reads bones, writes nothing.
 */
import { Vector3, type Bone, type SkinnedMesh } from 'three';
import { measureEyeAnchors, type EyeAnchor } from './eye-anchors';
import { softModelOf } from '../../stage';

export interface EyeSlots<T> { left: T | null; right: T | null }
interface Point { x: number; y: number; z: number }

/** The side of a model's only eye (null with two or none). */
export function oneEyeSide<T>(slots: EyeSlots<T>): 'left' | 'right' | null {
  return slots.left && !slots.right ? 'left' : slots.right && !slots.left ? 'right' : null;
}

/**
 * `point` (world, model units) mirrored across the head's middle: into the head bone's own frame, its sideways coordinate turned round,
 * back to world. Assumes the head bone sits on her middle with its local x sideways (MMD and the standard skeleton both: bones without
 * a rest turn).
 */
export function mirroredAcrossHead(point: Vector3, head: Bone, out = new Vector3()): Vector3 {
  head.updateWorldMatrix(true, false);
  out.copy(point);
  head.worldToLocal(out);
  out.x = -out.x;
  return head.localToWorld(out);
}

/** The figure's eyes: found by side, each eye as you see it (measureEyeAnchors) and how tall it is, measured once per model. */
export class FigureEyes {
  readonly slots: EyeSlots<Bone>;
  /** The eye bones that turn with the look, left first: a VRM's stand-in too (model/body-transfer.ts reads the look from every standard eye). */
  readonly list: Bone[];
  /** How tall one of her eyes is (m; null when the model does not say). */
  readonly sizeM: number | null;
  private readonly anchors: EyeAnchor[];
  private readonly v = new Vector3();

  constructor(mesh: SkinnedMesh, find: (names: string[]) => Bone | null) {
    // Codex T-1550: a VRM's standard skeleton keeps a stand-in bone (about 32 mm out) for an eye the model does not map. It is never an eye: a
    // model mapping only its right eye is one-eyed (`oneEye`), so bringing an eye to the lens never picks the stand-in on the other side.
    const model = softModelOf(mesh), own = (bone: Bone | null, slot: 'eyeLeft' | 'eyeRight') => (bone && model && !model.bone(slot) ? null : bone);
    // It still turns with the look (`list`): the transfer averages the standard eyes' turn, so a still stand-in would halve the real eye's look.
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    const left = find(['左目', 'LeftEye']), right = find(['右目', 'RightEye']);
    this.slots = { left: own(left, 'eyeLeft'), right: own(right, 'eyeRight') };
    this.list = [left, right].filter((bone): bone is Bone => !!bone);
    this.anchors = measureEyeAnchors(mesh, this.list);
    const sizes = this.anchors.map(a => a.sizeM).filter((s): s is number => s !== null && s > 0.003 && s < 0.1);
    this.sizeM = sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : null;
  }

  /**
   * Each eye as you see it, by side (`at`: a bone and its anchor's offset to world metres; only eyes really read), and the eye line her
   * measurements use: both eyes, or a one-eyed model's eye and its mirror across `head`; null with no eyes. `one` is what BodySense says
   * of a one-eyed model (`oneEye`: the real one, `eyeStandIn`: the mirror, for head geometry only: motion/eye-line.ts); empty otherwise.
   */
  read(at: (bone: Bone, offset?: Vector3) => Point | null, head: Bone | null, unitsPerM: number) {
    const side = (eye: Bone | null) => eye ? at(eye, this.anchors[this.list.indexOf(eye)]?.offset) : null;
    const named = { left: side(this.slots.left), right: side(this.slots.right) }, oneEye = oneEyeSide(this.slots);
    // Where the eyes sit is the model's own: read once (the first frame they are read with a head), never again, so it cannot flip mid-motion.
    this.placement ??= eyePlacement(named, oneEye, head, unitsPerM, this.v);
    return placedEyes(named, oneEye, head, unitsPerM, this.placement, this.v);
  }
  private placement: EyePlacement | null = null;
}

/**
 * Half the span (m) a one-eyed model's eye line gets when its eye sits on her middle (DeepSeek c601 #3): enough to give the line a direction,
 * far below any face's real eye span, so nothing that sizes her face by the span reads it (screen-frame.ts headWidthM wants over 1 cm).
 */
export const MIDLINE_HALF_SPAN_M = 0.0005;
/**
 * How far (m) from her middle a one-eyed model's eye must sit, on the side its name does not say, before the side it sits on wins (Codex T-1550
 * follow-up): closer, it sits on her middle (its name keeps the side, its stand-in beside it, so her head frame still faces forward). Two eyes
 * are always ordered by where they sit: named the other way round by any amount, ordering them by name would turn her head frame round.
 */
export const CLEAR_SIDE_M = 0.003;

/**
 * Which side of her head each eye really sits on (DeepSeek c601 #3; docs/claude/2026-12-19-deepseek-c601-fixes.md). The eye line's direction
 * is her head's: left to right is her left to her right (the head bone's local +x, as on every MMD model and the standard skeleton). Before,
 * the names alone ordered it: a one-eyed model whose only bone is named for one side but sits on the other turned her head frame round (a
 * point in front of her face came out behind it, her face read as turned away: π), and so would two eyes named the other way round.
 * `swap`: two eyes named the other way round. `side`: the side a one-eyed model's eye sits on (its name only on her very middle); `mid`: it
 * sits there (within CLEAR_SIDE_M). null: not known yet (an eye not read, no head bone).
 *
 * Which wins, the name or the place (Codex T-1550 with DeepSeek c601 #3, docs/claude/2026-12-19-deepseek-c601-fixes.md "后续"):
 *  - What an eye IS stays the model's own declaration (a VRM's humanoid leftEye / rightEye, a PMX bone's name): which bone turns as which eye,
 *    its inner and outer turn ranges, how much the head takes over (model/body-transfer.ts, eye-reach.ts). Nothing here changes those; a
 *    right-sided bone declared as the left eye turns as the author's left eye, as in any other VRM player.
 *  - Only her head's frame (the eye line's direction, the stand-in's side, which eye point is on which side for the lens) follows where the
 *    eyes sit: a frame needs a direction, and a frame turned round reads her face as turned away. A single eye's place wins only when it
 *    clearly contradicts its name (CLEAR_SIDE_M); nearer her middle the name decides. A stand-in is never an eye (FigureEyes).
 */
export interface EyePlacement { swap: boolean; side: 'left' | 'right' | null; mid: boolean }
export function eyePlacement(named: EyeSlots<Point>, oneEye: 'left' | 'right' | null, head: Bone | null, unitsPerM: number, v = new Vector3()): EyePlacement | null {
  if (!head) return null;
  head.updateWorldMatrix(true, false);
  const across = (p: Point) => head.worldToLocal(v.set(p.x, p.y, p.z).multiplyScalar(unitsPerM)).x / unitsPerM;
  if (!oneEye) return named.left && named.right ? { swap: across(named.left) < across(named.right), side: null, mid: false } : null;
  const real = named[oneEye];
  if (!real) return null;
  const x = across(real), mid = Math.abs(x) < CLEAR_SIDE_M;
  return { swap: false, side: mid ? oneEye : x > 0 ? 'left' : 'right', mid };
}

/**
 * The eyes read this frame (world m, by the names they were found under) on the sides `placement` says, and the eye line her head points are
 * measured from: a model whose names match where its eyes sit (every model before) reads exactly as before. A one-eyed model's stand-in is its
 * eye mirrored across her head; an eye on her very middle mirrors onto itself and left a line of no length, so no head point at all (the hug's
 * ear, her face turn): its stand-in sits 2 × MIDLINE_HALF_SPAN_M toward her other side instead (any eye within CLEAR_SIDE_M of her middle, so
 * the line points across her head the way its name says), and its middle is within CLEAR_SIDE_M + half a millimetre of her middle. Without a
 * head bone or a placement: by name, and a one-eyed model has no stand-in.
 */
export function placedEyes(named: EyeSlots<Point>, oneEye: 'left' | 'right' | null, head: Bone | null, unitsPerM: number, placement: EyePlacement | null, v = new Vector3()) {
  if (!oneEye) {
    const eyes = placement?.swap ? { left: named.right, right: named.left } : named;
    return { eyes: { left: eyes.left, right: eyes.right }, line: eyes.left && eyes.right ? { left: eyes.left, right: eyes.right } : null, one: {} };
  }
  const real = named[oneEye];
  if (!real || !head || !placement?.side) return { eyes: { left: named.left, right: named.right }, line: null, one: {} };
  const side = placement.side, s = side === 'left' ? 1 : -1;
  v.set(real.x, real.y, real.z).multiplyScalar(unitsPerM);
  if (placement.mid) { head.updateWorldMatrix(true, false); head.worldToLocal(v); v.x -= 2 * s * MIDLINE_HALF_SPAN_M * unitsPerM; head.localToWorld(v); }
  else mirroredAcrossHead(v, head, v);
  v.divideScalar(unitsPerM);
  const eyeStandIn = { x: v.x, y: v.y, z: v.z };
  const eyes = side === 'left' ? { left: real, right: null } : { left: null, right: real };
  return { eyes, line: side === 'left' ? { left: real, right: eyeStandIn } : { left: eyeStandIn, right: real }, one: { oneEye: side, eyeStandIn } };
}
