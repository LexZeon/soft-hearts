// soft hearts gem: one conversation on one agy process (contract.ts ChatLine). It only reports to the board, in this order:
//   - the start report from agy's init (tool-rules.ts usableTools): at every turn when the init is already in, and again whenever an init
//     arrives (each one is checked by the board). A turn is written to agy only while the conversation is still open after that report.
//   - answered() at agy's first answer step of the turn (its echo of the user's message does not count), delta() for each piece of text;
//   - toolWanted() for any step that is not plain conversation: agy's process ends with its tree at once and nothing more of it is read;
//   - end() once per turn: a success with the turn's usage, or a failure in the contract's kinds (failure.ts). A failed process never
//     serves another turn.
// stopTurn() ends the process too (agy has no per-turn cancel), keeping what was said; close() ends it for good.
import type { ChatLine, ChatTurnEnd, ChatTurnInput, ChatTurnSink, ChatUsage } from '../contract';
import { turnText } from './agent-file';
import { agyFailure, errorStepText, type AgyIdentity } from './failure';
import type { AgyExit } from './process';
import type { AgyEvent, AgySession } from './session';
import { AGY_ERROR_STEP, CONVERSATION_STEPS, usableTools } from './tool-rules';

const MAX_REPLY = 100_000;

/** Per-turn usage from agy's counts, which add up over the process's turns. Fields agy did not report are null. */
export function turnUsage(current: unknown, previous: Record<string, unknown> | null): ChatUsage | null {
  const now = current && typeof current === 'object' ? current as Record<string, unknown> : null;
  if (!now) return null;
  const pick = (key: string): number | null => {
    const value = now[key], before = previous?.[key];
    const base = typeof before === 'number' && Number.isFinite(before) ? before : 0;
    return typeof value === 'number' && Number.isFinite(value) && value >= base ? value - base : null;
  };
  const usage: ChatUsage = { inputTokens: pick('input_tokens'), outputTokens: pick('output_tokens'), cacheWriteTokens: null, cacheReadTokens: pick('cache_read_tokens'), costUsd: null };
  return Object.values(usage).some(value => value !== null) ? usage : null;
}

interface Turn {
  readonly sink: ChatTurnSink;
  inputStep: number | null;
  answered: boolean;
  reply: string;
  held: string;
  done: boolean;
  stopping: boolean;
}

export class AgyLine implements ChatLine {
  private closed = false;
  private turn: Turn | null = null;
  private completed = 0;
  private usage: Record<string, unknown> | null = null;

  constructor(private readonly session: AgySession, private readonly identity: AgyIdentity) {
    session.attach(event => this.event(event), exit => this.exited(exit));
  }

