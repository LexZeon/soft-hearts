/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): which bones of an MMD model with no physics hang loose: its hair, skirt, cape, tail
 * and long ribbons, as chains from root to tip. A guess, so a careful one. A chain is taken only when all of these agree:
 *
 *  - words: the bone (or the one it continues) is named for something that swings, or, on a chain of two bones or more whose names say
 *    nothing, the drawn material nearly all its vertices belong to is (names.ts);
 *  - place: it grows from the part of her body that kind grows from (hair from head or neck, a skirt from hips or legs ...);
 *  - shape: it moves vertices of its own, its joints are of a believable length, a skirt, cape or ribbon hangs down, and no joint carries
 *    something that goes all the way round her head or hips (a whole wig or skirt on one bone would tip like a bell: left still);
 *  - ownership: none of its bones is a standard body bone, has one below it, or copies another bone (a grant).
 * Read from the bind pose only. Nothing is changed.
 */
import { Vector3, type Bone } from 'three';
import type { StandardBone } from '../../../shared/foundation/universal-skeleton';
import { materialWord, swingWord, type SwingKind } from './names';

/** What a bone moves: vertices weighted to it (rest place in model space, the drawn material's word). */
export interface BoneSkin { weight: number; readonly min: Vector3; readonly max: Vector3; readonly points: Vector3[]; hair: number; skirt: number }
export interface RestBone { readonly bone: Bone; readonly name: string; readonly parent: number; readonly rest: Vector3; readonly skin: BoneSkin; readonly slot: StandardBone | null; readonly granted: boolean; readonly ikLink: boolean }
export interface FoundChain {
  readonly kind: SwingKind;
  readonly name: string;
  /** Bone indices, root to tip. */
  readonly joints: readonly number[];
  /** Where the last bone ends (model space, rest). */
  readonly tip: Vector3;
  readonly lengthM: number;
  readonly drop: number;
  /** Its bones are turned by an IK of the file's own (an old PMD's twin tails): the springs replace it. */
  readonly ik: boolean;
}
export interface PassedOver { readonly name: string; readonly why: 'hard' | 'place' | 'shape' | 'wraps' | 'short' | 'no-skin' }

const FROM: Readonly<Record<SwingKind, readonly StandardBone[]>> = Object.freeze({
  hair: ['head', 'neck'],
  skirt: ['lowerBody', 'waist', 'groove', 'center', 'upperBody', 'legLeft', 'legRight', 'kneeLeft', 'kneeRight'],
  cape: ['neck', 'upperBody', 'upperBody2', 'shoulderLeft', 'shoulderRight', 'lowerBody'],
  tail: ['lowerBody', 'waist', 'groove', 'center', 'upperBody'],
  ribbon: ['head', 'neck', 'upperBody', 'upperBody2', 'lowerBody', 'waist'],
});
/** Bounds in metres. */
const SAME_PLACE = 0.008, SHORTEST_JOINT = 0.012, LONGEST_JOINT = 0.6, SHORTEST: Readonly<Record<SwingKind, number>> = Object.freeze({ hair: 0.035, skirt: 0.045, cape: 0.08, tail: 0.15, ribbon: 0.08 });
const MIN_WEIGHT = 4, WRAP_M = 0.05;
/** Hangs: its tip below its root by this share of its length (skirts, capes, ribbons). */
const HANGS = 0.45;

