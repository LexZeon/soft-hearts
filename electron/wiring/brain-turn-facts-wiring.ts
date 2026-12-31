// The chat turn's information lines that come from other parts (split out of brain-chat-wiring.ts for size, I-247 step 2; same order as
// before): I-188 #13 a reminder noted or cancelled, I-207 a card's milestone, I-247 step 2 her own time (facts from its ledger only), I-208
// her object, and last I-287 step 1g her day (facts and what she wrote down; only the desktop character's own turn, nothing while its switch
// is off). Each is one information line (or a few) in this turn's private context ('' when it has nothing to say); none goes into the system
// prompt, so her warm process is kept. The order is held in brain-turn-facts-order-wiring.ts. `done` is called after the turn completed: her own
// time's new rows are then told, once.
import { hands, momentsChatTurn, momentsNotTold, ownTime } from './initiative-wiring';
import { USER_SPEAKING, type TurnSpeaker } from '../../shared/senses';
import { milestoneTurnLine, type MilestoneCard, type MilestoneRelationship } from './card-milestone-wiring';
import { objectTurnText, type ObjectCard, type ObjectRelationship } from './card-objects-wiring';
import { herDayHandle } from './her-day-handle-wiring';
import { halfGesture } from './half-gesture-handle-wiring'; // 半个暗号: her hidden markers and what just closed ('' while it is off)
import { leftWithHer } from './left-with-her-handle-wiring'; // 寄放她这: a sealed letter came, went, or may be read ('' while it is off)
import type { SaidTurn } from './said-words-wiring';
import { byEarTurn, byEarUnsaved } from './reminder-ear-wiring'; // I-317
import { turnFactsText } from './brain-turn-facts-order-wiring';
import { touchedLine } from './wants-you-wiring';
import { unseenBehindLock } from './call-locked-wiring'; // 2026-12-28: the camera rested while the user had the screen locked
import { cardLanguageOf } from '../../shared/foundation/character-card';
import { voiceBack, type VoiceBackTurn } from '../brain/she-hears/voice-back';
import { knowsOthers } from './knows-others-wiring'; // I-312: whom else the user talked with ('' while it is off)
import { switchedOff } from './switched-off-wiring'; // I-303: what is off now and she would else not know ('' while nothing is)

const stageIdNow = (card: unknown): string | undefined => (card as { id?: string } | null)?.id;

export interface TurnFactsInput {
  readonly text: string | undefined;
  readonly owner: string | null;
  readonly card: MilestoneCard & ObjectCard;
  readonly relationship: MilestoneRelationship & ObjectRelationship;
  /** When this turn's user message was archived (memory.turnStartedAt; null when not known): her day's "first chat today". */
  readonly startedAt?: number | null;
  /** The user's turn she answers, in her own archive (I-309: what the user said that she keeps). */
  readonly turn?: SaidTurn;
  /** Whose turn it is (none: the user's). On a visitor's only her own day is said; what is between her and the user is not read, so it is not used up. */
  readonly speaker?: TurnSpeaker;
  /** 2026-12-29: whether to say her voice is back (electron/brain/she-hears/voice-back.ts). */
  readonly voice?: VoiceBackTurn;
  /** What this turn already says of the settings (electron/brain/she-hears/in-force.ts factLine): not said twice. */
  readonly settingFact?: string;
}

/** The lines joined, each after a blank line (append to the turn's persona as is), and the completed-turn hook. */
export async function turnFactLines(input: TurnFactsInput): Promise<{ text: string; done(): void }> {
  const { visitor, own: forUser } = input.speaker ?? USER_SPEAKING;
  if (visitor) { halfGesture.notTold(); if (typeof hands !== 'undefined') hands.host.notTold(); } // what an earlier turn of the user's told is not confirmed by the reply to this one
  let reminder = visitor ? momentsNotTold(input.text) : typeof momentsChatTurn === 'function' ? momentsChatTurn(input.text, input.owner, input.startedAt, input.turn, typeof byEarTurn === 'function' ? await byEarTurn(input.turn?.id) : null) : ''; // the typeof guards keep tests that lift parts of the wiring working
  const unsaved = !visitor && typeof byEarUnsaved === 'function' ? await byEarUnsaved(String(input.text ?? ''), input.owner) : null; // a save that was refused: she does not say it is noted
  if (unsaved?.line) reminder = [reminder, unsaved.line].filter(Boolean).join('\n');
  const milestone = await forUser(() => typeof milestoneTurnLine === 'function' ? milestoneTurnLine(input.card, input.relationship) : '', '');
  const own = forUser(() => typeof ownTime === 'undefined' ? null : ownTime.chatTurn(input.owner), null);
  const object = await forUser(() => typeof objectTurnText === 'function' ? objectTurnText(input.card, input.relationship, input.text) : '', '');
  const herDay = herDayHandle.chat?.lines({ owner: input.owner, text: input.text, startedAt: input.startedAt, visitor }) ?? '';
  const left = await leftWithHer.turn(input.owner, visitor);
  const unseen = forUser(() => unseenBehindLock(cardLanguageOf(input.card)), null);
  const others = typeof knowsOthers === 'undefined' ? null : knowsOthers.turn(input.owner ?? stageIdNow(input.card), visitor, input.card);
  const off = switchedOff.turn(input.owner ?? stageIdNow(input.card), visitor, input.card, input.settingFact);
  const voice = forUser(() => !input.voice || typeof voiceBack === 'undefined' ? null : voiceBack.turn(input.voice), null);
  const text = turnFactsText({ off: off.line, voice: voice?.line, others: others?.line, left: left.line, reminder, milestone, ownTime: own?.line, object, herDay, half: forUser(() => halfGesture.turnLine(input.owner), ''),
    highFive: forUser(() => typeof hands === 'undefined' ? '' : hands.host.turnLine(input.owner), ''), touched: forUser(() => touchedLine(input.owner ?? stageIdNow(input.card)), ''), unseen: unseen?.line }); // I-309: the high five she writes herself; I-312: who else you had a hand on
  return { text, done: () => { own?.done(); left.done(); unseen?.done(); unsaved?.done(); others?.done(); off.done(); voice?.done(); } };
}
