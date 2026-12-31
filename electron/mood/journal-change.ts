// 体验记录 I-179: the numbers a mood journal line carries beside D/O/E/N/C, read from the state the model really has (nothing is
// invented): B boredom and M longing (before and after), A adenosine, F how tired and the sleepiness phase, and for a chat-caused
// change the id of the turn, and (I-263) H the grievance with its kind: the numbers only, never the cause, which can hold the user's matters. Split out of electron/mood/mood.ts so that file does not grow. Reads only; changes no mood.
import { getMoodSnapshot, type MoodParameters, type MoodState, type SpeechIntervalStretch } from '../../shared/foundation/mood';
import { hurtDepth, hurtFeelingsOn } from '../../shared/foundation/mood-hurt';
import { wantsDepth, wantsYouOn } from '../../shared/foundation/mood-wants';
import type { FatigueView, MoodAux } from '../../shared/mood';
import type { MoodJournalEvent } from '../memory';

type Fatigue = Pick<FatigueView, 'A' | 'F' | 'phase'> | undefined;
const fatigueFields = (fatigue: Fatigue) => fatigue ? { A: fatigue.A, F: fatigue.F, phase: fatigue.phase } : {};

/** H before and after with its kind; nothing while the switch is off or there is no hurt. */
function hurtFields(before: MoodState, after: MoodState, p: MoodParameters): Pick<MoodAux, 'H'> {
  if (!hurtFeelingsOn()) return {};
  const was = hurtDepth(before.hurt, before.updatedAt, p), now = hurtDepth(after.hurt, after.updatedAt, p);
  const kind = now > 0 ? after.hurt?.kind : was > 0 ? before.hurt?.kind : undefined;
  return kind ? { H: { before: was, after: now, kind } } : {};
}

/** I-312, the same: her own word (jealous, curious) and how much of it is left; never why. */
function wantsFields(before: MoodState, after: MoodState): Pick<MoodAux, 'W'> {
  if (!wantsYouOn()) return {};
  const was = wantsDepth(before.wants, before.updatedAt), now = wantsDepth(after.wants, after.updatedAt), kind = now > 0 ? after.wants?.kind : was > 0 ? before.wants?.kind : undefined;
  return kind ? { W: { before: was, after: now, kind } } : {};
}

/** The mood journal event for one accepted change: `before` is the state advanced to the event's time, `after` the state now. */
export function moodJournalEvent(characterId: string, after: MoodState, parameters: MoodParameters, stretch: SpeechIntervalStretch, before: MoodState,
  event: Pick<MoodJournalEvent, 'type' | 'reason' | 'context' | 'effectiveMs' | 'turn'>, fatigue: Fatigue): MoodJournalEvent {
  const was = getMoodSnapshot(before, before.updatedAt, parameters, stretch), now = getMoodSnapshot(after, after.updatedAt, parameters, stretch);
  const aux: MoodAux = { ...fatigueFields(fatigue), B: { before: was.boredom, after: now.boredom }, M: { before: was.longing, after: now.longing }, ...hurtFields(before, after, parameters), ...wantsFields(before, after) };
  return { characterId, ...event, before: { ...before.values }, after: { ...after.values }, labelBefore: was.primary, labelAfter: now.primary, aux };
}
