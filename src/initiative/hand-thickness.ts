/**
 * How far the palm's own mesh reaches below its bones toward her (round 6: One's glove and shirt cuff sank up to 0.21 palm lengths into
 * her coat, the jagged edge the reviewer saw in three-quarter view; the fixed clearances in side-surface-config.ts are half an ordinary
 * bare hand). Read once per model, when her waist is measured, from the vertices the wrist carries at least half of (AKIMBO7 F37: round
 * six read only those whose heaviest bone was the wrist, so a palm vertex weighted 0.5 to the wrist and 0.5 to a finger was read or
 * skipped by the order of its skinIndex entries; the heaviest bone no longer matters).
 *
 * Each such vertex is placed as the wrist alone carries it (round 7, DeepSeek AKIMBO6 F36): its bind position through the wrist's own
 * skinning matrix, whatever else it is also weighted to. So a glove or a palm skinned smoothly onto the fingers and the forearm (a private
 * VRM's: 30 of 504 such vertices on one hand carried at 0.9 or more, so the round-six rule read nothing and the palm sank 0.2 palm lengths
 * into her sweater) is read whole, and the reading does not move with the fingers' or the forearm's pose. It is taken from the drawn
 * wrist (a VRM's drawn bones follow the figure's a frame later: measured from the figure's wrist, the drawn vertices of her idle's last
 * frame moved the hands by 0.012 palm lengths), along the figure's hand axes as its wrist carries them now (a VRM's drawn skeleton binds
 * in its own space: its axes read a private VRM's palm as flat), s along the hand from the palm's centre and u across it (palm lengths),
 * and how far each vertex reaches past the wrist's line along the palm's normal, the pads' way. On an MMD model the drawn wrist is the
 * figure's and the reading does not depend on the pose; on a VRM the drawn wrist's frame of lag moves it by at most 0.003 palm lengths
 * (AKIMBO6, measured on One f30–f140).
 *
 * Each wrist, palm and knuckle hit on her side (waist-measure.ts SideSample) then keeps the hand's bones off her by the larger of its
 * fixed clearance and what the palm's vertices round that spot reach: those within `along` and `across` of it, or on a sparse mesh the
 * `near` nearest within `radius` (AKIMBO6 F36: counting `min` in each little window read a sparse palm as nothing). A high share of
 * them, never the single farthest (AKIMBO6 F32: with 8–10 vertices the 90 % share was the farthest one; one stray frill vertex lifted
 * the hand). A spot on the palm or the knuckles does not read what lies behind the heel of the palm (`cuff`): a flared cuff round the
 * wrist keeps the wrist off her, not the palm (AKIMBO6 F36). One's frilled shirt cuff reaches 0.67–0.75 palm lengths toward her up to
 * 0.2 palm lengths ahead of the wrist (her gloved palm 0.22–0.33): the palm's hits next to the wrist still read the part of it ahead of
 * `cuff`, which keeps it out of her coat (a line at −0.3 let it sink 0.2 palm lengths in); that it is thicker on one edge no longer rolls
 * the hand (rest-roll.ts: with it the little finger hung 0.33–0.525 palm lengths off her, F33).
 * The digits keep their fixed clearances: read the same way (against their own bone, either along the palm's normal or round their own
 * segment) their thickness came out pose-dependent or a third of a palm on VRoid fingers (round-six record).
 */
