/**
 * T-730 (Codex C-524): the pure part of the shoe-outline heel correction, apart from the gait (which stays free of Three.js).
 * Flat shoe samples in metres. Forward and down are measured from the ankle. */
export type ShoeRollProfile = readonly { readonly forward: number; readonly drop: number }[];

/** Lift enough to keep the front of a rigid shoe above the floor. A bad sample never lowers the ankle. */
export function extraHeelLift(profile: ShoeRollProfile, height: number, pitch: number, lift: number): number {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  let extra = 0;
  for (const point of profile) {
    if (!(point.forward > 0 && point.forward <= 0.30 && point.drop > 0 && point.drop <= height + 1e-6)) return 0;
    extra = Math.max(extra, point.drop * c + point.forward * s - height - lift);
  }
  return Math.min(0.025, extra);
}
