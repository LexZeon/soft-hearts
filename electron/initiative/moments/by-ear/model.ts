// I-317: the one tool-less small Claude call that reads a sentence (brain interface: docs/claude/brain-interface.md). A process is kept ready with the
// fixed system prompt (the same warm process as the reactions', electron/initiative/inner-loop/warm-line.ts), one sentence each, so no sentence stays in
// a later one's context; with none ready, a process is started for this one call and closed after it.
import { chatLaunchOr, chatUsageFromClaude, claudeInput, ClaudeChatProcess, lastAnswer, launchEnvOption, leadingArguments, noteClaudeCall, reportTurnUsage, type ChatUsage, type ClaudeProcessOptions } from '../../../brain';
import { INNER_LOOP_MODEL } from '../../inner-loop/model';
import { WarmLine, type WarmLineOptions, type WarmProcess } from '../../inner-loop/warm-line';
import { BY_EAR_SYSTEM } from './prompt';

export interface ByEarModelOptions extends Pick<WarmLineOptions, 'binary' | 'binaryArgs' | 'startProcess' | 'busy' | 'log' | 'timers'> {
  allowed(): boolean;
  whose(): string | null;
}

export class ByEarModel {
  readonly warm: WarmLine;

  constructor(private readonly options: ByEarModelOptions) {
    this.warm = new WarmLine({ ...options, systemPrompt: () => BY_EAR_SYSTEM, maxTurns: 1 });
  }

  /** A process is wanted soon: the user is chatting with the switch on. Starting one costs no usage. */
  want(): void { if (!this.warm.holding) this.warm.want(); }
  stop(): void { this.warm.stop(); }
  dispose(): void { this.warm.dispose(); }

  async ask(prompt: string, signal: AbortSignal, whose: string): Promise<string> {
    if (this.warm.takes(whose) && !this.warm.heldTurns && !this.warm.calling) {
      try { return await this.warm.ask(prompt, signal, whose); }
      catch (error) { if (signal.aborted) throw error; /* it died while waiting: one of its own below */ }
    }
    try { return await this.once(prompt, signal); }
    finally { this.warm.want(); }
  }

  private async once(prompt: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    const launch = await chatLaunchOr(this.options.binary), binaryArgs = leadingArguments(launch, this.options.binaryArgs);
    const processOptions: ClaudeProcessOptions = { binary: launch.program, model: INNER_LOOP_MODEL, systemPrompt: BY_EAR_SYSTEM, turnTimeoutMs: 20_000,
      ...(binaryArgs ? { binaryArgs } : {}), ...launchEnvOption(launch) };
    const process: WarmProcess = await (this.options.startProcess ?? ClaudeChatProcess.start)(processOptions);
    const callEnded = noteClaudeCall();
    let usage: ChatUsage | null = null, text = '';
    try {
      signal.throwIfAborted();
      const result = await process.runTurn(claudeInput({ prompt, imageDataUrls: [] }), signal, (type, value) => { if (type === 'delta' && text.length < 4_000) text += value; });
      usage = result.superseded ? null : chatUsageFromClaude(process.lastUsage);
      return lastAnswer(text);
    } finally {
      callEnded();
      reportTurnUsage('small', usage);
      process.close('closed');
    }
  }
}
