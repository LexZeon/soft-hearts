import type { ProviderConfig } from '../../shared/foundation/settings';
import { CHAT_MODEL_FOLLOW_CLAUDE_CODE, chatModelArgument } from '../../shared/brain';
import { SLOT_AGENTS } from '../../shared/foundation/edition.mjs';
import { modelTakesPictures, type EditionModels } from '../../shared/foundation/edition-features.mjs';

/** Missing capability metadata fails closed; a model name alone is not evidence. */
export function codexCatalogSupportsVision(raw: string, model: string): boolean {
  try {
    const data = JSON.parse(raw) as { models?: { slug?: string; input_modalities?: string[] }[] };
    if (!Array.isArray(data.models) || !data.models.length) return false;
    const candidates = model.trim() ? data.models.filter(item => item.slug === model.trim()) : data.models;
    return candidates.length > 0 && candidates.every(item => Array.isArray(item.input_modalities) && item.input_modalities.includes('image'));
  } catch { return false; }
}

/** Every model Claude Code offers today accepts images; an unrecognized name fails closed. */
export function claudeModelSupportsVision(model: string): boolean {
  const value = model.trim().toLowerCase();
  // I-222: "" is Opus, the follow choice is whatever Claude model Claude Code picks: every current Claude model takes pictures.
  return !value || value === CHAT_MODEL_FOLLOW_CLAUDE_CODE || /^(?:haiku|sonnet|opus|default|best)(?:\[1m\])?$/.test(value) || /(?:^|[.:/])claude-[a-z0-9.-]+$/.test(value);
}

/**
 * A chat block's own reading of model names it cannot list (Claude Code's aliases and full claude-* ids). Only the Claude Code block
 * has one; every other agent is read from its edition-file list alone.
 */
const BLOCK_PICTURE_RULES: Readonly<Record<string, (model: string) => boolean>> = Object.freeze({ 'claude-code': claudeModelSupportsVision });

/**
 * I-246 shared pieces (item 5): whether the chat slot's agent takes pictures with `model`, by the edition file's model table
 * (agents.<id>.models.pictures), then the block's own rule. On the Claude edition the table lists opus, sonnet and haiku, all of which
 * the old rule took too, so every answer is the same as before (tests/vision-support.test.ts).
 */
export function chatModelTakesPictures(model: string, agent: { readonly id: string; readonly models: EditionModels } = SLOT_AGENTS.chat): boolean {
  if (modelTakesPictures(agent.models, model)) return true;
  const own = Object.hasOwn(BLOCK_PICTURE_RULES, agent.id) ? BLOCK_PICTURE_RULES[agent.id] : null;
  return own ? own(model) : false;
}

export class VisionProviderSupport {
  /** `agent`: the chat slot's agent (a test passes another edition's). */
  constructor(private readonly agent: { readonly id: string; readonly models: EditionModels } = SLOT_AGENTS.chat) {}
  private readonly verified = new Set<string>();
  private key(provider: ProviderConfig): string { return JSON.stringify([provider.kind, provider.baseUrl, provider.model]); }
  /** Only the host may mark a successful ordinary request that actually had images. */
  noteImageSuccess(provider: ProviderConfig): void { this.verified.add(this.key(provider)); }
  async supports(provider: ProviderConfig, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    if (this.verified.has(this.key(provider))) return true;
    // I-222: judged by the model that answers (a Codex-era name now runs on Opus; the follow choice on Claude Code's default).
    return provider.kind === 'claude' && chatModelTakesPictures(chatModelArgument(provider.model) || CHAT_MODEL_FOLLOW_CLAUDE_CODE, this.agent);
  }
}
