/**
 * Where a finger of the arm reach's hand starts, as the model numbers it (DeepSeek c598 #6; docs/claude/2026-12-15-arm-release-receipt.md).
 *
 * MMD numbers a finger's joints 1, 2, 3 (the thumb 0, 1, 2). A model that numbers a finger from 0 (右中指０ on the wrist, then 右中指１, 右中指２)
 * made the name lookup for "joint 1" find the second joint, so the palm was measured to it (0.35 units too far: the small wave's palm 15.4 mm
 * off) and every joint got the next one's curl. The root is the bone that hangs directly on the wrist: when the joint-1 bone hangs on the wrist,
 * nothing changes (every MMD-numbered model); when the only bone between them is this finger's joint 0, the finger is numbered from 0 and its
 * root is that bone; anything of this finger between them that is not that reads as neither, and the side is left alone (as a 中指1 numbering
 * is). Bones of another name between the wrist and the finger (a palm bone) are not this finger: the joint-1 bone stays its root, as before.
 * Structural only (names and parents, no three.js).
 */
import type { ChainBone } from '../../shared/foundation/bone-chain';
import { fingerPartOfName, fingerSlotOfName } from '../../shared/foundation/universal-skeleton';
import { HandOwnership, wristHandOf, type OwnedBone } from '../../shared/foundation/hand-ownership';
import type { HandMissingReason } from './arm-ability';

/** A finger's root and the digits of its joints 0..2 (full-width, as MMD writes them). */
export interface FingerNumbering<B> { root: B | null; digits: readonly ['１', '２', '３'] | readonly ['０', '１', '２'] }
const FROM_ONE = ['１', '２', '３'] as const, FROM_ZERO = ['０', '１', '２'] as const;

/** `jointOne`: the bone the lookup found for this finger's joint 1 (null: none). null: this finger's numbering cannot be read; leave the side alone. */
export function fingerNumbering<B extends ChainBone>(bones: readonly ChainBone[], wrist: ChainBone, jointOne: B | null): FingerNumbering<B> | null {
  if (!jointOne) return { root: null, digits: FROM_ONE };
  const between: ChainBone[] = [];
  let up = jointOne.parent;
  for (let n = 0; up && up !== wrist && n <= bones.length; n++, up = up.parent) between.push(up);
  if (up !== wrist || !between.length) return { root: jointOne, digits: FROM_ONE }; // on the wrist (MMD), or not under it (the chain check refuses it)
  const own = fingerPartOfName(jointOne.name);
  const same = (bone: ChainBone) => { const part = fingerPartOfName(bone.name); return !!own && !!part && part.side === own.side && part.finger === own.finger; };
  if (!between.some(same)) return { root: jointOne, digits: FROM_ONE }; // a palm bone of another name between: the finger starts at joint 1
  if (between.length === 1 && own?.joint === 1 && fingerPartOfName(between[0].name)?.joint === 0 && !fingerPartOfName(between[0].name)?.tip) return { root: between[0] as B, digits: FROM_ZERO };
  return null;
}

/**
 * DeepSeek c599 #1: a hand whose finger joints the lookup cannot tell apart (two bones of that hand read as one joint: two with its exact name,
 * or none with it and two that read as it) is left alone, as an unreadable numbering is: neither bone is taken for the joint, so no palm or curl
 * is measured from a guess. Only the hand's own bones count (2026-12-20, hand-ownership.ts): a helper of that name under her chest is not one.
 * `prefix`: the side's MMD prefix (左 / 右).
 */
export function fingersAmbiguous<B extends OwnedBone>(bones: readonly B[] | HandOwnership<B>, prefix: string): boolean {
  const hands = bones instanceof HandOwnership ? bones : new HandOwnership<B>(bones);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  return ['親指', '人指', '中指', '薬指', '小指'].some(f => ['０', '１', '２', '３'].some(d => { const name = `${prefix}${f}${d}`; return !!fingerSlotOfName(name) && hands.finger(name).ambiguous; }));
}

/** The arm reach's four fingers, as its constructor lists them (index, middle, ring, little). ui-zh-ok: MMD bone names */
export const REACH_FINGERS = ['人指', '中指', '薬指', '小指'] as const;

/**
 * Why the arm reach builds no side for this hand (arm-ability.ts HandMissingReason), or null when it may: one reason per side, in a stable
 * order, the same whichever finger carries the fault (DeepSeek c607 #6: an unclear index or little root used to read as a missing root,
 * an unclear middle or ring one as unclear names). The order: the arm chain; a numbering that cannot be read (the bones are there, only
 * their roots cannot be found); roots that are absent (no bone of this hand is the index or the little root: an unclear root is there, its
 * names are the fault, next); names two bones of this hand could be, or the middle numbered 中指1 beside 中指１; then a knuckle whose
 * name only a bone outside this hand has (a finger hung off her chest: 'nonstandard-chain', as the knuckle chain check said before).
 * A second fault stays hidden behind the first (round 11, DeepSeek c606). `numbered`: fingerNumbering of the four fingers, in REACH_FINGERS order.
 */
export function handMissingReason<B extends OwnedBone>(hands: HandOwnership<B>, prefix: string, arm: { upper: B | null; elbow: B | null; wrist: B | null },
  numbered: readonly (FingerNumbering<B> | null)[]): HandMissingReason | null {
  if (!arm.upper || !arm.elbow) return 'no-arm-chain';
  // No wrist on this arm (finger ownership round 2: a wrist name stands only for the end of the arm chain). Two bones that could be it: the
  // names are unclear. A bone that reads as this side's wrist but hangs elsewhere (under her chest): the chain is not standard. None: no chain.
  if (!arm.wrist) {
    const hand = prefix === '左' ? 'left' : 'right'; // ui-zh-ok: PMX name prefix, not interface text
    if (hands.wristUnclear(hand)) return 'finger-names-unclear';
    return hands.bones.some(bone => wristHandOf(bone.name) === hand) ? 'nonstandard-chain' : 'no-arm-chain';
  }
  if (numbered.includes(null)) return 'finger-numbering-unreadable';
  const root = (k: number) => numbered[k]?.root ? 'found' : (r => r.ambiguous ? 'unclear' : r.stray ? 'stray' : 'absent')(hands.finger(`${prefix}${REACH_FINGERS[k]}１`));
  const [index, middle, , little] = [0, 1, 2, 3].map(root);
  if (index === 'absent' && little === 'absent') return 'no-finger-roots';
  if (index === 'absent' || little === 'absent') return 'finger-roots-incomplete';
  const exact = (name: string) => !!hands.finger(`${prefix}${name}`, false).bone;
  if (fingersAmbiguous(hands, prefix) || (!exact('中指１') && exact('中指1'))) return 'finger-names-unclear'; // ui-zh-ok: PMX bone names
  return [index, middle, little].includes('stray') ? 'nonstandard-chain' : null;
}

// The thumb's own joints, lowest number first (DeepSeek c601 #6, c603 #4): moved to shared/ on 2026-12-20 so the motion-file retarget reads the same
// ordered list as the hand shapes (Codex T-1682); re-exported here for the arm reach.
export { THUMB_DIGITS_ANY, handThumbJoints, thumbJoints, thumbShapeRows } from '../../shared/foundation/thumb-joints';
