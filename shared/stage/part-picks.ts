/**
 * I-268 (the parts on an uploaded model are found by the program, or Claude helps find them): a model whose bones have
 * odd names, and the few spots the user points at on it. Pure: bones in, which standard slot each bone is read as out. Only the soft
 * layer and touch read the answer (src/stage/part-picks.ts); no model file, motion or expression changes. Default off.
 */
import { earlyOn } from '../foundation/early-features';
import { STANDARD_BONE_ALIASES, standardBoneOfName, type StandardBone } from '../foundation/universal-skeleton';

export const PART_PICKS_ON = false;
/** The constant, or the early-features register (the edition the user lives with). */
export const partPicksOn = (): boolean => PART_PICKS_ON || earlyOn('model-parts');

/** What the user can point at, in the order the lab lists it. The face is found from the head (and the eyes); it has no pick of its own. */
export const PART_KEYS = Object.freeze(['head', 'eyeLeft', 'eyeRight', 'handLeft', 'handRight', 'chest', 'waist'] as const);
export type PartKey = typeof PART_KEYS[number];
/** A pick is kept by bone index and name: a model whose bone there has another name is another model, and the pick is left aside. */
export interface PartPick { readonly bone: number; readonly name: string }
export type PartPicks = Partial<Record<PartKey, PartPick>>;

export interface PickBone { readonly name: string; readonly parent: number; readonly position: readonly [number, number, number]; readonly physics?: boolean }

export function normalizePartPicks(input: unknown): PartPicks | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: PartPicks = {};
  for (const key of PART_KEYS) {
    const value = Object.hasOwn(input, key) ? (input as Record<string, unknown>)[key] : null;
    if (!value || typeof value !== 'object') continue;
    const { bone, name } = value as { bone?: unknown; name?: unknown };
    if (Number.isInteger(bone) && (bone as number) >= 0 && (bone as number) < 65_536 && typeof name === 'string' && name.length <= 200) out[key] = { bone: bone as number, name };
  }
  return Object.keys(out).length ? out : null;
}

/** A standard slot behind a rig's own prefix (mixamorig:Head, DEF-hand.L, J_Bip_L_Hand, Bip001 L Hand, CC_Base_L_Hand), or null. */
export function prefixedSlot(name: string): StandardBone | null {
  let bare = String(name ?? '').replace(/^.*[:|]/u, '').replace(/^(?:DEF|ORG)[-_.]/iu, '');
  const vroid = /^J_(?:Bip|Sec|Adj)_([CLR])_(.+)$/iu.exec(bare);
  if (vroid) bare = `${vroid[1]!.toUpperCase() === 'L' ? 'Left' : vroid[1]!.toUpperCase() === 'R' ? 'Right' : ''}${vroid[2]}`;
  // 3ds Max Biped and Character Creator write the side as a lone letter after their prefix.
  const lettered = /^(?:Bip0*\d*|CC_Base)[ _.-](.+)$/iu.exec(bare);
  if (lettered) bare = lettered[1]!.replace(/^([LR])[ _]/iu, (_, side: string) => (side.toUpperCase() === 'L' ? 'Left' : 'Right'));
  return bare === name ? null : standardBoneOfName(bare);
}

const chainUp = (bones: readonly PickBone[], from: number): number[] => {
  const out: number[] = [];
  for (let at = from; at >= 0 && at < bones.length && out.length <= bones.length; at = bones[at]!.parent) out.push(at);
  return out;
};
/** The first bone from here up that no physics part swings (a lock of hair, a skirt, a bust bone is not the part itself). */
const solid = (bones: readonly PickBone[], from: number): number => chainUp(bones, from).find(i => !bones[i]!.physics) ?? from;
const apart = (a: PickBone, b: PickBone): number => Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]);

/**
 * The wrist at or above the pointed bone: the first, at most a finger's length of bones up and short of the spine, that carries three or
 * more bones (the fingers); none such: the pointed one (a mitten hand).
 */
function wristOf(bones: readonly PickBone[], children: readonly number[], spine: ReadonlySet<number>, from: number): number {
  return chainUp(bones, from).slice(0, 5).find(i => !spine.has(i) && children[i]! >= 3) ?? from;
}

/**
 * Which bones are read as which standard slot, beyond what their names already say: first a rig's prefixed names (only for slots no bone
 * names), then what the user pointed at and what follows from it (neck under the head, arms from the two hands, the spine from the chest).
 */