  get alive(): boolean { return !this.closed && this.session.alive; }

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    const turn: Turn = { sink, inputStep: null, answered: false, reply: '', held: '', done: false, stopping: false };
    this.turn = turn;
    signal.addEventListener('abort', () => { if (this.turn === turn) this.retire(); }, { once: true });
    if (this.session.init) this.report(turn);
    if (turn.done || this.closed) return; // the board closed this conversation on the report: nothing is sent
    if (!this.session.alive) { this.exited(this.session.exit ?? { code: null, error: null, stderr: '' }); return; }
    if (!this.session.write(turnText(input))) this.fail(turn, this.session.exit ?? { code: null, error: 'stdin', stderr: '' });
  }

  stopTurn(): boolean {
    const turn = this.turn;
    if (!turn || turn.done) return false;
    turn.stopping = true;
    this.retire();
    this.end(turn, { ok: true, output: turn.reply, stopped: true });
    return true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.retire();
  }

  private retire(): void { this.session.stop(); }

  private report(turn: Turn): void {
    const init = this.session.init!;
    turn.sink.report({ tools: usableTools(init, { agent: this.session.process.agent, deny: this.session.process.deny }), model: init.model });
  }

  private event(event: AgyEvent): void {
    const turn = this.turn;
    if (event.event === 'init') { if (turn && !turn.done) this.report(turn); return; }
    if (event.event === 'step_update') {
      const step = (event.step_update && typeof event.step_update === 'object' ? event.step_update : {}) as Record<string, unknown>;
      const type = typeof step.step_type === 'string' ? step.step_type : '';
      if (type === AGY_ERROR_STEP) {
        this.retire();
        if (turn && !turn.done) this.end(turn, { ok: false, failure: agyFailure(errorStepText(step), this.identity) });
        return;
      }
      if (!CONVERSATION_STEPS.has(type)) {
        // The third line: any step that is not plain conversation is a tool, said honestly; the process ends with its tree at once.
        this.retire();
        const name = typeof step.tool_name === 'string' && /^[\w.-]{1,64}$/.test(step.tool_name) ? step.tool_name : (type.replace(/[^\w.-]/g, '').slice(0, 64) || 'unknown');
        if (turn && !turn.done) turn.sink.toolWanted(name);
        return;
      }
      if (!turn || turn.done) return;
      if (type === 'user_input') { if (step.state === 'DONE' && turn.inputStep === null) turn.inputStep = Number(step.step_index); return; }
      if (type === 'agent_response' && turn.inputStep !== null) {
        this.answer(turn);
        if (typeof step.text_delta === 'string' && step.text_delta) this.text(turn, step.text_delta);
      }
      return;
    }
    if (event.event === 'result') {
      if (!turn || turn.done) return;
      const result = (event.result && typeof event.result === 'object' ? event.result : {}) as Record<string, unknown>;
      // num_turns and usage are totals over this process: an old or repeated result is not this turn's.
      if (Number.isInteger(result.num_turns) && (result.num_turns as number) <= this.completed) return;
      if (Number.isInteger(result.num_turns)) this.completed = result.num_turns as number;
      const usage = turnUsage(result.usage, this.usage);
      if (result.usage && typeof result.usage === 'object') this.usage = result.usage as Record<string, unknown>;
      this.answer(turn);
      if (result.status !== 'SUCCESS') {
        const error = result.error as unknown;
        const reason = typeof error === 'string' ? error : typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : String(result.status ?? 'failed');
        this.retire();
        this.end(turn, { ok: false, failure: agyFailure(`${reason} ${this.session.exit?.stderr ?? ''}`, this.identity) });
        return;
      }
      if (!turn.reply && typeof result.response === 'string') this.text(turn, result.response);
      if (turn.done) return;
      this.end(turn, { ok: true, output: turn.reply, stopped: false, ...(usage ? { usage } : {}) });
    }
  }

  private answer(turn: Turn): void {
    if (turn.answered) return;
    turn.answered = true;
    turn.sink.answered();
  }

  private text(turn: Turn, delta: string): void {
    if (turn.done) return;
    // agy ends every answer with "\n": trailing newlines wait until more text follows; leading space of the reply goes.
    const all = turn.held + delta;
    const tail = /\n*$/.exec(all)!.index;
    let body = all.slice(0, tail);
    turn.held = all.slice(tail);
    if (!turn.reply) body = body.replace(/^\s+/, '');
    if (!body) return;
    if (turn.reply.length + body.length > MAX_REPLY) {
      this.retire();
      this.end(turn, { ok: false, failure: agyFailure('the model returned too much text', this.identity, 'Antigravity 命令行（agy）返回的字太多，已停止。', 'other') });
      return;
    }
    turn.reply += body;
    turn.sink.delta(body);
  }

  private exited(exit: AgyExit): void {
    const turn = this.turn;
    if (!turn || turn.done) return;
    if (turn.stopping) { this.end(turn, { ok: true, output: turn.reply, stopped: true }); return; }
    this.fail(turn, exit);
  }

  private fail(turn: Turn, exit: AgyExit): void {
    this.retire();
    const how = exit.error === 'ENOENT' ? 'agy not found (ENOENT)' : exit.error ? `agy could not run (${exit.error})` : `agy ended (exit code ${exit.code ?? 'unknown'})`;
    this.end(turn, { ok: false, failure: agyFailure(`${how}. ${exit.stderr}`, this.identity, 'Antigravity 命令行（agy）意外退出了。', exit.error === 'ENOENT' ? 'not-found' : undefined) });
  }

  /** The one place a turn ends: exactly once. */
  private end(turn: Turn, end: ChatTurnEnd): void {
    if (turn.done) return;
    turn.done = true;
    if (this.turn === turn) this.turn = null;
    turn.sink.end(end);
  }
}
