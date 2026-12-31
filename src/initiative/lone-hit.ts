/**
 * A lone hit eased down to its neighbours (side-surface.ts; AKIMBO2 F8, AKIMBO3 F10): a strap end, a bow, a buckle under one ray must
 * not lift the hand. How far each hit stands above the higher of its neighbours across the hand (its own row) and along it (the rows
 * before and after, nearest across), her side's slope taken out; lone if it does both ways (the lesser), and then eased down by the
 * greater of the two excesses -- but never by more than its excess above the local body, the surface under it interpolated from the
 * neighbours that bracket it (both hits of a row, or both rows before and after). On a side that curves toward her the along and
 * across neighbours stand at different heights after the plane is taken out; taking the greater excess then overshot below her surface
 * (AKIMBO4 F18: a fingertip 0.11 palm lengths into her on a 38° side). A ridge along or across the hand has a high neighbour one way
 * and stays. Split out of side-surface.ts (round 4; the local-body cap added for F18).
 */
import type { SideSample } from './waist-measure';
import { SIDE_SURFACE } from './side-surface-config';
import { slopes, smoothStep } from './fit-math';
import { highest, type Layout } from './surface-layout';

/** The detrended height of the local body at `at`, between the one or two neighbours on `coord` (`R`): null without neighbours. */
function bodyBetween(hits: readonly number[], coord: Float64Array, R: Float64Array, at: number): number | null {
  if (!hits.length) return null;
  if (hits.length === 1) return R[hits[0]];
  const a = hits[0], b = hits[1], span = coord[b] - coord[a];
  if (!(Math.abs(span) > 1e-12)) return Math.max(R[a], R[b]);
  const t = Math.min(1, Math.max(0, (at - coord[a]) / span));
  return R[a] + (R[b] - R[a]) * t;
}

/**
 * Eases `H` (each hit's height out) in place and writes `Y` = H + the hand's clear there; `R` is scratch. False when the hits fix
 * no slope (nothing written).
 */
export function easeLoneHits(layout: Layout, samples: readonly SideSample[], palm: number): boolean {
  const { S, U, Y, H, R } = layout, n = samples.length;
  // A lone hit standing out of its neighbours (her side's slope taken out) is eased down to them.
  const tilt = slopes(layout.weights, S, U, H, palm);
  if (!tilt) return false;
  for (let k = 0; k < n; k++) R[k] = H[k] - tilt.b * S[k] - tilt.c * U[k];
  for (let k = 0; k < n; k++) {
    // How far it stands above the higher of its neighbours each way: lone if it does both ways (the lesser), and then eased down to the
    // lower of the two (the greater): its neighbours across a row's edge are her side's crest, those along it her surface at its place.
    const across = layout.across[k], along = layout.along[k];
    const acrossBy = R[k] - highest(across, R), alongBy = R[k] - highest(along, R), above = Math.min(acrossBy, alongBy);
    const ease = above > 0 ? smoothStep((above / palm - SIDE_SURFACE.spike[0]) / (SIDE_SURFACE.spike[1] - SIDE_SURFACE.spike[0])) : 0;
    if (ease > 0) {
      // The local body under it: the row both sides bracket it (the same s), else the rows before and after (the same u); with only
      // one direction bracketed, that one. The greater excess is capped by what it stands above that body, so the easing can never
      // take the hit below her surface.
      const acrossBody = bodyBetween(across, U, R, U[k]), alongBody = bodyBetween(along, S, R, S[k]);
      const local = across.length >= 2 ? acrossBody : along.length >= 2 ? alongBody : acrossBody ?? alongBody;
      const drop = local === null ? Math.max(acrossBy, alongBy) : Math.min(Math.max(acrossBy, alongBy), Math.max(0, R[k] - local));
      H[k] -= ease * drop;
    }
    Y[k] = H[k] + samples[k].clear;
  }
  return true;
}
