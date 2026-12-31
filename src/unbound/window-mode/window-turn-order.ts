/**
 * Which reply is the newest, as this stage saw them begin, and her actions of older replies that have not started yet (docs/claude/
 * 2026-12-20-one-wrist-one-owner.md 第三轮; Codex T-1822, T-1826, T-1834, T-1841, T-1848, T-1851, T-1856, T-1860, T-1863).
 *
 * An action that names its reply (her tail's or the judgment's pick: `cue.turn`) is "open" from the moment it reaches the stage until its
 * clip takes her body (or it is answered). Open covers every way it may still be on its way: waiting for a hand to come down, waiting for her
 * words, asking the host for its clip, loading it. A newer reply seen in that time withdraws it at once, whichever of these it is in (one
 * ticket for all of them: no edge between "waiting" and "loading", T-1863); it is answered busy (`dropped`) once, and nothing of it plays
 * later. Once its clip took her body it is hers to finish: never cut.
 *
 * Seen (in the host's order, every stage the same): a reply beginning on this page (the small window's chat start, full screen's first
 * piece of the reply on its way to the bubble, its beats). A reply seen before and since replaced is old: a late piece of it changes
 * nothing, and a late cue naming it is answered at once and never starts (Codex T-1851's late old text, T-1856). A cue naming a reply this
 * stage never saw begin is open but never the newest: it may be an older reply that began before this stage was there, and trusting it
 * would withdraw the reply on screen (Codex T-1851's out-of-order example; replies carry no number to compare). A reply begins on the page
 * before its cue (the judgment comes after the reply started), so a real newest reply is seen by then; if its first piece were ever late,
 * it would spare its own cue when it came. The stage's scope (character and conversation, `turnScope`) is part of each reply.
 * Pure: the caller hands in the clock and the scope, and says what a withdrawal answers.
 */
import type { MoodView } from '../../../shared/mood';
import type { TurnTag } from './window-turn-hands';

/**
 * The stage's scope (round 3D, Codex T-1961): her character and the conversation she is in, as the host names it (MoodView.conversation, an
 * opaque key: the same conversation keeps it, a new one gets another). Her mood token is not the conversation: it changes when she switches
 * to another character and back, when her card changes in place or after a long pause, while the conversation stays; keyed by the token, the
 * stage lost the order of the conversation it came back to. A view that names no conversation (an older host, another character on the full
 * screen stage, a moment inside a switch) is keyed by the token, as before.
 */
export function turnScope(view: Pick<MoodView, 'characterId' | 'token' | 'conversation'> | null | undefined): string {
  const id = view?.characterId ?? '';
  return view?.conversation ? `${id}\u0000\u0001${view.conversation}` : `${id}\u0000${view?.token ?? ''}`;
}

/** Replies remembered in each scope, newest last (enough for any late piece; a reply older than these is long over). */
export const TURN_ORDER_KEEP = 24;
/**
 * Scopes (character and conversation) whose order is remembered, the one used longest ago forgotten first. Going back to a scope picks its order
 * up where it was (its newest reply is still the newest, c610 §6); a scope forgotten starts fresh, which is safe: a reply never seen is open but
 * never the newest. Only so the memory cannot grow without limit; a handful covers switching back and forth.
 */
export const TURN_ORDER_SCOPES = 8;

export interface TurnTicket {
  readonly cueId: string;
  readonly tag: TurnTag;
  /** When the cue reached the stage (ms). */
  readonly since: number;
  /** Answers the action busy (`dropped`, how long it was on its way). Called at most once. */
  readonly withdraw: (waitedMs: number) => void;
  withdrawn: boolean;
}

export class TurnOrder {
  /** Replies seen, per scope (a Map keeps insertion order: the scope used longest ago is first). Each reply is compared within its own scope. */
  private readonly seen = new Map<string, TurnTag[]>();
  private readonly open = new Map<string, TurnTicket>();
  /** Actions withdrawn (their runs may still come back from a load: they return without a word). */
  private readonly gone = new Set<string>();

  constructor(private readonly ports: { scope(): string; now(): number; withdrawing?(spare: string | null): void }) {}

