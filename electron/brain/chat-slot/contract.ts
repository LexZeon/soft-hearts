// I-246 step 2: the chat socket of the board (brain interface group 1, handbook/brain-interface.md), as "one conversation".
//
// Nothing here names an agent, a program, a command-line flag or an event of one: a conversation is started (it may be started early
// to be warm for the first turn), turns are sent one at a time, text arrives in pieces, a turn can be stopped part way, every turn ends
// exactly once with a success or a failure of a known kind, the other side says at the start what it can use, and it says so honestly
// when it wants to use something during a turn. A block that talks the other side's protocol inside the app (direct) and a block that
// starts a small program in between (relay) are both implementations of this.
//
// Two sides:
//   - ChatLine and ChatTurnSink are what an implementation provides and calls. It reports; it never decides what is safe.
//   - ChatConversation is what the app gets from the board (board.ts guardLine): the board's own checks wrapped around any ChatLine,
//     so they hold for every implementation without relying on it (the start report with tools is refused, a turn that wants a tool
//     stops the turn and the conversation, a turn ends once, late / stopped / closed output is dropped, the first-answer limit).
// The contract tests (tests/helpers/chat-slot-contract.ts) run the same rules against every implementation.
import type { ClaudeFailureKind } from '../../../shared/brain/claude-failure';
import type { ReplyIncident } from '../../../shared/brain/chat-incident';
import type { ChatEngine, ChatEngineOptions } from './engine';

/** A failure kind: only the kinds shared/brain/claude-failure.ts classifies into (CLAUDE_FAILURE_KINDS). Anything else becomes `other`. */
export type ChatFailureKind = ClaudeFailureKind;

/** What the other side says about itself when the conversation starts (brain interface 1-5; the model name is 6-9, diagnostic only). */
export interface ChatStartReport {
  /** Every tool, server or command it says it can use: empty means none. null means it did not say, which the board treats as unsafe. */
  readonly tools: readonly string[] | null;
  /** The model it says it runs, or null. Never used to decide anything. */
  readonly model: string | null;
}

/** One turn's input. The words are the app's own (the persona, the window, the private context): the implementation only carries them. */
export interface ChatTurnInput {
  readonly text: string;
  /** A separate first block in front of `text` (a prepared opening the other side may already have cached); unset: none. */
  readonly preface?: string;
  /** Pictures as data URLs (PNG, JPEG or WebP), at most 2; only when the user turned a sense on. */
  readonly images?: readonly string[];
}

export interface ChatFailure {
  readonly kind: ChatFailureKind;
  /** The app's own short words (shown in developer mode only; she says her own line). */
  readonly message: string;
  /** The raw text it was made from, for classification only; never shown. */
  readonly detail: string;
  /** A safety stop (a tool was reported or wanted): never retried. */
  readonly unsafe: boolean;
  /** The model refused, or answered nothing (shared/brain/chat-incident.ts). */
  readonly incident?: ReplyIncident;
}

/**
 * I-246 step 4: what one turn cost, as the other side reported it (numbers only, never text): tokens read, written, written to its
 * cache and read from its cache, and the equivalent cost in US dollars when it says one. A field it did not report is null. A turn
 * that did not finish cleanly (stopped part way, cancelled, failed, a safety stop) has no usage at all: "not known", never zeros.
 */
export interface ChatUsage {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly costUsd: number | null;
}

/**
 * How a turn ended. `stopped`: ended early by stopTurn(); `output` is what was said before it stopped. `usage`: what the turn cost when
 * the other side said so (the board passes it on only for a turn that finished cleanly: board.ts checkedEnd).
 */
export type ChatTurnEnd =
  | { readonly ok: true; readonly output: string; readonly stopped: boolean; readonly usage?: ChatUsage }
  | { readonly ok: false; readonly failure: ChatFailure };

