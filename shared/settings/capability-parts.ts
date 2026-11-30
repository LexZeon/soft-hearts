// The entry builders of the capability list (shared/settings/capabilities.ts) and what an edition that lacks a feature makes of its items
// (I-246 step 3). Split out of capabilities.ts, which holds the list itself; no text here names the agent.
import { agentSetting, type AgentSettingId } from '../safety';
import { EDITION, editionLacksText, type Edition, type LackableFeature } from '../foundation/edition.mjs';
import type { CapabilityCategory, CapabilityEntry, CapabilityLevel } from './capabilities';

export const ui = (id: string, label: string, category: CapabilityCategory, controls: readonly string[], reason: string): CapabilityEntry =>
  ({ id, label, description: reason, category, values: '—', level: 'never', controls, reason, ui: true });
export const never = (id: string, label: string, category: CapabilityCategory, controls: readonly string[], reason: string, description = reason): CapabilityEntry =>
  ({ id, label, description, category, values: '—', level: 'never', controls, reason });
export const setting = (id: AgentSettingId, category: CapabilityCategory, controls: readonly string[], extra: Partial<CapabilityEntry> = {}): CapabilityEntry => {
  const spec = agentSetting(id);
  if (!spec) throw new Error(`no setting ${id}`);
  // A setting whose values need consent (`confirmWhen`: the paid voice, the microphone, a download…) is "需要用户原话".
  return { id, label: spec.label, description: spec.description, category, values: '', level: spec.tier === 'confirm' || spec.confirmWhen?.length ? 'user-words' : 'direct',
    channel: { setting: id }, controls, ...extra };
};
/** Not three-way yet: only the settings window can change it; `reason` says what is missing. */
export const gap = (id: string, label: string, category: CapabilityCategory, description: string, values: string, level: Exclude<CapabilityLevel, 'never'>,
  controls: readonly string[], reason = '内部通道还没有这个操作，对她说也还不能改；现在只能在设置里点。'): CapabilityEntry =>
  ({ id, label, description, category, values, level, controls, reason });


/**
 * I-246 step 3: the items that belong to a feature an edition can lack (shared/foundation/edition-features.mjs LACKABLE). On an
 * edition that lacks it the item stays in the handbook, saying so: not open to anything (`never`), no channel tool, no 「带我去」.
 */
export const CAPABILITY_NEEDS: Readonly<Record<string, LackableFeature>> = Object.freeze({
  claude_tasks: 'tasks', claude_assistant: 'assistant', character_convert: 'assistant',
});
/** The list as this edition has it: the same entries (the same array) when it lacks nothing. */
export function withEditionLacks(entries: readonly CapabilityEntry[], edition: Edition = EDITION): readonly CapabilityEntry[] {
  if (!edition.lacks.length) return entries;
  return entries.map(entry => {
    const feature = CAPABILITY_NEEDS[entry.id], said = feature ? editionLacksText(feature, edition) : null;
    if (!said) return entry;
    const { channel: _channel, alsoTools: _also, levelNote: _note, ui: _ui, ...rest } = entry;
    return { ...rest, description: said, values: '—', level: 'never' as const, reason: said };
  });
}
