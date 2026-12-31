// "删除角色" with "同时删除她的记忆" ticked, on the path the app takes (electron/memory/recycle/character.ts over recycleRegistry), with only the
// stores a test has: the others are not running in it. The card itself is not there, so removing it does nothing.
import { memoryProviderScope } from '../../electron/brain/companion';
import { characterProviderScopes, forgettableProviderScopes } from '../../electron/cards/character-forget';
import { MemoryRecycleBin } from '../../electron/memory/memory-recycle-bin';
import { recycleRegistry, type RecycleStores } from '../../electron/memory/recycle-wiring';
import { recycleCharacter } from '../../electron/memory/recycle/character';
import type { ProviderConfig } from '../../shared/foundation/settings';

export async function deleteHer(characterId: string, profileDirectory: string, provider: ProviderConfig,
  stores: Omit<RecycleStores, 'profileDirectory' | 'bin'>, scopes?: () => string[]) {
  const bin = new MemoryRecycleBin(profileDirectory); await bin.load();
  return recycleCharacter(characterId, characterId, true, { bin, registry: recycleRegistry({ ...stores, profileDirectory, bin }),
    providerScopes: id => characterProviderScopes(id, scopes?.() ?? forgettableProviderScopes(provider, memoryProviderScope), other => stores.memory.providerScopesOf(other)),
    removeCard: async () => {}, cardExists: () => false });
}