import { Matrix4, Quaternion, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import type { SideSample, WaistSection, WaistSide } from './waist-measure';
import type { HandRig } from './hand-rig';

export const HAND_THICKNESS = Object.freeze({
  /** The share of a spot's vertices whose reach it takes (0.9: the farthest tenth left out, and always the farthest one). */
  share: 0.9,
  /** A spot needs this many vertices to be read; fewer keeps the fixed clearance. */
  min: 8,
  /** How far a spot reads vertices along the hand and across it, either way (palm lengths). */
  along: 0.15, across: 0.15,
  /** Where that window holds fewer than `min`: the `near` nearest vertices within `radius` (palm lengths, round 7). */
  near: 12, radius: 0.35,
  /** A vertex counts if the wrist carries at least this much of it, whatever its heaviest bone is (AKIMBO7 F37; placed as the wrist alone carries it). */
  carried: 0.5,
  /** Behind this along the hand (palm lengths from the palm's centre; the wrist is at −0.5) is the cuff: only a wrist hit reads it. */
  cuff: -0.4,
});

/** What the palm's vertices reach toward her (palm lengths). */
export interface HandReach {
  /** At `s` along the hand from its centre and `u` across it (palm lengths), with the cuff for a wrist hit; 0 where too few vertices lie. */
  at(s: number, u: number, cuff?: boolean): number;
  /** How many of the palm's vertices it reads. */
  count: number;
}

/** The share-th value of `xs` (sorted copy), never the largest, or 0 when fewer than HAND_THICKNESS.min. */
export function reachOf(xs: readonly number[], share = HAND_THICKNESS.share): number {
  if (xs.length < HAND_THICKNESS.min) return 0;
  const sorted = [...xs].sort((x, y) => x - y);
  return Math.max(0, sorted[Math.min(sorted.length - 2, Math.floor(share * sorted.length))]);
}

export interface HandReachInput {
  /** Her drawn meshes and the hand's root among their bones (a VRM's drawn wrist, or the figure's own). */
  meshes: readonly SkinnedMesh[]; drawn: Object3D;
  /**
   * The figure's mesh and wrist (its turn from the bind pose carries the hand's axes; its world scale turns the figure's units into the
   * world's), and the hand's rest direction and palm normal toward the pads in the figure's bind pose (hand-rig.ts restHand, restPalm).
   */
  figure: SkinnedMesh; wrist: Bone; hand: Vector3; palm: Vector3;
  /** The palm's length (the figure's units) and where its centre lies along it (as digit-shape.ts handFrame). */
  length: number; centre: number;
}

type Spot = { s: number; u: number; reach: number };

/** The palm's reach as its vertices lie now. null when there is no frame. */
export function handReach(input: HandReachInput): HandReach | null {
  const { meshes, drawn, wrist, centre, figure } = input;
  const H = input.hand.clone().normalize(), P = input.palm.clone().addScaledVector(H, -input.palm.dot(H)).normalize();
  if (!(input.length > 0) || !(H.lengthSq() > 0.5 && P.lengthSq() > 0.5)) return null;
  const A = new Vector3().crossVectors(H, P).normalize();
  wrist.updateWorldMatrix(true, false);
  drawn.updateWorldMatrix(true, false);
  const length = input.length * (new Vector3().setFromMatrixScale(wrist.matrixWorld).x || 1);
  const spots: Spot[] = [];
  const v = new Vector3(), at = new Vector3(), now = new Quaternion(), bind = new Quaternion(), turn = new Quaternion(), m = new Matrix4();
  const h = new Vector3(), p = new Vector3(), a = new Vector3(), carry = new Matrix4();
  // The hand's axes in the world now: the figure wrist's turn from its bind pose carries them (world units, the figure's palm length).
  const w = figure.skeleton?.bones.indexOf(wrist) ?? -1;
  if (w < 0) return null;
  m.copy(figure.skeleton.boneInverses[w]).invert().decompose(at, bind, v);
  wrist.matrixWorld.decompose(at, now, v);
  turn.copy(now).multiply(bind.invert());
  h.copy(H).applyQuaternion(turn); p.copy(P).applyQuaternion(turn); a.copy(A).applyQuaternion(turn);
  for (const mesh of meshes) {
    const g = mesh.geometry, pos = g?.getAttribute('position'), si = g?.getAttribute('skinIndex'), sw = g?.getAttribute('skinWeight');
    if (!pos || !si || !sw || !mesh.skeleton) continue;
    const palm = mesh.skeleton.bones.indexOf(drawn as Bone);
    if (palm < 0) continue;
    mesh.updateMatrixWorld(true);
    at.setFromMatrixPosition(drawn.matrixWorld);
    // As the wrist alone carries a vertex (three.js skinning with one bone): world = mesh · bind⁻¹ · wrist · boneInverse · bind · position.
    carry.copy(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(drawn.matrixWorld).multiply(mesh.skeleton.boneInverses[palm]).multiply(mesh.bindMatrix);
    for (let i = 0; i < pos.count; i++) {
      // The wrist's own share of the vertex, wherever its skinIndex lists it and whether or not another bone carries more (F37).
      let wk = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === palm) wk = Math.max(wk, sw.getComponent(i, k));
      if (!(wk >= HAND_THICKNESS.carried)) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(carry).sub(at);
      if (!Number.isFinite(v.x + v.y + v.z)) continue;
      spots.push({ s: v.dot(h) / length - centre, u: v.dot(a) / length, reach: v.dot(p) / length });
    }
  }
  return { at: (s, u, cuff = false) => spotReach(spots, s, u, cuff), count: spots.length };
}

/**
 * What the palm's vertices round (s, u) reach (palm lengths): those within HAND_THICKNESS.along and .across of it, or where fewer than
 * `min` lie there the `near` nearest within `radius`; the cuff's vertices only with `cuff` (a wrist hit).
 */
export function spotReach(spots: readonly Spot[], s: number, u: number, cuff = false): number {
  const T = HAND_THICKNESS, own = cuff ? spots : spots.filter(x => x.s >= T.cuff);
  const window = own.filter(x => Math.abs(x.s - s) <= T.along && Math.abs(x.u - u) <= T.across);
  if (window.length >= T.min) return reachOf(window.map(x => x.reach));
  const near = own.map(x => ({ d: Math.hypot(x.s - s, x.u - u), reach: x.reach })).filter(x => x.d <= T.radius)
    .sort((x, y) => x.d - y.d).slice(0, T.near);
  return reachOf(near.map(x => x.reach));
}

/** Her side's hits with each wrist, palm and knuckle hit keeping the hand's bones off her by at least what the palm reaches there. */
export function clearedSamples(samples: readonly SideSample[], reach: HandReach, length: number): SideSample[] {
  return samples.map(sample => {
    if (sample.part === 'finger' || sample.part === 'thumb') return sample;
    const own = reach.at(sample.s / length, sample.u / length, sample.part === 'wrist') * length;
    return own > sample.clear ? { ...sample, clear: own } : sample;
  });
}

/** One hand as body-contact.ts fits it: its rig and its palm's length. */
export interface ThickHand { side: 'left' | 'right'; rig: HandRig; palm: number }

/**
 * Her waist's sides with each palm's own reach taken in (`drawn`: each side's wrist among her drawn meshes' bones, absent for the
 * figure's own). The waist as measured when nothing is read.
 */
export function thickWaist(waist: WaistSection, hands: readonly ThickHand[], meshes: readonly SkinnedMesh[],
  drawn: Partial<Record<'left' | 'right', Object3D | null>>, centre: number): WaistSection {
  const sides: Partial<Record<'left' | 'right', WaistSide | null>> = {};
  for (const hand of hands) {
    const { rig } = hand, measured = waist[hand.side];
    if (!measured || !rig.wrist) continue;
    const reach = handReach({ meshes, drawn: drawn[hand.side] ?? rig.wrist, figure: rig.owner, wrist: rig.wrist, hand: rig.restHand, palm: rig.restPalm, length: hand.palm, centre });
    if (!reach) continue;
    sides[hand.side] = { ...measured, samples: clearedSamples(measured.samples, reach, hand.palm) };
  }
  return { ...waist, ...sides };
}