  /** The newest reply seen in this scope (null: none yet). */
  get newest(): TurnTag | null { return this.use(false)?.at(-1) ?? null; }
  /** Scopes whose order is kept now (tests, diagnostics). */
  get scopesKept(): number { return this.seen.size; }

  /**
   * A reply seen before and replaced since (in this scope), or a reply of another scope it remembers (round 3D, Codex T-1962: a reply belongs to
   * the conversation it began in; a reply's id is the host's request id, never the same in two conversations). Going back to that scope, it is
   * that scope's again (c610 §6).
   */
  old(turn: string): boolean {
    const scope = this.ports.scope(), list = this.use(false), at = list ? list.findIndex(t => t.turn === turn) : -1;
    if (at >= 0) return at < list!.length - 1;
    for (const [other, replies] of this.seen) if (other !== scope && replies.some(t => t.turn === turn)) return true;
    return false;
  }

  /**
   * A reply begins (or a cue names it). Returns true when it became the newest just now: then every open action of another reply is
   * withdrawn. An old reply changes nothing (false); the newest again changes nothing (false).
   */
  see(turn: string): boolean {
    if (!turn) return false;
    const scope = this.ports.scope(), list = this.use(true)!;
    if (list.some(t => t.turn === turn) || this.old(turn)) return false; // seen here already, or another scope's reply (its late piece changes nothing here)
    list.push({ turn, scope });
    while (list.length > TURN_ORDER_KEEP) list.shift();
    this.withdrawExcept(turn);
    return true;
  }

  /**
   * An action naming `turn` reached the stage. 'old': its reply was replaced already (the caller answers it busy now, it never starts);
   * 'open': it is on its way (the newest reply's, or a reply this stage never saw begin: open, withdrawn by the next reply seen, never the
   * newest by itself).
   */
  admit(cueId: string, turn: string, withdraw: (waitedMs: number) => void): 'old' | 'open' {
    if (this.old(turn)) return 'old';
    this.open.set(cueId, { cueId, tag: { turn, scope: this.ports.scope() }, since: this.ports.now(), withdraw, withdrawn: false });
    return 'open';
  }

  /**
   * This scope's replies; the scope counts as used now, last in line to be forgotten. Any read or write of a scope is a use (DeepSeek c612 §2:
   * a scope used only through admit, old or newest was forgotten first, and its replaced reply's late cue then came back open). A read of a
   * scope never seen makes nothing (`create` false): only a reply seen starts a scope's order.
   */
  private use(create: boolean): TurnTag[] | undefined {
    const scope = this.ports.scope(), list = this.seen.get(scope) ?? (create ? [] : undefined);
    if (!list) return undefined;
    this.seen.delete(scope); this.seen.set(scope, list);
    while (this.seen.size > TURN_ORDER_SCOPES) this.seen.delete(this.seen.keys().next().value!);
    return list;
  }

  /** It was withdrawn (its run, coming back from a load, returns without a word: it was answered at the withdrawal). */
  withdrawn(cueId: string): boolean { return this.gone.has(cueId); }
  /** Its clip took her body, or it was answered: no longer on its way. */
  close(cueId: string): void { this.open.delete(cueId); }
  /** Open actions now (tests, diagnostics). */
  get pending(): string[] { return [...this.open.values()].filter(t => !t.withdrawn).map(t => t.cueId); }

  /** Every open action except `spare`'s reply is withdrawn (a newer reply; a stop or a cancelled reply with `spare` null). */
  withdrawExcept(spare: string | null): void {
    this.ports.withdrawing?.(spare); // a clip that took her body but is held at its start (window-held-start.ts)
    const now = this.ports.now(), scope = this.ports.scope();
    for (const ticket of [...this.open.values()]) {
      if (ticket.withdrawn || (spare !== null && ticket.tag.turn === spare && ticket.tag.scope === scope)) continue;
      ticket.withdrawn = true;
      this.gone.add(ticket.cueId);
      while (this.gone.size > TURN_ORDER_KEEP * 4) this.gone.delete(this.gone.values().next().value!);
      ticket.withdraw(Math.max(0, now - ticket.since));
    }
  }

  /** Another model: nothing carries over (its actions were answered by the model's own end). */
  reset(): void { this.open.clear(); }
}
