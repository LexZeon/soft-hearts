/**
 * Her own lines, judged fairly (I-306 package 4, docs/claude/2026-12-22-mood-own.md). "Nobody answered" costs her D-1 C+1 only for a
 * line that asked for an answer, and an answer need not be words. Closed lists, pure.
 */
import type { MomentKind } from '../moments/interface';

/**
 * Moments whose line asks nothing of the user: a promised reminder, her own alarm, a remark while watching together, her reply to what
 * the user just did (the folder card, an interrupted kiss). Answered, it still warms her; not answered, it costs her nothing (it is
 * still one of her unanswered lines: the wait before her next one is the user's rule, I-039).
 */
const NO_ANSWER_MOMENTS: readonly MomentKind[] = ['reminder', 'her-alarm', 'screen', 'own-folder-reply', 'close-cut'];

/** `focus`: what the speech opportunity was for ('touch' = her answer to your touch, a reply too); `moment`: the moment's kind. */
export function asksNoAnswer(focus: string | undefined, moment: string | undefined): boolean {
  return focus === 'touch' || (focus === 'moment' && (NO_ANSWER_MOMENTS as readonly string[]).includes(moment ?? ''));
}
