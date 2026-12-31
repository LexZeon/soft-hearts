// Pure helpers the companion service uses, moved out of companion.ts so that file only shrinks (size pin, 12-21); companion.ts re-exports them.
import type { MoodView, PoseCharacter } from '../../shared/mood';
import { REALER_EMOTIONS_CHAT_TEXT, REALER_EMOTIONS_SESSION_TAG } from '../../shared/mood';
import type { MoodInteractionNote } from '../mood';
import type { BudgetCreditKind } from '../../shared/initiative';
import type { RelationshipOpening } from '../memory';
import { REALER_EMOTIONS_RELAXED, i139Text, type I139Language } from '../../shared/foundation/i139-texts';

/**
 * F6 "更真实的情绪" (shared/mood/realer-emotions.ts): while the card has it on, its paragraph joins the block a conversation opens with
 * (after the relationship lines), and the session tag changes, so an open session restarts when the switch turns. Off: the
 * opening is returned unchanged, so every prompt is byte for byte what it is without the switch.
 */
// I-139 (`relaxed`: the switch and the card's language): the paragraph points at the care text instead of the old numbered rule.
export function withRealerEmotions(opening: RelationshipOpening | null, on: boolean, relaxed?: { language?: I139Language | null } | null): RelationshipOpening | null {
  if (!on) return opening;
  return {
    text: [opening?.text ?? '', relaxed ? i139Text(REALER_EMOTIONS_RELAXED, relaxed.language) : REALER_EMOTIONS_CHAT_TEXT].filter(Boolean).join('\n\n'),
    tag: opening ? `${opening.tag}|${REALER_EMOTIONS_SESSION_TAG}` : REALER_EMOTIONS_SESSION_TAG,
    memes: opening?.memes ?? true,
    ...(opening?.today ? { today: opening.today } : {}),
  };
}

/** P1 第二阶段: what her card, mood and body bring to a pose decision (shared/mood/pose-reactions.ts). */
export function poseCharacter(view: MoodView): PoseCharacter {
  return { weights: view.parameters.weights, mood: view.snapshot.primary, fatigue: view.fatigue ? { phase: view.fatigue.phase, F: view.fatigue.F } : null,
    motionIntervalMs: view.parameters.frequency.motionIntervalMs, posture: view.snapshot.intensity.posture, chatBoredomRelief: view.parameters.interaction.chatBoredomRelief };
}

/** 她也会需要你: what her mood view tells the needs host each second (electron/mood/her-needs/host.ts). */
export function herNeedState(view: MoodView) {
  const s = view.snapshot;
  return { expressions: view.expressions, phase: s.phase, lastInteractionAt: s.lastInteractionAt, fatigue: view.fatigue?.phase, fatigueF: view.fatigue?.F,
    longing: s.longing, boredom: s.boredom, mood: s.primary, channels: s.values, parameters: view.parameters };
}

/**
 * I-010 互动余额: what one accepted interaction counts as. A message that came while her own line was unanswered answers her
 * (it counts more); the chat event a finished 猜拳 match sends (topic 'rps', electron/initiative/rps/host.ts rpsMoodEvent) is a game.
 */
export function budgetCreditKind(note: Pick<MoodInteractionNote, 'type' | 'topic' | 'answered'>): BudgetCreditKind {
  if (note.type === 'rua') return 'touch';
  if (note.type === 'food') return 'food';
  return note.topic === 'rps' ? 'game' : note.answered ? 'answer' : 'message';
}