/** What an implementation tells the board during one turn. Reports only: the board decides what they mean. */
export interface ChatTurnSink {
  /** The start report (at the first turn, or again at any turn: each one is checked). */
  report(report: ChatStartReport): void;
  /** The other side is answering (any sign that the request reached it and it responds), before or with the first text. */
  answered(): void;
  /** A piece of the reply as it streams. */
  delta(text: string): void;
  /** The other side wants to use a tool, run something or change a file (`what`: its own short name for it). Said honestly, always. */
  toolWanted(what: string): void;
  /** The turn is over. Exactly once; the board drops any later call. */
  end(end: ChatTurnEnd): void;
}

/** One conversation as an implementation provides it. */
export interface ChatLine {
  /** Not closed (a turn may be sent when no turn is running). */
  readonly alive: boolean;
  /** Starts one turn; at most one at a time. Everything goes through `sink`. `signal`: the user stopped it (nothing more is wanted). */
  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void;
  /** Stops the running turn early but keeps what was said (the user kept talking). False when there is no running turn to stop. */
  stopTurn(): boolean;
  /** Ends the conversation for good; a running turn ends too. */
  close(): void;
}

/** How a conversation starts. The system prompt is the app's own (claude-session-prompt.ts); the slot never writes prompts. */
export interface ChatOpenOptions {
  readonly model: string;
  readonly systemPrompt: string;
  /** How hard the model thinks, when the caller asks (the character conversion's small calls); unset: the block's own default. */
  readonly effort?: 'low' | 'medium' | 'high';
}

/** The fixed help pages the "needs attention" panel may open for this slot (chat-availability-host.ts): never chosen by a window. */
export interface ChatSlotHelp {
  /** Install and sign-in. */
  readonly setup: string;
  /** Proxies, certificates and the network. */
  readonly networkConfig: string;
}

/** The board's own sentences when it stops a turn (developer mode only), in this slot's words. */
export interface ChatSlotWords {
  readonly toolsAtStart: string;
  readonly noStartReport: string;
  readonly toolWanted: string;
  readonly noAnswer: string;
  /** A turn that ended as a success with no text in it (not a success: shared/brain/chat-incident.ts `empty`). */
  readonly empty: string;
}

/** One block on the chat socket. Which block is plugged in is the edition file's `slots.chat` (electron/wiring/chat-slot-wiring.ts). */
export interface ChatSlot {
  /** The edition file's agent id this block serves (shared/foundation/edition.json `agents`). */
  readonly agent: string;
  /** Wait at most this long for the first answer of a turn (the board adds BOARD_DEADLINE_GRACE_MS: a block's own check fires first). */
  readonly firstResponseMs: number;
  readonly help: ChatSlotHelp;
  readonly words: ChatSlotWords;
  /** Starts a conversation. Opening one before the first turn is how it is kept warm (the spare). */
  open(options: ChatOpenOptions): Promise<ChatLine>;
  /**
   * I-246 step 4: a block that runs her whole chat its own way (Claude Code: one warm process per character reused across turns,
   * spares, prewarm, the start gate: session-pool/). Such an engine runs every turn through the board's ChatTurnWatch itself, as
   * claude-process.ts and claude.ts streamClaude do; tests/chat-engine-contract.test.ts plays the board's scenes through it, and every
   * block in the wiring's table must be in that test. Unset: the host drives open() with the board around every turn (engine.ts).
   */
  engine?(options: ChatEngineOptions): ChatEngine;
}

/** The app's side: a conversation with the board's checks around it (board.ts guardLine). */
export interface ChatConversation {
  readonly alive: boolean;
  readonly busy: boolean;
  /** The latest start report, once there is one. */
  readonly report: ChatStartReport | null;
  /**
   * Sends one turn. Resolves exactly once with how it ended (a failure is a value, not an exception); rejects only when `signal`
   * stopped it or the conversation was closed meanwhile. `onDelta` sees only text the board let through.
   */
  turn(input: ChatTurnInput, signal: AbortSignal, onDelta: (text: string) => void): Promise<ChatTurnEnd>;
  stopTurn(): boolean;
  close(): void;
}
