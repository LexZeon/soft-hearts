// A Claude stand-in for booting electron/main.ts under node (docs/claude/2026-11-17-isolation-step7.md): everything electron/brain/claude.ts
// exports, except that no Claude Code process ever starts. A chat call answers 「好哒」 (or what the scenario gives) at once (the app's own checks run first: a call
// that is not a plain chat, or asks for tools, is refused exactly as the real one refuses it); finding Claude names a path that is never run.
import { claudeInput, type ClaudeTask, type ClaudeUsage } from '../../../electron/brain/claude';
export * from '../../../electron/brain/claude';

/** Every call the app made, for the test to read. */
export const standInClaudeCalls: { kind: string; writable: boolean; prompt: string; systemPrompt?: string; model?: string }[] = [];
(globalThis as Record<string, unknown>).__softHeartsClaudeCalls = standInClaudeCalls;

export async function findClaude(): Promise<string> { return 'stand-in-claude.exe'; }
export async function streamClaude(task: ClaudeTask, signal: AbortSignal, emit: (type: 'delta' | 'status' | 'thinking', text: string) => void): Promise<ClaudeUsage | null> {
  if (task.kind !== 'chat' || task.writable) throw new Error('Claude 聊天通道只支持无工具的普通聊天。');
  signal.throwIfAborted();
  claudeInput(task);
  standInClaudeCalls.push({ kind: task.kind, writable: task.writable, prompt: task.prompt, systemPrompt: task.systemPrompt, model: task.model });
  // STAND_IN_REPLY_MS: her reply takes a moment, so what runs beside it (F7's small call) gets its turn; the small calls answer at once.
  if (process.env.STAND_IN_REPLY_MS && task.model !== 'haiku') await new Promise(done => setTimeout(done, Number(process.env.STAND_IN_REPLY_MS)));
  await (globalThis as { __standInReplyHeld?: Promise<void> }).__standInReplyHeld; // a scenario may hold her reply until it has done something beside it (same-card.ts)
  emit('delta', (globalThis as { __standInReply?: (prompt: string) => string }).__standInReply?.(task.prompt) ?? '好哒。'); // a scenario may write her reply (said-words.ts)
  return null;
}
