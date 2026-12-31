// How a tap on her setting card is applied (electron/brain/chat-settings.ts): through the agent channel's own tool, with its tiers and its dialog.
import type { AgentSettingId, AgentSettingValue } from '../../shared/safety';
import { AgentToolRegistry, type AgentCallResult, type AgentCommitGuard, type AgentRegistryOptions, type AgentToolDefinition } from '../safety';

/**
 * `characterId`: someone else on stage, for the one setting kept on a card that may be theirs (character_voice_rate). `still`: asked again in the write's own
 * turn, and throws where the tap no longer agrees to it (./she-hears/agreed.ts).
 */
export type ChatSettingApplier = (id: AgentSettingId, value: AgentSettingValue, characterId?: string, still?: AgentCommitGuard) => Promise<AgentCallResult>;

/**
 * The card's applier: a registry holding only the agent channel's own `set_setting`
 * tool, so the catalog tier decides (reversible → "由 Claude 操作" notice, confirm → the
 * native dialog; `never` is not even defined). The user's tap is the consent, so it
 * does not depend on the external channel's opt-in switch. Audit lines are `chat_*`.
 */
export function chatSettingApplier(tools: readonly AgentToolDefinition[],
  options: Pick<AgentRegistryOptions, 'confirm' | 'notice' | 'audit' | 'confirmTimeoutMs' | 'confirmLock'>): ChatSettingApplier {
  const registry = new AgentToolRegistry(tools.filter(tool => tool.name === 'set_setting'), {
    ...options, enabled: () => true,
    notice: (tool, title) => { try { options.notice?.(tool, title); } catch { /* A missing window must not block the change. */ } },
    audit: entry => options.audit?.({ ...entry, tool: `chat_${entry.tool}` }),
  });
  return (id, value, characterId, still) => registry.callWhile('set_setting', { id, value, ...(characterId === undefined ? {} : { characterId }) }, still);
}
