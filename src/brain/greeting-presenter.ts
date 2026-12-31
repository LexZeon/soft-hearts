

import { spokenGreeting } from '../../shared/cards';

/** What the presenter needs from its window (src/wiring/greeting-wiring.ts builds it from the real ones; tests give fakes). */
export interface GreetingPorts {
  /** The active card: its id and its greeting text ('' for none), or null. */
  card(): { id: string; greeting: string; name?: string; language?: string } | null;
  /** What she calls the user, when she does (it fills the card's {{user}}). */
  called?(): string | null;
  /** The companion window shows her as a bubble (its id is the reply id of the line); the chat page draws a row. */
  companionBubble: ((text: string, id: string, expectsSpeech: boolean) => void) | null;
  row(text: string): void;
  /** Read-aloud is on and she can be heard now. */
  mayVoice(): boolean;
  stopSpeech(): void;
  /**
   * The host gives this line her voice (which card said it, under which id): the same start as a line she says on her own. False: leave
   * it unread (another card now, read-aloud off, a reply of hers in the way, or you acted meanwhile).
   */
  hostVoice(id: string, cardId: string): Promise<boolean>;
  /** Moves with every reading that starts or is stopped in this window. */
  speechTurn(): number;
  speak(text: string, id: string): Promise<unknown>;
  ended(id: string): void;
  /** The host archives the card's own greeting and writes one journal row (no text; it knows why). */
  remember(): void;
  newId(): string;
}

/**
 * 2026-11-28 (docs/claude/2026-11-28-first-greeting-race.md): only the companion window archives her first greeting. Both windows run the same
 * refill and both show it, and the host's "she has opened" answer (what the companion window's gate reads) turned true as soon as the chat page
 * archived first, so the bubble and the voice vanished. The chat page asks the host with this mode: archive only when the companion window is not
 * alive (hidden still counts as alive; crashed or gone does not), so a start without it is greeted once, not on every run.
 */
export type GreetingArchiveMode = undefined | 'only-if-no-companion';
export function greetingArchiveMode(companionWindow: boolean): GreetingArchiveMode { return companionWindow ? undefined : 'only-if-no-companion'; }

/** Read it once the host has her voice ready, unless something else was read or stopped, or she may not be heard any more, meanwhile. */
async function readGreeting(ports: GreetingPorts, cardId: string, greeting: string, id: string): Promise<void> {
  const turn = ports.speechTurn();
  if (!await ports.hostVoice(id, cardId) || ports.speechTurn() !== turn || !ports.mayVoice() || ports.card()?.id !== cardId) return;
  await ports.speak(greeting, id);
}

/**
 * 2026-11-25: her card's greeting shown in one window. In the companion window it is her bubble, read aloud in her voice like any line she
 * says when read-aloud is on (before this it was silent); in the chat page it is a row. Returns the text shown, or null without a greeting.
 * Whether to show it at all is src/brain/greeting-gate.ts, decided before this is called.
 */
export function presentGreetingLine(ports: GreetingPorts, greeted: Set<string>): string | null {
  const card = ports.card();
  const greeting = spokenGreeting(card, ports.called?.() ?? null);
  if (!card || !greeting) return null;
  greeted.add(card.id);
  if (ports.companionBubble) {
    const id = ports.newId(), voiced = ports.mayVoice();
    ports.companionBubble(greeting, id, voiced);
    if (voiced) {
      ports.stopSpeech();
      const ended = () => ports.ended(id);
      void readGreeting(ports, card.id, greeting, id).then(ended, ended);
    }
  } else ports.row(greeting);
  ports.remember();
  return greeting;
}
