/**
 * Going to sleep in a skirt (docs/claude/2026-12-24-twelve-together.md).
 *
 * Sitting on her heels and lying curled up both swing her thighs toward the user's camera (sleep-postures.ts SIT_SPEC, LIE_SPEC). In trousers that
 * is a leg; in a skirt the hem comes up with the thighs and the camera looks into it. So a body whose cloth closes in front of both thighs goes
 * down with its thighs under it: she kneels up, lies with her legs along her (the hem toward her feet), and at the desk kneels up as well (seated,
 * her knees and a hip came through the cloth), the desk standing as high as that. She does not doze on her heels facing you. A coat or gown that
 * goes on well past her knees folds round her shins and closes the view itself: it goes down as anyone.
 *
 * Whether it is a skirt is read from the model's own shape, never from its name: cloth of her hips or legs that crosses the middle between her
 * thighs, in front, below where they part. Trousers and bare legs have nothing there; hair, sleeves, a scarf or a cape hang from elsewhere.
 */
import type { SkinnedMesh } from 'three';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import type { PartSource } from './deform/parts/types';
import { softModelOf } from './deform/models';
import type { PostureSpec } from './sleep-postures';

export const SKIRT = Object.freeze({
  /** How far below her hip joints the cloth must still close (over her thigh's length): below the seat of any trousers, a short skirt is past it. */
  from: 0.35,
  /** From here on it is long enough to close round her shins. */
  long: 1.5,
  /** What lying straighter costs her in the frame (she is longer that way), given back: without it she never took the pillow again in the small window. */
  lie: 0.07,
});

/** How far down in front the cloth between her thighs still closes: 0 at her hip joints, 1 at her knees (0: it does not, or her legs cannot be told). */
export function skirtLength(source: PartSource): number {
  const bones = source.bones, at = (slot: Parameters<PartSource['bone']>[0]) => source.bone(slot);
  const left = at('legLeft'), right = at('legRight'), knees = [at('kneeLeft'), at('kneeRight')], upper = at('upperBody');
  if (left < 0 || right < 0 || knees.some(i => i < 0)) return 0;
  const L = bones[left].rest, R = bones[right].rest, hipY = (L[1] + R[1]) / 2, thigh = hipY - (bones[knees[0]].rest[1] + bones[knees[1]].rest[1]) / 2;
  if (!(thigh > 0)) return 0;
  const middle = (L[0] + R[0]) / 2, z0 = (L[2] + R[2]) / 2;
  // What hangs from above her waist is not her skirt: her chest, arms, head and hair.
  const above = bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = bones[b].parent, n++) if (b === upper) return true; return false; });
  let low = hipY;
  for (const mesh of source.meshes) {
    const geometry = mesh.mesh.geometry, index = geometry.index, count = index ? index.count : mesh.rest.length / 3, rest = mesh.rest;
    const hers = (v: number) => { let w = 0; for (let k = 0; k < 4; k++) if (mesh.weight[v * 4 + k] > 0 && !above[mesh.bone[v * 4 + k]]) w += mesh.weight[v * 4 + k]; return w > 0.5; };
    for (let i = 0; i + 2 < count; i += 3) {
      const t = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k), x = t.map(v => rest[v * 3] - middle);
      if (!(Math.min(...x) <= 0 && Math.max(...x) >= 0)) continue;
      const y = t.map(v => rest[v * 3 + 1]);
      if (Math.max(...y) >= low || t.some(v => rest[v * 3 + 2] <= z0) || !t.every(hers)) continue;
      low = Math.min(...y);
    }
  }
  return (hipY - low) / thigh;
}

const measured = new WeakMap<SkinnedMesh, number>();
/** The model this mesh is, or stands for (a VRM's standard skeleton), wears a skirt that opens when she sits. Read once per model. */
export function wearsSkirt(mesh: SkinnedMesh): boolean { const length = clothLength(mesh); return length >= SKIRT.from && length < SKIRT.long; }
function clothLength(mesh: SkinnedMesh): number {
  let length = measured.get(mesh);
  if (length === undefined) {
    length = 0;
    try { const loaded = softModelOf(mesh); length = skirtLength(loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(mesh)); } catch { /* an unreadable mesh: as anyone */ }
    measured.set(mesh, length);
  }
  return length;
}

/** Kneeling up, thighs under her, hands on the front of her skirt: the waypoint between standing and lying down. */
export const KNEEL_SPEC: PostureSpec = {
  turn: { upperBody: [5, 0, 0], upperBody2: [3, 0, 0], neck: [3, 0, 0], head: [5, 0, 0], ankleLeft: [-60, 0, 0], ankleRight: [-60, 0, 0] },
  aim: { legLeft: [0.05, -1, 0.06], legRight: [-0.05, -1, 0.06] },
  bend: { kneeLeft: 92, kneeRight: 92 },
  reach: { armLeft: [0.22, -0.95, 0.2], armRight: [-0.22, -0.95, 0.2], elbowLeft: [-0.12, -0.8, 0.55], elbowRight: [0.12, -0.8, 0.55] },
};
/** Lying on her right side with her legs along her (sleep-postures.ts LIE_SPEC otherwise): the shins back, away from the camera (her shoes stay inside a small window). */
export const skirtLie = (spec: PostureSpec): PostureSpec => ({ ...spec,
  aim: { ...spec.aim, legLeft: [0.04, -0.97, 0.16], legRight: [-0.02, -0.98, 0.1] }, bend: { ...spec.bend, kneeLeft: 88, kneeRight: 72 } });
/** At the desk, kneeling up (sleep-postures.ts DESK_SPEC otherwise): the desk stands as high as she kneels. */
export const kneeling = (spec: PostureSpec): PostureSpec => ({ ...spec,
  turn: { ...spec.turn, ankleLeft: KNEEL_SPEC.turn!.ankleLeft, ankleRight: KNEEL_SPEC.turn!.ankleRight }, aim: { ...spec.aim, ...KNEEL_SPEC.aim }, bend: { ...spec.bend, ...KNEEL_SPEC.bend } });
/** The waypoint of that: her hands already up, over the desk that comes to her. */
export const KNEEL_AT_DESK_SPEC: PostureSpec = { ...KNEEL_SPEC, reach: { armLeft: [0.3, -0.95, 0.12], armRight: [-0.3, -0.95, 0.12], elbowLeft: [-0.6, 0.24, 0.74], elbowRight: [0.6, 0.24, 0.74] } };
