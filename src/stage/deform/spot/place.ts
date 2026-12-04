/**
 * Tool "spot": which of her may go with the hand, and how much of it around a held spot. Pure numbers over parts/prep.ts.
 *
 * Where (`spotMask`, once per model): everything but
 *  - what a physics part moves (its bones have the pull; owned.ts), switched on or not;
 *  - her face and what is drawn on it (a pinched cheek is the other hand tool's, and the eyes, brows and mouth are layers of their own);
 *  - her feet: they stand where the gait put them. A skirt's or a coat's hem may come along, the shoe below it does not.
 *
 * How much (`spotField`, at a press): the connected piece of surface (parts/spot.ts: never across a gap to another layer), 1 at the spot,
 * falling along the surface with a quintic (value, slope and second derivative 0 at the edge), and less where the surface turns away from the
 * side you hold: the sleeve's far side stays on the arm.
 */
import { partOfBoneName, touchOfBoneChain } from '../../../../shared/mood';
import { grabField, quintic } from '../grab/field';
import type { Vec3 } from '../grab/grab-spring';
import { freeOfPhysics } from '../owned';
import { findFace } from '../parts/face';
import { groupMean, groupRole, prepOf, smoothstep } from '../parts/prep';
import { ROLE_CLOTH, ROLE_EYE, ROLE_FACE_DETAIL, ROLE_HAIR, ROLE_SKIRT } from '../parts/roles';
import { findSpot } from '../parts/spot';
import type { PartSource, PartWeights } from '../parts/types';

/** Per bone: carries a foot; carries a leg (the foot too). By the standard skeleton and by the names (the D bones of a semi-standard rig). */
export function legBones(source: PartSource): { foot: Uint8Array; leg: Uint8Array } {
  const prep = prepOf(source), foot = new Uint8Array(source.bones.length), leg = new Uint8Array(source.bones.length);
  for (const [slot, flags] of [['ankleLeft', foot], ['ankleRight', foot], ['kneeLeft', leg], ['kneeRight', leg], ['legLeft', leg], ['legRight', leg]] as const)
    if (source.bone(slot) >= 0) prep.subtree(source.bone(slot)).forEach((on, b) => { if (on) flags[b] = 1; });
  source.bones.forEach((bone, b) => {
    const names: string[] = [];
    for (let at = b; at >= 0 && names.length < 64; at = source.bones[at].parent) names.push(source.bones[at].name);
    const { part } = touchOfBoneChain(names);
    // A skirt or coat bone hung on a leg is cloth: its own name says so.
    const cloth = partOfBoneName(bone.name) === 'torso';
    if (part === 'foot' && !cloth) foot[b] = 1;
    if (part === 'leg' && !cloth) leg[b] = 1;
    if (cloth) { foot[b] = 0; leg[b] = 0; }
    if (foot[b]) leg[b] = 1;
  });
  return { foot, leg };
}

/** Per group: how much of the place is a foot (0..1): the ankle's and toes', and whatever of the leg is below the ankle (a shoe on the shin's bone). */
export function footness(source: PartSource): Float32Array {
  const prep = prepOf(source), { foot, leg } = legBones(source), onFoot = groupMean(prep, p => prep.weightOn(p, foot)), onLeg = groupMean(prep, p => prep.weightOn(p, leg));
  const at = (slot: 'ankleLeft' | 'ankleRight' | 'kneeLeft' | 'kneeRight') => { const b = source.bone(slot); return b >= 0 ? source.bones[b].rest[1] : Number.NaN; };
  const ankleY = Math.max(at('ankleLeft'), at('ankleRight')), kneeY = Math.max(at('kneeLeft'), at('kneeRight'));
  const top = Number.isFinite(kneeY) ? ankleY + 0.3 * (kneeY - ankleY) : ankleY + 0.05 * prep.height, p3: [number, number, number] = [0, 0, 0];
  const out = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    if (!(onLeg[g] > 0)) continue;
    prep.groupPos(g, p3);
    const low = Number.isFinite(ankleY) ? smoothstep(0, 0.5, onLeg[g]) * (1 - smoothstep(ankleY, top, p3[1])) : 0;
    out[g] = Math.max(smoothstep(0, 0.5, onFoot[g]), low);
  }
  return out;
}

