import { fingerPartOfName } from './universal-skeleton';
import type { FingerHand, HandOwnership, OwnedBone } from './hand-ownership';

/**
 * DeepSeek c601 #6: every digit a thumb joint is written with, for finding its last joint. MMD numbers the thumb 0..2 (0 the metacarpal); some
 * rigs number it 1..3, and a rig of the old standard has only 1 and 2. The names alone do not say which numbering a 1-2-3 thumb uses (1..3 from
 * the metacarpal, or 1, 2 and a tip written 3), but either way its last joint is the highest one there, so the clearance measures that one.
 */
export const THUMB_DIGITS_ANY = ['０', '１', '２', '３'] as const;

/** A hand shape has this many rows for the thumb (arm-reach-types.ts: its joints 0–2). */
const THUMB_ROWS = 3;

/**
 * DeepSeek c603 #4 (with Codex T-1556 / T-1559): the thumb's own joints, lowest number first, each with the bone `lookup` finds for one of
 * THUMB_DIGITS_ANY (as written; else with a half-width digit, 右親指3), or, for a joint 3 that only an alias names (RightThumb3: the alias
 * table knows thumb joints 0–2 only), the one bone of this side whose name reads as that thumb's joint 3. The clearance tip (c601 #6) is the
 * last of them; the hand shapes pose them with `thumbShapeRows`.
 * `prefix`: the side's MMD prefix (左 / 右). `bones`: the hand's finger bones (HandOwnership.fingerBones): the joint-3 fallback scans them
 * itself, so a list with a bare joint on the wrist in it would take that bone (round 4, Codex T-1945). Callers use handThumbJoints below.
 */
export function thumbJoints<B extends { readonly name: string }>(bones: readonly B[], prefix: string, lookup: (name: string) => B | null): { bone: B; number: number }[] {
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const side = prefix === '左' ? 'left' : 'right', out: { bone: B; number: number }[] = [];
  for (const [number, digit] of THUMB_DIGITS_ANY.entries()) {
    let bone = lookup(`${prefix}親指${digit}`) ?? lookup(`${prefix}親指${number}`); // ui-zh-ok: MMD bone names
    if (!bone && number === 3) {
      const named = bones.filter(b => { const part = fingerPartOfName(b.name); return !!part && part.finger === 'thumb' && part.side === side && part.joint === 3 && !part.tip; });
      bone = named.length === 1 ? named[0] : null;
    }
    if (bone && !out.some(j => j.bone === bone)) out.push({ bone, number });
  }
  return out;
}

/**
 * Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947, T-1950): the thumb of hand `hand` by the
 * one rule every finger reader uses (hand-ownership.ts). Each joint by its name in that hand (`lookup`, by default HandOwnership.finger with
 * the aliases: what the arm reach's name lookup answers), and the last joint's fallback only among the hand's finger bones, so a bare joint hung
 * on the wrist beside a whole thumb whose last joint is named RightThumb3 is neither taken nor a rival of the real one (it turned 44.99° on a
 * V where the real last joint was missing, and kept the real one from bending where it was not). The arm reach and the motion-file retarget
 * (shared/actions/retarget-ordered-thumb.ts) both read it.
 */
export function handThumbJoints<B extends OwnedBone>(hands: HandOwnership<B>, hand: FingerHand, lookup: (name: string) => B | null = name => hands.finger(name).bone): { bone: B; number: number }[] {
  return thumbJoints(hands.fingerBones(hand), hand === 'left' ? '左' : '右', lookup); // ui-zh-ok: MMD bone-name prefixes
}

/**
 * Each thumb joint's hand-shape row, counted from the thumb's first joint: whatever its numbering (0–2 as MMD writes it, 1–3, the old
 * standard's 1 and 2, a lone 3), the bone on the wrist side takes the first row, as fingerNumbering takes a finger's root from where it hangs.
 * A missing middle joint keeps its row (T-1106: the last joint never takes the middle one's shape). Joints past the table's last row are
 * left to the motion (a fourth numbered joint is the thumb's end, as before).
 */
export function thumbShapeRows<B>(joints: readonly { bone: B; number: number }[]): { bone: B; joint: number }[] {
  const first = joints[0]?.number ?? 0;
  return joints.map(j => ({ bone: j.bone, joint: j.number - first })).filter(j => j.joint < THUMB_ROWS);
}
