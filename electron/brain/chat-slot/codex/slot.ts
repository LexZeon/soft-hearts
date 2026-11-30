// I-246 step 7 (soft hearts open): the Codex block on the chat and small-call sockets, the direct kind: the app keeps the user's own
// `codex app-server` open and speaks its JSON-RPC itself (no relay in between). Since 11-28 (before: one `codex exec --json` per turn,
// the whole answer at the end):
//
//   - one app-server for the whole run, started when the app opens (engine.ts prewarm) or at the first turn (server.ts), with every
//     tool and MCP server switched off on its command line (args.ts) and per thread (thread.ts);
//   - one fresh ephemeral thread per turn (the host sends the whole window every turn), started ahead and kept warm; each turn is one
//     turn/start, and her reply arrives piece by piece (item/agentMessage/delta);
//   - the start report of every turn: the zero-tool check for the model (the request Codex would send with exactly those switches,
//     rendered in an empty CODEX_HOME), switches missing from the command line, guards missing from the thread or its answer, and every
//     MCP server that reported starting for it. The board refuses anything but an empty list;
//   - every message of the turn in the board's terms (events.ts): text, the answer, and any tool, command, file change, search, MCP
//     server or request of the server as toolWanted, after which the turn is interrupted (turn/interrupt; the whole process tree is
//     ended when it does not stop in time);
//   - stopping: turn/interrupt, then the process tree; a turn ends exactly once; failures in the contract's kinds (failure.ts);
//   - her chat's model: Sol (6.2) unless the user chose one, then Terra, then Luna when the account cannot use it or hit its limit
//     (models.ts); small calls name their own model and never move.
//
// The host drives it (chat-slot/engine.ts slotChatEngine through engine.ts: one conversation per turn) and the small calls run on the
// same app-server (small-call/codex.ts). Nothing here decides what is safe: the board does (chat-slot/board.ts).
import { EDITION } from '../../../../shared/foundation/edition.mjs';
import type { ChatEngine, ChatEngineOptions } from '../engine';
import { reportChatModelSwitch } from '../../model-switch';
import type { ChatLine, ChatOpenOptions, ChatSlot, ChatTurnEnd, ChatTurnInput, ChatTurnSink, ChatUsage } from '../contract';
import type { CodexEffort } from './args';
import { CODEX_AGENT, CODEX_BOARD_WORDS, CODEX_FIRST_RESPONSE_MS, CODEX_HELP } from './descriptor';
import { codexChatEngine } from './engine';
import { CODEX_MAX_OUTPUT, CodexTurnReader } from './events';
import { classifyCodexFailure, codexFailure } from './failure';
import { CODEX_NOT_FOUND_MESSAGE } from './locate';
import { CODEX_CHAT_FALLBACK, CodexModelMemory, codexModelPlan, type CodexModels } from './models';
import { CodexAppServer, CodexStartError, type CodexServerSeams, type CodexThread } from './server';
import { codexTurnStart } from './thread';

const editionModels = (): CodexModels | null => (EDITION.agents as Record<string, { models: CodexModels } | undefined>)[CODEX_AGENT]?.models ?? null;

/** The words of a turn: on a fresh thread the app's system prompt, the earlier turns of this conversation, the preface and the text. */
export function codexPrompt(systemPrompt: string, history: readonly { user: string; reply: string }[], input: ChatTurnInput): string {
  const parts = [systemPrompt.trim()];
  if (history.length) parts.push(history.map(turn => `用户：${turn.user}\n你：${turn.reply}`).join('\n\n'));
  if (input.preface) parts.push(input.preface);
  parts.push(input.text);
  return parts.filter(part => part.length > 0).join('\n\n');
}

/** The words of a later turn on the same thread (it has the earlier ones). */
export function codexFollowUp(input: ChatTurnInput): string {
  return [input.preface ?? '', input.text].filter(part => part.length > 0).join('\n\n');
}

const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const PICTURE_LIMIT = 6_000_000;

/** Test seams (the app uses none): the server's, the model table, the clock and the waits. */
export interface CodexChatSlotSeams extends CodexServerSeams {
  models?: CodexModels | null;
  firstResponseMs?: number;
  /** One turn at most (default 5 minutes): then it is ended as a failure. */
  turnTimeoutMs?: number;
  /** How long a turn may take to end after turn/interrupt before the whole process tree is ended (default 3 s). */
  interruptGraceMs?: number;
  now?: () => number;
}

type Role = 'chat' | 'small';

