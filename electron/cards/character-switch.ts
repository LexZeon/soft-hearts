// C2 "换成她": while she is talking (a chat turn in progress, or her reply being read aloud), the switch waits for
// that line to finish instead of cutting her off; then it goes through the normal activation. The latest request
// wins; an older one that is overtaken resolves to null. A turn that never ends cannot hold the switch forever:
// after `maxWaitMs` it goes ahead (the activation then stops the turn, as switching always did).

import { sameModelReference } from '../../shared/cards';
import { runMs } from '../../shared/foundation/run-clock';

export interface CharacterSwitchPorts<T> {
  /** She is talking: a chat turn is running or her reply is being spoken. */
  busy(): boolean;
  /** The activation itself (cards-wiring activateCard's steps), run inside `queue`. */
  activate(id: string): Promise<T>;
  /** The host's change queue (`mutate`). Whether this choice still stands, and whether she is talking, is asked again when its turn comes. */
  queue<R>(change: () => Promise<R>): Promise<R>;
  /** Tells the windows a switch is waiting (id) or no longer waiting (null). */
  waiting?(id: string | null): void;
  wait?(ms: number): Promise<void>;
  now?(): number;
  /** Default 30 s. */
  maxWaitMs?: number;
  /** Default 120 ms. */
  pollMs?: number;
}

export class CharacterSwitchGate<T> {
  private generation = 0;
  private target: string | null = null;
  constructor(private readonly ports: CharacterSwitchPorts<T>) {}

  /** The card a switch is waiting to bring in, or null. */
  get pending(): string | null { return this.target; }

  async request(id: string): Promise<T | null> {
    const ticket = ++this.generation;
    if (this.target !== null) this.setWaiting(id);
    const now = this.ports.now ?? runMs, started = now();
    const wait = this.ports.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
    const maxWait = this.ports.maxWaitMs ?? 30_000, poll = this.ports.pollMs ?? 120;
    const busyBeforeDeadline = () => this.ports.busy() && now() - started < maxWait;
    try {
      while (ticket === this.generation) {
        if (busyBeforeDeadline()) {
          this.setWaiting(id);
          await wait(poll);
          continue;
        }

        // Other changes may be queued before this one (Codex T-658): by its turn a newer choice may have taken over, the app may be
        // quitting, or she may have begun another line. Then this one leaves the queue without touching anything.
        let deferred = false;
        const result = await this.ports.queue(async () => {
          if (ticket !== this.generation) return null;
          deferred = busyBeforeDeadline();
          if (deferred) return null;
          this.setWaiting(null);
          return this.ports.activate(id);
        });
        if (!deferred) return result;
      }
      return null;
    } finally {
      if (ticket === this.generation) this.setWaiting(null);
    }
  }

  /**
   * A waiting switch is dropped: the app is quitting (electron/wiring/cards-wiring.ts dropWaitingSwitch), or the user chose the one who is
   * here instead (switchCharacter there). Closing the control window does not call this: the user asked for that card and then shut the
   * window, so it still comes in (c648-1).
   */
  cancel(): void {
    this.generation++;
    this.setWaiting(null);
  }

  private setWaiting(id: string | null): void {
    if (this.target === id) return;
    this.target = id;
    this.ports.waiting?.(id);
  }
}

export interface HerPorts {
  /** The card store's active card. */
  activeId(): string;
  /** The character her conversation is with now; null while it is switching or not ready. */
  conversationCharacter(): string | null;
  /** The model reference the active card goes with; undefined: none. */
  cardModel(): Promise<string | undefined>;
  /** The model reference on stage; null: none, or it cannot be read. */
  stageModel(): Promise<string | null>;
  /** The card's model can be had now (its file is there). */
  modelAvailable(): Promise<boolean>;
}

/**
 * Choosing the one who is already here has nothing to do (trial 2026-12-25: the internal channel's activate_character with her own id
 * emptied the chat, because an activation stops her reply and voice and the window then starts a new conversation view). Only when the
 * card store and her conversation are both on `id` and nothing of hers is left to bring: a switch that did not finish, or her model
 * that is not on stage and can be had, is still done again by choosing her. A model that cannot be had (file moved or gone) is nothing to
 * bring: doing the switch again would only empty the chat.
 */
export async function alreadyWithHer(id: string, ports: HerPorts): Promise<boolean> {
  if (ports.activeId() !== id || ports.conversationCharacter() !== id) return false;
  const linked = await ports.cardModel();
  if (!linked) return true;
  const stage = await ports.stageModel();
  if (stage !== null && sameModelReference(linked, stage)) return true;
  return !(await ports.modelAvailable());
}

/**
 * Switching to a card (the 角色页's 换成她, 启用此角色, the internal channel's activate_character; docs/claude/2026-11-23-switch-lock.md).
 * The card store moves first, because every part catches up by reading its active card. When that catch-up fails and her
 * conversation did not move to the card, the card store goes back to the character the conversation is still with: the 角色页
 * never shows 「正在陪着你」 for a switch that did not happen (user evidence 2026-11-23: the page showed one card while the
 * conversation was held by another).
 */
export interface CardActivationPorts<T> {
  /** The card store's active card (CharacterCardStore.activate). */
  activate(id: string): Promise<unknown>;
  /** Every part catches up with the active card (cards-wiring syncCharacter). */
  catchUp(): Promise<T>;
  /** The character her conversation is with now; null while it is switching or not ready. */
  conversationCharacter(): string | null;
  /** After a failed switch: the card store, and every part with it, back on `id`. Best effort: the original failure is what the caller sees. */
  restore(id: string): Promise<unknown>;
}

export async function activateCardCommitted<T>(previousId: string, targetId: string, ports: CardActivationPorts<T>): Promise<T> {
  await ports.activate(targetId);
  try {
    return await ports.catchUp();
  } catch (error) {
    const withNow = ports.conversationCharacter();
    if (withNow !== targetId) {
      try { await ports.restore(withNow ?? previousId); } catch { /* the switch's own failure is what the caller sees */ }
    }
    throw error;
  }
}
