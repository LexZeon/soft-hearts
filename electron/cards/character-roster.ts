// C2 角色页: the card wall's data, built from closures electron/main.ts supplies (no Electron import, testable).
import { stat } from 'node:fs/promises';
import { bundledModelName, isBundledModelKey } from '../../shared/cards/bundled-characters';
import { cardLanguageOf } from '../../shared/cards/character-cards';
import { effectiveCardModel } from '../../shared/cards/character-model';
import { characterInitial, characterTagline, type CharacterModelState, type CharacterRosterEntry, type CharacterRosterView } from '../../shared/cards/character-roster';
import { findModelPreview } from './character-avatars';

/** A host card record: the public card fields plus the host-only model path. */
export interface RosterCard { id: string; name: string; description: string; personality: string; modelPath?: string; modelName?: string; language?: string }

export interface CharacterRosterPorts {
  cards(): RosterCard[];
  activeId(): string;
  revision(): number;
  presetGeneId(): Promise<string | null>;
  /** The English Gene: the same preinstalled Gene, no other model for her either (her tile's buttons; CharacterCardStore.bindModel). */
  englishGeneId?(): Promise<string | null>;
  /** The saved half-body picture, or null. */
  avatar(id: string): Promise<string | null>;
  /** A model-folder picture file as a small data URL (main.ts resizes it with nativeImage), or null. */
  previewImage(file: string): Promise<string | null>;
  /** 认识第 N 天, or null before the first chat. */
  knownDay(id: string): Promise<number | null>;
  lastChatAt(id: string): number | null;
  pendingSwitchId(): string | null;
  /** Defaults to a file stat; tests replace it. */
  fileExists?(file: string): Promise<boolean>;
  /** Defaults to electron/cards/character-avatars.ts findModelPreview. */
  findPreview?(modelPath: string): Promise<string | null>;
}

const exists = async (file: string) => { try { return (await stat(file)).isFile(); } catch { return false; } };

export async function buildCharacterRoster(ports: CharacterRosterPorts): Promise<CharacterRosterView> {
  const presetGeneId = await ports.presetGeneId(), englishGeneId = await ports.englishGeneId?.(), activeId = ports.activeId();
  const entries: CharacterRosterEntry[] = [];
  for (const card of ports.cards()) {
    const linked = effectiveCardModel(card, presetGeneId);
    let state: CharacterModelState = 'none';
    if (isBundledModelKey(linked)) state = 'bundled';
    else if (linked) state = await (ports.fileExists ?? exists)(linked) ? 'ok' : 'missing';
    let avatar: CharacterRosterEntry['avatar'] = { kind: 'initial', dataUrl: null, initial: characterInitial(card.name) };
    const snapshot = await ports.avatar(card.id).catch(() => null);
    if (snapshot) avatar = { ...avatar, kind: 'snapshot', dataUrl: snapshot };
    else if (state === 'ok' && linked) {
      const file = await (ports.findPreview ?? findModelPreview)(linked).catch(() => null);
      const preview = file ? await ports.previewImage(file).catch(() => null) : null;
      if (preview) avatar = { ...avatar, kind: 'preview', dataUrl: preview };
    }
    let knownDay: number | null = null;
    try { knownDay = await ports.knownDay(card.id); } catch { knownDay = null; }
    let lastChatAt: number | null = null;
    try { lastChatAt = ports.lastChatAt(card.id); } catch { lastChatAt = null; }
    entries.push({ id: card.id, name: card.name, tagline: characterTagline(card), active: card.id === activeId, preset: card.id === presetGeneId || (card.id === englishGeneId && card.modelPath === 'bundled:gene'),
      model: { state, name: state === 'bundled' ? bundledModelName(linked!) : state === 'none' ? null : card.modelName ?? null }, avatar, knownDay, lastChatAt,
      language: cardLanguageOf(card) }); // I-071 v2: the tile offers 「转成英文版 / 中文版」 by it
  }
  return { entries, activeId, revision: ports.revision(), pendingSwitchId: ports.pendingSwitchId() };
}
