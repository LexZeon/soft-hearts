// The chat connections a deleted character's memories may sit under (memory and profile are per connection). What deleting her removes, and how,
// is one path: electron/memory/recycle/character.ts over the registry in electron/memory/recycle-wiring.ts (数据地图).
import type { ProviderConfig } from '../../shared/foundation/settings';
import type { MemoryScope } from '../../shared/memory';

/** The chat connections a character's memories may sit under (memory and profile are per connection). */
export function forgettableProviderScopes(current: ProviderConfig, scopeOf: (provider: ProviderConfig) => string): string[] {
  // The Claude fork's connection differs only by the model name the user typed; the usual aliases are covered too.
  // I-222: the memory is filed under the pinned memoryModel since 0.2.0; the variants set it too, so the scopes a model chosen before
  // the pin used (0.1.x filed by the chat model) are still reached, and the chat model now chosen as well.
  const models = new Set(['', 'haiku', 'sonnet', 'opus', current.model, ...(typeof current.memoryModel === 'string' ? [current.memoryModel] : [])]);
  const scopes = new Set<string>([scopeOf(current)]);
  for (const model of models) scopes.add(scopeOf({ ...current, model, memoryModel: model }));
  return [...scopes];
}

/**
 * I-021 删除一致性 (docs/claude/2026-11-04-memory-notes-delete.md): the scopes above, plus every connection the chat archive
 * knows she was talked to under (MemoryStore.providerScopesOf), so a model the user typed earlier is covered too. Once each.
 */
export function characterProviderScopes(characterId: string, listed: readonly string[], known?: (characterId: string) => readonly string[]): string[] {
  let more: readonly string[] = [];
  try { more = known?.(characterId) ?? []; } catch { more = []; }
  return [...new Set([...listed, ...more])];
}
