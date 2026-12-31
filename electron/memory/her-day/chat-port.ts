// 她的一天 in the chat (I-287 step 1g): what the chat turn asks of her day, through one small port the wiring hands over (electron/wiring/
// her-day-handle-wiring.ts), so the brain never imports the memory part.
//  - lines: the few lines that go last into a chat turn's private context (chat.ts): only for the desktop character's own turn (someone else on the
//    stage gets none), '' while the switch is off. Read only: no model, nothing written.
//  - field / said: the optional field the mood book's small model is asked after an ordinary reply, and what it gave (said-now.ts): her own words
//    about her day, checked against her shown reply and kept as a chat entry. Same call, no call added.
import type { HerDayHost } from './host';
import { createSaidNow, type HerDaySaidPort, type SaidResult, type SaidTurn } from './said-now';

export interface HerDayChatTurn {
  /** Whose turn it is (electron/brain/turn-owner: the desktop character, or someone else on the stage). */
  owner: string | null;
  /** What the user said this turn. */
  text: string | undefined;
  /** When this turn's user message was archived (null or absent: not known). */
  startedAt?: number | null;
  /** Someone other than the user speaks: her day is hers to tell, but this is not the user's first chat of the day (that part waits for them). */
  visitor?: boolean;
}

export interface HerDayChatPort extends HerDaySaidPort {
  /** Her day's lines for this turn ('' when there is nothing to say, the turn is not the desktop character's, or her day is off). */
  lines(turn: HerDayChatTurn): string;
  /** What `said` does, awaited (tests and the real-call script). */
  record(turn: SaidTurn, value: unknown): Promise<SaidResult>;
  /** Waits for what `said` was handed (tests). */
  settled(): Promise<void>;
}

export function createHerDayChatPort(host: Pick<HerDayHost, 'chatLines' | 'core' | 'accept'>): HerDayChatPort {
  const said = createSaidNow(host);
  return {
    lines(turn) {
      try {
        const current = host.core.options.currentCharacter();
        if (typeof turn.owner !== 'string' || !turn.owner || turn.owner !== current) return '';
        return host.chatLines({ characterId: turn.owner, userText: typeof turn.text === 'string' ? turn.text : '', turnStartedAt: turn.startedAt ?? null, ...(turn.visitor ? { firstTurnToday: false } : {}) });
      } catch { return ''; } // her day never stops a chat turn
    },
    field: (characterId, own) => said.field(characterId, own),
    said: (turn, value) => said.said(turn, value),
    record: (turn, value) => said.record(turn, value),
    settled: () => said.settled(),
  };
}
