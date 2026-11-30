// I-246 step 2: the board's own checks on the chat socket. They hold for every implementation (contract.ts), whatever it does itself:
//   1. a start report that lists any tool (or does not say) is not let through: the turn fails and the conversation closes;
//   2. no text before a clean start report has been seen in this conversation;
//   3. a turn in which the other side says it wants a tool stops, and so does the conversation; nothing after it reaches the app;
//   4. a turn ends exactly once; output after its end, after the user stopped it, or after the conversation closed is dropped;
//   5. a turn with no answer at all within the slot's first-answer limit (plus BOARD_DEADLINE_GRACE_MS) ends as `network`;
//   6. an end the board cannot read, or an empty reply, is never a success; a failure kind outside the known ones becomes `other`.
// guardLine() puts them around any ChatLine. The Claude Code implementation's own turn runners (claude-process.ts, claude.ts
// streamClaude) run every turn through the same ChatTurnWatch as a second line behind their own checks (handbook/brain-interface.md
// 1-4 to 1-6): the board only ever adds a stop.
import { CLAUDE_FAILURE_KINDS } from '../../../shared/brain/claude-failure';
import type { ChatConversation, ChatFailure, ChatLine, ChatSlot, ChatSlotWords, ChatStartReport, ChatTurnEnd, ChatTurnInput, ChatTurnSink, ChatUsage } from './contract';

/** The board's first-answer deadline is the slot's limit plus this: an implementation that checks the limit itself stops first. */
export const BOARD_DEADLINE_GRACE_MS = 1_000;

/** Why the board stopped a turn. All but `no-answer` are safety stops. */
export type BoardStop = 'tools-at-start' | 'no-start-report' | 'tool-wanted' | 'no-answer';
export const unsafeStop = (why: BoardStop | null): boolean => why !== null && why !== 'no-answer';

/** What one piece of the other side's output says, in the board's terms (an implementation's translation of its own events). */
export interface ChatFacts {
  report?: ChatStartReport;
  answered?: boolean;
  toolWanted?: string;
}

