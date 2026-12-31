// I-246 step 4: the small-call socket's public page (README.md in this folder). Every one-off model call of the app goes through
// smallCall(): it runs on the block the edition file plugs in (`slots.smallCalls`) and hands each call's usage to the one outlet
// (../turn-usage.ts). The callers keep the signature they had with streamClaude, so the Claude Code edition behaves exactly as before.
import { EDITION, type Edition } from '../../../shared/foundation/edition.mjs';
import { CLAUDE_SYSTEM_PROMPT, noteClaudeCall } from '../claude';
import { chatUsageFromClaude, claudeUsageFromChat } from '../chat-slot/claude-code/usage';
import type { ChatUsage } from '../chat-slot/contract';
import { ChatSlotFailureError, runOneTurn } from '../chat-slot/one-turn';
import { reportTurnUsage } from '../turn-usage';
import { claudeSmallCalls } from './claude-code';
import { EDITION_SMALL_CALL_BLOCKS } from '../edition-blocks';
import type { SmallCallBlock, SmallCallLimits, SmallCallRunner, SmallCallTask, SmallCallUsage } from './contract';

export type { SmallCallBlock, SmallCallLimits, SmallCallRunner, SmallCallTask, SmallCallUsage } from './contract';
export { claudeSmallCalls } from './claude-code';

/** What a block that cannot see says when a call carries a picture (nothing was sent). */
export const SMALL_CALL_NO_PICTURES = '这一版的小调用看不了图，这次没有发出去。';
/** A one-off call is capped like streamClaude's (120 s) unless the caller says otherwise. */
export const SMALL_CALL_OVERALL_MS = 120_000;

/**
 * The blocks in this build, by agent id: the Claude Code one, an edition's own (../edition-blocks.ts), and any a test provides. Built when
 * first asked, never at import (as agent-program/index.ts reads its table): an edition block that imports brain modules from
 * edition-blocks.ts would otherwise meet this file half-loaded (an import-order trap gem met first, 2026-11-28).
 */
let table: Map<string, SmallCallBlock> | null = null;
const blocks = () => table ??= new Map<string, SmallCallBlock>([[claudeSmallCalls.agent, claudeSmallCalls], ...EDITION_SMALL_CALL_BLOCKS.map(block => [block.agent, block] as const)]);

/** Adds a block for another agent (an edition's own, or a test's). Once per agent; exactly one of `run` and `slot`. */
export function provideSmallCalls(block: SmallCallBlock): void {
  if (blocks().has(block.agent)) throw new Error(`小调用插口已经有这块实现：${block.agent}`);
  if (!block.run === !block.slot) throw new Error('小调用的一块要么自己跑（run），要么是一段聊天的样子（slot），只能选一个。');
  blocks().set(block.agent, Object.freeze({ ...block }));
}

/** The block plugged into the small-call socket for `edition` (this one by default). Throws when this build has none for its agent. */
export function pluggedSmallCalls(edition: Edition = EDITION): SmallCallBlock {
  const block = blocks().get(edition.slots.smallCalls);
  if (!block) throw new Error(`小调用插口接的是 ${edition.slots.smallCalls}，这一版没有这块实现。`);
  return block;
}

/** Whether the plugged block keeps a warm process for one fixed system prompt (the reactions' judge); false when none is plugged. */
export function smallCallsKeepWarm(edition: Edition = EDITION): boolean {
  try { return pluggedSmallCalls(edition).keepsWarm; } catch { return false; }
}

/**
 * One small call on the plugged block, streamClaude's signature: text arrives through `emit('delta', …)`, the promise resolves with what
 * the call cost (null when not known) or rejects with the failure. Every call's usage goes to the outlet once, null when it did not
 * finish cleanly.
 */
export async function smallCall(task: SmallCallTask, signal: AbortSignal, emit: Parameters<SmallCallRunner>[2], binaryOverride?: string,
  leadingArgs: readonly string[] = [], limits: SmallCallLimits = {}): Promise<SmallCallUsage | null> {
  let usage: ChatUsage | null = null;
  try {
    const block = pluggedSmallCalls();
    if (block.run) {
      refusePictures(block, task);
      const result = await block.run(task, signal, emit, binaryOverride, leadingArgs, limits);
      usage = chatUsageFromClaude(result);
      return result;
    }
    usage = await slotCall(block, task, signal, emit, limits);
    return claudeUsageFromChat(usage);
  } finally { reportTurnUsage('small', usage); }
}

/** A block that cannot see gets no picture, whichever way it runs: refused before anything is sent (contract.ts SmallCallBlock.pictures). */
function refusePictures(block: SmallCallBlock, task: SmallCallTask): void {
  if ((task.imageDataUrls ?? []).length && !block.pictures) throw new ChatSlotFailureError({ kind: 'other', message: SMALL_CALL_NO_PICTURES, detail: '', unsafe: false });
}

/** A call on a conversation-shaped block: checked like streamClaude checks its task, then one turn with the board around it. */
async function slotCall(block: SmallCallBlock, task: SmallCallTask, signal: AbortSignal, emit: Parameters<SmallCallRunner>[2],
  limits: SmallCallLimits): Promise<ChatUsage | null> {
  if (task.kind !== 'chat' || task.writable) throw new Error('小调用只支持无工具的普通调用。');
  signal.throwIfAborted();
  refusePictures(block, task);
  const called = noteClaudeCall(); // her background notes wait while any model call runs (claudeCallsInFlight)
  try {
    const result = await runOneTurn(block.slot!, { model: task.model, systemPrompt: task.systemPrompt ?? CLAUDE_SYSTEM_PROMPT, ...(task.effort ? { effort: task.effort } : {}) },
      () => ({ text: task.prompt, ...((task.imageDataUrls ?? []).length ? { images: [...task.imageDataUrls!] } : {}) }), signal,
      text => emit('delta', text), { overallTimeoutMs: limits.overallTimeoutMs ?? SMALL_CALL_OVERALL_MS, ...(limits.idleTimeoutMs ? { idleTimeoutMs: limits.idleTimeoutMs } : {}) });
    return result.stopped ? null : result.usage;
  } finally { called(); }
}
