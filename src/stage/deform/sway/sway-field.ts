/**
 * Tool "sway" (the soft layer's 晃, docs/claude/2026-12-04-deform-sway.md), where: the hair that no physics bone carries, and how much of
 * a swing each of its points takes. Pure numbers, no three.js. Made once per model.
 *
 * A point's share = how loose it is x how far it hangs from the fixed end (parts/loose.ts `hang`: 0 at the scalp where it is fixed, with value
 * and slope 0 there, 1 at the free end). Then three things take it down, each a smooth product so no edge shows:
 *  - physics: a point a physics bone carries goes 0 (from half its weight on, as owned.ts `freeOfPhysics` has it; the model already swings it),
 *    and the share rises smoothly from there over PHYSICS_FADE of a head width along the surface (awayFromPhysics). A point it carries only a
 *    little keeps its share (a skin weight can change fast between two close points; a share must not);
 *  - the hips: at and under them strictly 0 (her seat and her feet stay), eased over half a head above them;
 *  - the face: hair in front of the face (a fringe over the brow, a lock beside the cheek) takes only a quarter, so a swing never pushes it into
 *    the skin it hangs over.
 * Skirts and cloth are not here: nothing that moves by itself may move at the hips or under them (README.md).
 */
import { findFace } from '../parts/face';
import { prepOf, type Prep } from '../parts/prep';
import type { ModelParts, PartSource, PartWeights, Xyz } from '../parts/types';

/** 6t^5 - 15t^4 + 10t^3 on 0..1: value, slope and curvature are 0 at 0, slope and curvature at 1 too. */
const ease5 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** The hair fades to nothing over this much above the hips (head widths). */
const ABOVE_HIPS = 0.5;
/** Hair in front of the face keeps this share. */
export const FACE_KEEP = 0.25;
/** The share rises from 0 at a point physics carries over this much of the surface (head widths): no edge shows where its hair ends and ours begins. */
export const PHYSICS_FADE = 0.15;

/**
 * Per welded point of the surface: how far from every point a physics bone carries (from half its weight on), 0..1 over PHYSICS_FADE head widths,
 * along the surface's own edges. A point that is carried is exactly 0, one far from every such point is 1; welded twins (one place, two
 * vertices) get one value, so no seam opens.
 */
function awayFromPhysics(prep: Prep, owned: PartWeights, width: number): Float32Array {
  const reach = PHYSICS_FADE * width, far = new Float32Array(prep.groups).fill(Infinity), queue: number[] = [], here: [number, number, number] = [0, 0, 0], there: [number, number, number] = [0, 0, 0];
  prep.offset.forEach((from, m) => {
    const values = owned[m];
    for (let v = 0; values && v < values.length; v++) if (values[v] >= 0.5) { const g = prep.groupOf[from + v]; if (far[g] !== 0) { far[g] = 0; queue.push(g); } }
  });
  for (let head = 0; head < queue.length; head++) {
    const g = queue[head]; prep.groupPos(g, here);
    for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
      const h = prep.adjList[i]; prep.groupPos(h, there);
      const d = far[g] + Math.hypot(here[0] - there[0], here[1] - there[1], here[2] - there[2]);
      if (d < far[h] && d < reach) { far[h] = d; queue.push(h); }
    }
  }
  return far.map(d => ease5(d / reach));
}

export interface SwayField {
  /** Per mesh, per vertex: its share 0..1; null: none of that mesh. One number a vertex. */
  readonly attribute: (Float32Array | null)[];
  readonly reach: PartWeights;
  /** Head width in model units: the unit of everything. */
  readonly width: number;
  /** The head bone's joint at rest (model space): the swing is about it. */
  readonly pivot: Xyz;
  readonly bone: number;
  /** How far from the pivot the farthest point is (model units). */
  readonly radius: number;
  /** Every fourth point that moves: its share, then its arm from the pivot at rest (model units), four numbers each (for measuring what is drawn). */
  readonly sample: Float32Array;
}

