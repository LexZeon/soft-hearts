/**
 * What her mood comes from, as it is told: the last thing that set it, while some of what it brought is still with her; '' when nothing is.
 * Every reader (her chat's mood line, the panel, her urges) takes '' as "nothing happened" and leaves its half-sentence out. There is no word for
 * "nothing": there used to be one, it was reworded in one place, and the readers that compared with the old word told her of a cause that never was
 * (c651). Nor is last night's snack why she is calm this morning: after WORN_OFF_HALF_LIVES of the slowest of her five numbers (a card's own pace,
 * two hours on the default one) an eighth of it is left, and it is no longer the reason. Pure.
 */
import type { MoodParameters, MoodState } from './mood';

export const WORN_OFF_HALF_LIVES = 3;

export function standingReason(reason: MoodState['reason'], now: number, p: MoodParameters): string {
  return reason && now - reason.at < WORN_OFF_HALF_LIVES * Math.max(...Object.values(p.halfLifeMs)) ? reason.text : '';
}