export interface BoardTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
const realTimers: BoardTimers = {
  set: (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A start report the board lets through: it said what it can use, and that is nothing. */
export function cleanStartReport(report: ChatStartReport | null | undefined): boolean {
  return !!report && Array.isArray(report.tools) && report.tools.length === 0;
}

/** The board's view of one conversation: whether a clean start report was seen, and the safety stop that ended it. */
export class ChatBoardGuard {
  private clean = false;
  private done: BoardStop | null = null;
  private readonly timers: BoardTimers;
  constructor(options: { timers?: BoardTimers } = {}) { this.timers = options.timers ?? realTimers; }

  /** The safety stop that ended this conversation (no turn is let through after it), or null. */
  get stopped(): BoardStop | null { return this.done; }
  /** A clean start report was seen (and no safety stop since). */
  get reported(): boolean { return this.clean && !this.done; }

  /** One turn. `deadlineMs`: the first-answer deadline once start() is called (null: none); `onDeadline` runs once when it passes unanswered. */
  turn(deadlineMs: number | null, onDeadline: () => void = () => {}): ChatTurnWatch {
    return new ChatTurnWatch(this, this.timers, deadlineMs, onDeadline);
  }

  /** Facts seen while no turn is live (an interrupted turn still draining): a tool still ends the conversation. */
  see(facts: ChatFacts): BoardStop | null {
    if (facts.report) { const why = this.judge(facts.report); if (why) return why; }
    if (facts.toolWanted !== undefined) return this.stop('tool-wanted');
    return null;
  }

  /** @internal */ judge(report: ChatStartReport): BoardStop | null {
    if (this.done) return this.done;
    if (!report || report.tools === null || !Array.isArray(report.tools)) return this.stop('no-start-report');
    if (report.tools.length) return this.stop('tools-at-start');
    this.clean = true;
    return null;
  }
  /** @internal */ stop(why: BoardStop): BoardStop {
    if (unsafeStop(why)) { this.clean = false; this.done ??= why; }
    return why;
  }
}

/** The board's watch over one turn. Owners act on what its methods return (synchronously: nothing late slips through meanwhile). */
export class ChatTurnWatch {
  private ended = false;
  private answeredYet = false;
  private stoppingNow = false;
  private timer: unknown = null;
  private shown = '';
  /** The board's verdict for this turn, once it has one. */
  verdict: BoardStop | null = null;

  constructor(private readonly guard: ChatBoardGuard, private readonly timers: BoardTimers, private readonly deadlineMs: number | null,
    private readonly onDeadline: () => void) {}

  /** Still running (end() not called yet). */
  get open(): boolean { return !this.ended; }
  /** Every piece of text the board let through, in order. */
  get text(): string { return this.shown; }

  /** The turn's message is on its way: the first-answer deadline starts now (time spent waiting before it does not count). */
  start(): void {
    if (this.ended || this.timer !== null || this.deadlineMs === null) return;
    this.timer = this.timers.set(() => {
      this.timer = null;
      if (this.ended || this.answeredYet || this.stoppingNow || this.verdict) return;
      this.verdict = 'no-answer';
      this.onDeadline();
    }, this.deadlineMs);
  }

  report(report: ChatStartReport): BoardStop | null { return this.decide(this.guard.judge(report)); }
  answered(): void { this.answeredYet = true; }
  toolWanted(_what: string): BoardStop { return this.decide(this.guard.stop('tool-wanted'))!; }
  /** A stop was asked for (the user kept talking): the first-answer deadline no longer applies, the implementation has its own grace. */
  stopping(): void { this.stoppingNow = true; }

  /** A piece of text: true when it may reach the app. False after the end, after a verdict, or before a clean start report (a verdict). */
  delta(text: string): boolean {
    if (this.ended || this.verdict) return false;
    if (!this.guard.reported) { this.decide(this.guard.stop(this.guard.stopped ?? 'no-start-report')); return false; }
    this.answeredYet = true;
    this.shown += text;
    return true;
  }

  /** All facts of one event, in the order report, tool, answer. Returns this turn's verdict (a new one or an earlier one), or null. */
  see(facts: ChatFacts): BoardStop | null {
    if (facts.report) this.report(facts.report);
    if (facts.toolWanted !== undefined) this.toolWanted(facts.toolWanted);
    if (facts.answered) this.answered();
    return this.verdict;
  }

  /** The turn ends: true the first time only (one turn completes once), and the deadline is cleared. */
  end(): boolean {
    if (this.ended) return false;
    this.ended = true;
    if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null; }
    return true;
  }

  private decide(why: BoardStop | null): BoardStop | null {
    if (why && !this.verdict) this.verdict = why;
    return why;
  }
}

/** The board's failure for a stop, in the slot's words. */
export function boardFailure(words: ChatSlotWords, why: BoardStop): ChatFailure {
  if (why === 'no-answer') return { kind: 'network', message: words.noAnswer, detail: '', unsafe: false };
  const message = why === 'tools-at-start' ? words.toolsAtStart : why === 'tool-wanted' ? words.toolWanted : words.noStartReport;
  return { kind: 'other', message, detail: '', unsafe: true };
}

const KINDS: ReadonlySet<string> = new Set(CLAUDE_FAILURE_KINDS);

/**
 * The numbers of a usage report the board passes on: each a finite count of at least zero (or null when it was not one), and null as a
 * whole when nothing in it is a number. A report is never invented: no field becomes 0 because it was missing.
 */
export function cleanUsage(value: unknown): ChatUsage | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const count = (field: unknown): number | null => typeof field === 'number' && Number.isFinite(field) && field >= 0 ? field : null;
  const usage: ChatUsage = { inputTokens: count(raw.inputTokens), outputTokens: count(raw.outputTokens), cacheWriteTokens: count(raw.cacheWriteTokens),
    cacheReadTokens: count(raw.cacheReadTokens), costUsd: count(raw.costUsd) };
  return Object.values(usage).some(field => field !== null) ? usage : null;
}

/**
 * What the app is told about a turn an implementation ended with `end`. The text is what the board let through (not what the
 * implementation says it said); a success with nothing in it, or an end the board cannot read, is not a success.
 */
export function checkedEnd(end: unknown, shown: string, words: ChatSlotWords): ChatTurnEnd {
  const value = end && typeof end === 'object' ? end as Record<string, unknown> : null;
  if (value?.ok === true) {
    const stopped = value.stopped === true;
    if (!stopped && !shown.trim()) return { ok: false, failure: { kind: 'other', message: words.empty, detail: '', unsafe: false, incident: 'empty' } };
    // I-246 step 4: what it cost, only for a turn that finished cleanly; a stopped turn's is not known (never reported as zeros).
    const usage = stopped ? null : cleanUsage(value.usage);
    return usage ? { ok: true, output: shown, stopped, usage } : { ok: true, output: shown, stopped };
  }
  const failure = value?.ok === false && value.failure && typeof value.failure === 'object' ? value.failure as Record<string, unknown> : {};
  const incident = failure.incident === 'refusal' || failure.incident === 'empty' ? failure.incident : undefined;
  return { ok: false, failure: {
    kind: typeof failure.kind === 'string' && KINDS.has(failure.kind) ? failure.kind as ChatFailure['kind'] : 'other',
    message: typeof failure.message === 'string' ? failure.message.slice(0, 2000) : '',
    detail: typeof failure.detail === 'string' ? failure.detail.slice(0, 2000) : '',
    unsafe: failure.unsafe === true,
    ...(incident ? { incident } : {}),
  } };
}

