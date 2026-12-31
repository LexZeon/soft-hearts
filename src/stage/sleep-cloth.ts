/**
 * How far what she wears stands off her body (I-308, for sleep-styles.ts restArms): her collision capsules are her body; a puffy sleeve, a coat or
 * a jumper lies outside them, and an arm laid on the capsule is inside the coat. Read once from the drawn model itself, per part, as a share of the
 * capsule's radius. Cloth that hangs wide (a skirt, an open coat) counts only up to `most`: it gives way to an arm, it does not hold it.
 */
import { Quaternion, Vector3 } from 'three';
import type { ProxySegment } from '../../shared/actions';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import { softModelOf } from './deform/models';
import type { SleepRig } from './sleep-postures';

export const CLOTH = Object.freeze({ most: 1.45, share: 0.8, few: 24 });
const kept = new WeakMap<object, ReadonlyMap<ProxySegment, number>>();

/** Per part: what to multiply its radius by (1: the drawn surface is her body, or it cannot be read). */
export function clothOf(rig: SleepRig): ReadonlyMap<ProxySegment, number> {
  let out = kept.get(rig.mesh);
  if (!out) { try { out = measure(rig); } catch { out = new Map(); } kept.set(rig.mesh, out); }
  return out;
}

/** Half as thick as her legs are drawn, at both ends of a thigh and a shin (never thicker than its capsule): what she kneels on. A capsule is as thick as her leg is at its thickest, and kneeling on it a slim body hung a hand's thickness over the floor. */
export type LegEnds = ReadonlyMap<ProxySegment, readonly [number, number]>;
const legs = new WeakMap<object, LegEnds>();
export function legEndsOf(rig: SleepRig): LegEnds {
  let out = legs.get(rig.mesh);
  if (!out) { try { out = measureLegs(rig); } catch { out = new Map(); } legs.set(rig.mesh, out); }
  return out;
}
/** How low that part of her comes, its two ends at these heights. `heel` (0..1): she lies, and it is her heel that is on the floor, not the front of her ankle as when she kneels. */
export function lowOf(c: SleepRig['capsules'][number], a: number, b: number, ends: LegEnds | null, heel = 0): number {
  const own = ends?.get(c.segment); return Math.min(a - (own?.[0] ?? c.radius), b - (own ? own[1] + (c.radius - own[1]) * (c.segment.startsWith('shin') ? heel : 0) : c.radius));
}
function measureLegs(rig: SleepRig): LegEnds {
  const loaded = softModelOf(rig.mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(rig.mesh), out = new Map<ProxySegment, readonly [number, number]>(), place = drawnToRig(rig, source); if (!place) return out;
  // Whose skin: a bone of the leg itself, or one that turns with it (MMD draws a leg with bones that follow it).
  const parts = (['Left', 'Right'] as const).flatMap(side => ([['thigh', 'leg', 'knee'], ['shin', 'knee', 'ankle']] as const).map(([segment, from, to]) => ({ c: rig.capsules.find(c => c.segment === `${segment}${side}`), from: source.bone(`${from}${side}`), to: source.bone(`${to}${side}`), far: [[], []] as [number[], number[]] })));
  const follows = new Map(rig.grants.map(g => [g.child, g.parent]));
  const owner = source.bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = source.bones[b].parent, n++) { const own = loaded ? b : follows.get(b) ?? b, k = parts.findIndex(p => p.from === own); if (k >= 0) return k; if (parts.some(p => p.to === own)) return -1; } return -1; });
  const p = new Vector3(), q = new Vector3();
  for (const mesh of source.meshes) for (let v = 0; v < mesh.rest.length / 3; v++) {
    let best = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + best]) best = k;
    const part = parts[owner[mesh.bone[v * 4 + best]]], c = part?.c; if (!c) continue;
    place(p.set(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2])); const ab = c.b.clone().sub(c.a), t = p.clone().sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq()); if (t < -0.15 || t > 1.15 || (t > 0.25 && t < 0.75)) continue;
    part.far[t < 0.5 ? 0 : 1].push(p.distanceTo(q.copy(c.a).addScaledVector(ab, Math.min(1, Math.max(0, t)))));
  }
  for (const { c, far } of parts) if (c && far.every(f => f.length >= CLOTH.few / 2)) out.set(c.segment, far.map(f => { f.sort((a, b) => a - b); return Math.max(c.radius * 0.35, Math.min(c.radius, f[Math.floor(f.length * 0.35)])); }) as unknown as readonly [number, number]);
  return out;
}
/** From the drawn model at rest to her rig: it may have its own size and face the other way (a VRM behind its standard skeleton); hips and head say how. */
export function drawnToRig(rig: SleepRig, source: ReturnType<typeof partSourceFromMmd>): ((p: Vector3) => Vector3) | null {
  const from = (name: 'lowerBody' | 'head' | 'armLeft') => { const i = source.bone(name); return i >= 0 && rig.slot[name] >= 0 ? { drawn: new Vector3(...source.bones[i].rest), here: rig.bones[rig.slot[name]].rest } : null; };
  const hips = from('lowerBody'), head = from('head'), arm = from('armLeft'); if (!hips || !head || !(head.drawn.y - hips.drawn.y > 1e-6)) return null;
  const size = (head.here.y - hips.here.y) / (head.drawn.y - hips.drawn.y), turn = arm && (arm.drawn.x - hips.drawn.x) * (arm.here.x - hips.here.x) < 0 ? -1 : 1, scale = new Vector3(turn * size, size, turn * size);
  return p => p.sub(hips.drawn).multiply(scale).add(hips.here);
}

