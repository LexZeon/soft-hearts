// I-246 shared pieces (item 7): an agent's API key, main process only (service.ts). The wiring makes one service per run for the key
// agent (electron/wiring/settings-wiring.ts) and an edition's block asks it for the key when it sends a request. The key agent is the
// chat slot's agent when it signs in with a key, or an edition's direct fallback agent (deep: the chat runs on DeepSeek Harness, the
// key is for the DeepSeek API fallback): shared/foundation/edition.mjs keyAgent.
import { KEY_AGENT } from '../../../shared/foundation/edition.mjs';
import { AgentKeyService, type AgentKeyOptions } from './service';

export { AgentKeyService, agentKeyFile, agentKeyVariable, environmentAgentKey, registerAgentKeyHandlers, usableAgentKey, type AgentKeyStatus, type SecretBox } from './service';

let current: AgentKeyService | null = null;

/** The key agent's key service for this run (made once by the settings wiring). */
export function createChatAgentKey(options: Omit<AgentKeyOptions, 'agent' | 'wanted'>, agent: { readonly id: string; readonly signIn: string } = KEY_AGENT): AgentKeyService {
  current = new AgentKeyService({ ...options, agent: agent.id, wanted: agent.signIn === 'api-key' });
  return current;
}

/** For an edition's own block in the main process: the key agent's key, or null (none saved, or the wiring has not started yet). */
export async function chatAgentKey(): Promise<string | null> {
  return current ? current.key() : null;
}