export function findChains(bones: readonly RestBone[], unit: number): { chains: FoundChain[]; passed: PassedOver[] } {
  const children = bones.map(() => [] as number[]);
  bones.forEach((bone, i) => { if (bone.parent >= 0) children[bone.parent].push(i); });
  const below = bones.map(bone => bone.skin.weight), holdsBody = bones.map(bone => bone.slot !== null);
  const order = parentsFirst(bones);
  for (const i of [...order].reverse()) { const p = bones[i].parent; if (p >= 0) { below[p] += below[i]; if (holdsBody[i]) holdsBody[p] = true; } }

  // Each bone's kind: its own word, else the one of the bone it continues.
  const kinds: (SwingKind | null)[] = bones.map(() => null), anchor: (StandardBone | null)[] = bones.map(() => null);
  const passed: PassedOver[] = [], stopped = new Set<number>();
  for (const i of order) {
    const bone = bones[i], p = bone.parent;
    anchor[i] = p < 0 ? null : bones[p].slot ?? anchor[p];
    if (holdsBody[i] || bone.granted || stopped.has(p)) { if (stopped.has(p) || bone.granted) stopped.add(i); continue; }
    const word = swingWord(bone.name);
    if (word === 'body') continue;
    if (word === 'hard') { stopped.add(i); if (p >= 0 && kinds[p] === null && below[i] >= MIN_WEIGHT && children[i].length) passed.push({ name: bone.name, why: 'hard' }); continue; }
    let kind = word ?? (p >= 0 ? kinds[p] : null);
    if (!kind && children[i].length) kind = byMaterial(i);
    if (!kind) continue;
    if (!anchor[i] || !FROM[kind].includes(anchor[i]!)) { if (below[i] >= MIN_WEIGHT && !(p >= 0 && kinds[p])) passed.push({ name: bone.name, why: 'place' }); stopped.add(i); continue; }
    kinds[i] = kind;
  }

  /** Two bones or more, and nearly all they move drawn with one kind's material. */
  function byMaterial(root: number): SwingKind | null {
    let hair = 0, skirt = 0, all = 0;
    const stack = [root];
    for (let n = 0; stack.length && n < 512; n++) { const i = stack.pop()!; hair += bones[i].skin.hair; skirt += bones[i].skin.skirt; all += bones[i].skin.weight; stack.push(...children[i]); }
    return all < MIN_WEIGHT * 2 ? null : hair >= all * 0.95 ? 'hair' : skirt >= all * 0.95 ? 'skirt' : null;
  }

  const chains: FoundChain[] = [], taken = new Set<number>();
  const at = (i: number) => bones[i].rest, gap = (a: Vector3, b: Vector3) => a.distanceTo(b) / unit;
  const wraps = (i: number): boolean => { const slot = anchor[i], body = slot ? bones.find(bone => bone.slot === slot) : undefined, s = bones[i].skin, m = WRAP_M * unit;
    return !!body && s.weight > 0 && s.min.x < body.rest.x - m && s.max.x > body.rest.x + m && s.min.z < body.rest.z - m && s.max.z > body.rest.z + m; };
  for (const start of order) {
    const kind = kinds[start];
    if (!kind || taken.has(start)) continue;
    // Down the heaviest child each time; the others start chains of their own further on.
    const line = [start];
    taken.add(start);
    for (let i = start; ;) {
      const next = children[i].filter(c => kinds[c] === kind && !taken.has(c)).sort((a, b) => below[b] - below[a] || gap(at(i), at(b)) - gap(at(i), at(a)))[0];
      if (next === undefined) break;
      line.push(next); taken.add(next); i = next;
    }
    // From the first bone that moves something and goes somewhere; a bone that carries all of her hair or skirt stays still.
    let from = 0, wrapped = false, longOne = false;
    while (from < line.length && (bones[line[from]].skin.weight < 0.5 || (from + 1 < line.length && gap(at(line[from]), at(line[from + 1])) < SAME_PLACE) || wraps(line[from]))) { wrapped ||= wraps(line[from]); from++; }
    let last = line.length - 1;
    while (last > from && bones[line[last]].skin.weight < 0.5) last--;
    if (from > last || line.slice(from).reduce((sum, i) => sum + bones[i].skin.weight, 0) < MIN_WEIGHT) { passed.push({ name: bones[start].name, why: wrapped ? 'wraps' : 'no-skin' }); continue; }
    const joints = [line[from]];
    for (let k = from + 1; k <= last; k++) {
      const step = gap(at(line[k]), at(joints[joints.length - 1]));
      if (step < SHORTEST_JOINT || wraps(line[k])) break; // what is past it rides on the last joint
      if (step > LONGEST_JOINT) { longOne = true; break; }
      joints.push(line[k]);
    }
    const end = joints[joints.length - 1], after = line[line.indexOf(end) + 1];
    let tip = after !== undefined && gap(at(end), at(after)) >= SHORTEST_JOINT && gap(at(end), at(after)) <= LONGEST_JOINT ? at(after).clone() : skinTip(bones[end], unit);
    if (!tip && joints.length > 1) { joints.pop(); tip = at(end).clone(); } // it goes nowhere of its own: it is the end of the one before it
    if (!tip || longOne) { passed.push({ name: bones[start].name, why: 'shape' }); continue; }
    const path = [...joints.map(at), tip], lengthM = path.slice(1).reduce((sum, p, k) => sum + gap(p, path[k]), 0), drop = (path[0].y - tip.y) / unit / Math.max(1e-6, lengthM);
    if (lengthM < SHORTEST[kind]) { passed.push({ name: bones[start].name, why: 'short' }); continue; }
    if (kind !== 'hair' && kind !== 'tail' && drop < HANGS) { passed.push({ name: bones[start].name, why: 'shape' }); continue; }
    chains.push({ kind, name: bones[start].name, joints, tip, lengthM, drop, ik: joints.some(i => bones[i].ikLink) });
  }
  return { chains, passed };
}

/** Where a last bone ends when no bone says so: as far as its vertices go, the way they lie from it. null: they lie round it. */
function skinTip(bone: RestBone, unit: number): Vector3 | null {
  const points = bone.skin.points;
  if (points.length < 3) return null;
  const way = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length).sub(bone.rest);
  if (way.length() < SHORTEST_JOINT / 2 * unit) return null;
  way.normalize();
  const along = points.map(p => p.clone().sub(bone.rest).dot(way)).sort((a, b) => a - b), far = along[Math.floor((along.length - 1) * 0.9)];
  return far >= SHORTEST_JOINT * unit && far <= LONGEST_JOINT * unit ? bone.rest.clone().addScaledVector(way, far) : null;
}

function parentsFirst(bones: readonly RestBone[]): number[] {
  const depth = bones.map((_, i) => { let n = 0; for (let p = bones[i].parent; p >= 0 && n <= bones.length; p = bones[p].parent) n++; return n; });
  return bones.map((_, i) => i).filter(i => depth[i] <= bones.length).sort((a, b) => depth[a] - depth[b] || a - b);
}
