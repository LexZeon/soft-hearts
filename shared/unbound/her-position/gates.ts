/**
 * I-193: when a "go where" word of hers may start a walk, and what takes the walk away once it is on.
 *
 * I-279: what holds her body (asleep, a pull, a game, an offer, her hand reach, a peek or a kiss / hug) is no longer a
 * gate here: her body's one table answers it (shared/behaviors/body-hold, column walk.reply; goStayWhyOfBody turns its reason into this journal's
 * word). Left here: the two facts that are not her body: she is on screen, and you are typing to her.
 *
 * A word that cannot start now is simply not performed (she said it; the body stays). Pure.
 */
import { endsAction } from '../action-ends';
import type { BodyWhy } from '../../actions';
import type { GoStayWhy } from './journal';
export type GoBlock = 'not-shown' | 'typing';

export interface GoGates {
  /** She is out and on screen (not stepped back for a full-screen program). */
  shown: boolean;
  /** Her small "对她说" box is open (you are typing to her). */
  typing: boolean;
}

/** The first reason she cannot start walking now, or null. A call is not a reason; her body is asked separately (goStayWhyOfBody). */
export function goBlock(g: GoGates): GoBlock | null {
  if (!g.shown) return 'not-shown';
  if (g.typing) return 'typing';
  return null;
}

/**
 * Her body's reason (the table's row) as the go-beat journal's word, which is also what her next turn's position line says: the closed words
 * of before (a game is 'playing'; a peek or a kiss / hug is 'close-moment'), and since 2026-12-05 a reach for your hand or a held hand 'hands', something
 * she holds out 'giving', your touch 'touched' (it was all 'playing', "you two were playing a game", which was wrong for a hand).
 */
export function goStayWhyOfBody(why: BodyWhy | null): GoStayWhy {
  switch (why) {
    case 'asleep': return 'asleep';
    case 'pulled': return 'pulled';
    case 'peek': case 'close': return 'close-moment';
    case 'game': return 'playing';
    case 'hands': return 'hands';
    case 'give': return 'giving';
    case 'touched': return 'touched';
    case 'walking': return 'queued';
    default: return 'dropped';
  }
}

/**
 * What ends a walk she chose: the one interruption arbiter's 'walk' row (shared/unbound/action-ends/rules.ts): a large pull, a game, a click on her.
 * Her reply, her reading aloud, you waiting, a call, you typing and the mouse moving do not: she walks while she talks.
 */
export const interruptsGoWalk = (interaction: string | null | undefined): boolean => endsAction('walk', interaction);

/** How long a walk that waits for a small move (or her hand going back) to ease out may wait before it is dropped (ms). */
export const GO_WAIT_MS = 8_000;
