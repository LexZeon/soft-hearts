/**
 * What her jealous or curious look (I-312, window-mode/window-wants.ts) asks of the body it stands on, for the small window and full screen alike: how far
 * her hips may go and what she wears (standsOn), and in full screen who has her limbs already (limbsTaken): then it keeps to her face and head.
 */
import type { SkinnedMesh } from 'three';
import { wornBy, type Worn } from '../../stage';
import { hipRoom, type HipRoom } from './leg-room';
import type { PlayingAct } from './startled-out';

interface Standing { readonly sense?: { offsets: { lateral: number } } | null; readonly report?: { feet: ArrayLike<unknown> } | null }
/** `asked`: what the others ask of her hips now (m, + = her left). Before her first frame has a report her feet are taken as held. */
export function standsOn(mesh: SkinnedMesh, her: Standing, asked: number): { worn: Worn; hipsAsked: number; hipRoom: HipRoom | null } {
  const worn = wornBy(mesh); return { worn, hipsAsked: asked, hipRoom: hipRoom(mesh, her.sense?.offsets.lateral ?? 0, (her.report?.feet.length ?? 2) > 0, worn.gown) };
}

/** `acts`: what plays on her body in full screen and is not her page's own (边说边演, a turn or a pointing hand, the opening beat): on top of any of them two hands did two things at once. */
export function limbsTaken(env: { performing?: boolean; games?: boolean; asleep?: boolean; acts?: readonly { readonly active: boolean }[] }): boolean {
  return env.performing === true || env.games === true || env.asleep === true || (env.acts ?? []).some(act => act.active);
}
type Act = PlayingAct;
/** What her page is told each frame in full screen, with what plays on her body besides it: her talking with her hands, a turn or a pointing hand, the opening beat. All three, by name: main.ts has no test of its own. */
export function withActs<E extends object>(env: E, { speech, acts, beats }: { speech: Act; acts: Act; beats: Act }): E & { acts: readonly Act[] } {
  return { ...env, acts: [speech, acts, beats] };
}