function measure(rig: SleepRig): Map<ProxySegment, number> {
  const loaded = softModelOf(rig.mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(rig.mesh), out = new Map<ProxySegment, number>();
  const slotOf = new Map<number, string>(); for (const name of ['lowerBody', 'upperBody', 'upperBody2', 'elbowLeft', 'elbowRight'] as const) { const i = source.bone(name); if (i >= 0) slotOf.set(i, name); }
  // A bone belongs to the nearest of those above it, along its own limb only: a hand, a thigh or the head ends it.
  const ends = new Set((['wristLeft', 'wristRight', 'armLeft', 'armRight', 'legLeft', 'legRight', 'neck', 'head'] as const).map(name => source.bone(name)).filter(i => i >= 0));
  const owner = source.bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = source.bones[b].parent, n++) { if (slotOf.has(b)) return slotOf.get(b)!; if (ends.has(b)) return ''; } return ''; });
  const parts = rig.capsules.filter(c => /^(pelvis|abdomen|chest|forearm)/.test(c.segment)).map(c => ({ c, slot: rig.slot.lowerBody === c.bone ? 'lowerBody' : rig.slot.upperBody2 === c.bone ? 'upperBody2' : rig.slot.upperBody === c.bone ? 'upperBody' : c.segment === 'forearmLeft' ? 'elbowLeft' : 'elbowRight',
    ab: c.b.clone().sub(c.a), far: [] as (readonly [t: number, far: number])[] }));
  const place = drawnToRig(rig, source); if (!place) return out;
  // A VRM is drawn with its arms held out where her rig's hang: each forearm is turned to lie as the rig has it, or its sleeve seemed as thick as the way between the two.
  const lies = new Map((['Left', 'Right'] as const).flatMap(side => {
    const e = source.bone(`elbow${side}`), w = source.bone(`wrist${side}`), i = rig.slot[`elbow${side}`], j = rig.slot[`wrist${side}`]; if (e < 0 || w < 0 || i < 0 || j < 0) return [];
    const from = place(new Vector3(...source.bones[e].rest)), drawn = place(new Vector3(...source.bones[w].rest)).sub(from), here = rig.bones[j].rest.clone().sub(rig.bones[i].rest); if (!(drawn.lengthSq() > 1e-9 && here.lengthSq() > 1e-9)) return [];
    return [[`elbow${side}`, { from, turn: new Quaternion().setFromUnitVectors(drawn.normalize(), here.normalize()), at: rig.bones[i].rest }] as const];
  }));
  const p = new Vector3(), q = new Vector3();
  for (const mesh of source.meshes) for (let v = 0; v < mesh.rest.length / 3; v++) {
    let best = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + best]) best = k;
    const slot = owner[mesh.bone[v * 4 + best]]; if (!slot) continue;
    place(p.set(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2]));
    const lie = lies.get(slot as 'elbowLeft'); if (lie) p.sub(lie.from).applyQuaternion(lie.turn).add(lie.at);
    for (const part of parts) {
      if (part.slot !== slot) continue;
      const t = p.clone().sub(part.c.a).dot(part.ab) / Math.max(1e-9, part.ab.lengthSq());
      if (t >= 0 && t <= 1) part.far.push([t, p.distanceTo(q.copy(part.c.a).addScaledVector(part.ab, t))]);
    }
  }
  // Piece by piece along it, and the middle one of those: a lace cuff has more points than all the sleeve, and by it her forearm lay a hand's width over the desk.
  for (const { c, far } of parts) if (far.length >= CLOTH.few) {
    const each = [...Array(5).keys()].map(k => far.filter(([t]) => Math.min(4, Math.floor(t * 5)) === k).map(([, d]) => d).sort((a, b) => a - b)).filter(piece => piece.length >= CLOTH.few / 5).map(piece => piece[Math.floor(piece.length * CLOTH.share)]).sort((a, b) => a - b);
    if (each.length) out.set(c.segment, Math.min(CLOTH.most, Math.max(1, each[Math.floor((each.length - 1) / 2)] / c.radius)));
  }
  return out;
}