/** Per vertex how far it may go (0..1). One value per place. */
export function spotMask(source: PartSource, owned: PartWeights): PartWeights {
  const prep = prepOf(source), { marks } = findFace(source), feet = footness(source);
  const physics = groupMean(prep, p => owned[prep.meshOf[p]]?.[p - prep.offset[prep.meshOf[p]]] ?? 0);
  const head = marks ? groupMean(prep, p => prep.weightOn(p, marks.skinBones)) : new Float32Array(prep.groups);
  const eyes = new Uint8Array(source.bones.length);
  for (const slot of ['eyeLeft', 'eyeRight', 'eyes'] as const) if (source.bone(slot) >= 0) eyes[source.bone(slot)] = 1;
  const eye = groupMean(prep, p => prep.weightOn(p, eyes)), values = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    const role = groupRole(prep, g), face = role & (ROLE_EYE | ROLE_FACE_DETAIL) ? 1 : role & (ROLE_HAIR | ROLE_SKIRT | ROLE_CLOTH) ? 0 : smoothstep(0.1, 0.6, head[g]);
    values[g] = freeOfPhysics(physics[g]) * (1 - face) * (eye[g] > 0 ? 0 : 1) * (1 - feet[g]);
  }
  return prep.spread(values);
}

/** How far around a held spot comes along (head widths): wide, so nobody sees where it ends; never so narrow the skin would fold. */
const REACH = 0.5, REACH_PER_AMOUNT = 0.35;
export const spotReach = (amount: number, headWidth: number, scale = 1): number => headWidth * Math.max((REACH + REACH_PER_AMOUNT * amount) * scale, 1.95 * amount);

/** The surface turned this far from the held side (the cosine of its way out) does not come along; square to it, about a quarter does. */
const FAR_SIDE = -0.6;
/** Smoothing: over about this share of the reach, whatever the mesh's density; at most PASSES. */
const SMOOTH_SHARE = 0.2, PASSES = 14;

export interface SpotField { readonly field: (Float32Array | null)[]; readonly share: number; /** The farthest any moved place is from the spot, times its weight (model units): what drawing it all together can move at most, per 1. */ readonly gather: number }

/** The field around a spot (its corners and shares, parts/spot.ts's request), or null: nothing connected that may go. */
export function spotField(source: PartSource, mask: PartWeights, spot: { mesh: number; vertices: readonly number[]; shares: readonly number[]; rest: Vec3 }, reach: number, headWidth: number): SpotField | null {
  const prep = prepOf(source), top = spot.shares.indexOf(Math.max(...spot.shares));
  const found = findSpot(source, { point: spot.rest, mesh: spot.mesh, vertex: spot.vertices[top], radius: reach });
  if (!found.part) return null;
  const piece = found.part.weights, inPiece = (point: number) => (piece[prep.meshOf[point]]?.[point - prep.offset[prep.meshOf[point]]] ?? 0) > 0;
  const normals = pieceNormals(source, piece);
  const held = spot.vertices.reduce<Vec3>((sum, v, k) => {
    const n = normals.get(prep.groupOf[prep.offset[spot.mesh] + v]);
    return n ? [sum[0] + spot.shares[k] * n[0], sum[1] + spot.shares[k] * n[1], sum[2] + spot.shares[k] * n[2]] : sum;
  }, [0, 0, 0]);
  const size = Math.hypot(...held);
  // One value per place, over the piece only.
  const own = mask.map((weights, m) => {
    if (!piece[m] || !weights) return null;
    const out = new Float32Array(weights.length);
    for (let v = 0; v < weights.length; v++) if (weights[v] > 0 && inPiece(prep.offset[m] + v)) {
      const n = normals.get(prep.groupOf[prep.offset[m] + v]), cos = n && size > 0 ? (n[0] * held[0] + n[1] * held[1] + n[2] * held[2]) / size : 1;
      out[v] = weights[v] * quintic((cos - FAR_SIDE) / (1 - FAR_SIDE));
    }
    return out;
  });
  const passes = smoothingPasses(source, piece, reach);
  const field = grabField(source, own, spot.rest, reach, headWidth, { within: true, passes });
  let share = 0, gather = 0;
  spot.vertices.forEach((v, k) => { share += spot.shares[k] * (field[spot.mesh]?.[v] ?? 0); });
  field.forEach((values, m) => {
    if (!values) return;
    const rest = source.meshes[m].rest;
    for (let v = 0; v < values.length; v++) if (values[v] > 0)
      gather = Math.max(gather, values[v] * Math.hypot(rest[v * 3] - spot.rest[0], rest[v * 3 + 1] - spot.rest[1], rest[v * 3 + 2] - spot.rest[2]));
  });
  return { field, share, gather };
}

