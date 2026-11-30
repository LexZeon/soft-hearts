// I-246 shared pieces (item 7): an agent's API key, main process only (service.ts). The wiring makes one service per run for the key
// agent (electron/wiring/settings-wiring.ts) and an edition's block asks it for the key when it sends a request. The key agent is the
// chat slot's agent when it signs in with a key, or an edition's direct fallback agent (deep: the chat runs on DeepSeek Harness, the
// key is for the DeepSeek API fallback): shared/foundation/edition.mjs keyAgent.
import { KEY_AGENT } from '../../../shared/foundation/edition.mjs';
import { AgentKeyService, type AgentKeyNote, type AgentKeyOptions } from './service';

export { AgentKeyService, agentKeyFile, agentKeyVariable, environmentAgentKey, registerAgentKeyHandlers, usableAgentKey, type AgentKeyNote, type AgentKeyStatus, type SecretBox } from './service';

/**
 * The note an edition's block gives for this agent's key section (edition-blocks.ts EDITION_KEY_NOTES, by agent id; none when the
 * edition has no such table or no line for this agent). Loaded when the page first asks, not at import: edition-blocks.ts imports the
 * edition's blocks, which import this file (an import cycle at start).
 */
export async function editionKeyNote(agent: string): Promise<AgentKeyNote | null> {
  const blocks = await import('../edition-blocks') as { EDITION_KEY_NOTES?: Readonly<Record<string, AgentKeyNote>> };
  const notes = blocks.EDITION_KEY_NOTES;
  return notes && Object.hasOwn(notes, agent) ? notes[agent] : null;
}

let current: AgentKeyService | null = null;

/** The key agent's key service for this run (made once by the settings wiring). */
export function createChatAgentKey(options: Omit<AgentKeyOptions, 'agent' | 'wanted'>, agent: { readonly id: string; readonly signIn: string } = KEY_AGENT): AgentKeyService {
  current = new AgentKeyService({ note: () => editionKeyNote(agent.id), ...options, agent: agent.id, wanted: agent.signIn === 'api-key' });
  return current;
}

/** For an edition's own block in the main process: the key agent's key, or null (none saved, or the wiring has not started yet). */
export async function chatAgentKey(): Promise<string | null> {
  return current ? current.key() : null;
}