class CodexBlock {
  readonly server: CodexAppServer;
  readonly memory: CodexModelMemory;
  constructor(readonly seams: CodexChatSlotSeams) {
    this.server = new CodexAppServer(seams);
    this.memory = new CodexModelMemory(seams.now);
  }
  models(): CodexModels | null { return this.seams.models === undefined ? editionModels() : this.seams.models; }
  /** The app opened or the window came up: the app-server, the check and a warm thread for the model her chat would run. */
  async warm(saved: string): Promise<void> {
    // The app-server first, and a moment for the account to say its plan: a free account warms Luna, not Sol.
    try { await this.server.ready(); await this.server.whenPlanKnown(1_500); } catch { /* the turn will say what is wrong */ }
    const plan = codexModelPlan(saved, this.models(), model => this.memory.skipped(model), 'chat', this.server.planType);
    return this.server.warm(plan.models[0]!);
  }
}

interface RunningTurn { stopping: boolean; cancelled: boolean; finished: boolean; halt: (() => void) | null }
interface TurnResult { value: ChatTurnEnd; textSeen: boolean }

const unsafe = (message: string): ChatTurnEnd => ({ ok: false, failure: { kind: 'other', message, detail: '', unsafe: true } });

class CodexChatLine implements ChatLine {
  alive = true;
  private running: RunningTurn | null = null;
  private thread: CodexThread | null = null;
  private turnsOnThread = 0;
  /** Settles when the last Codex turn on the thread is really over (its thread is released only then). */
  private drained: Promise<void> = Promise.resolve();
  private readonly history: { user: string; reply: string }[] = [];
  constructor(private readonly block: CodexBlock, private readonly options: ChatOpenOptions, private readonly role: Role) {}

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    if (this.running) { sink.end({ ok: false, failure: codexFailure('上一轮还没结束。', 'other') }); return; }
    const turn: RunningTurn = { stopping: false, cancelled: false, finished: false, halt: null };
    this.running = turn;
    void this.run(turn, input, sink, signal);
  }

  private dropThread(): void {
    const thread = this.thread;
    this.thread = null;
    this.turnsOnThread = 0;
    if (thread) void this.drained.then(() => thread.release());
  }

  private async run(turn: RunningTurn, input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): Promise<void> {
    let ended = false;
    const end = (value: ChatTurnEnd) => {
      turn.finished = true;
      if (this.running === turn) this.running = null;
      if (!this.alive) this.dropThread();
      if (ended || quiet()) return;
      ended = true;
      sink.end(value);
    };
    const quiet = () => !this.alive || turn.cancelled;
    const onAbort = () => { turn.cancelled = true; turn.halt?.(); if (this.running === turn) this.running = null; };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const images = input.images ?? [];
      if (images.length > 2 || images.some(image => typeof image !== 'string' || image.length > PICTURE_LIMIT || !PICTURE.test(image))) {
        end({ ok: false, failure: codexFailure('聊天图片只能是这一轮带来的 PNG、JPEG 或 WebP，最多两张。', 'other') });
        return;
      }
      const memory = this.block.memory;
      // The app-server is up before the model is picked (a plan said by the account is known then); a failing start is said by the loop below.
      await this.block.server.ready().catch(() => {});
      const plan = codexModelPlan(this.options.model, this.block.models(), model => memory.skipped(model), this.role, this.block.server.planType);
      const effort: CodexEffort = this.options.effort ?? 'low';
      for (let index = 0; index < plan.models.length; index++) {
        const model = plan.models[index]!;
        let tools: string[] | null;
        try {
          tools = await this.block.server.check(model, effort);
          if (!this.thread || this.thread.model !== model || this.thread.running.rpc.closed) { this.dropThread(); this.thread = await this.block.server.thread(model); }
        } catch (error) {
          if (error instanceof CodexStartError && error.kind === 'not-found') { end({ ok: false, failure: codexFailure(error.message || CODEX_NOT_FOUND_MESSAGE, 'not-found') }); return; }
          // Her folder is not hers alone, or held what the app did not write (server.ts, folder-guard.ts): a safety stop, said as it is.
          if (error instanceof CodexStartError && error.kind === 'folder') { end(unsafe(error.message)); return; }
          tools = null;
        }
        if (quiet()) { end(unsafe(CODEX_BOARD_WORDS.noStartReport)); return; }
        const thread = this.thread;
        const running = thread?.running;
        // The start report: what this turn's Codex can use, as checked. The board refuses anything but an empty list and ends the turn.
        const report = tools === null || !thread || !running || running.mcpServers === null ? null : [...running.missing, ...tools, ...thread.problems, ...thread.mcpStarted];
        sink.report({ tools: report, model });
        if (!thread || report === null || report.length) { end(unsafe(report === null ? CODEX_BOARD_WORDS.noStartReport : CODEX_BOARD_WORDS.toolsAtStart)); return; }
        if (turn.stopping) { end({ ok: true, output: '', stopped: true }); return; }
        const words = this.turnsOnThread === 0 ? codexPrompt(this.options.systemPrompt, this.history, input) : codexFollowUp(input);
        const result = await this.turnOn(thread, model, effort, words, images, turn, sink, quiet);
        this.turnsOnThread++;
        if (!result.value.ok && !result.value.failure.unsafe && plan.implied && memory.failed(model, result.value.failure.kind)
          && !result.textSeen && index < plan.models.length - 1 && !quiet() && !turn.stopping) {
          // The account cannot use this model now: the same turn goes on with the next one, on a fresh thread.
          this.dropThread();
          continue;
        }
        if (result.value.ok && !result.value.stopped) {
          this.history.push({ user: input.text, reply: result.value.output });
          if (plan.implied && this.role === 'chat') {
            memory.answered(model, CODEX_CHAT_FALLBACK[0]!);
            const moved = memory.takeSwitch(); // the experience journal's chat-model-switched row (the chat page's line is the engine's)
            if (moved) reportChatModelSwitch(CODEX_AGENT, moved.from, moved.to, moved.why);
          }
        }
        end(result.value);
        return;
      }
    } catch (error) {
      end({ ok: false, failure: codexFailure(error instanceof Error ? error.message : String(error), 'other') });
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  /** One turn/start on `thread`, read to its end. */
  private turnOn(thread: CodexThread, model: string, effort: CodexEffort, words: string, images: readonly string[], turn: RunningTurn,
    sink: ChatTurnSink, quiet: () => boolean): Promise<TurnResult> {
    const rpc = thread.running.rpc, grace = this.block.seams.interruptGraceMs ?? 3_000;
    let drainedNow: () => void = () => {};
    this.drained = new Promise(done => { drainedNow = done; });
    return new Promise(resolve => {
      const reader = new CodexTurnReader(thread.id);
      let resolved = false, over = false, turnId: string | null = null, usage: ChatUsage | null = null, notice = '', noticeKind: ReturnType<typeof classifyCodexFailure> | null = null;
      let textSeen = false, halting = false, stopOutput: string | null = null, waitingUsage = false;
      let killTimer: ReturnType<typeof setTimeout> | null = null, usageTimer: ReturnType<typeof setTimeout> | null = null;
      const resolveWith = (value: ChatTurnEnd) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(limit);
        if (usageTimer) clearTimeout(usageTimer);
        resolve({ value, textSeen });
        if (over) teardown();
      };
      const teardown = () => { stopListening(); stopWaitingClose(); if (killTimer) clearTimeout(killTimer); if (turn.halt === halt) turn.halt = null; drainedNow(); };
      const interrupt = () => { if (turnId) void rpc.request('turn/interrupt', { threadId: thread.id, turnId }, grace).catch(() => {}); };
      /** Asks Codex to stop this turn; ends the whole process tree when it has not stopped in time. */
      const halt = () => {
        if (halting || over) return;
        halting = true;
        stopOutput = reader.output;
        interrupt();
        killTimer = setTimeout(() => {
          if (over) return;
          over = true;
          this.block.server.kill();
          resolveWith(turn.stopping ? { ok: true, output: stopOutput ?? reader.output, stopped: true } : { ok: false, failure: codexFailure('Codex 没有停下，已结束它的进程。', 'other') });
          teardown();
        }, grace);
        killTimer.unref?.();
      };
      turn.halt = halt;
      const limit = setTimeout(() => { resolveWith({ ok: false, failure: codexFailure('Codex 这一轮太久没有结束，已停止。（timed out）', 'network') }); halt(); }, this.block.seams.turnTimeoutMs ?? 300_000);
      limit.unref?.();
      const succeed = () => resolveWith(usage ? { ok: true, output: reader.output, stopped: false, usage } : { ok: true, output: reader.output, stopped: false });
      const stopListening = rpc.listen(message => {
        const facts = reader.read(message.method, message.params, message.request);
        if (facts.usage) { usage = facts.usage; if (waitingUsage) { succeed(); return; } }
        if (over) return;
        if (facts.toolWanted !== undefined) {
          // Said honestly; the board stops the turn and closes the conversation. The Codex turn is interrupted either way.
          if (!resolved && !quiet()) sink.toolWanted(facts.toolWanted);
          resolveWith(unsafe(CODEX_BOARD_WORDS.toolWanted));
          halt();
          return;
        }
        if (facts.notice) notice = facts.notice;
        if (facts.noticeKind) noticeKind = facts.noticeKind;
        const finished = facts.completed || facts.interrupted || facts.failed;
        if (!finished) {
          if (resolved || halting) return;
          if (facts.answered && !quiet()) sink.answered();
          if (facts.delta) {
            textSeen = true;
            if (reader.output.length > CODEX_MAX_OUTPUT) { resolveWith({ ok: false, failure: codexFailure('Codex 的回复太长，已停止。', 'other') }); halt(); return; }
            if (!quiet()) sink.delta(facts.delta);
          }
          return;
        }
        over = true;
        if (killTimer) clearTimeout(killTimer);
        if (resolved) { teardown(); return; }
        if (turn.stopping) resolveWith({ ok: true, output: stopOutput ?? reader.output, stopped: true });
        else if (facts.completed) {
          if (facts.answered && !quiet()) sink.answered();
          // The usage may come right behind the end (the same batch, or the next one): a moment for it, never invented.
          if (usage) succeed();
          else { waitingUsage = true; usageTimer = setTimeout(succeed, 50); usageTimer.unref?.(); return; }
        } else if (facts.interrupted) resolveWith({ ok: false, failure: codexFailure(`${notice}\nCodex 停下了这一轮。`, 'other') });
        else {
          const text = `${facts.failed!.text}\n${notice}`;
          resolveWith({ ok: false, failure: codexFailure(text, facts.failed!.kind ?? noticeKind ?? classifyCodexFailure(text)) });
        }
        teardown();
      });
      const stopWaitingClose = rpc.whenClosed(error => {
        if (over) return;
        over = true;
        resolveWith(turn.stopping ? { ok: true, output: stopOutput ?? reader.output, stopped: true } : { ok: false, failure: codexFailure(`${notice}\n${error.message}`) });
        teardown();
      });
      rpc.request('turn/start', codexTurnStart(thread.id, words, images, model, effort)).then(answer => {
        const id = (answer as { turn?: { id?: unknown } } | null)?.turn?.id;
        turnId = typeof id === 'string' ? id : null;
        if (halting && !over) interrupt();
      }).catch(error => {
        if (over) return;
        over = true;
        resolveWith({ ok: false, failure: codexFailure(error instanceof Error ? error.message : String(error)) });
        teardown();
      });
    });
  }

  stopTurn(): boolean {
    const turn = this.running;
    if (!turn || turn.finished || turn.cancelled) return false;
    turn.stopping = true;
    turn.halt?.();
    return true;
  }

  close(): void {
    this.alive = false;
    const turn = this.running;
    if (turn) { turn.cancelled = true; turn.halt?.(); this.running = null; }
    else this.dropThread();
  }
}

