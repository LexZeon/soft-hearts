// I-246 step 4: one turn on a conversation-shaped block (contract.ts ChatSlot), with the board around it (board.ts guardLine). The
// host's way of driving any block that does not bring its own runner: the chat engine for such a block (engine.ts slotChatEngine)
// and the small-call facade (../small-call/index.ts) both call this, so the board is the first line for every one of them.
//
// A failure comes back as an Error the app's existing handling already reads (message, detail, unsafe, incident: chat-availability.ts
// failureText, the chat failure event), plus the kind the board settled on (`failureKind`), so the "needs attention" state does not
// have to guess the kind from another program's wording.
import type { ReplyIncident } from '../../../shared/brain/chat-incident';
import { guardLine } from './board';
import type { ChatFailure, ChatFailureKind, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatUsage } from './contract';

/** The board's failure of one turn as an Error. */
export class ChatSlotFailureError extends Error {
  readonly detail: string;
  /** A safety stop (a tool reported or wanted): never retried, never an outage. */
  readonly unsafe: boolean;
  readonly incident?: ReplyIncident;
  /** The failure kind the board settled on (shared/brain/claude-failure.ts CLAUDE_FAILURE_KINDS). */
  readonly failureKind: ChatFailureKind;
  constructor(failure: ChatFailure) {
    super(failure.message || '没能完成回复。');
    this.name = 'ChatSlotFailureError';
    this.detail = failure.detail;
    this.unsafe = failure.unsafe;
    this.failureKind = failure.kind;
    if (failure.incident) this.incident = failure.incident;
  }
}

/** A cap on the whole turn and on silence inside it (the small calls' limits; unset: none beyond the board's first-answer limit). */
export interface OneTurnLimits {
  readonly overallTimeoutMs?: number;
  readonly idleTimeoutMs?: number;
}

/** What one finished turn gave: the text the board let through, whether it was stopped part way, and its usage when known. */
export interface OneTurnResult {
  readonly output: string;
  readonly stopped: boolean;
  readonly usage: ChatUsage | null;
  /** The model its start report named (diagnostic only), or null. */
  readonly model: string | null;
}

const TIMED_OUT = '回复超时，已停止。';

/**
 * Opens a conversation on `slot`, runs one turn through the board and closes it. `input` is read once the conversation is open, right
 * before the turn is sent (a caller's prompt and pictures are read at dispatch, as the Claude Code runners read them). Resolves with the turn's result; rejects with a
 * ChatSlotFailureError when the board or the block ended it as a failure, and with the signal's reason when `signal` stopped it.
 */
export async function runOneTurn(slot: ChatSlot, options: ChatOpenOptions, input: () => ChatTurnInput, signal: AbortSignal,
  onDelta: (text: string) => void, limits: OneTurnLimits = {}): Promise<OneTurnResult> {
  signal.throwIfAborted();
  const line = await slot.open(options);
  const conversation = guardLine(slot, line);
  if (signal.aborted) { conversation.close(); signal.throwIfAborted(); }
  // The caps end the turn as a failure the way a block's own timeout would; the caller's signal stays the caller's.
  const own = new AbortController();
  const stop = () => own.abort(signal.reason);
  signal.addEventListener('abort', stop, { once: true });
  let timedOut = false;
  const timeOut = () => { timedOut = true; own.abort(new ChatSlotFailureError({ kind: 'other', message: TIMED_OUT, detail: '', unsafe: false })); };
  const overall = limits.overallTimeoutMs ? setTimeout(timeOut, limits.overallTimeoutMs) : null;
  let idle: ReturnType<typeof setTimeout> | null = null;
  const touch = () => { if (!limits.idleTimeoutMs) return; if (idle) clearTimeout(idle); idle = setTimeout(timeOut, limits.idleTimeoutMs); };
  touch();
  try {
    const end = await conversation.turn(input(), own.signal, text => { touch(); onDelta(text); });
    if (!end.ok) throw new ChatSlotFailureError(end.failure);
    return { output: end.output, stopped: end.stopped, usage: end.usage ?? null, model: conversation.report?.model ?? null };
  } catch (error) {
    if (timedOut && !signal.aborted) throw own.signal.reason;
    throw error;
  } finally {
    if (overall) clearTimeout(overall);
    if (idle) clearTimeout(idle);
    signal.removeEventListener('abort', stop);
    conversation.close();
  }
}
