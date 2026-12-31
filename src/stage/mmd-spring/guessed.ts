/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): which bones of an MMD model the guessed springs (./mmd-springs.ts) move right now, for the
 * layers that must not swing the same lock a second time (../deform/parts/source.ts reads it as physics), and the switch.
 */
import type { Bone, SkinnedMesh } from 'three';
import { earlyOn } from '../../../shared/foundation/early-features';
import type { GuessedSwing } from '../../../shared/stage/model-physics';
import { uiTemplate, uiText } from '../../foundation/ui-language';

/** Off as shipped; the early-features register opens it (I-307). Read when a model is attached. */
export const MMD_SPRINGS = false;
export const mmdSpringsOn = (): boolean => MMD_SPRINGS || earlyOn('mmd-springs');

const moved = new WeakMap<SkinnedMesh, ReadonlySet<Bone>>();
const NONE: ReadonlySet<Bone> = new Set();
/** The bones the guessed springs carry now (the ones they turn and all below them); empty: none, or its hair physics is switched off. */
export const guessedBones = (mesh: SkinnedMesh): ReadonlySet<Bone> => moved.get(mesh) ?? NONE;
export function setGuessedBones(mesh: SkinnedMesh, bones: ReadonlySet<Bone> | null): void { if (bones) moved.set(mesh, bones); else moved.delete(mesh); }

const hanging = new WeakMap<SkinnedMesh, ReadonlySet<Bone>>();
/** The bones that hang by themselves as she lies (the springs do it, also while her hair physics is off: ../vrm-spring/hair-rest.ts HairLying): the sleep's own still hang leaves them alone. */
export const hangsItself = (mesh: SkinnedMesh): ReadonlySet<Bone> => hanging.get(mesh) ?? NONE;
export function setHangsItself(mesh: SkinnedMesh, bones: ReadonlySet<Bone> | null): void { if (bones) hanging.set(mesh, bones); else hanging.delete(mesh); }

/** The check-up card's line: said plainly, which strings, and that they do not move while her hair physics is off; null when nothing was guessed. */
export function guessedSwingWords(guessed: GuessedSwing | null | undefined): string | null {
  if (!guessed) return null;
  const words = { hair: uiText('头发'), skirt: uiText('裙摆和衣摆'), cape: uiText('斗篷'), tail: uiText('尾巴'), ribbon: uiText('带子') };
  const list = (Object.keys(words) as (keyof typeof words)[]).filter(kind => guessed.strings[kind]).map(kind => uiTemplate`${words[kind]} ${String(guessed.strings[kind])} 串`), which = list.join(uiText('、'));
  if (!list.length) return null;
  return guessed.on ? uiTemplate`这个模型没带物理，头发和衣服的摆动是软件猜的：${which}。认不准的没有动。`
    : uiTemplate`这个模型没带物理，软件猜出这几串可以摆：${which}。打开「头发物理」、强度大于 0，它们才会动。`;
}