/** The shader's body in numbers (tests and measures; sway-tool.ts BODY is the same line): a point's share, the position lag and the angle lag, and the point's arm from the joint (all in the world). */
export function swayMove(share: number, lin: readonly number[], rot: readonly number[], arm: readonly number[]): number[] {
  const turn = [rot[1] * arm[2] - rot[2] * arm[1], rot[2] * arm[0] - rot[0] * arm[2], rot[0] * arm[1] - rot[1] * arm[0]];
  return [0, 1, 2].map(i => share * (lin[i] + turn[i]));
}

/** The face's box in head widths about the pivot: out to the cheeks, down to the chin, up past the brows, in front of the eyeballs. */
export interface FaceBox { readonly brow: number; readonly eyeball: number; readonly chin: number }
export function faceBox(source: PartSource, pivot: Xyz, width: number): FaceBox {
  const marks = findFace(source).marks;
  let brow = 0.62, eyeball = 0.12, chin = -0.4;
  if (marks) {
    brow = (marks.eyeMid[1] + 0.35 * marks.spacing - pivot[1]) / width;
    for (let i = 1; i < marks.brows.length; i += 3) brow = Math.max(brow, (marks.brows[i] - pivot[1]) / width);
    chin = (marks.chinY - pivot[1]) / width - 0.1;
    eyeball = (marks.ballZ - pivot[2]) / width;
  }
  return { brow, eyeball, chin };
}
/** 0..1, smooth: 1 for a point (head widths about the pivot) well in front of the face, 0 away from it. */
export function inFrontOfFace(qx: number, qy: number, qz: number, { brow, eyeball, chin }: FaceBox): number {
  return ease5((qz - (eyeball - 0.6)) / 0.5) * ease5((0.85 - Math.abs(qx)) / 0.4) * ease5((qy - chin) / 0.4) * ease5((brow + 0.55 - qy) / 0.4);
}

export function swayField(source: PartSource, parts: ModelParts, owned: PartWeights): SwayField | null {
  const head = parts.head.part, hair = parts.loose.part?.find(part => part.kind === 'hair');
  if (!head || !hair || !(head.frame.size > 0)) return null;
  const width = head.frame.size, pivot = head.frame.origin, box = faceBox(source, pivot, width);
  const hipsBone = source.bone('lowerBody'), hips = hipsBone >= 0 ? source.bones[hipsBone].rest[1] : -Infinity;
  const prep = prepOf(source), away = awayFromPhysics(prep, owned, width);
  const attribute: (Float32Array | null)[] = [], reach: (Float32Array | null)[] = [];
  let radius = 0, any = false, every = 0;
  const sample: number[] = [];
  source.meshes.forEach((mesh, m) => {
    const count = mesh.rest.length / 3, hang = hair.hang[m];
    let out: Float32Array | null = null;
    for (let v = 0; v < count && hang; v++) {
      const own = hang[v];
      if (!(own > 0)) continue;
      const x = mesh.rest[v * 3], y = mesh.rest[v * 3 + 1], z = mesh.rest[v * 3 + 2], feet = ease5((y - hips) / (ABOVE_HIPS * width));
      const free = away[prep.groupOf[prep.offset[m] + v]]; // 0 where physics carries it (from half its weight on, owned.ts), rising smoothly from there
      if (!(feet > 0) || !(free > 0)) continue; // at and under the hips, or carried by physics: strictly nothing
      const qx = (x - pivot[0]) / width, qy = (y - pivot[1]) / width, qz = (z - pivot[2]) / width;
      const inFront = inFrontOfFace(qx, qy, qz, box);
      const share = Math.min(1, own * free * feet * (1 - (1 - FACE_KEEP) * inFront));
      if (!(share > 0)) continue;
      out ??= new Float32Array(count);
      out[v] = share; any = true;
      radius = Math.max(radius, Math.hypot(x - pivot[0], y - pivot[1], z - pivot[2]));
      if (every++ % 4 === 0) sample.push(share, x - pivot[0], y - pivot[1], z - pivot[2]);
    }
    attribute.push(out); reach.push(out && out.slice());
  });
  return any ? { attribute, reach, width, pivot, bone: head.frame.bone, radius, sample: Float32Array.from(sample) } : null;
}
