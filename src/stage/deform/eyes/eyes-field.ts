/**
 * Tool "eyes" (the soft layer's 眼, docs/claude/2026-12-04-deform-eyes.md), where: which vertices of each eye are its highlight and which are
 * its iris, and what is known of each eye's turning point. Pure numbers, no three.js. Made once per model.
 *
 * Found by rules, never by a model's name:
 *  - the highlight: parts/eyes.ts (the shape that hides the highlights, a material of its own named for it, or small separate patches in the
 *    eye materials). How much of it an eyeball already carries (`carried`: 0 when the highlight is on the head bone, as in the VRoid models;
 *    1 when it is on the eyeball, as on Gene) decides how much of the eyeball's turn the highlight has to be given.
 *  - the iris: what the eyeball carries (half its weight or more), near the eye, not a highlight, and not named as something beside or over
 *    the eye (lashes, brows, eye lines, glasses, tears). An eye drawn without an eye bone is not found (the tool then says so and the model
 *    stays exactly as it is).
 *  - "the eyeball carries": the eye bone and the bones below it (many MMD models hang the iris's layers and the light on small bones of their
 *    own under the eye bone; read as the eye bone alone, such an eye had no iris and a light that was turned twice).
 * The attribute is four numbers a vertex: her left highlight, her right highlight, her left iris, her right iris (0 or the part's own weight).
 */
import { freeOfPhysics } from '../owned';
import { ROLE_FACE_DETAIL, ROLE_OVER_EYE, roleOfName } from '../parts/roles';
import type { ModelParts, PartSource, PartWeights, Xyz } from '../parts/types';

/** An iris vertex has at least this share of its skin weight on its eye bone. */
const IRIS_SHARE = 0.5;
/**
 * And is within this many eye spacings of the eye's turning point (an eye bone that also carried a far-off thing would not take it along).
 * Some models put the eye bone deep in the head, well behind the eye that is drawn (Mumi: the iris is about 1.3 spacings in front of it).
 */
const NEAR = 2.5;

export interface EyeSide {
  /** 1: her left (+x), -1: her right. */
  readonly side: 1 | -1;
  /** Index in PartSource.bones. */
  readonly bone: number;
  /** The eyeball's turning point and the iris's centre (rest, model space). */
  readonly pivot: Xyz;
  readonly iris: Xyz;
  /** The farthest highlight / iris vertex from the turning point, in head widths: what a turn of an angle moves them by at most. */
  readonly highlightRadius: number;
  readonly irisRadius: number;
  /** 0..1: how much of the eyeball's turn the highlight already goes through (its skin weight on the eye bone). */
  readonly carried: number;
  readonly highlightPoints: number;
  readonly irisPoints: number;
}
export interface EyesField {
  /** Per mesh, per vertex: left highlight, right highlight, left iris, right iris; null: none of that mesh. */
  readonly attribute: (Float32Array | null)[];
  readonly reach: PartWeights;
  /** Head width in model units. */
  readonly width: number;
  /** Her left first. */
  readonly sides: readonly [EyeSide, EyeSide];
}

/** The bones an eyeball takes along: the eye bone and every bone below it, not through one a physics part simulates. */
function eyeballBones(source: PartSource, bone: number): Uint8Array {
  const flags = new Uint8Array(source.bones.length);
  for (let i = 0; i < flags.length; i++) {
    let at = i;
    for (let steps = 0; at >= 0 && at !== bone && !source.bones[at].physics && steps < flags.length; steps++) at = source.bones[at].parent;
    if (at === bone) flags[i] = 1;
  }
  return flags;
}

/**
 * Per mesh, the points a name says are drawn beside or over the eye and are not the eyeball: lashes, brows and eye lines, glasses, tears.
 * A model that hangs its lashes on a small bone under the eye bone would otherwise have them drawn in with the iris (12-04, Codex C-460).
 */
