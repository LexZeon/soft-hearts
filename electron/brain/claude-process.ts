import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { StreamEvent } from '../../shared/brain/stream-event';
import { CLAUDE_EMPTY_MESSAGE, CLAUDE_FIRST_RESPONSE_TIMEOUT_MS, CLAUDE_REFUSED_MESSAGE, ClaudeStreamReader, claudeArguments, claudeEnvironment, claudeFailure, terminateClaude, type ClaudeUsage } from './claude';
import { claudeBoardMessage, claudeOfflineDetail } from './claude';
import { BOARD_DEADLINE_GRACE_MS, ChatBoardGuard, unsafeStop, type ChatTurnWatch } from './chat-slot/board';
import { claudeStreamFacts } from './chat-slot/claude-code/facts';
import { withLaunchEnvironment } from './chat-slot/launch';
import { quietStartProblem, refuseQuiet } from './claude-quiet';
import { ClaudeLead } from './claude-lead';
import type { ReplyIncident } from '../../shared/brain/chat-incident';
import { withoutModelNotice } from '../../shared/brain/claude-model';
import { PROFILE_FOLDER } from '../profile';
import { CLAUDE_START_GATE, claudeStartGate, ClaudeStartPausedError, type ClaudeGatePass, type ClaudeStartGate } from './claude-start-gate';
import { launchClaude, type ClaudeChild, type ClaudeLaunch } from './claude-launch';
import { noteStreamKind } from './claude-stream-kinds';
import { ASSISTANT_NAME, ASSISTANT_CLI_NAME } from '../../shared/foundation/assistant-name';

type Emit = (type: StreamEvent['type'], text: string) => void;

/**
 * Why a turn failed. Only 'crash' (the process died or its pipe broke before
 * the turn finished) may be retried on a fresh process, and only when nothing
 * was shown yet. 'unsafe' is a safety stop (tools/MCP reported, tool use, no
 * isolation report) and is never retried.
 */
export type ClaudeTurnFailure = 'crash' | 'unsafe' | 'failed' | 'timeout' | 'closed';
export class ClaudeTurnError extends Error {
  /**
   * `detail`: the raw failure text behind `message`, for classification only (shared/brain/claude-failure.ts); never displayed.
   * `incident`: the model refused, or answered with nothing (shared/brain/chat-incident.ts); the chat then fails quietly.
   */
  constructor(message: string, readonly kind: ClaudeTurnFailure, readonly detail = '', readonly incident?: ReplyIncident) { super(message); }
}

export interface ClaudeProcessOptions {
  binary: string;
  /** Test seam only: arguments before Claude Code's own (tests run a script through node). The app never sets it. */
  binaryArgs?: readonly string[];
  /** I-246 shared pieces: the chat slot's own plain variables (chat-slot/launch.ts ChatLaunch.env; never a key). The Claude Code block has none. */
  launchEnv?: Readonly<Record<string, string>>;
  /** The mod that leaves Claude Code's own context lines out (claude-quiet/index.ts), from the chat slot's launch; unset: `--safe-mode` as before. */
  quietFolder?: string;
  /** Her chat: Claude Code's own lines go to a first message of the app's, not behind the user's first words (claude-lead.ts). Not needed with `quietFolder`. */
  lead?: boolean;
  model: string;
  systemPrompt: string;
  turnTimeoutMs?: number;
  /** X2: a turn that gets no answer at all within this window ends as offline (CLAUDE_FIRST_RESPONSE_TIMEOUT_MS). */
  firstResponseTimeoutMs?: number;
  /** How long an interrupted turn may take to send its closing result before the process is killed. */
  interruptGraceMs?: number;
  /**
   * Test seam only: how Claude Code is started. The app always uses launchClaude (claude-launch/: from a worker thread, never holding the
   * main thread; through a harness's hook when the smoke or pretrial installed one).
   */
  spawn?: ClaudeLaunch;
  /**
   * Prewarm (docs/claude/2026-11-15-prewarm-restart.md): run in this existing folder instead of a new one, so the request opens with the
   * same working-directory announcement as the process that owns the folder (Claude Code's prompt cache is per directory). A borrowed
   * folder is never removed by this process; its owner removes it.
   */
  directory?: string;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Test seam only: the start gate (I-202, claude-start-gate.ts). The app always uses the shared one. */
  gate?: ClaudeStartGate;
  /**
   * Asked once more right before the process is launched, after the start gate let it go (docs/claude/, the 2026-11-27 packaged smoke record).
   * False: its owner has no use for it any more (the paid prewarm's throwaway process whose spare took a turn or died while it waited at
   * the gate), so nothing is launched and the start fails with 'closed'. Without it, the process is always launched.
   */
  wanted?: () => boolean;
  /**
   * I-246 step 2 (chat-slot/claude-code/slot.ts): told every stream event, after this process has handled it, so the chat socket's
   * line can report it to the board. Never changes what this process does; a throw is ignored.
   */
  observe?: (event: Record<string, unknown>) => void;
}

