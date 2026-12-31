// What a tap on her setting card costs, for before it (I-316, 2026-12-29). Two things start being paid without another question: a paid voice (Bailian, Drama 3)
// begins to read, or her paid short sounds for calls have to be made once more at another pace. Each choice of the card is looked at by itself.
import type { AppSettings } from '../../../shared/foundation/settings';
import { uiCopy } from '../../../shared/foundation/ui-language';
import { characterTtsConfig, isPaidProvider, type TtsConfig, type VoiceSubject } from '../../../shared/voice';
import type { AgentSettingId, AgentSettingSpec, AgentSettingValue } from '../../../shared/safety';
import { settingValueLabel } from '../chat-setting-words';

export const COMPANY: Readonly<Record<string, string>> = { system: '系统声音', bailian: '百炼', fish: 'Drama 3' };
export type SomeCard = VoiceSubject & { id: string; name?: string };
/** A line of a card about money, and what it is about: the same `pays` is the same payment, whatever the line says beside it (./agreed.ts stillSaid). */
interface Cost { note: string; pays: string[] }
/** The reply being read now keeps the voice it started in, whatever her card says by then (electron/voice/frozen-reading-voices.ts). */
export interface ReadingNow { characterId: string; used: string }
/** How many of her paid short sounds for calls are still to be made for a voice (electron/voice/voice-call/fillers.ts), and of how many. */
export interface ClipsLeft { missing: number; all: number; /** No room: none is made, nothing is paid. */ full?: boolean }

export interface CostWorld {
  settings: AppSettings;
  /** Whom the turn is said to. */
  to: SomeCard | null;
  /** Everyone whose lines may be read aloud: reading aloud is one switch for all of them. */
  readers: readonly (SomeCard | null)[];
  /** Which voice really reads this one now, the month's limit counted. */
  voiceOf(card: SomeCard | null): string;
  /** What is being read this moment; null: nothing, or in no voice yet. */
  reading: ReadingNow | null;
  clips?(characterId: string, voice: TtsConfig): ClipsLeft | null;
}

/** Lines are read aloud and heard: at volume 0 a paid voice is not asked for anything (src/voice/muted-reading.ts). */
const audible = (enabled: boolean, volume: number): boolean => enabled && volume > 0;

/** A paid voice begins to read with this value: who, each company once. */
function readingStarts(spec: AgentSettingSpec, value: AgentSettingValue, gates: readonly AgentSettingId[], { settings: { voice }, to, readers, voiceOf, reading }: CostWorld): Cost[] {
  const enabled = spec.id === 'read_aloud' ? value === true : voice.enabled || gates.includes('read_aloud');
  if (audible(voice.enabled, voice.volume) || !audible(enabled, spec.id === 'readout_volume' ? Number(value) : voice.volume)) return [];
  const all = readers.flatMap(card => [...new Set([voiceOf(card), ...(reading && reading.characterId === card?.id ? [reading.used] : [])])].map(used => ({ card, used })));
  const paid = all.filter(({ used }) => isPaidProvider(used as never)), pays = (items: typeof paid) => items.map(({ card, used }) => `reads:${card?.id ?? ''}:${used}`);
  const hers = paid.filter(({ card }) => card?.id === to?.id), others = paid.filter(item => !hers.includes(item));
  return [...hers.map(item => ({ note: uiCopy('会用「{0}」念，每念一句都用你的额度（付费）。', uiCopy(COMPANY[item.used]!)), pays: pays([item]) })),
    ...[...new Set(others.map(({ used }) => used))].map(used => {
      const those = others.filter(item => item.used === used);
      return { note: uiCopy('{0}会用「{1}」念，每念一句都用你的额度（付费）。', those.map(({ card }) => uiCopy('「{0}」', card?.name ?? '')).join(''), uiCopy(COMPANY[used]!)), pays: pays(those) };
    })];
}

/** Her short sounds for calls were made at the pace she has now, and at this one some are still to be made. */
function clipsAgain(spec: AgentSettingSpec, value: AgentSettingValue, modelPath: string, { settings, to, clips }: CostWorld): Cost[] {
  if (spec.id !== 'character_voice_rate' || !to || typeof value !== 'number') return [];
  const voice = characterTtsConfig(settings, to, modelPath);
  if (voice.rate === value / 100) return [];
  const now = clips?.(to.id, voice), then = clips?.(to.id, { ...voice, rate: value / 100 });
  return now && then && now.missing < now.all && then.missing > 0 && !then.full ? [{ note: uiCopy('她在通话里的短句是按现在的语速做好的，换了以后通话时要重新做一次（付费）；现在这套留着，改回来还能用。'), pays: [`clips:${to.id}:${voice.provider}`] }] : [];
}

/** The card's lines about money (one that is not true of every choice says of which), and each payment with the choice it belongs to. */
export function costNotes(spec: AgentSettingSpec, options: readonly AgentSettingValue[], gates: readonly AgentSettingId[], modelPath: string, world: CostWorld): { notes: string[]; pays: string[] } {
  const of = new Map<string, AgentSettingValue[]>(), pays: string[] = [];
  for (const value of options) for (const cost of [...readingStarts(spec, value, gates, world), ...clipsAgain(spec, value, modelPath, world)]) {
    of.set(cost.note, [...of.get(cost.note) ?? [], value]);
    pays.push(...cost.pays.map(what => `${String(value)}:${what}`));
  }
  return { pays, notes: [...of].map(([note, values]) => values.length === options.length ? note : uiCopy('选「{0}」的话：{1}', values.map(value => settingValueLabel(spec, value)).join(' / '), note)) };
}