function besideTheEye(source: PartSource): (Uint8Array | null)[] {
  const beside = ROLE_FACE_DETAIL | ROLE_OVER_EYE;
  return source.meshes.map(mesh => {
    const count = mesh.rest.length / 3;
    let flags: Uint8Array | null = roleOfName(mesh.mesh.name) & beside ? new Uint8Array(count).fill(1) : null;
    for (const material of mesh.materials) {
      if (!(roleOfName(material.name) & beside)) continue;
      flags ??= new Uint8Array(count);
      for (const v of material.vertices) flags[v] = 1;
    }
    return flags;
  });
}

export function eyesField(source: PartSource, parts: ModelParts, owned: PartWeights): EyesField | null {
  const eyes = parts.eyes.part, head = parts.head.part;
  if (!eyes || !head || !(head.frame.size > 0)) return null;
  const beside = besideTheEye(source);
  const width = head.frame.size, found: EyeSide[] = [], attribute: (Float32Array | null)[] = source.meshes.map(() => null), reach: (Float32Array | null)[] = source.meshes.map(() => null);
  const spacing = Math.abs((eyes.find(e => e.side === 1)?.center[0] ?? 0) - (eyes.find(e => e.side === -1)?.center[0] ?? 0));
  if (!(spacing > 0)) return null;
  for (const side of [1, -1] as const) {
    const bone = source.bone(side === 1 ? 'eyeLeft' : 'eyeRight'), part = eyes.find(e => e.side === side);
    if (bone < 0 || !part) return null;
    const pivot = source.bones[bone].rest, slot = side === 1 ? 0 : 1, eyeball = eyeballBones(source, bone);
    let carriedSum = 0, highlightSum = 0, highlightPoints = 0, irisPoints = 0, highlightRadius = 0, irisRadius = 0;
    const iris = [0, 0, 0];
    source.meshes.forEach((mesh, m) => {
      const count = mesh.rest.length / 3, hl = part.highlight[m], other = eyes.find(e => e.side !== side)?.highlight[m] ?? null;
      for (let v = 0; v < count; v++) {
        const free = freeOfPhysics(owned[m]?.[v] ?? 0), at = v * 3, dist = Math.hypot(mesh.rest[at] - pivot[0], mesh.rest[at + 1] - pivot[1], mesh.rest[at + 2] - pivot[2]);
        if (hl && hl[v] > 0 && free > 0) {
          const out = (attribute[m] ??= new Float32Array(count * 4)), weight = hl[v] * free;
          out[v * 4 + slot] = weight;
          highlightPoints++; highlightSum += weight; highlightRadius = Math.max(highlightRadius, dist);
          let on = 0;
          for (let k = 0; k < 4; k++) if (eyeball[mesh.bone[v * 4 + k]]) on += mesh.weight[v * 4 + k];
          carriedSum += weight * Math.min(1, on);
          continue;
        }
        if ((other && other[v] > 0) || free <= 0 || !(dist < NEAR * spacing) || beside[m]?.[v]) continue;
        let on = 0;
        for (let k = 0; k < 4; k++) if (eyeball[mesh.bone[v * 4 + k]]) on += mesh.weight[v * 4 + k];
        if (on < IRIS_SHARE) continue;
        (attribute[m] ??= new Float32Array(count * 4))[v * 4 + 2 + slot] = free;
        irisPoints++; irisRadius = Math.max(irisRadius, dist);
        for (let k = 0; k < 3; k++) iris[k] += mesh.rest[at + k];
      }
    });
    if (!highlightPoints) return null;
    const centre: Xyz = irisPoints ? [iris[0] / irisPoints, iris[1] / irisPoints, iris[2] / irisPoints] : part.center;
    found.push({ side, bone, pivot, iris: centre, highlightRadius: highlightRadius / width, irisRadius: irisRadius / width, carried: highlightSum > 0 ? carriedSum / highlightSum : 0, highlightPoints, irisPoints });
  }
  attribute.forEach((values, m) => {
    if (!values) return;
    const out = (reach[m] = new Float32Array(values.length / 4));
    for (let v = 0; v < out.length; v++) out[v] = Math.max(values[v * 4], values[v * 4 + 1], values[v * 4 + 2], values[v * 4 + 3]);
  });
  return { attribute, reach, width, sides: [found[0], found[1]] };
}
