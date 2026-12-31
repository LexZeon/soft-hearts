/**
 * Whose finger is this bone (2026-12-20, docs/claude/2026-12-20-finger-ownership.md; DeepSeek c607 #6, Codex T-1797–T-1803).
 *
 * A finger name alone does not say which bone is the finger: a model may give a helper under her chest the same name as a real finger joint
 * (右薬指１ twice), name the helper with the standard name and the real joint with an English one (RightRing1), or carry two bones that both
 * read as one joint. Looked up by name, the first such bone in the skeleton won, and a wave, a V or the greeting clip turned the helper
 * under her chest while the real finger stayed bent (Codex T-1797, T-1799, T-1800, T-1803).
 *
 * The rule here, one for every writer: a hand's fingers are the bones that hang below that hand's wrist (anything may sit between, a palm or
 * a twist helper). A finger name (左/右 + finger + joint or tip, in any naming the universal skeleton reads) stands only for a bone of its own
 * hand: the one bone of that hand with exactly this name; else the one bone of that hand that reads as the same joint. Two bones of that hand
 * that could be it ('ambiguous') are neither; a bone of that name outside the hand ('stray') is never it. With no wrist on that side there is
 * no hand, and no bone is its finger. Bones that are not finger names are not touched by this rule. Round 3 (Codex T-1910): a bone hung alone
 * straight on the wrist while its finger's chain runs elsewhere in the hand is off that chain (offChain): it is none of the hand's fingers,
 * so a whole chain beside it is the finger whichever of them has the exact name, and it is not written even when it is the only bone of its name.
 *
 * The wrist (round 2, Codex T-1870, T-1873): the bone at the end of that side's arm chain, picked by structure, never by bone order. A bone
 * that reads as that side's wrist (左手首 / 右手首 or any alias the universal skeleton reads as it) is the wrist only when it hangs below a bone
 * that reads as that side's elbow, which hangs below one that reads as that side's upper arm; of such bones the one nearest the elbow counts
 * (a palm named like a wrist below the real one is not a second wrist). Two left (both hang under the elbow, neither below the other): the
 * side's wrist is unclear and there is none, never a guess. Only the joints the skeleton has are checked: a side with no bone that reads as
 * its elbow or upper arm has no chain to check against, and there the one bone that reads as its wrist is it (two: unclear). Every reader takes the wrist from here: the name lookup
 * (bone-lookup.ts boneByNames: the arm reach, the performers' rigs), the action player, the base mixer, the model profile and the retarget.
 * Structural only (names and parents, no three.js).
 */
import { FINGER_JOINTS, fingerPartOfName, fingerSlotOfName, standardBoneOfName, type FingerPart } from './universal-skeleton';

/** A bone as this rule sees it: a name and, for three.js bones and ChainBones, its parent. A bone without one hangs under nothing. */
export interface OwnedBone { readonly name: string; readonly parent?: OwnedBone | null }
export type FingerHand = 'left' | 'right';

const WRIST_PART = { left: 'wristLeft', right: 'wristRight' } as const;
/** The arm chain above each wrist, nearest first: the elbow (forearm), then the upper arm. */
const ARM_ABOVE = { left: ['elbowLeft', 'armLeft'], right: ['elbowRight', 'armRight'] } as const;

/** The hand a name is a finger of (a joint or a tip), or null when the name is not a finger part at all. */
export const fingerHandOf = (name: string): FingerHand | null => fingerPartOfName(name)?.side ?? null;

/** The side a name reads as the wrist of (左手首, RightHand, wrist_r, …), or null. */
export function wristHandOf(name: string): FingerHand | null {
  const part = standardBoneOfName(name);
  return part === WRIST_PART.left ? 'left' : part === WRIST_PART.right ? 'right' : null;
}

/** The side's wrist as the arm chain says (see the header). `unclear`: two bones could be it, so neither is. */
export interface WristPick<B> { bone: B | null; unclear: boolean }

/** The side's wrist, by structure (see the header): the one rule every reader uses. */
export function wristPick<B extends OwnedBone>(bones: readonly B[], hand: FingerHand): WristPick<B> {
  const candidates = bones.filter(b => wristHandOf(b.name) === hand);
  if (!candidates.length) return { bone: null, unclear: false };
  const parts = new Map<OwnedBone, string | null>();
  const part = (b: OwnedBone) => { let p = parts.get(b); if (p === undefined) parts.set(b, p = standardBoneOfName(b.name)); return p; };
  // Only the joints this skeleton has are checked (a side with neither an elbow nor an upper arm by any name has no chain to check against).
  const chain = ARM_ABOVE[hand].filter(want => bones.some(b => part(b) === want));
  const onChain = candidates.filter(wrist => {
    let k = 0, up = wrist.parent ?? null;
    for (let n = 0; up && k < chain.length && n <= bones.length; n++, up = up.parent ?? null) if (part(up) === chain[k]) k++;
    return k === chain.length;
  });
  const nearest = onChain.filter(wrist => !onChain.some(other => other !== wrist && hangsUnder(wrist, other, bones.length)));
  return nearest.length === 1 ? { bone: nearest[0], unclear: false } : { bone: null, unclear: nearest.length > 1 };
}

