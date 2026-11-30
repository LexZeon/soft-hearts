/**
 * The experience journal's 'chat-model-switched' row (I-246 third batch, 2026-11-28; open asked for it): her chat model changed by
 * itself, not by the user. An edition's chat block reports it (electron/brain/model-switch.ts) when, before the first character of a
 * turn, its model was not available to the account, hit its usage limit or was asked too often, and the block went on with the next
 * one; or when it went back to the model it had left. Which agent, from which model to which, and why in a closed word. Model names and
 * the agent id are identifier-shaped; never a failure text. The Claude edition never writes it (its own "Opus refused, follow the
 * default" is the setting it saves and the line it shows, electron/brain/chat-model-fallback.ts). Pure.
 */
import { has, type JournalTranslate } from '../foundation/journal-fields';
import { reportedModelId } from './claude-model';

/** Why: the model was not available to the account, its usage limit was reached, it was asked too often, or the block went back to it. */
export const MODEL_SWITCH_WHYS = ['unavailable', 'quota', 'rate', 'back'] as const;
export type ModelSwitchWhy = (typeof MODEL_SWITCH_WHYS)[number];
const WHY_WORDS: Readonly<Record<ModelSwitchWhy, string>> = { unavailable: '账号用不了原来的型号', quota: '原来的型号用量到了上限', rate: '原来的型号问得太频繁', back: '原来的型号又能用了，换回来' };

export interface ModelSwitchRow { agent: string; from: string; to: string; why: ModelSwitchWhy }

/** An edition file's agent id (a slug). */
const agentId = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{1,31}$/.test(value);

/** The checked fields, or null when any is missing or not of its shape (the same model twice is no switch). */
export function modelSwitchFrom(v: Record<string, unknown>): ModelSwitchRow | null {
  const from = reportedModelId(v.from), to = reportedModelId(v.to);
  if (!agentId(v.agent) || from === null || to === null || from === to || !has(MODEL_SWITCH_WHYS, v.why)) return null;
  return { agent: v.agent, from, to, why: v.why };
}

/** The fixed reason. */
export function modelSwitchReason(): string { return '聊天型号自己换了（只记型号名和原因）'; }

/** "codex：gpt-6-astra → gpt-6.1-sol（原来的型号用量到了上限）". */
export function modelSwitchWords(row: ModelSwitchRow, tr: JournalTranslate): string {
  return tr('{0}：{1} → {2}（{3}）', row.agent, row.from, row.to, tr(WHY_WORDS[row.why]));
}
