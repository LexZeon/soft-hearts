// I-287 step 0: which character card a scenario day uses. The three preinstalled cards (Gene, One, Mumi, each in Chinese and English)
// come from shared/cards/presets; a card from a file goes through the app's own importer (scripts/lib/fidelity-card-files.ts, the
// fidelity suite's reader), so a card file is checked exactly like an imported one. Cards of the user's own are never read here.
import { compileCharacterPersona, effectiveCharacterMood, type CharacterTextDraft } from '../../../shared/cards/character-cards';
import type { MoodParameters } from '../../../shared/foundation/mood';
import { loadCardFile } from '../../lib/fidelity-card-files';
import geneZh from '../../../shared/cards/presets/gene-balanced-card.json';
import geneEn from '../../../shared/cards/presets/gene-english-card.json';
import oneZh from '../../../shared/cards/presets/one-card.json';
import oneEn from '../../../shared/cards/presets/one-english-card.json';
import mumiZh from '../../../shared/cards/presets/mumi-card.json';
import mumiEn from '../../../shared/cards/presets/mumi-english-card.json';
import type { ScenarioCard } from './scenario';

export interface DayCard { id: string; name: string; persona: string; mood: MoodParameters; language: 'zh' | 'en' }

const PRESETS = { gene: { zh: geneZh, en: geneEn }, one: { zh: oneZh, en: oneEn }, mumi: { zh: mumiZh, en: mumiEn } } as const;

export function presetCard(preset: keyof typeof PRESETS, language: 'zh' | 'en'): DayCard {
  const draft = PRESETS[preset][language].card as unknown as CharacterTextDraft & { mood?: never };
  return { id: `${preset}-${language}`, name: String((draft as { name?: string }).name ?? preset), persona: compileCharacterPersona(draft),
    mood: effectiveCharacterMood(draft as never), language };
}

/** The card a scenario names. `files` maps a "fromFile" label to the path the caller was given (--card-file label=path). */
export async function cardFor(card: ScenarioCard, files: Readonly<Record<string, string>> = {}): Promise<DayCard> {
  if ('preset' in card) return presetCard(card.preset, card.language);
  const file = files[card.fromFile];
  if (!file) throw new Error(`剧本要一张从文件读的卡（标签 ${card.fromFile}），请用 --card-file ${card.fromFile}=路径 给出来。`);
  const loaded = await loadCardFile({ label: card.fromFile, file });
  return { id: loaded.card.id, name: loaded.card.name, persona: loaded.card.persona, mood: loaded.card.mood, language: /[㐀-鿿]/u.test(loaded.card.persona) ? 'zh' : 'en' };
}

/**
 * A result file names the card that wrote it by label: "gene-zh", "one-en" ... (a preset), or the label of a --card-file. This is how the
 * judge finds the card behind a result, whatever card the scenario names. A label that is neither is an error that lists the ones it
 * knows: falling back to the scenario's own card would judge a day against someone who did not write it, and say nothing.
 */
export async function cardByLabel(label: string, files: Readonly<Record<string, string>> = {}): Promise<DayCard> {
  const preset = /^(gene|one|mumi)-(zh|en)$/u.exec(label);
  if (preset) return presetCard(preset[1] as keyof typeof PRESETS, preset[2] as 'zh' | 'en');
  if (Object.hasOwn(files, label) && files[label]) return cardFor({ fromFile: label }, files);
  const presets = (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).flatMap(name => [`${name}-zh`, `${name}-en`]);
  throw new Error(`结果文件里的卡 ${JSON.stringify(label)} 我不认识。认识的标签：${[...presets, ...Object.keys(files)].join('、')}（从文件读的卡要用 --card-file 标签=路径 给出来）。`);
}

/** The cards behind a group of results, found by each result's own card label (language and persona): the judge's mechanical row needs the language even when no model is asked. */
export async function resolveDayCards<T extends { result: { card: string } }>(days: readonly T[], files: Readonly<Record<string, string>> = {}): Promise<{ days: (T & { cardLanguage: 'zh' | 'en' })[]; byLabel: Record<string, DayCard> }> {
  const byLabel: Record<string, DayCard> = {};
  for (const day of days) byLabel[day.result.card] ??= await cardByLabel(day.result.card, files);
  return { days: days.map(day => ({ ...day, cardLanguage: byLabel[day.result.card].language })), byLabel };
}
