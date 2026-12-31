/**
 * Where her feet come near the floor she stands on, as soft shadow blobs: pure numbers (no three.js), so the behaviour is
 * tested without a screen. A blob is a segment on the floor (x, z) with a radius, a soft edge and a strength; drawn as a
 * Gaussian around it. One group of points is one bone's outline (the extreme vertices of what it moves, so any model works).
 * A point counts by how near it is to the floor: touching 1, at `reach` 0 (eased). A part that lifts gets a fainter, smaller,
 * rounder one, so it reads apart from the foot that carries her. Only standing and walking: see `uprightOf`.
 */
import type { GroundShadowKnobs } from './knobs';

export const MAX_BLOBS = 32;

export interface Blob {
  ax: number; az: number; bx: number; bz: number;
  /** Core radius: full strength within it. */
  r: number;
  /** Soft edge (the Gaussian's width) outside the core. */
  soft: number;
  /** 0..1 before the knob's peak opacity. */
  s: number;
  /** The height it lies on (world y). */
  y: number;
}

const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;

/** How near a point at height `h` above the surface is: 1 touching, 0 from `reach` up (eased, so it never pops). */
export function nearness(h: number, reach: number): number {
  const u = 1 - clamp01(h / reach);
  return u * u * (3 - 2 * u);
}

/**
 * The blob one group of world points (x, y, z, …) casts on the floor at `floorY`, or null when none of it is near.
 * `height`: her height in the same units; all sizes are shares of it. Darkness goes by how high the group's lowest point is
 * (gone at `lift`); the shape is only the part within `reach` of that lowest point, drawn in toward a small round spot as it
 * rises.
 */
export function blobOf(points: ArrayLike<number>, count: number, floorY: number, height: number, knobs: GroundShadowKnobs): Blob | null {
  const reach = knobs.reach * height, far = knobs.lift * height;
  if (!(reach > 0) || !(far > 0)) return null;
  let lowest = Infinity;
  for (let i = 0; i < count; i++) { const h = points[3 * i + 1] - floorY; if (h < lowest) lowest = h; }
  if (!(lowest < far)) return null;
  const base = Math.max(0, lowest), top = base + reach;
  const weightOf = (h: number) => nearness(Math.max(0, h - base), reach);
  const counts = (i: number) => points[3 * i + 1] - floorY < top;
  let wsum = 0, mx = 0, mz = 0;
  for (let i = 0; i < count; i++) {
    if (!counts(i)) continue;
    const w = weightOf(points[3 * i + 1] - floorY);
    wsum += w; mx += w * points[3 * i]; mz += w * points[3 * i + 2];
  }
  if (!(wsum > 0)) return null;
  mx /= wsum; mz /= wsum;
  // Its footprint's long axis, weighted the same way (so a foot's sole is long, a knee is round).
  let cxx = 0, czz = 0, cxz = 0;
  for (let i = 0; i < count; i++) {
    if (!counts(i)) continue;
    const w = weightOf(points[3 * i + 1] - floorY), dx = points[3 * i] - mx, dz = points[3 * i + 2] - mz;
    cxx += w * dx * dx; czz += w * dz * dz; cxz += w * dx * dz;
  }
  const angle = 0.5 * Math.atan2(2 * cxz, cxx - czz), ux = Math.cos(angle), uz = Math.sin(angle);
  let lo = 0, hi = 0, wide = 0;
  for (let i = 0; i < count; i++) {
    if (!counts(i)) continue;
    const w = Math.sqrt(weightOf(points[3 * i + 1] - floorY)), dx = points[3 * i] - mx, dz = points[3 * i + 2] - mz;
    const along = (dx * ux + dz * uz) * w, across = Math.abs(-dx * uz + dz * ux) * w;
    if (along < lo) lo = along;
    if (along > hi) hi = along;
    if (across > wide) wide = across;
  }
  const lift = clamp01(base / far);
  const r = (wide + knobs.pad * height) * (1 - knobs.shrink * lift), keep = 1 - lift;
  const from = Math.min(0, lo + r * 0.6) * keep, to = Math.max(0, hi - r * 0.6) * keep;
  return { y: floorY, ax: mx + ux * from, az: mz + uz * from, bx: mx + ux * to, bz: mz + uz * to, r, soft: (knobs.soft + knobs.spread * lift) * height, s: nearness(base, far) };
}

const step = (u: number) => { const v = clamp01(u); return v * v * (3 - 2 * v); };

/**
 * How much she is carried by her legs, 0..1: 1 standing and walking, 0 kneeling, sitting and lying, smooth between, so the
 * shadow fades as she goes down and never jumps. Each pair is [now, at rest], heights above the floor, so short and long legs
 * read alike: the lower knee and the hips must both still be up.
 */
export function uprightOf(knees: readonly (readonly [number, number])[], hips: readonly (readonly [number, number])[]): number {
  const lowest = (pairs: readonly (readonly [number, number])[]) => Math.min(...pairs.map(([now, rest]) => rest > 0 ? now / rest : 0));
  if (!knees.length || !hips.length) return 0;
  return step((lowest(knees) - 0.55) / 0.3) * step((lowest(hips) - 0.6) / 0.25);
}

/** A model whose leg bones cannot be told: how tall its joints stand compared with her height (kneeling is about 0.6). */
export const uprightBySpan = (jointSpan: number, height: number): number => height > 0 ? step((jointSpan / height - 0.62) / 0.14) : 0;

/** The shown value goes to the target over `seconds` for the whole range, so a pose that changes at once still fades. */
export function eased(shown: number | null, target: number, dt: number, seconds: number): number {
  if (shown === null) return target;
  const most = Math.max(0, dt) / seconds;
  return shown + Math.min(most, Math.max(-most, target - shown));
}

/** The `keep` blobs that matter most (strength times area), strongest first: the shader's array is fixed. */
export function strongest(blobs: Blob[], keep = MAX_BLOBS): Blob[] {
  const weight = (b: Blob) => b.s * (b.r + b.soft) * (b.r + b.soft + Math.hypot(b.bx - b.ax, b.bz - b.az) * 0.5);
  return blobs.sort((a, b) => weight(b) - weight(a)).slice(0, keep);
}

