/**
 * I-257 「停顿时先想、说完才出声」, the Claude side (docs/claude/2026-12-22-i257-early-think.md). In a call the user's sentence is given to the
 * warm process at their first short pause, before the app knows they have finished. What comes back stays here, unread: no caller
 * receives a character of it until the real turn of the same words arrives and takes it over (`claim` and `adopt`), or it is dropped.
 *
 * What makes a take-over safe is one judgement in one place (`take`): the message the real turn would write is composed as always, and it
 * must be, byte for byte, the message that was sent early (the only difference allowed is how the recognizer punctuated the same words).
 * History, memories, persona, private lines and the relationship lines are all in that message, so anything that changed meanwhile ends in
 * a drop; so does a picture with the finished turn, a thought that failed, another process, another turn. A turn that writes leaves no
 * thought behind it, whichever way it went (`take` before it writes, claude-session.ts route() when it ends without having got that far).
 *
 * A dropped one is real to Claude Code: the half sentence and whatever she wrote stay in its context. The session's own record never gets
 * them (`known`, the log and the archive are untouched), and the next message says once that nobody heard it (`Session.unsaid`).
 * It never starts a process, never runs beside another turn, never counts as an outage, and never leaves the warm process.
 */
import type { ChatMessage } from '../../shared/foundation/chat';
import type { StreamEvent } from '../../shared/brain/stream-event';
import { claudeInput } from './claude';
import { pastGlancesLine, type CallGlanceMark } from './call-glances';
import type { ClaudeTurnResult } from './claude-process';
import { composeSessionPrompt, planSessionTurn } from './claude-session-prompt';
import type { Session } from './claude-session-state';
import type { CompanionSessionInput } from './claude-session-types';
import type { ChatUsage } from './chat-slot/contract';
import { spokenWords } from '../../shared/foundation/spoken-words';
import { todayLine, todayLineIn } from '../../shared/memory';
import { metered, tellUsage } from './claude-session-usage';
import { planOnceLines, type OnceLine } from './i139-chat';
import { planStanding } from './standing-line';

type Emit = (type: StreamEvent['type'], text: string) => void;
type SessionPlan = NonNullable<ReturnType<typeof planSessionTurn>>;

/** `Session.told`'s key for the date line this process heard last. */
const TODAY = 'today';

/** What one turn writes to its process, and the once-lines the process will have been told by it. */
export interface TurnMessage { prompt: string; tell: [string, string][] }

/** The message of one turn (electron/brain/claude-session.ts): the persona first, then its once-lines, read in that order. */
export function composeTurn(session: Session, plan: SessionPlan, input: CompanionSessionInput, current: ChatMessage,
  options: { openingContext: string | null | undefined; pictured: boolean; glance?: CallGlanceMark }): TurnMessage {
  // I-139: the persona first, then its once-lines (read right after it, so they describe the same frames); a line this process
  // was told already, unchanged, on a turn without a picture, is left out (electron/brain/i139-chat.ts planOnceLines).
  // I-161 A: a process holding earlier small frames hears which picture is now (the voice host's line, in her language).
  const turnPersona = input.persona + pastGlancesLine(session.glances, options.glance, options.pictured) + (session.unsaid ?? '');
  let onceLines: readonly OnceLine[] = [];
  if (input.onceLines) { try { onceLines = input.onceLines() ?? []; } catch { onceLines = []; } }
  const once = onceLines.length ? planOnceLines(session.told ?? new Map(), onceLines, options.pictured) : null;
  // The date line says "go by this" and only an opening carries it: a process still open when it changed hears the new one, once.
  // A call may carry only the confirmed name. Read the date off the clock if the process heard an earlier date.
  const heardToday = session.told?.get(TODAY) ?? todayLineIn(session.preface);
  const today = todayLineIn(input.openingContext) ?? (heardToday ? todayLine(Date.now(), input.cardLanguage) : null);
  // A new relationship tag sends its lines in full. A name alone still needs the date change.
  const carried = !options.openingContext && !!todayLineIn(input.openingContext);
  const newToday = !plan.opening && !carried && today && heardToday && today !== heardToday ? today : null;
  const standing = planStanding(session.told, input.standing, plan.opening);
  const prompt = composeSessionPrompt({ plan, ...(standing.say ? { standing: standing.say } : {}), basePersona: input.basePersona, turnPersona, openingContext: options.openingContext,
    current, profileContext: input.data?.(), language: input.language, ...(input.openingNote ? { openingNote: input.openingNote } : {}),
    ...(input.relaxed ? { relaxed: input.relaxed, openingMemory: input.openingMemory ?? null } : {}), ...(once?.swaps.length ? { onceSwaps: once.swaps } : {}), ...(newToday ? { newToday } : {}) });
  return { prompt, tell: [...(once?.tell ?? []), ...standing.tell, ...(today ? [[TODAY, today] as [string, string]] : [])] };
}

