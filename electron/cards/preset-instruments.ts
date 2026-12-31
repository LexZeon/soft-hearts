// I-288 batch 2: which installed card is which preinstalled character, and that preset's instrument (Gene square, One cello since I-296, Mumi hum;
// shared/cards/presets/*.json). Read from the installation records (gene-preinstalled-card.ts), never from a card's name: a card the user
// made or renamed is never taken for a preset. A record that cannot be read is skipped (that card keeps the 8-bit square default).
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import type { InstrumentName } from '../../shared/foundation/instrument-voice';
import { GeneInstallationStore, PREINSTALLED_PRESETS } from './gene-preinstalled-card';

/** The installed preinstalled cards' preset keys by card id (I-296: which installed card is One). */
export async function installedPresetKeys(directory: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const preset of PREINSTALLED_PRESETS) {
    const record = await new GeneInstallationStore(directory, undefined, preset).read().catch(() => null);
    if (record?.status === 'installed') out.set(record.cardId, preset.key);
  }
  return out;
}

export async function presetInstruments(directory: string): Promise<Map<string, InstrumentName>> {
  const out = new Map<string, InstrumentName>();
  for (const preset of PREINSTALLED_PRESETS) {
    const instrument = (preset.draft() as { voice?: CharacterVoice }).voice?.instrument;
    if (!instrument) continue;
    const record = await new GeneInstallationStore(directory, undefined, preset).read().catch(() => null);
    if (record?.status === 'installed') out.set(record.cardId, instrument);
  }
  return out;
}
