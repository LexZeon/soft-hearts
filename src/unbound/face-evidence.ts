/**
 * What the rig itself says about where her face is, for head-skin.ts (2026-12-20, docs/claude/2026-12-20-face-skin-anchors.md).
 *
 * Every rule that read the face from the head's shapes alone has met a counterexample (c603 → c604 #7 → the shape test → DeepSeek c605
 * section 2, Codex T-1725 / T-1728): a mask under a wig and a mouth's inside under her face are the same shapes in a different order, and
 * the head's middle and height those rules look from are measured over everything the head bone carries, so a tall hat or a ponytail moves
 * them. A rigged face carries one thing no shape can fake: the morphs that open her mouth and close her eyes move the lips and the lids, and
 * the lips and the lids are her face. A hood, a wig, a hat, a visor or a lock is moved by neither.
 *
 * This reads, per vertex, how far the model's own mouth shapes (あ い う え お and their aliases) and blink shapes (まばたき, winks) move
 * it: the largest move of each family. Names come from the shared alias table (MMD, VRoid, VRChat, ARKit, Chinese). A model without
 * such morphs gives nothing, and head-skin.ts falls back to the shapes (path 'eyes' or 'geometry'). A vote, not a verdict (Codex T-1731,
 * T-1732): head-skin.ts takes it only through a piece both families move, and never by how far anything moves; eyeLineFrame gives up on eyes
 * that disagree.
 *
 * Pure apart from reading three.js attributes; no scene, no renderer.
 */
import type { Matrix3 } from 'three';
import { MORPH_ALIASES, normalizeProfileName, type MorphSlot } from '../../shared/foundation/universal-skeleton';

/** The mouth's shapes: they move her lips (and the mouth's inside, which lies behind her face). */
export const LIP_SLOTS: readonly MorphSlot[] = ['a', 'i', 'u', 'e', 'o'];
/** The blink shapes: they move her lids. */
export const LID_SLOTS: readonly MorphSlot[] = ['blink', 'blinkLeft', 'blinkRight'];
/**
 * A head point counts as moved when a family moves it by more than this share of the head's height (0.4 mm on a 200 mm head): the morph's
 * own vertices, above rounding. Not a share of the largest move (Codex T-1732: an あ moves Gene's lower teeth 32.4 mm and her face's skin
 * 14.6 mm, so a share of the peak measures the teeth); eye whites nudged 0.18 mm by an あ (Mumi, One) stay out.
 */
export const MOVED_FLOOR_HEAD = 0.002;
/** movedPoints bits: moved by the mouth's shapes, by the blink shapes. */
export const MOVED_LIPS = 1, MOVED_LIDS = 2;

