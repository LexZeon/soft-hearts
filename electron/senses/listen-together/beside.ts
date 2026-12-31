// 「一起看，像坐在旁边」 on the listen core's side (shared/behaviors/watch-together/, off by default): this turn's passage of the running show, from the
// watch timeline when there is one, else from the words heard and her own note. A local read; nothing waits.
import { besideBlock, besideOf } from '../../../shared/behaviors/watch-together/words';
import { hazyIn, sceneText } from '../../../shared/behaviors/watch-together/scene';
import { isReaction } from '../../../shared/behaviors/watch-together/reaction';
import type { Beside, Following, SceneEntry } from '../../../shared/behaviors/watch-together/interface';

/** What the wiring gives while the switch is on (electron/wiring/watch-together-wiring.ts). */
export interface BesidePort {
  following(): Following;
  /** The timeline of the character being watched; null: only listening (or nothing to give). */
  entries(character: string): readonly SceneEntry[] | null;
  /** The screen is on and nothing is playing on it: the user writes, codes, or an idle page stands there (the frame call's own word, I-081). */
  idle(character: string): boolean;
  /** The two of them talk about the show now (a moment of her mood; it has its own cooldown). */
  shared(character: string): void;
  /** How much she wants to speak at a pause, 0..1. */
  want(tendencies?: Partial<Record<'playful' | 'cautious' | 'close', number>>): number;
}

/**
 * Watching goes on, and this message brings nothing of it: no block, and no word of what she lacks. `hushed`: the user asked to talk of something
 * else, and she is told the watching goes on (without it the real model answered "不看了" and took it that the film was over).
 */
const current = (persona: string): string => persona;
export function quietBeside<T>(port: BesidePort | null, character: string, otherwise: T, hushed = false): T | { readonly block: ''; readonly beside: Beside; current(persona: string): string } {
  const beside = besideNow(port, character, '', hushed);
  return beside ? { block: '', beside, current } : otherwise;
}
/** How this turn's perception line speaks: as the block does, or, with no block, as things are while the two of you watch; undefined: as before. */
export function besideNow(port: BesidePort | null, character: string, block: string, hushed = false): Beside | undefined {
  try { return !port ? undefined : block ? besideOf(block) : port.entries(character) ? (port.idle(character) ? 'near' : hushed ? 'aside' : 'together') : undefined; } catch { return undefined; }
}

export interface BesideTurn {
  readonly character: string; readonly now: number; readonly watching: boolean; readonly talking: boolean; readonly text: unknown;
  /** A show or a song is heard (or quiet for less than half a minute): whatever the screen looks like, something is on. */
  readonly playing: boolean;
  readonly gist: string | null; readonly heard: string | null;
  /** False: no heard words with this message, neither from here nor from the timeline (a nod sent as the user's answer). */
  readonly words: boolean;
}
export function besideTurn(port: BesidePort, turn: BesideTurn): string {
  const following = port.following(), all = port.entries(turn.character), entries = turn.words ? all : all && all.filter(entry => entry.kind !== 'heard');
  const watching = entries !== null && turn.watching, beside = watching && !turn.playing && !turn.talking && port.idle(turn.character) ? 'near' as const : 'together' as const;
  const input = { now: turn.now, entries: entries ?? [], talking: turn.talking, reacting: typeof turn.text === 'string' && isReaction(turn.text),
    // Her note and the last words were kept while she slept too.
    gist: following.slept ? null : turn.gist, heard: following.slept || !turn.words ? null : turn.heard, following, beside };
  return besideBlock({ scene: sceneText(input), watching, following, hazy: hazyIn(input), beside });
}