/** The board around an implementation's conversation: what the app uses. */
export function guardLine(slot: Pick<ChatSlot, 'firstResponseMs' | 'words'>, line: ChatLine, options: { timers?: BoardTimers } = {}): ChatConversation {
  return new GuardedConversation(slot, line, new ChatBoardGuard(options));
}

class GuardedConversation implements ChatConversation {
  private current: { watch: ChatTurnWatch; abandon(error: Error): void } | null = null;
  private closed = false;
  report: ChatStartReport | null = null;

  constructor(private readonly slot: Pick<ChatSlot, 'firstResponseMs' | 'words'>, private readonly line: ChatLine, private readonly guard: ChatBoardGuard) {}

  get alive(): boolean { return !this.closed && !this.guard.stopped && this.line.alive; }
  get busy(): boolean { return this.current !== null; }

  turn(input: ChatTurnInput, signal: AbortSignal, onDelta: (text: string) => void): Promise<ChatTurnEnd> {
    if (signal.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error('已停止。'));
    if (!this.alive) return Promise.reject(new Error('这段聊天已经结束。'));
    if (this.current) return Promise.reject(new Error('上一轮还没结束。'));
    return new Promise<ChatTurnEnd>((resolve, reject) => {
      const words = this.slot.words;
      const watch = this.guard.turn(Math.max(0, this.slot.firstResponseMs) + BOARD_DEADLINE_GRACE_MS, () => stop('no-answer'));
      const done = () => { signal.removeEventListener('abort', onAbort); if (this.current === entry) this.current = null; };
      // The turn ends first (with the board's failure), then the conversation; a late safety fact still closes the conversation.
      const stop = (why: BoardStop) => {
        const first = watch.end();
        if (first) { done(); resolve({ ok: false, failure: boardFailure(words, why) }); }
        if (unsafeStop(why) || (first && why === 'no-answer')) this.end();
      };
      const onAbort = () => { if (!watch.end()) return; done(); reject(signal.reason instanceof Error ? signal.reason : new Error('已停止。')); };
      const entry = { watch, abandon: (error: Error) => { if (!watch.end()) return; done(); reject(error); } };
      const sink: ChatTurnSink = {
        report: report => { if (watch.open) this.report = report; const why = watch.report(report); if (why) stop(why); },
        answered: () => watch.answered(),
        delta: text => {
          if (typeof text !== 'string') return;
          if (watch.delta(text)) { try { onDelta(text); } catch { /* The app's own business; never the turn's. */ } }
          else if (watch.verdict) stop(watch.verdict);
        },
        toolWanted: what => stop(watch.toolWanted(String(what))),
        end: value => {
          if (!watch.end()) return; // ended already (a second end, or one after a stop or a close): dropped
          const checked = checkedEnd(value, watch.text, words);
          done();
          resolve(checked);
          if (!checked.ok && checked.failure.unsafe) this.end(); // the implementation's own safety stop: the conversation ends too
        },
      };
      this.current = entry;
      signal.addEventListener('abort', onAbort, { once: true });
      watch.start();
      try { this.line.send(input, sink, signal); }
      catch (error) { sink.end({ ok: false, failure: { kind: 'other', message: error instanceof Error ? error.message : String(error), detail: '', unsafe: false } }); }
    });
  }

  stopTurn(): boolean {
    const current = this.current;
    if (!current || !current.watch.open) return false;
    current.watch.stopping();
    return this.line.stopTurn();
  }

  close(): void {
    this.end();
  }

  /** The conversation ends: a running turn is dropped (its late output too), the implementation's line is closed. */
  private end(): void {
    const first = !this.closed;
    this.closed = true;
    this.current?.abandon(new Error('这段聊天已经结束。'));
    if (first) { try { this.line.close(); } catch { /* Closed already. */ } }
  }
}