/** The side's wrist (wristPick's bone): null when there is none on the arm chain or two could be it. */
export function wristOf<B extends OwnedBone>(bones: readonly B[], hand: FingerHand): B | null {
  return wristPick(bones, hand).bone;
}

/** Bones given by parent index (a model profile's, a retarget rig's) as OwnedBones, in the same order. */
export function indexedBones(bones: readonly { name: string; parent: number }[]): OwnedBone[] {
  const out: { name: string; parent: OwnedBone | null }[] = bones.map(bone => ({ name: bone.name, parent: null }));
  bones.forEach((bone, index) => { const parent = bone.parent; if (Number.isInteger(parent) && parent >= 0 && parent < out.length && parent !== index) out[index].parent = out[parent]; });
  return out;
}

/** `bone` hangs below `wrist` (the walk is bounded by the skeleton's size, so a cycle never hangs it). */
export function hangsUnder(bone: OwnedBone, wrist: OwnedBone | null, limit: number): boolean {
  if (!wrist) return false;
  let up = bone.parent ?? null;
  for (let n = 0; up && n <= limit; n++, up = up.parent ?? null) if (up === wrist) return true;
  return false;
}

/** What a finger name resolves to on its own hand. `bone`: the one bone it stands for, or null. */
export interface FingerResolution<B> {
  bone: B | null;
  /**
   * Two bones of that hand could be it (two with this exact name; none with it and two that read as this joint; or one with it beside another
   * that reads as this joint and sits in the finger's chain at least as well: round 2, see HandOwnership.finger): neither is taken.
   */
  ambiguous: boolean;
  /** No bone of that hand is it, but a bone elsewhere has this name or reads as this joint (a finger hung off her chest, a helper). */
  stray: boolean;
}

/**
 * The hands of one skeleton, resolved once: each side's wrist and which bones hang under it. Make one per model where a writer is built
 * (the arm reach, the action player, the base mixer); `finger` then answers each name without walking the skeleton again.
 */
export class HandOwnership<B extends OwnedBone> {
  private readonly wrists: Readonly<Record<FingerHand, WristPick<B>>>;
  private readonly owned: Readonly<Record<FingerHand, ReadonlySet<B>>>;
  private readonly astray: ReadonlySet<B>;

  constructor(readonly bones: readonly B[]) {
    const wrists = { left: wristPick(bones, 'left'), right: wristPick(bones, 'right') };
    const owned = { left: new Set<B>(), right: new Set<B>() };
    for (const hand of ['left', 'right'] as const) for (const bone of bones) if (hangsUnder(bone, wrists[hand].bone, bones.length)) owned[hand].add(bone);
    this.wrists = wrists; this.owned = owned;
    this.astray = offChainLeaves(bones, wrists, owned);
  }

  /**
   * Round 3 (Codex T-1910): `bone` hangs straight on its hand's wrist with a finger joint's name, alone (no bone of that finger above or below
   * it), while that finger's own chain is elsewhere in the hand (a joint next to it in number that hangs in a chain of the finger). It is not
   * that finger's joint, whatever its name: no finger name stands for it, and it is never a rival of the joint it reads as.
   */
  offChain(bone: B): boolean { return this.astray.has(bone); }

  /**
   * Round 4 (Codex T-1945, T-1947): the bones of hand `hand` a finger name may stand for, in skeleton order: those below its wrist, less the ones
   * off their finger's chain. A reader that scans the hand itself instead of asking `finger` by name (the thumb's last joint, which the alias
   * table cannot name: shared/foundation/thumb-joints.ts) scans these, so a bare joint on the wrist is never taken there either.
   */
  fingerBones(hand: FingerHand): B[] { return this.bones.filter(b => this.owned[hand].has(b) && !this.astray.has(b)); }

  /** The side's wrist (null: no hand on that side). */
  wrist(hand: FingerHand): B | null { return this.wrists[hand].bone; }
  /** Two bones could be the side's wrist (both on its arm chain, neither below the other): there is no hand on that side, and the names are why. */
  wristUnclear(hand: FingerHand): boolean { return this.wrists[hand].unclear; }
  /** `bone` belongs to the hand `hand`: it hangs below that hand's wrist. */
  owns(hand: FingerHand, bone: B): boolean { return this.owned[hand].has(bone); }

