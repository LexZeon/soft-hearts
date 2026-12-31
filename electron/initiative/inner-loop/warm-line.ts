import { chatLaunchOr, launchEnvOption, chatUsageFromClaude, claudeInput, lastAnswer, leadingArguments, noteClaudeCall, reportTurnUsage, type ChatUsage, type ClaudeUsage } from '../../brain';
import { ClaudeChatProcess, type ClaudeProcessOptions, type ClaudeTurnResult } from '../../brain';
import type { StreamEvent } from '../../../shared/brain';
import { INNER_LOOP_MODEL } from './model';

/**
 * A small, tool-less Claude call that is kept ready ("warm") for one fixed system prompt (I-037 reactions, docs/claude/
 * 2026-11-07-reactions-warm-haiku.md). Brain interface (docs/claude/brain-interface.md): the process, its arguments and the
 * model tier stay in this module.
 *
 * Why: starting `claude -p` costs about 1.2 s of CPU over ~2.5 s on the user's ARM machine; started next to her reply it made her
 * first character ~0.5 s slower (A/B 2026-11-06). A warm process pays that start while nothing else runs, so a call during her
 * reply is just a request.
 *
 * - One long-lived `claude -p --input-format stream-json` process (ClaudeChatProcess: the same isolation flags, empty folder and
 *   per-turn checks as her chat; no tools). Calls are sequential; an aborted call drains before the next one is written.
 * - It counts as ready only knobs.bootMs after it was started (Claude Code prints nothing until its first message, so the boot
 *   is timed). Not ready: the caller must not rely on it for a call made beside her reply.
 * - Starting, retiring and rebuilding happen only in check(), which runs on its own timer and does nothing while busy() (her
 *   reply is running) — never at the moment the user sends a message. want() asks for a process; nothing starts until then.
 * - Retired (closed at the next quiet check, a fresh one started) after maxTurns calls or maxChars characters, so each call's
 *   context stays short; closed after idleMs unused (and not started again until the next want()); closed after a failed call.
 * - With `whose`, a process hears one character's calls only: what was asked for one stays in its context, and an answer about another would
 *   be written with it in sight (2026-12-27: what the user told one came back in the reason for another one's mood, and so in her prompt).
 *   A call for anybody else is refused (the caller makes its own one-off call), and the process is retired once another one is in front.
 * - stop(): closed and not wanted (the feature was switched off). dispose(): stopped for good (app quit).
 */
export interface WarmProcess {
  readonly alive: boolean;
  readonly busy: boolean;
  settled(): Promise<void>;
  runTurn(input: string, signal: AbortSignal, emit: (type: StreamEvent['type'], text: string) => void): Promise<ClaudeTurnResult>;
  close(kind?: 'closed'): void;
  /** I-246 step 4: the numbers of the last turn that finished (ClaudeChatProcess.lastUsage); a stand-in may leave it out. */
  readonly lastUsage?: ClaudeUsage | null;
}

export interface WarmLineTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }

export interface WarmLineOptions {
  /** The fixed system prompt (read when a process starts; a different one retires the process). */
  systemPrompt(): string;
  /** May a process exist now (the feature is on, the companion is shown, Claude is reachable)? Checked before every start. */
  allowed(): boolean;
  /** The character in front now (null: none). Given: the process is hers alone. */
  whose?(): string | null;
  /** Something heavier is running now (her reply): nothing starts or retires during it. */
  busy?(): boolean;
  model?: string;
  binary?(): Promise<string>;
  /** Test seam only: arguments before Claude Code's own (tests run a script through node). */
  binaryArgs?: readonly string[];
  /** Test seam: start a process (default ClaudeChatProcess.start). */
  startProcess?(options: ClaudeProcessOptions): Promise<WarmProcess>;
  bootMs?: number;
  idleMs?: number;
  maxTurns?: number;
  maxChars?: number;
  /** How often a wanted, missing (or retiring) process is checked again. */
  retryMs?: number;
  /** Failed starts or calls in a row before it only tries again every againMs, until a call succeeds or want(reset) is called. */
  maxFailures?: number;
  againMs?: number;
  turnTimeoutMs?: number;
  clock?(): number;
  timers?: WarmLineTimers;
  log?(line: string): void;
}

/** Defaults (knobs in docs/claude/2026-11-07-reactions-warm-haiku.md). */
export interface WarmLineLimits {
  readonly bootMs: number; readonly idleMs: number; readonly maxTurns: number; readonly maxChars: number; readonly retryMs: number;
  readonly maxFailures: number; readonly againMs: number; readonly frontMs: number; readonly turnTimeoutMs: number; readonly maxText: number;
}
export const WARM_LINE_DEFAULTS: WarmLineLimits = Object.freeze({
  bootMs: 4_000,
  /** As her chat's own process (electron/brain/claude-session.ts CLAUDE_SESSION_IDLE_MS). */
  idleMs: 10 * 60_000,
  maxTurns: 8,
  maxChars: 40_000,
  retryMs: 5_000,
  maxFailures: 3,
  againMs: 10 * 60_000,
  /** After a change of character: her process is made while the user is still typing. */
  frontMs: 250,
  /** Longer than the longest wait of its callers (the danger reading: REACTION_KNOBS.dangerTimeoutMs, 30 s), so theirs ends a call and the process lives; at 20 s it was closed under them. */
  turnTimeoutMs: 35_000,
  maxText: 2_000,
});

