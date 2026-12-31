/** What the 心情调整员 (I-027, electron/mood/mood-judge/) is told of one accepted change: its type, the app's fixed reason, the context and what moved. Never text. */
import type { MoodState } from '../../shared/foundation/mood';
import type { MoodJudgeMoodNote } from '../../shared/behaviors/mood-judge/interface';

export type JudgedEvent = Pick<MoodJudgeMoodNote, 'type' | 'id' | 'reason' | 'context' | 'effectiveMs' | 'responseTo'>;

/** Null when the event was not applied (refused, a repeat, or nothing moved). */
export function judgeMoodNote(characterId: string, state: MoodState, event: JudgedEvent, session: string | null): MoodJudgeMoodNote | null {
  const sample = state.trend.at(-1);
  if (!sample || sample.id !== event.id) return null;
  return { characterId, type: event.type, id: event.id, ...(event.reason !== undefined ? { reason: event.reason } : {}),
    ...(event.context !== undefined ? { context: event.context } : {}), ...(session ? { session } : {}),
    ...(event.effectiveMs !== undefined ? { effectiveMs: event.effectiveMs } : {}), ...(event.responseTo !== undefined ? { responseTo: event.responseTo } : {}),
    applied: { ...sample.delta } };
}