  /**
   * `name` (a finger name) on its own hand. `aliases` false: the exact name only (motion tracks, which name the bone they drive). A name that
   * is not a finger part resolves to nothing here (the caller looks it up as before).
   *
   * Round 2 (Codex T-1867, T-1874; DeepSeek c609 4.2): the one bone of the hand with this exact name is it only when no other bone of the hand
   * reads as the same joint, or when it sits in the finger's chain better than each such bone (fitInChain). A helper on the wrist that carries
   * the standard name beside the real joint with an English one is then not written; on a tie (two whole chains, or two bare roots) the names
   * cannot tell which is the finger, and neither is (a wrong bone moving is worse than a finger that does not). An alias is never chosen over
   * the exact name.
   */
  finger(name: string, aliases = true): FingerResolution<B> {
    const hand = fingerHandOf(name);
    if (!hand) return { bone: null, ambiguous: false, stray: false };
    // Round 3: a bone off its finger's chain (offChain) is not in the hand for any finger name; a name only it carries is a stray's.
    const own = this.owned[hand], mineOf = (b: B) => own.has(b) && !this.astray.has(b);
    const exact = this.bones.filter(b => b.name === name);
    const mine = exact.filter(mineOf);
    if (mine.length > 1) return { bone: null, ambiguous: true, stray: false };
    const joint = fingerSlotOfName(name);
    if (mine.length === 1) {
      const rivals = joint ? this.bones.filter(b => b !== mine[0] && mineOf(b) && fingerSlotOfName(b.name) === joint) : [];
      const fit = rivals.length ? this.fitInChain(mine[0], hand) : 0;
      if (rivals.some(other => this.fitInChain(other, hand) >= fit)) return { bone: null, ambiguous: true, stray: false };
      return { bone: mine[0], ambiguous: false, stray: false };
    }
    const slot = aliases ? joint : null;
    const same = slot ? this.bones.filter(b => fingerSlotOfName(b.name) === slot) : [];
    const sameMine = same.filter(mineOf);
    if (sameMine.length > 1) return { bone: null, ambiguous: true, stray: false };
    if (sameMine.length === 1) return { bone: sameMine[0], ambiguous: false, stray: false };
    return { bone: null, ambiguous: false, stray: exact.length > 0 || same.length > 0 };
  }

  /**
   * How well `bone` (a finger joint of hand `hand`) sits in its finger's chain, 0–2: one for the joint above it (the nearest finger bone above
   * it in the hand is this finger's previous joint, or there is none and it is the finger's first joint), one for the joint below it (a bone
   * of the hand whose nearest finger bone above is this one reads as this finger's next joint; the last joint needs none). Bones of other
   * names in between (a palm, a spacer) are passed over.
   */
  private fitInChain(bone: B, hand: FingerHand): number {
    const part = fingerPartOfName(bone.name), wrist = this.wrists[hand].bone;
    if (!part || part.joint === null) return 0;
    const joints = FINGER_JOINTS[part.finger], k = part.joint;
    const fingerAbove = (b: OwnedBone) => {
      let up = b.parent ?? null;
      for (let n = 0; up && up !== wrist && n <= this.bones.length; n++, up = up.parent ?? null) { const p = fingerPartOfName(up.name); if (p && !p.tip && p.side === hand) return up; }
      return null;
    };
    const above = fingerAbove(bone), abovePart = above ? fingerPartOfName(above.name) : null;
    const upOk = abovePart ? abovePart.finger === part.finger && abovePart.joint === k - 1 : k <= joints[0];
    const downOk = k >= joints[joints.length - 1] || this.bones.some(b => {
      if (!this.owned[hand].has(b)) return false;
      const p = fingerPartOfName(b.name);
      return !!p && !p.tip && p.finger === part.finger && p.joint === k + 1 && fingerAbove(b) === bone;
    });
    return (upOk ? 1 : 0) + (downOk ? 1 : 0);
  }
}

/**
 * Round 3 (Codex T-1910, T-1920): the bones of each hand that are off their finger's chain (HandOwnership.offChain). A bone with a finger joint's
 * name (not a tip) of that hand, whose parent is the wrist itself, with no bone of its finger below it, while a joint of that finger next to it
 * in number (one above or one below) hangs in a chain of the finger (a bone of the finger below that joint, or the nearest finger bone above it
 * is of the finger). Such a bone cannot be in the finger's chain, which runs elsewhere; it may be the only bone of its name (the real joint
 * missing, T-1910's last row) or beside the real joint named another way (T-1910, T-1920). A finger whose bones all hang loose on the wrist
 * (no chain anywhere) keeps them: nothing says which is out of place.
 */
