// I-246 step 4: the small-call socket of the board (brain interface group 2, handbook/brain-interface.md): one one-off call with no
// tools, an optional system prompt of the app's own and optional pictures, that gives back text and what it cost. The inner loop, the
// reactions, the mood judge, her notes, the diary, a look at a picture and every other quick judgement or line go through it
// (index.ts smallCall). Which block is plugged in is the edition file's `slots.smallCalls`.
//
// A block either brings its own one-off runner with the board's watch inside it (Claude Code: claude.ts streamClaude, which checks
// every event against the board behind its own reader), or it is conversation-shaped (a chat-slot/contract.ts ChatSlot) and the host
// runs each call as one conversation of one turn with the board around it (chat-slot/one-turn.ts). Either way nothing reaches a
// caller that the board did not let through; tests/small-call.test.ts plays the board's scenes through every block in index.ts.
import type { ClaudeCallLimits, ClaudeTask, ClaudeUsage } from '../claude';
import type { ChatSlot } from '../chat-slot/contract';
import type { StreamEvent } from '../../../shared/brain/stream-event';

/**
 * One call, in the shape every caller already builds (kind 'chat', writable false, no tools: the historical names of claude.ts
 * ClaudeTask). `systemPrompt` unset: the companion chat's fixed prompt. `imageDataUrls`: at most a few pictures, only when the user
 * turned the sense on that takes them.
 */
export type SmallCallTask = ClaudeTask;
/** The caller's caps on one call (a long conversion batch); the first-answer limit stays the block's own. */
export type SmallCallLimits = ClaudeCallLimits;
/** What a call cost, in the shape callers read (claude.ts ClaudeUsage); null when it is not known. */
export type SmallCallUsage = ClaudeUsage;

/** A block's own runner (the facade's signature; `binaryOverride` and `leadingArgs` are test seams the app never sets). */
export type SmallCallRunner = (task: SmallCallTask, signal: AbortSignal, emit: (type: StreamEvent['type'], text: string) => void,
  binaryOverride?: string, leadingArgs?: readonly string[], limits?: SmallCallLimits) => Promise<SmallCallUsage | null>;

/** One block on the small-call socket. Exactly one of `run` and `slot`. */
export interface SmallCallBlock {
  /** The edition file's agent id this block serves (shared/foundation/edition.json `agents`). */
  readonly agent: string;
  /** It takes pictures with a call. A block that cannot see refuses such a call before anything is sent (index.ts). */
  readonly pictures: boolean;
  /**
   * It can keep one process warm for one fixed system prompt (the reactions' judge: initiative/inner-loop/warm-line.ts WarmLine, which
   * starts the chat slot's program). False: every call is a one-off and the reactions use smallCall for each.
   */
  readonly keepsWarm: boolean;
  /** Its own one-off runner, the board's watch inside it (Claude Code: streamClaude). */
  readonly run?: SmallCallRunner;
  /** A conversation-shaped block: each call is one conversation of one turn, the board around it (chat-slot/one-turn.ts). */
  readonly slot?: ChatSlot;
}
