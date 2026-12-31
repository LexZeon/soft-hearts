/**
 * Her surprise in full screen (I-314): there the word at the head of a reply is played by the page's own beats, which write the surprised face onto her body
 * themselves; her face layer (window-mode/window-startle.ts: the flinch, her hands, her lids) never heard of it, and took the beat that shows it for something
 * that has her arms. What the page tells it: how surprised her body looks now, and whether what plays on her leaves her hands alone. Pure.
 */
import type { PoseTargets } from '../motion/generator';

/** `handsFree`: it says itself that it leaves her hands alone (a face, a turn of her body); without it, it has them. */
export interface PlayingAct { readonly active: boolean; readonly handsFree?: boolean }
/** Her face frame's `surprised` and `handsFree` (window-face-types.ts), from what drives her body this frame. */
export function surprisedOut(env: { performing?: boolean; games?: boolean; asleep?: boolean; acts?: readonly PlayingAct[] }, owner: PoseTargets): { surprised: number; handsFree: boolean } {
  const held = env.performing === true || env.games === true || env.asleep === true || !!owner.hands?.left || !!owner.hands?.right;
  return { surprised: owner.expr?.surprise ?? 0, handsFree: !held && (env.acts ?? []).every(act => !act.active || act.handsFree === true) };
}
/** The owner's own surprised face, less by what her face layer shows in its place (0..1; a VRM's `surprised` shrinks the iris: her lids drawn back say it). The same object when nothing is taken. */
export function lessSurprise(owner: PoseTargets, taken: number): PoseTargets {
  const own = owner.expr?.surprise ?? 0; return taken > 0 && own > 0 ? { ...owner, expr: { ...owner.expr, surprise: own * (1 - taken) } } : owner;
}