interface EarlyTurn {
  readonly id: string;
  readonly session: Session;
  readonly current: ChatMessage;
  readonly prompt: string;
  /** Which of the process's turns it is: one more since, and it is no longer the newest thing the process heard. */
  readonly nth: number;
  readonly controller: AbortController;
  readonly unsaid: string;
  readonly held: [StreamEvent['type'], string][];
  chars: number;
  sink: Emit | null;
  running: Promise<ClaudeTurnResult>;
  ended: 'complete' | 'failed' | null;
}

export class EarlyTurns {
  private turn: EarlyTurn | null = null;
  constructor(private readonly options: { usage?: (usage: ChatUsage | null) => void }) {}

  /** One is being thought or waits to be taken over. */
  get open(): boolean { return !!this.turn; }

  /** Sends `current` to the warm process now. `unsaid`: what the process is told with the next message if this one is dropped. */
  begin(id: string, session: Session, input: CompanionSessionInput, history: readonly ChatMessage[], current: ChatMessage, unsaid: string): boolean {
    const plan = planSessionTurn(session.known, history, input.cardLanguage); // lined up as the real turn will be
    if (this.turn || !plan) return false;
    const { prompt } = composeTurn(session, plan, input, current, { openingContext: input.openingContext, pictured: false });
    const controller = new AbortController();
    const turn: EarlyTurn = { id, session, current: { role: 'user', content: current.content }, prompt, nth: session.process.turnsStarted + 1, controller, unsaid,
      held: [], chars: 0, sink: null, ended: null, running: null as unknown as Promise<ClaudeTurnResult> };
    turn.running = session.process.runTurn(claudeInput({ prompt }), controller.signal, (type, text) => {
      if (type === 'delta') turn.chars += text.length;
      if (turn.sink) turn.sink(type, text); else turn.held.push([type, text]);
    });
    turn.running.then(() => { turn.ended = 'complete'; }, () => { turn.ended = 'failed'; });
    this.turn = turn;
    return true;
  }

  /**
   * The judgement, right before the real turn writes: the message to take over (then `adopt`), or null when the turn writes its own. Null
   * always means there is no thought any more: whatever did not fit was dropped here, once, and the process may still be stopping it.
   */
  take(id: string | undefined, session: Session, current: ChatMessage, pictured: boolean, write: (words: ChatMessage) => TurnMessage): TurnMessage | null {
    const early = pictured ? null : this.claim(id, session); // a thought never saw a picture
    if (early && spokenWords(early.current.content) === spokenWords(current.content)) {
      const written = write(early.current);
      if (written.prompt === early.prompt) return written;
    }
    this.drop();
    return null;
  }

  /** The one the turn `id` may still take over on this session: the newest thing its process heard, and not failed. Decides nothing (`take` does). */
  claim(id: string | undefined, session: Session | null): { readonly current: ChatMessage; readonly prompt: string } | null {
    const turn = this.turn;
    return turn && session && id === turn.id && turn.session === session && session.process.alive && session.process.turnsStarted === turn.nth
      && turn.ended !== 'failed' && !turn.controller.signal.aborted ? turn : null;
  }

  /** The real turn's message is the one already sent: from here on the reply is its reply, what was kept back first. */
  async adopt(signal: AbortSignal, emit: Emit): Promise<ClaudeTurnResult> {
    const turn = this.turn!;
    this.turn = null;
    const stop = () => turn.controller.abort(signal.reason);
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    try {
      await Promise.resolve(); // the caller's `started` hook runs before the first character, as with a message just written
      for (const [type, text] of turn.held.splice(0)) { if (signal.aborted) break; emit(type, text); }
      turn.sink = emit;
      const result = await turn.running;
      signal.throwIfAborted(); // stopped after it had been written in full: a stop all the same
      return result;
    } finally { signal.removeEventListener('abort', stop); }
  }

  /** Nobody takes it over: stopped, never delivered, and counted in what the process has read. */
  drop(id?: string): void {
    const turn = this.turn;
    if (!turn || (id !== undefined && id !== turn.id)) return;
    this.turn = null;
    const usage = turn.ended === 'complete' ? turn.session.process.lastUsage : null;
    turn.held.length = 0;
    turn.controller.abort();
    turn.session.unsaid = turn.unsaid;
    turn.session.turns++;
    turn.session.chars += turn.prompt.length + turn.chars;
    tellUsage(this.options, metered({}, usage)); // the quota was used; how much is known only when it had finished
  }
}
