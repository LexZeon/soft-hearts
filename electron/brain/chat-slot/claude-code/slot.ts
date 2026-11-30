// I-246 step 2: the Claude Code block on the chat socket. Today's code behind the contract (../contract.ts), unchanged: a conversation
// is one long-lived ClaudeChatProcess (the same isolation flags, environment, empty folder, start gate and per-turn checks as her chat),
// a turn is one stream-json user message, stopping part way is Claude Code's interrupt (supersede), the program comes from the chat
// slot's launch (../launch.ts). What it adds is the report to the board: every event the process has handled goes through
// claudeStreamFacts to the turn's sink, so the board checks the start report and tool use itself (../board.ts guardLine).
//
// I-246 step 4: her chat on this block is its own engine (`engine` below: the session pool around PersistentClaudeChat, claude-session.ts:
// warm reuse, spares, prewarm, and streamClaude for the per-message path); both run every turn through the board's watch. The
// conversation-shaped side (`open`) is what the contract tests run against (tests/chat-slot-contract.test.ts).
import { failureText } from '../../chat-availability';
import { CLAUDE_BOARD_WORDS, claudeInput } from '../../claude';
import { ClaudeChatProcess, type ClaudeProcessOptions } from '../../claude-process';
import { classifyClaudeFailure } from '../../../../shared/brain/claude-failure';
import type { ChatFailure, ChatLine, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatTurnSink } from '../contract';
import { chatLaunchOr, launchEnvOption, leadingArguments } from '../launch';
import { CLAUDE_CODE_AGENT, CLAUDE_CODE_FIRST_RESPONSE_MS, CLAUDE_CODE_HELP } from './descriptor';
import { claudeStreamFacts } from './facts';
import { chatUsageFromClaude } from './usage';

/** A Claude Code failure (ClaudeTurnError, ClaudeFailureError, any Error) as the contract's ChatFailure: kinds from classifyClaudeFailure. */
export function claudeChatFailure(error: unknown): ChatFailure {
  const value = (error && typeof error === 'object' ? error : {}) as { message?: unknown; detail?: unknown; kind?: unknown; unsafe?: unknown; incident?: unknown };
  const message = typeof value.message === 'string' ? value.message : String(error);
  const detail = typeof value.detail === 'string' ? value.detail.slice(0, 2000) : '';
  const unsafe = value.unsafe === true || value.kind === 'unsafe';
  // The same text the "needs attention" state classifies (chat-availability.ts failureText); a safety stop or a closed turn is `other`.
  const text = failureText(error);
  const incident = value.incident === 'refusal' || value.incident === 'empty' ? value.incident : undefined;
  return { kind: text === null ? 'other' : classifyClaudeFailure(text).kind, message, detail, unsafe, ...(incident ? { incident } : {}) };
}

/** One conversation: a ClaudeChatProcess and the sink of the turn it is running. */
class ClaudeChatLine implements ChatLine {
  private sink: ChatTurnSink | null = null;
  constructor(private readonly process: ClaudeChatProcess) {}

  get alive(): boolean { return this.process.alive; }

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    let line: string;
    try { line = claudeInput({ prompt: input.text, imageDataUrls: [...(input.images ?? [])], ...(input.preface ? { preface: input.preface } : {}) }); }
    catch (error) { sink.end({ ok: false, failure: claudeChatFailure(error) }); return; }
    this.sink = sink;
    this.process.runTurn(line, signal, (type, text) => { if (type === 'delta') sink.delta(text); }).then(
      result => { const usage = result.superseded ? null : chatUsageFromClaude(this.process.lastUsage); // I-246 step 4: a stopped turn's is not known
        sink.end(usage ? { ok: true, output: result.output, stopped: result.superseded, usage } : { ok: true, output: result.output, stopped: result.superseded }); },
      error => { if (!signal.aborted) sink.end({ ok: false, failure: claudeChatFailure(error) }); },
    ).finally(() => { if (this.sink === sink) this.sink = null; });
  }

  /** Every event the process handled, in the board's terms, to the running turn's sink (ClaudeProcessOptions.observe). */
  observe(event: Record<string, unknown>): void {
    const sink = this.sink;
    if (!sink) return;
    const facts = claudeStreamFacts(event);
    if (facts.report) sink.report(facts.report);
    if (facts.toolWanted !== undefined) sink.toolWanted(facts.toolWanted);
    if (facts.answered) sink.answered();
  }

  stopTurn(): boolean { return this.process.supersede(); }
  close(): void { this.process.close('closed'); }
}

/** Test seams of the Claude Code block (the app uses none): how the process starts, its clock, its start gate, its limits. */
export type ClaudeChatSlotSeams = Pick<ClaudeProcessOptions, 'spawn' | 'timers' | 'gate' | 'binaryArgs' | 'firstResponseTimeoutMs' | 'interruptGraceMs' | 'turnTimeoutMs'>
  & { binary?: () => Promise<string> };

export function createClaudeChatSlot(seams: ClaudeChatSlotSeams = {}): ChatSlot {
  const { binary, binaryArgs: ownArgs, ...process } = seams;
  return Object.freeze({
    agent: CLAUDE_CODE_AGENT,
    firstResponseMs: seams.firstResponseTimeoutMs ?? CLAUDE_CODE_FIRST_RESPONSE_MS,
    help: CLAUDE_CODE_HELP,
    words: CLAUDE_BOARD_WORDS,
    async open(options: ChatOpenOptions): Promise<ChatLine> {
      const launch = await chatLaunchOr(binary), binaryArgs = leadingArguments(launch, ownArgs);
      let line: ClaudeChatLine | null = null;
      const started = await ClaudeChatProcess.start({ ...process, binary: launch.program, ...(binaryArgs ? { binaryArgs } : {}), ...launchEnvOption(launch),
        model: options.model, systemPrompt: options.systemPrompt, observe: event => line?.observe(event) });
      return line = new ClaudeChatLine(started);
    },
  });
}

/**
 * The block the app plugs in when the edition's chat slot is Claude Code (electron/wiring/chat-slot-wiring.ts). I-246 step 4: her chat
 * on it is its own engine, the session pool, in engine.ts beside this file, picked by the wiring by agent. This module must not load
 * the session pool: that loads the session prompt, which reads the chat settings when it loads, and the chat settings load the
 * brain's page, which loads this module.
 */
export const claudeChatSlot: ChatSlot = createClaudeChatSlot();
