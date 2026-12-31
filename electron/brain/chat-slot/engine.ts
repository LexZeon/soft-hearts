// I-246 step 4: her chat as the host drives it (brain interface group 1). The host (electron/wiring/brain-wiring.ts, the chat turn in
// brain-chat-wiring.ts, the voice host) asks the block plugged into the chat socket for a ChatEngine and sends every turn of her chat
// through it: typed, voice, a call, her closer look.
//
// Why this layer and not the conversation (contract.ts ChatLine): for Claude Code the whole of PersistentClaudeChat and its pool is one
// engine (warm processes reused across turns, a spare per character, prewarm, the paid opening, retirement and replacement, the start
// gate, the first-line path), and the session keeps the memory window, the prompt assembly and the call's small frames together with
// the process. Rebuilding that on top of ChatLine would change the hottest path of the app; at this layer it stays exactly as it was,
// and a simpler block plugs in underneath the same host: slotChatEngine below runs every turn as one conversation of one turn on any
// conversation-shaped block, with the board around it (one-turn.ts), the same way the per-message path always ran.
//
// The board is the first line for every block driven here. A block that brings its own engine (ChatSlot.engine: only Claude Code
// today) runs every turn through the board's watch itself; tests/chat-engine-contract.test.ts plays the board's scenes through both.
import type { ChatMessage } from '../../../shared/foundation/chat';
import type { SpareWhy } from '../../../shared/brain/journal-entries';
import type { StreamEvent } from '../../../shared/brain/stream-event';
import type { ClaudeTurnControl, ClaudeTurnOutcome, CompanionClaudeTask } from '../claude-session-types';
import type { ClaudeSessionPoolOptions } from '../session-pool/pool';
import { claudeChatSystemPrompt } from '../claude';
import type { ChatSlot, ChatUsage } from './contract';
import { runOneTurn } from './one-turn';

type Emit = (type: StreamEvent['type'], text: string) => void;

/** One turn of her chat (the task the chat turn builds), how it ended, and the per-turn hook: the names are historical. */
export type ChatEngineTask = CompanionClaudeTask;
export type ChatEngineOutcome = ClaudeTurnOutcome;
export type ChatEngineControl = ClaudeTurnControl;

/**
 * What the host gives an engine: who a turn belongs to and who is on stage, the connection, the "needs attention" state, the timing
 * hooks, the new-chat knobs and openings, and `usage`, told once per turn when it ends (null: not known).
 */
export type ChatEngineOptions = Pick<ClaudeSessionPoolOptions, 'turn' | 'stage' | 'provider' | 'chattedBefore' | 'onSpare' | 'timing' | 'availability'
  | 'longChat' | 'seenElsewhere' | 'systemPrompt' | 'openingWindow' | 'restartLog' | 'startOpening' | 'onNewProcess' | 'openingMemory' | 'usage'>;

/** Her chat as the host drives it. Every method of the session pool the host calls, nothing more. */
export interface ChatEngine {
  /** Whether the next ordinary turn would use a conversation kept warm (false: one conversation per turn). */
  readonly active: boolean;
  stream(task: ChatEngineTask, signal: AbortSignal, emit: Emit, control?: ChatEngineControl): Promise<ChatEngineOutcome>;
  /** I-166: her closer look continues on the conversation that ran the reply; null when there is none to continue. */
  continueReply(task: ChatEngineTask, signal: AbortSignal, emit: Emit): Promise<ChatEngineOutcome | null>;
  /** R33: voice turns regrouped in the conversation that ran them; false when there is none. */
  regroup(replyIds: readonly string[], shown: readonly ChatMessage[]): boolean;
  /** I-257: thinks a call's words at the user's pause, delivered to nobody until the turn with the same `thought` comes; false when it cannot. Absent: never. */
  thinkAhead?(task: ChatEngineTask, unsaid: string): boolean;
  dropThought?(id?: string): void;
  prewarm(why?: SpareWhy): void;
  noteVisible(visible: boolean): void;
  close(reason?: string): void;
  forgetCharacter(characterId: string | null): void;
  /** What she read of theirs was deleted or rewritten: no later turn reaches a conversation that holds it; `forgetNow` ends those conversations. */
  forgetSoon(characterId: string | null): void;
  forgetNow(): void;
  forgetFrames(): void;
  holdWarm(on: boolean): void;
  /** The model the other side said it runs (diagnostic only), or null. */
  reportedModel(): string | null;
  dispose(): void;
}

/** The same per-message cap streamClaude has. */
const TURN_CAP_MS = 120_000;
const CLOSED = '这轮聊天所属的角色或对话已改变。';

/** A turn accepted for an older context: never sent, and not an outage (chat-availability.ts failureText reads `kind: 'closed'`). */
function closedTurn(): Error { return Object.assign(new Error(CLOSED), { kind: 'closed' as const }); }

/**
 * The host's engine for a conversation-shaped block: every turn is one conversation of one turn (the whole window in its prompt, as the
 * per-message path always was), the board around it. Nothing is kept warm, so prewarm, holding and visibility have nothing to do;
 * there is no conversation to continue or regroup.
 */
export function slotChatEngine(slot: ChatSlot, options: ChatEngineOptions = {}): ChatEngine {
  let disposed = false, model: string | null = null;
  const tell = (usage: ChatUsage | null) => { try { options.usage?.(usage); } catch { /* Reporting never affects a turn. */ } };
  return {
    get active() { return false; },
    async stream(task, signal, emit) {
      if (disposed) throw closedTurn();
      if (task.kind !== 'chat' || task.writable) throw new Error('聊天只支持无工具的普通聊天。');
      signal.throwIfAborted();
      // Accepted for an older context (another character, a new conversation): it never reaches the block (session-pool/pool.ts does the same).
      if (task.session && options.turn) {
        let accepted: string | null = null;
        try { accepted = options.turn(task.session.owner)?.accepted ?? null; } catch { accepted = null; }
        if (accepted !== task.session.key) throw closedTurn();
      }
      const replyId = task.replyId;
      if (replyId) options.timing?.dispatched(replyId, { mode: 'per-message', process: 'cold', sessionTurn: 0 });
      let first = true, usage: ChatUsage | null = null;
      try {
        const result = await runOneTurn(slot, { model: task.model, systemPrompt: task.systemPrompt ?? claudeChatSystemPrompt() },
          () => ({ text: task.prompt, ...((task.imageDataUrls ?? []).length ? { images: [...task.imageDataUrls!] } : {}) }), signal, text => {
            if (first && replyId) { first = false; options.timing?.firstDelta(replyId, model ?? undefined); }
            emit('delta', text);
          }, { overallTimeoutMs: TURN_CAP_MS });
        if (result.model) model = result.model;
        usage = result.stopped ? null : result.usage;
        try { options.availability?.success(); } catch { /* Reporting never affects the turn. */ }
        return { superseded: false, output: result.output };
      } catch (error) {
        if (!signal.aborted) {
          try {
            const incident = error && typeof error === 'object' ? (error as { incident?: unknown }).incident : undefined;
            if ((incident === 'refusal' || incident === 'empty') && options.availability?.quietFailure) options.availability.quietFailure(error as object);
            else options.availability?.failure(error);
          } catch { /* Same. */ }
        }
        throw error;
      } finally { tell(usage); }
    },
    async continueReply() { return null; },
    regroup() { return false; },
    prewarm() {},
    noteVisible() {},
    close() {},
    forgetCharacter() {},
    forgetSoon() {},
    forgetNow() {},
    forgetFrames() {},
    holdWarm() {},
    reportedModel() { return model; },
    dispose() { disposed = true; },
  };
}