/** How a turn ended. `superseded`: stopped early by supersede(); `output` is what Claude streamed before it stopped. */
export interface ClaudeTurnResult { output: string; superseded: boolean }
/** Optional per-turn hooks. `firstOutput`: the model has started its answer (the turn's first content block event), so the prompt was read. */
export interface ClaudeTurnHooks { firstOutput?(): void }

interface Turn {
  reader: ClaudeStreamReader;
  live: boolean;
  hooks?: ClaudeTurnHooks;
  /** firstOutput has been called (or there is none to call). */
  output: boolean;
  /** supersede() asked Claude Code to stop this turn and it did not refuse. */
  superseding: boolean;
  settle(error: Error | null, result?: ClaudeTurnResult): void;
  timer: unknown;
  /** X2: the first-response window. */
  stall: unknown;
  /** I-202: the message is written (false while the turn waits at the start gate). */
  written: boolean;
  /** I-202: the start gate's pass this turn holds until its first answer (null once answered, released, or before it was granted). */
  pass: ClaudeGatePass | null;
  /** I-246 step 2: the board's watch over this turn (chat-slot/board.ts), the second line behind the reader. */
  watch: ChatTurnWatch;
}

const defaultTimers = {
  set: (callback: () => void, ms: number) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * One long-lived `claude -p --input-format stream-json` process with the same
 * isolation flags, environment and empty folder as the per-message path. Turns
 * are strictly sequential: a user message is written only when the previous
 * turn's `result` has been read (or the process is gone), so every output
 * event belongs to exactly one turn. Claude Code reports `system/init` for
 * every turn; each one is checked again.
 *
 * Cancelling a turn stops its output at once (late deltas are dropped), sends
 * Claude Code's own stream-json interrupt control request, and drains until the
 * interrupted turn's `result`. If that does not arrive within the grace
 * period, or the CLI rejects the interrupt, the process is killed instead.
 *
 * Superseding a turn (R33, the user kept talking) sends the same interrupt but
 * keeps the turn live: see supersede(). Claude Code 2.1.316 never merges a user
 * message written mid-turn into that turn (it queues it as a whole new turn),
 * so the app never writes one; this is how a reply makes room for an addition.
 * A process still starting gets the grace once it is up (see awaitStop()).
 */
export class ClaudeChatProcess {
  readonly model: string;
  /** A clean init has been seen in this process. */
  verified = false;
  /** User messages written to this process (including interrupted ones). */
  turnsStarted = 0;
  /** Numbers only: the token usage of the last turn that finished with a `result` (null before, or when Claude Code reported none). */
  lastUsage: ClaudeUsage | null = null;
  /** The model id Claude Code's latest init event reported (diagnostic only: the journal's first-char line; never used to decide anything). */
  reportedModel: string | null = null;
  private readonly child: ClaudeChild;
  private readonly timers: NonNullable<ClaudeProcessOptions['timers']>;
  private turn: Turn | null = null;
  private draining: { request: string; done: () => void } | null = null;
  private drained: Promise<void> = Promise.resolve();
  /** An outstanding supersede interrupt; the next user message waits for its control_response. */
  private control: { request: string; turn: Turn; done: () => void; answered: boolean } | null = null;
  private controlled: Promise<void> = Promise.resolve();
  private closed = false;
  /** A line has come out of this process: it is up and reads what is written to it. */
  private heard = false;
  /** The limit on an interrupt nobody has answered yet (at most one is out at a time). */
  private stopTimer: unknown = null;
  private exited = false;
  private stderr = '';
  private buffer = '';
  private spawnError: NodeJS.ErrnoException | null = null;
  /** Unknown stream kinds already journaled for this process (claude-stream-kinds.ts), shared by every turn's reader. */
  private readonly kinds = new Set<string>();
  private readonly gate: ClaudeStartGate;
  /** The first message of the app's own, before any turn (claude-lead.ts); null: none. */
  private readonly lead: ClaudeLead | null;
  /** I-246 step 2: the board's view of this conversation (chat-slot/board.ts): a clean start report seen, a safety stop. */
  private readonly board: ChatBoardGuard;
  /**
   * I-202: the pass this process was started under. Cold, it holds the gate while the process starts (at most idleHoldMs while no turn
   * comes); the first turn takes it over (renewed to the full hold). Null once handed over, released, or when the process closed.
   */
  private startPass: ClaudeGatePass | null;

  static async start(options: ClaudeProcessOptions): Promise<ClaudeChatProcess> {
    // I-202: after the app starts or a long quiet stretch, one Claude Code process at a time until one has answered (claude-start-gate.ts).
    let pass: ClaudeGatePass;
    try { pass = await (options.gate ?? claudeStartGate).enter({ holdMs: CLAUDE_START_GATE.idleHoldMs }); }
    catch (error) { throw gateError(error); }
    try {
      const root = path.join(os.tmpdir(), PROFILE_FOLDER, 'claude-chat');
      await mkdir(root, { recursive: true, mode: 0o700 });
      // The gate and the folder were waited for: a process its owner let go of meanwhile is not launched at all.
      if (options.wanted && !options.wanted()) throw new ClaudeTurnError('这个进程已不需要。', 'closed'); // never shown: its owner catches it
      // An empty, throwaway folder: nothing for Claude Code to discover or read.
      const directory = options.directory ?? await mkdtemp(path.join(root, 'session-'));
      return new ClaudeChatProcess(options, directory, !!options.directory, pass);
    } catch (error) { pass.release(); throw error; }
  }

  private constructor(private readonly options: ClaudeProcessOptions, private readonly directory: string, private readonly borrowed = false,
    pass: ClaudeGatePass | null = null) {
    this.model = options.model;
    this.gate = options.gate ?? claudeStartGate;
    this.startPass = pass;
    this.timers = options.timers ?? defaultTimers;
    this.board = new ChatBoardGuard({ timers: this.timers });
    this.child = (options.spawn ?? launchClaude)(options.binary, [...(options.binaryArgs ?? []), ...claudeArguments({ model: options.model }, options.systemPrompt, options.quietFolder)], {
      cwd: directory, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: withLaunchEnvironment(claudeEnvironment(), options.launchEnv),
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.data(chunk));
    this.child.stderr.on('data', (chunk: string) => { this.stderr = (this.stderr + chunk).slice(-8000); });
    this.child.stdin.on('error', () => this.close('crash'));
    this.child.once('error', error => { this.spawnError = error as NodeJS.ErrnoException; this.close('crash'); });
    this.child.once('close', () => {
      if (this.buffer.trim()) this.line(this.buffer);
      this.buffer = '';
      this.exited = true;
      this.close('crash');
      if (!this.borrowed) void rm(this.directory, { recursive: true, force: true }).catch(() => {});
    });
    this.lead = ClaudeLead.begin(options.lead && !options.quietFolder, { write: lines => this.send(lines), giveUp: () => this.close('crash'), timers: this.timers });
  }

  /** The folder this process runs in (see ClaudeProcessOptions.directory). */
  get folder(): string { return this.directory; }

  /** Usable for another turn (not closed, not currently in a turn). Draining counts as busy until it settles. */
  get alive(): boolean { return !this.closed; }
  get busy(): boolean { return !!this.turn || !!this.draining || !!this.control; }

  /**
   * Resolves once an interrupted turn has drained and any supersede interrupt
   * has been answered (or the process is gone): only then may the next user
   * message be written, so a late interrupt can never land on it.
   */
  settled(): Promise<void> { return Promise.all([this.drained, this.controlled]).then(() => {}); }

  /**
   * Writes one stream-json user message and resolves with the turn's text.
   * Deltas go to `emit` only while the turn is live; an abort rejects at once.
   */
  async run(input: string, signal: AbortSignal, emit: Emit): Promise<string> {
    return (await this.runTurn(input, signal, emit)).output;
  }

  /**
   * R33: stops the live turn early because the user added to the same utterance.
   * Sends Claude Code's own interrupt control request, but unlike a cancel the
   * turn stays live: everything Claude streamed before it stopped (including
   * text already in the pipe) is still delivered, because Claude Code keeps it
   * in its context with "[Request interrupted by user]", and the screen must
   * agree with what Claude knows it said. runTurn() then resolves with
   * `superseded: true` and that partial output. If the turn had already
   * finished when Claude Code read the interrupt, it resolves normally
   * (`superseded: false`); an interrupt on an idle process does nothing (both
   * checked on 2.1.316). At most one request per turn; false when there is no
   * live turn to stop. If Claude Code accepts but sends no result within the
   * grace period, the process is killed like a cancel that is not answered.
   */
  supersede(): boolean {
    const turn = this.turn;
    if (!turn || !turn.written || !turn.live || turn.superseding || this.closed || this.draining || this.control) return false;
    const request = `supersede-${randomUUID()}`;
    let done!: () => void;
    this.controlled = new Promise<void>(resolve => { done = resolve; });
    const control = { request, turn, done, answered: false };
    this.control = control;
    this.awaitStop();
    turn.superseding = true;
    turn.watch.stopping(); // the grace above guards it now, as the first-response window does not
    if (!this.write(JSON.stringify({ type: 'control_request', request_id: request, request: { subtype: 'interrupt' } }) + '\n')) {
      this.close('crash');
      return false;
    }
    return true;
  }

  /** run(), also telling whether supersede() stopped the turn early. */
  runTurn(input: string, signal: AbortSignal, emit: Emit, hooks?: ClaudeTurnHooks): Promise<ClaudeTurnResult> {
    if (this.closed) return Promise.reject(new ClaudeTurnError(`${ASSISTANT_CLI_NAME} 进程已结束。`, 'crash'));
    if (this.busy) return Promise.reject(new ClaudeTurnError(`上一轮 ${ASSISTANT_NAME} 回复还没结束。`, 'failed'));
    if (signal.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('已停止。'));
    // I-202: warm, or this process holds the cold gate: the message goes now, exactly as before. Otherwise it waits at the gate below.
    let granted: ClaudeGatePass | null;
    try { granted = this.turnPass(); } catch (error) { return Promise.reject(gateError(error)); }
    return new Promise<ClaudeTurnResult>((resolve, reject) => {
      let settled = false;
      // Rejecting on abort happens here, synchronously, so the host task ends
      // promptly; the process keeps draining the interrupted turn by itself.
      // A turn still waiting at the start gate wrote nothing: it just ends.
      const onAbort = () => {
        if (!turn.written) { if (this.turn === turn) { this.turn = null; this.turnsStarted--; } } // never written: not one of its turns
        else this.interrupt();
        turn.settle(signal.reason instanceof Error ? signal.reason : new Error('已停止。'));
      };
      // I-246 step 2: the board's deadline is the reader's window plus a grace, so the stall check below always fires first.
      const firstResponseMs = this.options.firstResponseTimeoutMs ?? CLAUDE_FIRST_RESPONSE_TIMEOUT_MS;
      const watch = this.board.turn(firstResponseMs + BOARD_DEADLINE_GRACE_MS, () => {
        if (this.turn === turn && turn.live && !turn.superseding) this.fail(claudeBoardMessage('no-answer'), 'failed', claudeOfflineDetail("no answer within the board's limit"));
      });
      const turn: Turn = {
        reader: new ClaudeStreamReader((type, text) => { if (turn.live && (type !== 'delta' || turn.watch.delta(text))) emit(type, text); }, { verified: this.verified, kinds: this.kinds }),
        live: true,
        ...(hooks ? { hooks } : {}),
        output: !hooks?.firstOutput,
        superseding: false,
        timer: null,
        stall: null,
        written: false,
        pass: null,
        watch,
        settle: (error, result) => {
          if (settled || !turn.watch.end()) return; // one turn completes once (and the board's deadline goes with it)
          settled = true;
          turn.live = false;
          this.timers.clear(turn.timer);
          this.timers.clear(turn.stall);
          signal.removeEventListener('abort', onAbort);
          settleGate(turn, error, result);
          if (error) reject(error); else resolve(result ?? { output: '', superseded: false });
        },
      };
      this.turn = turn;
      this.turnsStarted++;
      // Writes the message; the turn's limits start here, so time spent waiting at the start gate does not count against them.
      const begin = (pass: ClaudeGatePass) => {
        turn.pass = pass;
        turn.written = true;
        turn.timer = this.timers.set(() => {
          turn.settle(new ClaudeTurnError(`${ASSISTANT_NAME} 回复超时，已停止。`, 'timeout'));
          this.close('timeout');
        }, this.options.turnTimeoutMs ?? 120_000);
        // X2: offline Claude Code retries silently for minutes; no answer at all in this window is "offline".
        // A 'failed' turn, not 'timeout': two timeouts would degrade the warm session for the whole run.
        const firstResponseMs = this.options.firstResponseTimeoutMs ?? CLAUDE_FIRST_RESPONSE_TIMEOUT_MS;
        turn.stall = this.timers.set(() => {
          if (this.turn !== turn || !turn.live || turn.superseding || !turn.reader.noResponse(firstResponseMs)) return;
          this.fail(turn.reader.failure, 'failed', turn.reader.failureDetail);
        }, firstResponseMs);
        turn.watch.start();
        if (!this.write(input)) turn.settle(new ClaudeTurnError(`${ASSISTANT_CLI_NAME} 进程已结束。`, 'crash'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      if (granted) { begin(granted); return; }
      // Cold, and another process holds the gate: wait until it has answered (everyone goes) or let go (the next one goes alone).
      this.gate.enter({ signal }).then(pass => {
        if (this.turn !== turn || settled || this.closed) { pass.release(); return; }
        begin(pass);
      }, error => {
        if (this.turn === turn) this.turn = null;
        turn.settle(gateError(error));
      });
    });
  }

  /** I-202: the pass for a turn about to start: the process's own cold hold (renewed), a warm pass, or null (wait). Throws while paused. */
  private turnPass(): ClaudeGatePass | null {
    const start = this.startPass;
    this.startPass = null;
    if (start?.holding) { start.renew(); return start; }
    return this.gate.enterNow();
  }

  /** Ends the process for good. Any live turn fails with `kind`. */
  close(kind: ClaudeTurnFailure = 'closed'): void {
    const turn = this.turn;
    this.turn = null;
    if (turn?.live) turn.settle(this.closeError(kind));
    // I-202: a process that ends before any turn lets go of the gate (a crash's text may say the login is gone).
    const start = this.startPass;
    this.startPass = null;
    start?.failed(kind === 'crash' ? this.stderr.trim() : '');
    this.finishDrain();
    this.finishControl();
    if (this.closed) return;
    this.closed = true;
    this.lead?.closed(kind === 'crash');
    try { this.child.stdin.end(); } catch { /* Already closed. */ }
    terminateClaude(this.child, () => this.exited);
  }

  private closeError(kind: ClaudeTurnFailure): Error {
    if (this.spawnError?.code === 'ENOENT')
      return new ClaudeTurnError(`无法启动 ${ASSISTANT_CLI_NAME}，请确认已安装并能在终端运行 claude。`, 'crash');
    if (kind === 'crash') {
      const detail = withoutModelNotice(this.stderr).trim();
      return new ClaudeTurnError(detail ? claudeFailure(detail) : `${ASSISTANT_CLI_NAME} 意外退出，已停止。`, 'crash', detail.slice(0, 2000));
    }
    if (kind === 'timeout') return new ClaudeTurnError(`${ASSISTANT_NAME} 回复超时，已停止。`, 'timeout');
    return new ClaudeTurnError('这轮聊天所属的角色或对话已改变。', kind);
  }

  private interrupt(): void {
    const turn = this.turn;
    if (!turn || this.closed || this.draining) return;
    turn.live = false;
    let done!: () => void;
    this.drained = new Promise<void>(resolve => { done = resolve; });
    // A supersede interrupt for this turn is already on its way: never send a
    // second one (it could reach Claude Code after the turn ended). Drain on it.
    const sent = this.control?.turn === turn ? this.control.request : null;
    const request = sent ?? `interrupt-${randomUUID()}`;
    this.draining = { request, done };
    this.awaitStop();
    if (sent) return;
    if (!this.write(JSON.stringify({ type: 'control_request', request_id: request, request: { subtype: 'interrupt' } }) + '\n'))
      this.close('closed');
  }

  /**
   * The limit for an interrupt just sent. A process still starting cannot answer a supersede before it is up; it used to be killed
   * after the same three seconds, which lost the sentence added in a call while Claude Code was slow to start (2026-12-21). Until its
   * first line only the first-response limit holds; that line starts the grace. A cancel keeps the short grace: nothing waits on it.
   */
  private awaitStop(): void {
    this.clearStop();
    const grace = this.options.interruptGraceMs ?? 3_000;
    const limit = this.heard || this.draining ? grace : Math.max(grace, this.options.firstResponseTimeoutMs ?? CLAUDE_FIRST_RESPONSE_TIMEOUT_MS);
    this.stopTimer = this.timers.set(() => this.stopExpired(limit), limit);
  }
  private stopExpired(limit: number): void {
    const { control, turn } = this;
    if (control && !this.draining && turn !== control.turn) this.finishControl(); // the turn is over; only the answer to the interrupt is missing
    else if (control && !this.draining && turn && !this.heard && turn.reader.noResponse(limit)) this.fail(turn.reader.failure, 'failed', turn.reader.failureDetail); // never came up
    else if (control || this.draining) this.close('closed');
  }
  private stopAnswered(): void {
    if (this.control || this.draining) return; // the other half of the same interrupt still waits under this limit
    this.clearStop();
  }
  private clearStop(): void {
    if (this.stopTimer !== null) this.timers.clear(this.stopTimer);
    this.stopTimer = null;
  }

  private finishDrain(): void {
    const draining = this.draining;
    if (!draining) return;
    this.draining = null;
    this.stopAnswered();
    draining.done();
  }

  private finishControl(): void {
    const control = this.control;
    if (!control) return;
    this.control = null;
    this.stopAnswered();
    control.done();
  }

  private write(line: string): boolean {
    if (this.lead?.pending && !this.closed) { this.lead.hold(line); return true; }
    return this.send(line);
  }

  private send(line: string): boolean {
    if (this.closed || this.child.stdin.destroyed || !this.child.stdin.writable) return false;
    try { this.child.stdin.write(line); return true; } catch { return false; }
  }

  private data(chunk: string): void {
    this.buffer += chunk;
    let boundary: number;
    while ((boundary = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 1);
      this.line(line);
    }
    if (this.buffer.length > 2_000_000) this.fail(`${ASSISTANT_NAME} 返回的数据过大。`, 'failed');
  }

  private fail(message: string, kind: ClaudeTurnFailure, detail = ''): void {
    const turn = this.turn;
    this.turn = null;
    turn?.settle(new ClaudeTurnError(message, kind, detail));
    this.close(kind);
  }

  private line(line: string): void {
    if (!line.trim()) return;
    if (line.length > 2_000_000) { this.fail(`${ASSISTANT_NAME} 返回的数据过大。`, 'failed'); return; }
    let event: Record<string, any>;
    try { event = JSON.parse(line); } catch { return; }
    if (!event || typeof event !== 'object') return;
    noteStreamKind(this.kinds, event); // Also between turns, where no reader sees it (type and subtype only).
    if (!this.heard) { this.heard = true; if (this.control && !this.draining) this.awaitStop(); }
    try { this.event(event); }
    finally { if (this.options.observe) { try { this.options.observe(event); } catch { /* A listener never affects the process. */ } } }
  }

  /** One event of the stream, read in order (line() parses it, and tells `observe` once this is done). */
  private event(event: Record<string, any>): void {
    if (this.lead?.pending) {
      // Nothing of the lead reaches a turn. Its start report is checked like any other: a tool in it ends the process.
      const why = this.board.see(claudeStreamFacts(event));
      if (unsafeStop(why)) this.fail(claudeBoardMessage(why!), 'unsafe'); else this.lead.event(event);
      return;
    }
    if (event.type === 'control_response') {
      const response = event.response ?? {};
      const control = this.control;
      if (control && response.request_id === control.request) {
        // Refused: the turn simply runs to its own end. Accepted: done once its
        // turn has ended too (until then the grace timer guards the result).
        if (response.subtype !== 'success') control.turn.superseding = false;
        control.answered = true;
        if (response.subtype !== 'success' || this.turn !== control.turn) this.finishControl();
      }
      if (this.draining && response.request_id === this.draining.request && response.subtype !== 'success') this.close('closed');
      return;
    }
    // A turn still waiting at the start gate has written nothing, so it owns no output either.
    const turn = this.turn?.written ? this.turn : null;
    // Started with our mod, and something else is loaded too: gone before a word is shown ('crash': the session asks a fresh process once, with `--safe-mode`).
    if (this.options.quietFolder && quietStartProblem(event)) { refuseQuiet(); this.fail(`${ASSISTANT_CLI_NAME} 进程已结束。`, 'crash'); return; }
    if (event.type === 'stream_event') this.lead?.answered();
    if (turn?.pass && event.type === 'stream_event') { const pass = turn.pass; turn.pass = null; pass.answered(); } // I-202: the login works
    if (!turn) {
      // Output with no turn to own it means the stream is out of step: stop.
      if (['stream_event', 'assistant', 'result'].includes(event.type)) this.close('closed');
      return;
    }
    if (this.draining) {
      // Everything until the interrupted turn's result belongs to that turn and
      // is dropped (the turn is no longer live, so no text is shown). It is still
      // checked like a live turn: a tool report in an init, or a tool-use block in
      // a stream event or message, ends the process instead of letting it serve
      // another turn (X-087).
      if (event.type === 'result') { this.turn = null; this.finishDrain(); this.turnEnded(turn); return; }
      if (turn.reader.consumeEvent(event) === 'stop' && turn.reader.unsafe) this.close('unsafe');
      else if (unsafeStop(this.board.see(claudeStreamFacts(event)))) this.close('unsafe'); // the board's second line
      return;
    }
    if (event.type === 'result' && turn.superseding && event.subtype !== 'success') {
      // Stopped by supersede(): Claude Code keeps what it streamed (and knows it
      // was interrupted); the caller gets exactly that, possibly nothing.
      this.turn = null;
      this.turnEnded(turn);
      turn.settle(null, { output: turn.reader.output, superseded: true });
      return;
    }
    const verdict = turn.reader.consumeEvent(event);
    const board = turn.watch.see(claudeStreamFacts(event)); // I-246 step 2: the board sees what the reader saw
    if (turn.reader.initialized) this.verified = true;
    if (turn.reader.model !== null) this.reportedModel = turn.reader.model;
    if (!turn.output && verdict !== 'stop' && event.type === 'stream_event' && ['content_block_start', 'content_block_delta'].includes(event.event?.type)) {
      turn.output = true;
      try { turn.hooks?.firstOutput?.(); } catch { /* A hook never affects the turn. */ }
    }
    if (verdict === 'stop') {
      this.fail(turn.reader.failure || `${ASSISTANT_CLI_NAME} 未能完成回复。`, turn.reader.unsafe ? 'unsafe' : 'failed', turn.reader.failureDetail);
      return;
    }
    // The board's second line: a stop the reader did not make (it never has to, while the reader's own checks stand).
    if (board) { this.fail(claudeBoardMessage(board), unsafeStop(board) ? 'unsafe' : 'failed'); return; }
    if (event.type !== 'result') return;
    this.turn = null;
    this.lastUsage = turn.reader.usage;
    this.turnEnded(turn);
    if (turn.reader.refused) {
      // The model refused this reply. Whatever it printed instead (a notice, a partial text) is not shown as an answer;
      // the process stays alive; whether its conversation goes on with it is the session layer's to say (claude-session.ts, I-134 step 4).
      turn.settle(new ClaudeTurnError(CLAUDE_REFUSED_MESSAGE, 'failed', '', 'refusal'));
      return;
    }
    if (!turn.reader.output.trim()) {
      // The same: the turn ended whole and in step, she only said nothing (docs/claude/2026-11-14-i134-new-chat-core.md: neither closes the process).
      turn.settle(new ClaudeTurnError(CLAUDE_EMPTY_MESSAGE, 'failed', '', 'empty'));
      return;
    }
    // A supersede that arrived after Claude Code had finished: the full reply stands.
    turn.settle(null, { output: turn.reader.output, superseded: false });
  }

  /** A turn's result was read: an answered supersede interrupt for it is now fully done. */
  private turnEnded(turn: Turn): void {
    if (this.control?.turn === turn && this.control.answered) this.finishControl();
  }
}

/** I-202: during the login-lost pause a start or a turn fails with the text a lost login gives, so the user sees today's outage line. */
function gateError(error: unknown): Error {
  if (error instanceof ClaudeStartPausedError) return new ClaudeTurnError(claudeFailure(error.detail), 'failed', error.detail);
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * I-202: a turn ended while it still held its gate pass (no streaming event came). A finished answer counts as answered; a failure
 * passes its raw text on (a lost login starts the pause); a stop, a change of context or an interrupted turn only lets go.
 */
function settleGate(turn: Turn, error: Error | null, result: ClaudeTurnResult | undefined): void {
  const pass = turn.pass;
  turn.pass = null;
  if (!pass) return;
  if (!error) { if (result && !result.superseded && result.output.trim()) pass.answered(); else pass.release(); return; }
  if (error instanceof ClaudeTurnError && error.kind !== 'closed') pass.failed(error.detail);
  else pass.release();
}