interface MorphAttribute { readonly count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
/** A mesh as far as its face morphs go (an MMD mesh, a VRM part). */
export interface MorphSource {
  readonly morphTargetDictionary?: Record<string, number> | undefined;
  readonly geometry: {
    readonly morphAttributes: { readonly position?: readonly MorphAttribute[] };
    readonly morphTargetsRelative: boolean;
    getAttribute(name: 'position'): MorphAttribute | undefined;
  };
}
/** Per vertex of a geometry: how far its mouth shapes and its blink shapes move it (largest of each family; null: the family is absent). */
export interface FaceMoves { lips: Float32Array | null; lids: Float32Array | null }

/** The morph indices a source has for these slots: the first alias of each slot it carries. */
function slotTargets(source: MorphSource, slots: readonly MorphSlot[]): number[] {
  const dictionary = source.morphTargetDictionary;
  if (!dictionary) return [];
  const byName = new Map<string, number>();
  for (const [name, index] of Object.entries(dictionary)) if (!byName.has(normalizeProfileName(name))) byName.set(normalizeProfileName(name), index);
  const out: number[] = [];
  for (const slot of slots) for (const alias of MORPH_ALIASES[slot]) {
    const index = byName.get(normalizeProfileName(alias));
    if (index !== undefined) { if (!out.includes(index)) out.push(index); break; }
  }
  return out;
}

/**
 * How far each vertex of `source` is moved by its mouth shapes and its blink shapes. `linear`: the linear part of the transform into the
 * frame the head is measured in (a VRM part's own frame differs); none: the geometry's own units.
 */
export function faceMoves(source: MorphSource, linear?: Matrix3): FaceMoves {
  const base = source.geometry.getAttribute('position'), targets = source.geometry.morphAttributes.position ?? [];
  const family = (slots: readonly MorphSlot[]): Float32Array | null => {
    const found = slotTargets(source, slots).map(i => targets[i]).filter((t): t is MorphAttribute => !!t && !!base && t.count === base.count);
    if (!found.length || !base) return null;
    const out = new Float32Array(base.count), e = linear?.elements;
    for (const target of found) for (let i = 0; i < base.count; i++) {
      let dx = target.getX(i), dy = target.getY(i), dz = target.getZ(i);
      if (!source.geometry.morphTargetsRelative) { dx -= base.getX(i); dy -= base.getY(i); dz -= base.getZ(i); }
      if (e) { const x = e[0] * dx + e[3] * dy + e[6] * dz, y = e[1] * dx + e[4] * dy + e[7] * dz, z = e[2] * dx + e[5] * dy + e[8] * dz; dx = x; dy = y; dz = z; }
      const d = Math.hypot(dx, dy, dz);
      if (d > out[i]) out[i] = d;
    }
    return out;
  };
  return { lips: family(LIP_SLOTS), lids: family(LID_SLOTS) };
}

/**
 * Which of the head's points (`vertexOf[k]`: the vertex of head point k) her face's own morphs move (MOVED_LIPS | MOVED_LIDS bits; by more
 * than MOVED_FLOOR_HEAD of `headHeight`). null: none moves any (the shapes alone must say where her face is).
 */
export function movedPoints(moves: FaceMoves, vertexOf: ArrayLike<number>, headHeight: number): Uint8Array | null {
  const out = new Uint8Array(vertexOf.length), floor = MOVED_FLOOR_HEAD * headHeight;
  let any = false;
  for (const [family, bit] of [[moves.lips, MOVED_LIPS], [moves.lids, MOVED_LIDS]] as const) {
    if (family) for (let k = 0; k < vertexOf.length; k++) if ((family[vertexOf[k]] ?? 0) > floor) { out[k] |= bit; any = true; }
  }
  return any ? out : null;
}

/**
 * DeepSeek c605 2.3: the head's middle and height the shapes are read in come from everything the head bone carries (2–98 % of its points),
 * so a tall hat lifts them and a long tail drops them, and a mask under a wig read from there lost its share of the front. Eye bones say
 * where the head's middle is: at the eye line, between the eyes. Its height: twice the nearer of the points' 2 % and 98 % heights from the
 * eye line (a hat lengthens only the upper half, a tail or a beard only the lower). Depth stays as measured.
 *
 * Codex T-1731: eyes can point the wrong way, so this frame is given up (null) unless both eyes are there, at one height and one depth
 * (within a quarter of the distance between them), and between them inside the box of the head's points (2–98 %); and head-skin.ts takes
 * it only as a second reading, never alone, and only from eyes on the face the first reading found (`eyesOnFace`).
 */
export function eyeLineFrame(eyes: readonly P3[], low: P3, high: P3, center: P3): { center: P3; headHeight: number } | null {
  if (eyes.length !== 2) return null;
  const [a, b] = eyes, spacing = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  if (!(spacing > 0) || Math.abs(a.y - b.y) > spacing / 4 || Math.abs(a.z - b.z) > spacing / 4) return null;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  if (!(['x', 'y', 'z'] as const).every(k => mid[k] > low[k] && mid[k] < high[k])) return null;
  const half = Math.min(mid.y - low.y, high.y - mid.y);
  return { center: { x: mid.x, y: mid.y, z: center.z }, headHeight: 2 * half };
}
/**
 * Round 4 (Codex T-1815 / T-1820; DeepSeek c606 3.4 before it): whether eye bones are an eye line: they lie on her face, within the extent
 * of her face's own points seen from the front (`low` to `high`: across and up), and two of them lie one each side of its middle. Misplaced
 * eyes (near the top or the bottom of a mask under a wig) lie above or below her face and are no eye line, for the eye line's frame
 * (head-skin.ts) nor for the heights the cheeks, the mouth and the chin are read at (arm-reach-head.ts; her lids or the head's middle say
 * those instead).
 *
 * Until round 4 this asked how near the top or the bottom of the head's box the eyes sat (EYE_EDGE_SHARE, 15 % of its height). That box
 * is whatever the head bone carries: a long tail whose box touches her head's stretched it, and adding one point to the tail (90 → 91
 * triangles split) moved real eyes from 15.18 % to 14.98 % of it: the eye line was dropped and both cheeks jumped 126 mm. Her face's own
 * extent does not move with a tail, a hat or the mesh's density.
 */
export function eyesOnFace(eyes: readonly P3[], low: P3, high: P3): boolean {
  if (!eyes.length) return false;
  if (eyes.length === 2) { const middle = (low.x + high.x) / 2; if (!((eyes[0].x - middle) * (eyes[1].x - middle) < 0)) return false; }
  return eyes.every(e => e.x > low.x && e.x < high.x && e.y > low.y && e.y < high.y);
}
interface P3 { x: number; y: number; z: number }
