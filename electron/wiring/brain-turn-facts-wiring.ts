// The chat turn's information lines that come from other parts (split out of brain-chat-wiring.ts for size, I-247 step 2; same order as
// before): I-188 #13 a reminder noted or cancelled, I-207 a card's milestone, I-247 step 2 her own time (facts from its ledger only), I-208
// her object. Each is one information line in this turn's private context ('' when it has nothing to say); none goes into the system
// prompt, so her warm process is kept. `done` is called after the turn completed: her own time's new rows are then told, once.
import { momentsChatTurn, ownTime } from './initiative-wiring';
import { milestoneTurnLine, type MilestoneCard, type MilestoneRelationship } from './card-milestone-wiring';
import { objectTurnText, type ObjectCard, type ObjectRelationship } from './card-objects-wiring';

export interface TurnFactsInput {
  readonly text: string | undefined;
  readonly owner: string | null;
  readonly card: MilestoneCard & ObjectCard;
  readonly relationship: MilestoneRelationship & ObjectRelationship;
}

/** The lines joined, each after a blank line (append to the turn's persona as is), and the completed-turn hook. */
export async function turnFactLines(input: TurnFactsInput): Promise<{ text: string; done(): void }> {
  const reminder = typeof momentsChatTurn === 'function' ? momentsChatTurn(input.text) : ''; // the typeof guards keep tests that lift parts of the wiring working
  const milestone = typeof milestoneTurnLine === 'function' ? await milestoneTurnLine(input.card, input.relationship) : '';
  const own = typeof ownTime === 'undefined' ? null : ownTime.chatTurn(input.owner);
  const object = typeof objectTurnText === 'function' ? await objectTurnText(input.card, input.relationship, input.text) : '';
  const text = [reminder, milestone, own?.line ?? '', object].filter(Boolean).map(line => '\n\n' + line).join('');
  return { text, done: () => { own?.done(); } };
}