function offChainLeaves<B extends OwnedBone>(bones: readonly B[], wrists: Readonly<Record<FingerHand, WristPick<B>>>,
  owned: Readonly<Record<FingerHand, ReadonlySet<B>>>): Set<B> {
  const out = new Set<B>();
  for (const hand of ['left', 'right'] as const) {
    const wrist = wrists[hand].bone;
    if (!wrist) continue;
    const parts = new Map<B, FingerPart>();
    for (const bone of owned[hand]) { const part = fingerPartOfName(bone.name); if (part && part.side === hand) parts.set(bone, part); }
    const nearestFingerAbove = (bone: OwnedBone): FingerPart | null => {
      let up = bone.parent ?? null;
      for (let n = 0; up && up !== wrist && n <= bones.length; n++, up = up.parent ?? null) { const part = fingerPartOfName(up.name); if (part && part.side === hand) return part; }
      return null;
    };
    const below = (bone: B, finger: FingerPart['finger']) => [...parts].some(([other, part]) => other !== bone && part.finger === finger && hangsUnder(other, bone, bones.length));
    for (const [bone, part] of parts) {
      if (part.tip || part.joint === null || bone.parent !== wrist || below(bone, part.finger)) continue;
      const k = part.joint;
      const chainNext = [...parts].some(([other, p]) => other !== bone && p.finger === part.finger && !p.tip && (p.joint === k - 1 || p.joint === k + 1)
        && (below(other, part.finger) || nearestFingerAbove(other)?.finger === part.finger));
      if (chainNext) out.add(bone);
    }
  }
  return out;
}

/**
 * For a binder that binds tracks by bone name and skips a name two bones share (the action player, her-action.ts, does the same in place;
 * her life's poses, src/stage/her-life-stage.ts): each name to its one bone, a finger name to the bone of that name in its own hand (none
 * when the hand has none, or two). Names two bones share that are not finger names are left out.
 */
export function bonesByOwnName<B extends OwnedBone>(bones: readonly B[]): Map<string, B> {
  const out = new Map<string, B>(), shared = new Set<string>();
  for (const bone of bones) { if (out.has(bone.name)) shared.add(bone.name); else out.set(bone.name, bone); }
  for (const name of shared) out.delete(name);
  let hands: HandOwnership<B> | null = null;
  for (const name of new Set(bones.map(bone => bone.name))) {
    if (!fingerHandOf(name)) continue;
    const own = (hands ??= new HandOwnership(bones)).finger(name, false).bone;
    if (own) out.set(name, own); else out.delete(name);
  }
  // DeepSeek c610 §4: the wrists by the same rule (wristPick), where a side has more than one bone of a wrist name: the side's wrist keeps its
  // name even when a helper under her chest shares it, and the other wrist-named bones of that side are none. One or none: by name, as before.
  for (const hand of ['left', 'right'] as const) {
    const named = bones.filter(bone => wristHandOf(bone.name) === hand);
    if (named.length < 2) continue;
    const wrist = (hands ??= new HandOwnership(bones)).wrist(hand);
    if (!wrist) continue;
    for (const bone of named) out.delete(bone.name);
    out.set(wrist.name, wrist);
  }
  return out;
}

/**
 * For a binder that takes the first bone of a name (three's PropertyBinding: the base mixer, src/stage/motion-layers.ts): each finger name for
 * which that first bone is not the bone of its own hand, with the index of the bone it stands for there (null: none, so nothing of that name
 * is written). The wrist too (round 2): when the first bone of the side's wrist's name is not that wrist (a twin of its name under her chest),
 * the wrist's tracks go to the wrist by its index. Empty on every model whose finger names are each one bone of its hand and whose wrists are
 * the first bones of their names (Gene, Mumi, One).
 */
export function firstNameMisses<B extends OwnedBone>(hands: HandOwnership<B>): Map<string, number | null> {
  const out = new Map<string, number | null>(), seen = new Set<string>();
  for (const bone of hands.bones) {
    if (seen.has(bone.name)) continue;
    seen.add(bone.name);
    if (!fingerHandOf(bone.name)) continue;
    const own = hands.finger(bone.name, false).bone;
    if (own !== bone) out.set(bone.name, own ? hands.bones.indexOf(own) : null);
  }
  for (const hand of ['left', 'right'] as const) {
    const wrist = hands.wrist(hand);
    if (wrist && hands.bones.find(b => b.name === wrist.name) !== wrist) out.set(wrist.name, hands.bones.indexOf(wrist));
  }
  return out;
}
