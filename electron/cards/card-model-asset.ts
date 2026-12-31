// The model a card brings onto the stage when it becomes the active one (C1). The character switch (electron/wiring/cards-wiring.ts
// syncCharacter) and the start after an unreadable settings.json (electron/settings/unreadable-settings.ts restoreModelAfterUnreadable,
// L-02 follow-up, docs/claude/2026-11-27-l04-save-settings.md) use this one lookup, so both bring the same model.
import type { AssetRef } from '../../shared/foundation/settings';
import { canonicalModelReference, isBundledModelKey } from '../../shared/cards';
import type { AssetRegistry } from '../foundation/assets';
import { resolveBundledCharacterModel } from './bundled-character-models';

/**
 * The model reference a card goes with: its link (a bundled model linked by an old install's path reads as this install's key), or for
 * the preinstalled Gene card, which always brings the preinstalled Gene even when its link was removed earlier, `bundled:gene`.
 * Undefined when the card goes with no model.
 */
export async function linkedCardModel(card: { id: string; modelPath?: string | null }, presetGeneId: () => Promise<string | null>): Promise<string | undefined> {
  return canonicalModelReference(card.modelPath ?? undefined) ?? (card.id === await presetGeneId() ? 'bundled:gene' : undefined);
}

export interface CardModelPorts {
  /** The factory Gene, checked and registered (the first start's own model: BundledAssets.getDefaultAssets). */
  geneModel(): Promise<AssetRef>;
  /** The app's bundled folder (One and Mumi are checked against their manifest there). */
  readonly bundledDirectory: string;
  /** Grants a model folder; registering a user's own model throws when the file is gone. */
  readonly registry: AssetRegistry;
}

/** The asset for a linked model reference. Throws when it is not available (a moved file, a damaged bundled copy). */
export async function cardModelAsset(reference: string, ports: CardModelPorts): Promise<AssetRef> {
  if (reference === 'bundled:gene') return ports.geneModel();
  if (isBundledModelKey(reference)) return resolveBundledCharacterModel(reference, ports.bundledDirectory, ports.registry);
  return ports.registry.register(reference);
}

/**
 * The models of the others on the full-screen stage (electron/unbound/company/ports.ts), by the same lookup. A card linked to a model that comes
 * with the app holds its key ('bundled:one'), not a path: registered as a file it failed, and she never came out though the panel said she was
 * there (2026-12-23, docs/claude/2026-12-23-fullscreen-thinking.md).
 */
export function stageCardModels(ports: CardModelPorts): { bundledModel(): Promise<AssetRef>; register(reference: string): Promise<AssetRef> } {
  return { bundledModel: () => ports.geneModel(), register: reference => cardModelAsset(reference, ports) };
}

/** The active card's model, or null when she goes with none. Throws when her model is not available. */
export async function activeCardModel(cards: { getActive(): { id: string; modelPath?: string | null }; presetGeneId(): Promise<string | null> },
  ports: CardModelPorts): Promise<AssetRef | null> {
  const reference = await linkedCardModel(cards.getActive(), () => cards.presetGeneId());
  return reference ? cardModelAsset(reference, ports) : null;
}
