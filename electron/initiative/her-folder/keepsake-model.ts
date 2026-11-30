import os from 'node:os';
import { smallCall, type ClaudeTask, type ClaudeUsage } from '../../brain';
import { KEEPSAKE_SYSTEM_PROMPT, KEEPSAKE_SYSTEM_PROMPT_RELAXED } from './keepsake-prompt';
import { herVoiceRelaxed } from '../../../shared/voice';
import type { OwnTimeUsage } from '../../../shared/initiative/own-time';

/**
 * I-050 第 2 步, brain interface (docs/claude/brain-interface.md): the keepsake's one Claude call lives here. One tool-less call with the
 * user's chat model (the "聊天模型" setting; empty = Opus (I-222): she who plays the character is the one
 * who writes the gift), its own system prompt, no session and no history. The text comes back as the answer; the parse is in keepsake-prompt.ts.
 * I-247 step 2: the call also hands back what it cost (her own time's ledger needs it), and a text that runs past `maxChars` stops the
 * call there (her own time's per-piece cap): nothing more is spent, and the half text is not used.
 */
export type KeepsakeStream = (task: ClaudeTask, signal: AbortSignal, emit: (type: string, text: string) => void) => Promise<ClaudeUsage | null>;
const MAX_TEXT = 16_000;

/** The answer, what it cost (null when not known: stopped part way, failed, nothing reported) and whether it ran past the cap. */
export interface KeepsakeAnswer { text: string; usage: OwnTimeUsage | null; overflow: boolean }

export function ownTimeUsage(usage: ClaudeUsage | null | undefined): OwnTimeUsage | null {
  if (!usage) return null;
  return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheWriteTokens: usage.cacheCreationInputTokens, cacheReadTokens: usage.cacheReadInputTokens, costUsd: usage.costUsd };
}

/** `model`: the chat model setting as stored ('' is Opus, like every chat turn: I-222). Overlong output stops the call and is invalid (''). */
export async function keepsakeCall(prompt: string, model: string, signal: AbortSignal, stream: KeepsakeStream = smallCall, maxChars = MAX_TEXT): Promise<KeepsakeAnswer> {
  let text = '', overflow = false, usage: ClaudeUsage | null = null;
  const cap = Math.max(1, Math.min(MAX_TEXT, maxChars)), stop = new AbortController();
  const relay = () => stop.abort();
  if (signal.aborted) stop.abort(); else signal.addEventListener('abort', relay, { once: true });
  try {
    usage = await stream({ kind: 'chat', model, workingDirectory: os.tmpdir(), writable: false, prompt, imageDataUrls: [], systemPrompt: herVoiceRelaxed() ? KEEPSAKE_SYSTEM_PROMPT_RELAXED : KEEPSAKE_SYSTEM_PROMPT }, stop.signal, (type, value) => {
      if (type !== 'delta' || overflow) return;
      if (text.length + value.length > cap) { overflow = true; stop.abort(); return; }
      text += value;
    });
  } catch (error) {
    if (!overflow) throw error;
  } finally { signal.removeEventListener('abort', relay); }
  return overflow ? { text: '', usage: null, overflow: true } : { text, usage: ownTimeUsage(usage), overflow: false };
}

/** The text only (the special-day path and older callers). */
export async function keepsakeWithClaude(prompt: string, model: string, signal: AbortSignal, stream: KeepsakeStream = smallCall): Promise<string> {
  return (await keepsakeCall(prompt, model, signal, stream)).text;
}