export function resolvePartSlots(bones: readonly PickBone[], picks: PartPicks | null): Map<StandardBone, number> {
  const out = new Map<StandardBone, number>(), named = new Map<StandardBone, number>();
  bones.forEach((bone, i) => { const slot = standardBoneOfName(bone.name); if (slot && !named.has(slot)) named.set(slot, i); });
  bones.forEach((bone, i) => { const slot = prefixedSlot(bone.name); if (slot && !named.has(slot) && !out.has(slot)) out.set(slot, i); });
  const at = (key: PartKey): number | null => { const pick = picks?.[key]; return pick && bones[pick.bone]?.name === pick.name ? pick.bone : null; };
  const slotIndex = (slot: StandardBone): number | null => out.get(slot) ?? named.get(slot) ?? null;
  const set = (slot: StandardBone, i: number | null | undefined): void => { if (i !== null && i !== undefined && i >= 0) out.set(slot, i); };

  const head = at('head') === null ? null : solid(bones, at('head')!);
  if (head !== null) { set('head', head); set('neck', bones[head]!.parent >= 0 ? solid(bones, bones[head]!.parent) : null); }
  // An eye is its own bone under the head: a click that only reached the head (skin, a lens) says nothing about it.
  for (const key of ['eyeLeft', 'eyeRight'] as const) {
    const eye = at(key), under = head ?? named.get('head') ?? out.get('head');
    if (eye !== null && (under === undefined || (eye !== under && chainUp(bones, eye).includes(under)))) set(key, eye);
  }

  // Her left is +x, for the eyes as for the hands below: two pointed the other way round are read by where they are.
  const eyeL = out.get('eyeLeft'), eyeR = out.get('eyeRight');
  if (at('eyeLeft') !== null && at('eyeRight') !== null && eyeL !== undefined && eyeR !== undefined && bones[eyeL]!.position[0] < bones[eyeR]!.position[0]) { set('eyeLeft', eyeR); set('eyeRight', eyeL); }

  const children = bones.map(() => 0);
  bones.forEach(bone => { if (bone.parent >= 0 && bone.parent < bones.length && !bone.physics) children[bone.parent]!++; });
  const headAt = slotIndex('head'), spine = new Set(headAt === null ? [] : chainUp(bones, headAt));
  let left = at('handLeft') === null ? null : wristOf(bones, children, spine, at('handLeft')!);
  let right = at('handRight') === null ? null : wristOf(bones, children, spine, at('handRight')!);
  // Her left is +x. Two hands pointed the other way round are read by where they are.
  if (left !== null && right !== null && bones[left]!.position[0] < bones[right]!.position[0]) [left, right] = [right, left];
  set('wristLeft', left); set('wristRight', right);
  const otherHand = (side: 'Left' | 'Right'): number | null => (side === 'Left' ? right ?? slotIndex('wristRight') : left ?? slotIndex('wristLeft'));
  for (const side of ['Left', 'Right'] as const) {
    const wrist = side === 'Left' ? left : right, meet = headAt ?? otherHand(side);
    if (wrist === null || meet === null) continue;
    // The arm's own chain: from the wrist up to where it joins the head's (or the other hand's) chain, the top one first.
    const shared = new Set(chainUp(bones, meet)), own = chainUp(bones, wrist);
    const stop = own.findIndex(i => shared.has(i));
    const arm = own.slice(0, stop < 0 ? own.length : stop).reverse();
    if (arm.length < 3) continue;
    const along = [0];
    for (let k = 1; k < arm.length; k++) along.push(along[k - 1]! + apart(bones[arm[k - 1]!]!, bones[arm[k]!]!));
    const total = along[along.length - 1]!;
    // A shoulder is the short piece on top (about a fifth of the way); the upper arm starts where it ends, the elbow is halfway down it.
    const from = along.findIndex(length => length >= 0.12 * total);
    if (!(total > 0) || from < 0 || from >= arm.length - 2) continue;
    set(`arm${side}`, arm[from]);
    const half = (along[from]! + total) / 2;
    let elbow = from + 1;
    for (let k = from + 1; k < arm.length - 1; k++) if (Math.abs(along[k]! - half) < Math.abs(along[elbow]! - half)) elbow = k;
    set(`elbow${side}`, arm[elbow]);
    if (from > 0) set(`shoulder${side}`, arm[0]);
  }

  // The waist click may land on skin the spine carries (a short top): a bone the chest hangs from is the spine, not the hips.
  let waist = at('waist') === null ? null : solid(bones, at('waist')!);
  if (at('chest') !== null) {
    const chest = chainUp(bones, at('chest')!).find(i => !bones[i]!.physics && (!spine.size || spine.has(i))) ?? solid(bones, at('chest')!);
    set('upperBody2', chest);
    const above = chainUp(bones, chest);
    let spineFoot = above[1];
    if (waist !== null && above.includes(waist)) { spineFoot = waist === chest ? above[1] : waist; waist = null; }
    else if (waist !== null) {
      // The spine starts just above where the chest's chain and the hips' meet: a helper between it and the chest is passed by.
      const hips = new Set(chainUp(bones, waist)), meet = above.findIndex(i => hips.has(i));
      if (meet > 1) spineFoot = above[meet - 1];
    }
    set('upperBody', spineFoot !== undefined && bones[spineFoot]!.parent >= 0 ? solid(bones, spineFoot) : chest);
  }
  set('lowerBody', waist);
  return out;
}

/** The name a bone read as this slot goes by (the first, standard one: the touch rules and the finders both know it). */
export const slotName = (slot: StandardBone): string => STANDARD_BONE_ALIASES[slot][0]!;