/** The chat block, with the app's ways to warm it and end it. */
export interface CodexChatSlot extends ChatSlot {
  engine(options: ChatEngineOptions): ChatEngine;
  /** Starts the app-server and keeps a thread warm for the model her chat would run (`saved`: the settings' chat model). */
  warm(saved?: string): Promise<void>;
  /** Ends the app-server's process tree (the app quitting). The next turn starts a new one. */
  shutdown(): void;
}

/** The Codex block on both sockets, over one app-server: `chat` for her chat, `small` for the small calls. */
export function createCodexBlock(seams: CodexChatSlotSeams = {}): { chat: CodexChatSlot; small: ChatSlot; server: CodexAppServer } {
  const block = new CodexBlock(seams);
  const base = { agent: CODEX_AGENT, firstResponseMs: seams.firstResponseMs ?? CODEX_FIRST_RESPONSE_MS, help: CODEX_HELP, words: CODEX_BOARD_WORDS };
  const chat: CodexChatSlot = Object.freeze({
    ...base,
    async open(options: ChatOpenOptions): Promise<ChatLine> { return new CodexChatLine(block, options, 'chat'); },
    engine: (options: ChatEngineOptions) => codexChatEngine(chat, { warm: saved => block.warm(saved), shutdown: () => block.server.kill(), takeNotice: () => block.memory.takeNotice() }, options),
    warm: (saved = '') => block.warm(saved),
    shutdown: () => block.server.kill(),
  });
  const small: ChatSlot = Object.freeze({ ...base, async open(options: ChatOpenOptions): Promise<ChatLine> { return new CodexChatLine(block, options, 'small'); } });
  return { chat, small, server: block.server };
}

/** The chat block alone (the contract suites and the measure take this). */
export function createCodexChatSlot(seams: CodexChatSlotSeams = {}): CodexChatSlot { return createCodexBlock(seams).chat; }

const shared = createCodexBlock();
/** The blocks this edition plugs into the chat and small-call sockets (electron/brain/edition-blocks.ts, small-call/codex.ts). */
export const codexChatSlot: CodexChatSlot = shared.chat;
export const codexSmallCallSlot: ChatSlot = shared.small;