interface Held { process: WarmProcess; system: string; /** Whose calls it has heard (null: none yet). */ whose: string | null; startedAt: number; lastUsed: number; turns: number; chars: number; retiring: boolean; /** It has heard something the user has deleted since: no further call goes into it. */ stale?: boolean; calling: boolean }

const defaultTimers: WarmLineTimers = {
  set: (callback, ms) => { const handle = setTimeout(callback, ms); handle.unref?.(); return handle; },
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class WarmLine {
  private held: Held | null = null;
  private starting: Promise<void> | null = null;
  private wanted = false;
  private failures = 0;
  private failedAt = 0;
  private timer: unknown = null;
  private disposed = false;
  private readonly timers: WarmLineTimers;
  private readonly clock: () => number;
  private readonly limits: WarmLineLimits;
  /** Counts for tests and the resource probe. */
  readonly stats = { started: 0, closed: 0, calls: 0, failed: 0, retired: 0, idle: 0 };

  constructor(private readonly options: WarmLineOptions) {
    this.timers = options.timers ?? defaultTimers;
    this.clock = options.clock ?? Date.now;
    this.limits = { ...WARM_LINE_DEFAULTS, ...Object.fromEntries(Object.entries({ bootMs: options.bootMs, idleMs: options.idleMs, maxTurns: options.maxTurns,
      maxChars: options.maxChars, retryMs: options.retryMs, maxFailures: options.maxFailures, againMs: options.againMs, turnTimeoutMs: options.turnTimeoutMs })
      .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))) };
  }

  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }

  /** A process is held, booted, not retiring, for this system prompt: a call now costs no process start. */
  get ready(): boolean {
    const held = this.held;
    return !!held && held.process.alive && !held.retiring && this.clock() - held.startedAt >= this.limits.bootMs
      && held.system === this.safe(() => this.options.systemPrompt(), '') && this.hers(held);
  }
  /** A process is held and alive (maybe still booting or due to retire): usable for a call that does not race her first character. */
  get alive(): boolean { const held = this.held; return !!held && held.process.alive && held.system === this.safe(() => this.options.systemPrompt(), '') && this.hers(held); }
  /** `alive`, and a call about this character may go to it. */
  takes(whose: string | null | undefined): boolean { return this.alive && (!this.options.whose || (typeof whose === 'string' && whose === this.front())); }
  private front(): string | null { return this.safe(() => this.options.whose?.() ?? null, null); }
  private hers(held: Held): boolean { return !held.stale && (!this.options.whose || held.whose === null || held.whose === this.front()); }
  /** A call runs on the held process now (I-098: the mood book's step waits for the reactions' call; electron/brain/speak-only/route.ts). */
  get calling(): boolean { return this.held?.calling === true; }
  /** A process exists or is starting (for tests and the quit check). */
  get holding(): boolean { return !!this.held || !!this.starting; }
  /** Calls made on the process held now (0 when none; for the A/B and the resource probe). */
  get heldTurns(): number { return this.held?.turns ?? 0; }

  /** Ask for a process: one is started at the next quiet check (delayMs later, at the earliest). `reset` forgets earlier failures. */
  want(delayMs = this.limits.retryMs, reset = false): void {
    if (this.disposed) return;
    this.wanted = true;
    if (reset) this.failures = 0;
    this.schedule(delayMs);
  }

  /** One call on the warm process, about `whose`. Rejects when there is none, or it is another one's (the caller then makes its own one-off call). */
  async ask(prompt: string, signal: AbortSignal, whose?: string | null): Promise<string> {
    const held = this.held;
    if (!held || !held.process.alive || held.stale || this.disposed || (this.options.whose && !this.takes(whose))) throw new Error('没有待命的进程。');
    // Calls are one at a time (the reactions abort the older call before the next message's call starts).
    if (held.calling) throw new Error('待命的进程正忙。');
    signal.throwIfAborted();
    held.calling = true;
    if (this.options.whose) held.whose = whose!;
    held.lastUsed = this.clock();
    const callEnded = noteClaudeCall(); // other background model calls (I-021 notes) wait while this one runs
    let usage: ChatUsage | null = null; // I-246 step 4: a small call's usage goes to the one outlet, null unless it finished cleanly
    try {
      // A call the caller stopped may still be draining: the next one waits for it (bounded by the process's interrupt grace).
      await held.process.settled();
      signal.throwIfAborted();
      if (this.held !== held || !held.process.alive) throw new Error('待命的进程已结束。');
      const line = claudeInput({ prompt, imageDataUrls: [] });
      held.turns++;
      held.chars += prompt.length;
      this.stats.calls++;
      let text = '', overflow = false;
      const result = await held.process.runTurn(line, signal, (type, value) => {
        if (type !== 'delta' || overflow) return;
        if (text.length + value.length > WARM_LINE_DEFAULTS.maxText) { overflow = true; return; }
        text += value;
      });
      held.chars += result.output.length;
      this.failures = 0;
      usage = result.superseded ? null : chatUsageFromClaude(held.process.lastUsage);
      return overflow ? '' : lastAnswer(text);
    } catch (error) {
      if (!signal.aborted) {
        // Anything but the caller's own stop: this process is not trusted again; a fresh one is started when quiet.
        this.stats.failed++;
        this.failed();
        if (this.held === held) this.drop('failed');
      }
      throw error;
    } finally {
      callEnded();
      reportTurnUsage('small', usage);
      held.calling = false;
      held.lastUsed = this.clock();
      if (this.held === held && (held.turns >= this.limits.maxTurns || held.chars >= this.limits.maxChars)) held.retiring = true;
      this.schedule(this.limits.retryMs);
    }
  }

  private failed(): void { this.failures++; this.failedAt = this.clock(); }

  /** The user deleted something it may have heard: it closes as soon as nothing runs on it, and no call goes into it meanwhile. A fresh one follows. */
  forget(): void {
    const held = this.held;
    if (!held || (!held.turns && !held.calling)) return; // it has heard nothing
    held.stale = true;
    if (held.calling || held.process.busy) return; // the quiet check closes it
    this.stats.retired++;
    this.drop('forgotten');
    if (this.wanted) this.schedule(this.limits.retryMs);
  }

  /** Another character is in front: the last one's process is replaced now, not at the next look (up to half a minute later). One that has heard nothing is hers too. */
  frontChanged(): void {
    if (this.wanted && this.held && !this.hers(this.held)) this.schedule(this.limits.frontMs);
  }

  /** Switched off: close now, start nothing until want(). */
  stop(): void {
    this.wanted = false;
    this.clearTimer();
    this.drop('stopped');
  }

  /** App quit: closed for good. */
  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
  }

  /** The quiet check (normally on its own timer; scripts may call it). */
  check(): void {
    this.timer = null;
    if (this.disposed) return;
    const held = this.held;
    if (held && !held.process.alive) { this.held = null; this.stats.closed++; this.failed(); }
    const now = this.clock();
    if (this.held && !this.held.calling && !this.held.process.busy && now - this.held.lastUsed >= this.limits.idleMs) {
      this.stats.idle++;
      this.drop('idle');
      this.wanted = false;
      return;
    }
    if (this.safe(() => this.options.busy?.() === true, false)) { this.schedule(this.limits.retryMs); return; }
    const current = this.held;
    if (current && !current.calling && !current.process.busy && (current.retiring || current.system !== this.safe(() => this.options.systemPrompt(), current.system) || !this.hers(current))) {
      this.stats.retired++;
      this.drop('retired');
      this.wanted = true;
    }
    if (!this.held && !this.starting && this.wanted && (this.failures < this.limits.maxFailures || now - this.failedAt >= this.limits.againMs) && this.safe(() => this.options.allowed(), false)) this.start();
    if (this.held || this.starting || this.wanted) this.schedule(this.held ? Math.min(this.limits.retryMs * 6, Math.max(this.limits.retryMs, this.limits.idleMs)) : this.limits.retryMs);
  }

  private start(): void {
    const system = this.safe(() => this.options.systemPrompt(), '');
    if (!system) return;
    const starting = (async () => {
      // The chat slot's program (electron/brain/chat-slot/launch.ts), or the test seam's.
      const launch = await chatLaunchOr(this.options.binary), binaryArgs = leadingArguments(launch, this.options.binaryArgs);
      const processOptions: ClaudeProcessOptions = { binary: launch.program, model: this.options.model ?? INNER_LOOP_MODEL, systemPrompt: system,
        turnTimeoutMs: this.limits.turnTimeoutMs, ...(binaryArgs ? { binaryArgs } : {}), ...launchEnvOption(launch),
        ...(this.options.timers ? { timers: this.options.timers } : {}) };
      return (this.options.startProcess ?? ClaudeChatProcess.start)(processOptions);
    })().then(process => {
      if (this.starting === starting) this.starting = null;
      if (this.disposed || !this.wanted || this.held || !this.safe(() => this.options.allowed(), false)) { process.close('closed'); return; }
      const at = this.clock();
      this.held = { process, system, whose: null, startedAt: at, lastUsed: at, turns: 0, chars: 0, retiring: false, calling: false };
      this.stats.started++;
      this.log('warm process started');
    }, () => {
      if (this.starting === starting) this.starting = null;
      this.failed();
    });
    this.starting = starting;
  }

  private drop(reason: string): void {
    const held = this.held;
    this.held = null;
    if (!held) return;
    this.stats.closed++;
    held.process.close('closed');
    this.log(`warm process closed (${reason}) after ${held.turns} call(s)`);
  }

  private schedule(ms: number): void {
    if (this.disposed) return;
    this.clearTimer();
    this.timer = this.timers.set(() => this.check(), Math.max(0, ms));
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private log(line: string): void { try { this.options.log?.(line); } catch { /* Best effort. */ } }
}
