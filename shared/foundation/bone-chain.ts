/**
 * T-718 (Codex, 2026-12-13): before a procedure writes rotations into a limb it found by name, the limb must really be one limb.
 * A name lookup takes the first bone with that name; a model with two 右手首 (one under her chest) or a 右手首 that hangs off her
 * chest instead of her elbow made the arm writers turn the wrong bone (her chest's twin, ~2.5 rad). `limbChain` says whether each
 * bone's name is unique in the skeleton and each one hangs below the one before it (anything in between is fine: 腕捩, 手捩).
 * Structural only (no three.js), so the stage's arm reach and her give performance share it.
 */
export interface ChainBone { readonly name: string; readonly parent: ChainBone | null }

export function limbChain(bones: readonly ChainBone[], ...chain: readonly ChainBone[]): boolean {
  return limbChainFault(bones, ...chain) === null;
}

/**
 * Why limbChain says no, or null when it says yes (finger ownership round 3, docs/claude/2026-12-20-finger-ownership.md「第三轮」): 'shared-name'
 * when the joints do hang one below the other but another bone carries one of their names (a twin of the wrist's name under her chest: the
 * lookup finds the real wrist by structure, yet a motion track of that name cannot tell them apart, so the capability card says 右手腕（有重名骨骼）
 * and the arm layer says the names are unclear, not that the arm is out of order); 'out-of-order' otherwise (a joint not under the one before,
 * or not in the skeleton). The rule itself is unchanged: a shared name still refuses the arm (T-718), so every writer agrees with the card.
 */
export function limbChainFault(bones: readonly ChainBone[], ...chain: readonly ChainBone[]): 'shared-name' | 'out-of-order' | null {
  let shared = false;
  for (const [i, bone] of chain.entries()) {
    let named = 0;
    for (const other of bones) if (other.name === bone.name) named++;
    if (!named) return 'out-of-order';
    if (named > 1) shared = true;
    if (i === 0) continue;
    // Walk up from this bone (bounded by the skeleton's size: a cycle never hangs it) until the previous one in the chain.
    let up = bone.parent, found = false;
    for (let n = 0; up && n <= bones.length; n++, up = up.parent) if (up === chain[i - 1]) { found = true; break; }
    if (!found) return 'out-of-order';
  }
  return shared ? 'shared-name' : null;
}

/**
 * The one rule for "which arm may a writer use": the arm found by name when its three joints are one limb (`limbChain`), otherwise no arm
 * at all (all three null). Every place that builds an arm to write into (ArmReach, the give performance, the hand rig, the wave rig) goes
 * through this, so a broken side is left alone and the caller's own "arm missing" path (other side, or skip) takes over.
 */
export function wholeArm<B extends ChainBone>(bones: readonly ChainBone[], arm: { upper: B | null; elbow: B | null; wrist: B | null }): { upper: B | null; elbow: B | null; wrist: B | null } {
  const whole = !!arm.upper && !!arm.elbow && !!arm.wrist && limbChain(bones, arm.upper, arm.elbow, arm.wrist);
  return whole ? arm : { upper: null, elbow: null, wrist: null };
}
