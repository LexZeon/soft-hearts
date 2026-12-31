// I-287 step 0: one real model call for the her-day tools, through the app's own small-call socket (the same path the inner loop
// and the diary use: the user's own Claude Code, tool-less, in an empty temporary folder). Nothing is read from or written to an app
// profile. Every call is counted in the ledger first (lib/ledger.ts); the caller decides what is small and what is chat.
import os from 'node:os';
import { smallCall, type ClaudeUsage } from '../../../electron/brain';
import { reserve, type Batch, type CallKind } from './ledger';

export interface CallResult { text: string; usage: ClaudeUsage | null; ms: number }
export class CallBudgetError extends Error { constructor(kind: CallKind, batch: string) { super(`批次 ${batch} 的${kind === 'small' ? '小' : '聊天'}模型调用次数用完了，没有再调用。`); } }

/** `model`: a tier alias of the Claude edition ('haiku', 'opus' ...). `system`: the call's own system prompt when it has one. */
export async function callModel(request: { batch: Batch; kind: CallKind; label: string; model: string; prompt: string; system?: string; timeoutMs?: number }): Promise<CallResult> {
  if (!reserve(request.kind, request.label, request.batch)) throw new CallBudgetError(request.kind, request.batch.name);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? 150_000);
  let text = '';
  const started = performance.now();
  try {
    const usage = await smallCall({ kind: 'chat', model: request.model, workingDirectory: os.tmpdir(), writable: false, prompt: request.prompt,
      ...(request.system ? { systemPrompt: request.system } : {}) }, controller.signal, (type, value) => { if (type === 'delta') text += value; });
    return { text, usage, ms: Math.round(performance.now() - started) };
  } finally { clearTimeout(timer); }
}