/** Per group of the piece: the way out of the surface there, smoothed a little (wrinkles are no turn), unit. */
function pieceNormals(source: PartSource, piece: PartWeights): Map<number, Vec3> {
  const prep = prepOf(source);
  let normals = new Map<number, Vec3>();
  source.meshes.forEach((mesh, m) => {
    const weights = piece[m], index = mesh.mesh.geometry.index;
    if (!weights) return;
    const count = index ? index.count : weights.length, rest = mesh.rest;
    for (let i = 0; i + 2 < count; i += 3) {
      const u = index ? index.getX(i) : i, v = index ? index.getX(i + 1) : i + 1, w = index ? index.getX(i + 2) : i + 2;
      if (!(weights[u] > 0 || weights[v] > 0 || weights[w] > 0)) continue;
      const a = u * 3, b = v * 3, c = w * 3, e1 = [0, 1, 2].map(k => rest[b + k] - rest[a + k]), e2 = [0, 1, 2].map(k => rest[c + k] - rest[a + k]);
      const n: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      for (const at of [u, v, w]) {
        const g = prep.groupOf[prep.offset[m] + at], sum = normals.get(g);
        if (sum) { sum[0] += n[0]; sum[1] += n[1]; sum[2] += n[2]; } else normals.set(g, [...n]);
      }
    }
  });
  for (let pass = 0; pass < 4; pass++) {
    const next = new Map<number, Vec3>();
    for (const [g, n] of normals) {
      const size = Math.hypot(...n) || 1, sum: Vec3 = [n[0] / size, n[1] / size, n[2] / size];
      const from = prep.adjStart[g], to = prep.adjStart[g + 1];
      for (let i = from; i < to; i++) {
        const other = normals.get(prep.adjList[i]);
        if (!other) continue;
        const length = (Math.hypot(...other) || 1) * (to - from);
        sum[0] += other[0] / length; sum[1] += other[1] / length; sum[2] += other[2] / length;
      }
      next.set(g, sum);
    }
    normals = next;
  }
  for (const n of normals.values()) { const size = Math.hypot(...n) || 1; n[0] /= size; n[1] /= size; n[2] /= size; }
  return normals;
}

/** How often to smooth so that it reaches about SMOOTH_SHARE of the reach: a coarse mesh's every pass goes far. */
function smoothingPasses(source: PartSource, piece: PartWeights, reach: number): number {
  const prep = prepOf(source), p: [number, number, number] = [0, 0, 0], q: [number, number, number] = [0, 0, 0];
  let sum = 0, count = 0;
  source.meshes.forEach((_, m) => {
    const weights = piece[m];
    if (!weights) return;
    for (let v = 0; v < weights.length; v++) if (weights[v] > 0) {
      const g = prep.groupOf[prep.offset[m] + v];
      prep.groupPos(g, p);
      for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) { prep.groupPos(prep.adjList[i], q); sum += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); count++; }
    }
  });
  const edge = count ? sum / count : reach;
  return Math.max(4, Math.min(PASSES, Math.round(2 * (SMOOTH_SHARE * reach / edge) ** 2)));
}

const CLOTH_NAME = /cloth|tops|bottoms|shirt|sleeve|jacket|dress|one_?piece|pants|shorts|sock|stocking|sweater|uniform|vest|knit|hoodie|シャツ|袖|服|衣|ドレス|ワンピ|ジャケット|ズボン|パンツ|セーター|制服|トップス|ボトム|アンダー|靴下|ソックス|タイツ|ベスト|襟|裤|衫|裙|袍/iu;
const SKIN_NAME = /skin|肌|顔|体|body|face|素体/iu;
/** Is what is drawn at this vertex cloth (its material's or its mesh's name says so; unknown: no)? */
export function isCloth(source: PartSource, m: number, vertex: number): boolean {
  const mesh = source.meshes[m], names = mesh.materials.filter(material => material.vertices.includes(vertex)).map(material => material.name.normalize('NFKC'));
  return names.some(name => CLOTH_NAME.test(name) && !SKIN_NAME.test(name));
}
