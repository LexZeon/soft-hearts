import os from 'node:os';
import { smallCall, type ClaudeTask, type ClaudeUsage } from '../../brain';
import { INNER_LOOP_SYSTEM_PROMPT, INNER_LOOP_SYSTEM_PROMPT_RELAXED } from '../../../shared/initiative/inner-loop';
import { herVoiceRelaxed } from '../../../shared/voice';
import type { InnerLoopUsage } from './inner-loop';
import { SLOT_AGENTS } from '../../../shared/foundation/edition.mjs';

/**
 * The inner loop always asks the small model; the saved chat model (and its memory scope) is untouched. I-246 step 3: the small-call
 * tiers are the small-call slot's agent's model names in the edition file (haiku and haiku on this edition).
 */
export const INNER_LOOP_MODEL: string = SLOT_AGENTS.smallCalls.models.small;
/** The small-call tier for a quick judgement that carries a picture (feeding, a screen thumbnail, a camera look). */
export const PICTURE_MODEL: string = SLOT_AGENTS.smallCalls.models.picture;
const MAX_TEXT = 2000;

export type InnerLoopStream = (task: ClaudeTask, signal: AbortSignal, emit: (type: string, text: string) => void) => Promise<ClaudeUsage | null>;

export function innerLoopUsage(value: ClaudeUsage | null | undefined): InnerLoopUsage | null {
  if (!value) return null;
  const parts = [value.inputTokens, value.cacheReadInputTokens, value.cacheCreationInputTokens].filter((n): n is number => n !== null);
  return { inputTokens: parts.length ? parts.reduce((sum, n) => sum + n, 0) : null, outputTokens: value.outputTokens, costUsd: value.costUsd };
}

/** One tool-less Claude Code call with the inner loop's own system prompt. Overlong output is just invalid. */
export async function decideWithClaude(prompt: string, signal: AbortSignal, stream: InnerLoopStream = smallCall): Promise<{ text: string; usage: InnerLoopUsage | null }> {
  return quickLineWithClaude(prompt, herVoiceRelaxed() ? INNER_LOOP_SYSTEM_PROMPT_RELAXED : INNER_LOOP_SYSTEM_PROMPT, signal, stream); // I-139: her own opening
}

/**
 * The same small, tool-less call with another short-task system prompt (G1 猜拳's one witty line per match).
 * Brain interface (docs/claude/brain-interface.md): the model tier and the call stay in this module.
 * `imageDataUrls`: pictures that go with the prompt over stdin (屏幕只读大概: one 320×200 thumbnail, electron/senses/screen-glance.ts); none by default.
 */
export async function quickLineWithClaude(prompt: string, systemPrompt: string, signal: AbortSignal, stream: InnerLoopStream = smallCall,
  imageDataUrls: readonly string[] = []): Promise<{ text: string; usage: InnerLoopUsage | null }> {
  let text = '', overflow = false;
  const usage = await stream({ kind: 'chat', model: imageDataUrls.length ? PICTURE_MODEL : INNER_LOOP_MODEL, workingDirectory: os.tmpdir(), writable: false,
    prompt, imageDataUrls: [...imageDataUrls], systemPrompt }, signal, (type, value) => {
    if (type !== 'delta' || overflow) return;
    if (text.length + value.length > MAX_TEXT) { overflow = true; return; }
    text += value;
  });
  return { text: overflow ? '' : text, usage: innerLoopUsage(usage) };
}

/**
 * A chat note (I-021): the same small call at low effort. Left to itself the small model often thought for several seconds first
 * (median 6.4 s and about 1100 output tokens against 2.9 s and 300), and the made-up exam's notes were no better for it.
 */
export async function noteLineWithClaude(prompt: string, systemPrompt: string, signal: AbortSignal, stream: InnerLoopStream = smallCall): Promise<string> {
  return (await quickLineWithClaude(prompt, systemPrompt, signal, (task, ...rest) => stream({ ...task, effort: 'low' }, ...rest))).text;
}
