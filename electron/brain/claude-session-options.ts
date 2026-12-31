// What the app gives her conversation-scoped Claude chat (electron/brain/claude-session.ts re-exports the type). Moved out of that file on
// 2026-12-22 (I-257) so it stays under its size pin; the declaration is unchanged.
import type { SessionRest } from './claude-session-rest';
import type { ChatMessage } from '../../shared/foundation/chat';
import type { LongChatKnobs } from '../../shared/behaviors/long-chat/knobs';
import type { SpareWhy } from '../../shared/brain/journal-entries';
import type { StreamEvent } from '../../shared/brain/stream-event';
import type { ClaudeTask } from './claude';
import type { ClaudeChatProcess, ClaudeProcessOptions } from './claude-process';
import type { ClaudeTimingObserver, CompanionClaudeTask } from './claude-session-types';
import type { CallGlanceKnobs } from './call-glances';
import type { ChatUsage } from './chat-slot/contract';
import type { SessionRestartEntry } from './long-chat/prewarm';
import type { StartOpeningInput } from './long-chat/start-warm';

type Emit = (type: StreamEvent['type'], text: string) => void;

export interface PersistentClaudeOptions {
  enabled?: boolean;
  /** Current provider, for pre-warming and for closing when it is no longer Claude. */
  provider?: () => { kind: string; model: string } | null | undefined;
  /** Whether this user has chatted before; pre-warming only happens then. */
  chattedBefore?: () => boolean;
  /** Free prewarm (docs/claude/2026-11-22-prewarm-free.md): a spare is spawned whenever asked, without the chattedBefore gate (the pool's slots; a plain build keeps it). */
  prewarmAlways?: boolean;
  /** Told once for each spare a prewarm trigger spawned and kept (a closed word, no text); not for the spares after a turn or a restart. */
  onSpare?: (why: SpareWhy) => void;
  timing?: ClaudeTimingObserver;
  /**
   * Told how each chat turn ended, for the "chat is not available" state (electron/brain/chat-availability.ts).
   * `success` after a turn that finished (also a superseded one); `failure` for a turn that threw, unless
   * the user stopped it. Both run for the persistent and the per-message path.
   */
  availability?: { success(): void; failure(error: unknown): void; quietFailure?<T extends object>(error: T): T };
  binary?: () => Promise<string>;
  /** Test seam only: arguments before Claude Code's own, for both paths (tests run a script through node). */
  binaryArgs?: readonly string[];
  /**
   * Model routing seam: which model serves this turn. Today it is always the
   * user's selected model; automatic routing would go here (a different model
   * means a different session).
   */
  selectModel?: (task: CompanionClaudeTask) => string;
  perMessage?: (task: ClaudeTask, signal: AbortSignal, emit: Emit, binary?: string, leadingArgs?: readonly string[], limits?: { firstResponseTimeoutMs?: number }) => Promise<void>;
  /** Claude Code's own lines go to a first message of the app's (claude-lead.ts). The Claude Code engine sets it (chat-slot/claude-code/engine.ts). */
  lead?: boolean;
  /** Evaluation seam only (scripts/lib/fidelity-*.ts A/B): the persistent process's fixed system prompt. The app never sets it. */
  systemPrompt?: string;
  startProcess?: (options: ClaudeProcessOptions) => Promise<ClaudeChatProcess>;
  idleMs?: number;
  hiddenIdleMs?: number;
  /** She is on screen though her companion window is hidden (out in full-screen Unbound): the idle limit stays idleMs (claude-session-idle.ts). */
  seenElsewhere?: () => boolean;
  interruptGraceMs?: number;
  turnTimeoutMs?: number;
  /** X2: see ClaudeProcessOptions.firstResponseTimeoutMs. */
  firstResponseTimeoutMs?: number;
  maxTurns?: number;
  /** I-091 step 4: the cap while a call holds the process warm (default CLAUDE_CALL_SESSION_MAX_TURNS). */
  callMaxTurns?: number;
  maxChars?: number;
  /**
   * I-134 new chat (shared/behaviors/long-chat/knobs.ts), resolved by the app; unset or `enabled: false` is today's behaviour. On:
   * ordinary chat has no turn cap (a call keeps callMaxTurns), a session retires at `sessionMaxChars` instead of maxChars and the
   * next turn reopens with the host's window, a refusal or an empty answer keeps the warm session, and a task's refusalFallback runs.
   */
  longChat?: LongChatKnobs | null;
  /**
   * Prewarm (docs/claude/2026-11-15-prewarm-restart.md), used only while longChat is on and longChat.restartPrepareAt > 0: her
   * archive's window at this moment (what the next turn's window would hold before its own message), read while she is idle to
   * prepare the replacement session's opening. Unset: no preparation, the restart is cold as before.
   */
  openingWindow?: () => readonly ChatMessage[] | null | undefined;
  /** I-139 A3: the opening memory as it is now, read when a replacement's opening is assembled (so a handoff's newer pick is used). Unset: the last turn's. */
  openingMemory?: () => { date: string; text: string } | null | undefined;
  /** I-139 A3: a new Claude process for her chat was created (cold start, prepared replacement installed). Fire and forget; never awaited. */
  onNewProcess?: () => void;
  /** Prewarm dev telemetry: one entry per restart for the budget (numbers and closed words only). */
  restartLog?: (entry: SessionRestartEntry) => void;
  /**
   * The paid prewarm step (docs/claude/2026-11-23-prewarm-paid.md, longChat on and longChat.startWarmMinGapMs > 0): the opening for the character on stage as it is
   * now (persona, relationship lines, her note, her archive's window), read when a spare comes up for 'start' or 'switch'. Unset: no warm.
   */
  startOpening?: () => StartOpeningInput | null | undefined;
  /** Test seams: wait after her reply before preparing (PREWARM_DELAY_MS), the hidden request's limit (PREWARM_TIMEOUT_MS), the clock. */
  prepareDelayMs?: number;
  warmTimeoutMs?: number;
  now?: () => number;
  /** session-pool/pool.ts: one for all her chats, so a failing Claude Code is remembered when another character comes on stage. Unset: the chat's own. */
  rest?: SessionRest;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  log?: (line: string) => void;
  /** I-161 A (electron/brain/call-glances.ts): whether a call's small frames stay in the process, and how many. Default: CALL_LOOK. */
  callGlances?: CallGlanceKnobs;
  /** I-246 step 4: told once per turn when it ends, what it cost (claude-session-usage.ts); null when not known (stopped, failed). */
  usage?: (usage: ChatUsage | null) => void;
}
