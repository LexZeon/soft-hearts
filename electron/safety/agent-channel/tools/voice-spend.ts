// 2026-11-24: what the user's own Claude reads and is told about paid voices
// (docs/claude/2026-11-24-channel-voice-spend.md). Pure, no tools: the Drama 3 monthly limit and this month's spending (numbers only),
// each character's own voice provider, what a paid voice costs (the words the dialogs show), and the voice a set_character_voice
// request writes. The tools are set_character_voice (./voice.ts) and set_setting's drama3_monthly_limit (./settings.ts); the reads are
// list_settings' `voices` (./settings.ts) and read_handbook (./handbook.ts). Nothing here holds or shows a key or an address: only
// whether a provider's key is saved (ttsProviderReady), as the public settings already say.
import type { AppSettings } from '../../../../shared/foundation/settings';
import type { CharacterCardState } from '../../../../shared/foundation/character-card';
import { normalizeCharacterVoice, voiceOnProvider, type CharacterVoice } from '../../../../shared/foundation/character-voice';
import type { TtsProvider } from '../../../../shared/foundation/tts-config';
import type { InstrumentName } from '../../../../shared/foundation/instrument-voice';
import {
  DEFAULT_TTS_CONFIG, FISH_LIST_USD_PER_MILLION_BYTES, FISH_NO_MONTHLY_CAP, FISH_PROMO_END_MS, characterTtsConfig, fishBudgetExhausted, fishMonthKey, fishViewIsPast,
  fishUsdPerMillionBytes, ttsProviderReady, validFishMonthlyCap, voiceLabel, type FishBudgetView, type TtsConfig, type VoiceSubject,
} from '../../../../shared/voice';
import { isPaidProvider, voiceCostLine } from '../../../../shared/voice';
import { PROVIDER_LABEL, paidVoice, type PaidVoice } from './setting-values';
import { uiCopy as say, uiCopyIn } from '../../../../shared/foundation/ui-language'; // the dialogs' words, in the interface language; what the agent reads back stays as written
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';
import { chosenVoice, voiceStanding, type VoiceStanding } from './voice-standing';

const ttsOf = (settings: AppSettings): TtsConfig => (settings.tts ?? DEFAULT_TTS_CONFIG) as TtsConfig;
export { isPaidProvider, voiceCostLine }; // shared/voice/voice-cost.ts: the control window says the same words

/**
 * T-653 (2026-11-27): the voice voice_preview's click plays. The control window's 「试听」 reads the character she is now, resolved as her
 * reading voice is (src/wiring/settings-wiring.ts currentTtsConfig: her own 「她的声音」 first, then the default, then the system voice), not
 * the default for new characters; the tool's tier and dialog follow the same voice, so a paid preview always asks in the app. A card the
 * resolver cannot read: her own paid choice if she has one, else the default (never "free" by mistake).
 */
export function previewVoice(settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId'>): PaidVoice {
  const card = cards.cards.find(item => item.id === cards.activeId) ?? null;
  try {
    // I-288: the free ones are named as they are (her instrument voice or the system voice); only a paid one asks in the app.
    return characterTtsConfig(settings, card as unknown as VoiceSubject | null, settings.model?.path ?? '').provider;
  } catch {
    const own = normalizeCharacterVoice((card as { voice?: unknown } | null)?.voice)?.provider;
    return own && isPaidProvider(own) ? own as PaidVoice : paidVoice(settings);
  }
}

/** Drama 3's limit and this month's spending: numbers only (what the control window's "本月约花了" line shows). */
export interface Drama3View {
  /** 0 = no limit. */
  monthlyLimitUsd: number; noLimit: boolean;
  /** The calendar month, "2026-11". */
  month: string;
  /** Spent this month, in US dollars, exact (what is shown rounds it: `about $1.00` may still be under a limit of 1); null when the host could not read it. */
  spentUsd: number | null; bytes: number | null;
  /** This month's spending reached the limit: she speaks in her instrument voice (I-288) until the month changes or the limit goes up. */
  reachedLimit: boolean | null;
  /** This month's record cannot be read or written: the numbers may be incomplete, and a set limit counts as reached. */
  recordUnreadable?: boolean;
  usdPerMillionBytes: number;
  /** A Drama 3 key is saved (never the key). */
  keySaved: boolean;
}
export function drama3View(settings: AppSettings, budget: FishBudgetView | null | undefined, at: Date): Drama3View {
  const tts = ttsOf(settings), limit = validFishMonthlyCap(tts.fishMonthlyCapUsd), month = fishMonthKey(at);
  const now = budget ? (fishViewIsPast(budget, at) ? { month, bytes: 0, spentMicroUsd: 0 } : budget) : null;
  return { monthlyLimitUsd: limit, noLimit: limit === FISH_NO_MONTHLY_CAP, month, spentUsd: now ? now.spentMicroUsd / 1_000_000 : null,
    bytes: now ? now.bytes : null, reachedLimit: budget ? fishBudgetExhausted(budget, limit, at) : null, usdPerMillionBytes: fishUsdPerMillionBytes(at),
    keySaved: ttsProviderReady(tts, 'fish'), ...(budget?.unreadable ? { recordUnreadable: true } : {}) };
}
export const limitText = (usd: number | null): string => usd === null ? say('未知') : usd === FISH_NO_MONTHLY_CAP ? say('不设上限') : say('{0} 美元', usd);
const spentText = (view: Drama3View): string => view.recordUnreadable ? say('本月的花费记录读写不了，花了多少说不准') : view.spentUsd === null ? say('本月花了多少还没读到') : say('本月（{0}）已经花了约 ${1}（{2} 字节）', view.month, view.spentUsd.toFixed(2), view.bytes);
/** One line for a dialog about Drama 3: the limit and this month's spending. */
export function drama3LimitLine(view: Drama3View): string {
  if (view.noLimit) return say('每月上限：不设（花多少由你 Fish Audio 账号里预充的余额决定）；{0}。', spentText(view));
  return say(!view.reachedLimit ? '每月上限：{0} 美元，到了就换成她自己的乐器声（免费；正在念的这条会念完，所以可能比上限多一点）；{1}。' : view.recordUnreadable ? '每月上限：{0} 美元，到了就换成她自己的乐器声（免费）；{1}，上限没法核对，先用她自己的乐器声。'
    : '每月上限：{0} 美元，到了就换成她自己的乐器声（免费）；{1}，已经到上限，本月先用她自己的乐器声。', view.monthlyLimitUsd, spentText(view));
}

/** The set_setting dialog for the monthly limit: from, to, this month's spending, what changes for her, the price. */
export function monthlyLimitConfirmation(from: number | null, to: number, view: Drama3View, at: Date): { title: string; detail: string } {
  const effect = to === FISH_NO_MONTHLY_CAP ? say('不设上限：她每读一句都照常用 Drama 3，花多少只由你 Fish Audio 账号里预充的余额决定。')
    : view.recordUnreadable ? say('花费记录现在读写不了，设了上限就没法核对：改完后她先用她自己的乐器声（免费），记录能读写了才按上限算。')
    : view.spentUsd !== null && view.spentUsd >= to ? say('本月已经花到 {0} 美元以上：改完后她这个月先用她自己的乐器声（免费）说，下个月或调高上限后再用 Drama 3。', to)
      : say('到了 {0} 美元，正在念的这条会念完，所以可能比上限多一点；她这个月剩下的朗读自动换成她自己的乐器声（免费），下个月重新计。', to);
  return { title: to === FISH_NO_MONTHLY_CAP ? say('{0} 请求把 Drama 3 的每月上限改为“不设上限”', SLOT_AGENTS.channel.name) : say('{0} 请求把 Drama 3 的每月上限改为 {1} 美元', SLOT_AGENTS.channel.name, to),
    detail: [say('从：{0}', limitText(from)), say('改为：{0}', limitText(to)), say('{0}。', spentText(view)), effect, view.keySaved ? '' : say('Drama 3 的 Key 还没有填：上面说的要等填好才算数，在那之前她不用 Drama 3，也不会为它花钱。'), voiceCostLine('fish', at, say), say('不碰 Key；改回去也要你的同意。')].filter(Boolean).join('\n') };
}

/** set_character_voice's provider: one of the four (I-288: her instrument voice too), or 'default' (no voice of her own: the default voice for new characters). */
export type CharacterVoiceChoice = TtsProvider | 'default';
/** What a set_character_voice request is about, taken before any dialog (the dialog shows it; the change applies only while it holds). */
export interface CharacterVoiceRequest {
  id: string; name: string; active: boolean;
  /** Her own voice now (null: she follows the default voice for new characters) and what is written. */
  before: CharacterVoice | null; next: CharacterVoice | null;
  /** Her card and the settings choice it still owes, and the voice chosen for her last: that owed one, else `before`. 撤回 and the dialog's 「从」 go by it. */
  standing: VoiceStanding; chosen: CharacterVoice | null;
  /** The provider she is set to speak with before and after (with no voice of her own: the default's). */
  previousProvider: TtsProvider; provider: TtsProvider;
  /** That provider's key (and Bailian's connection) is saved; otherwise another voice reads until it is. */
  ready: boolean;
  /** Who reads her once it is written: the provider itself, or what stands in for it (which can be a paid default voice). */
  readsWith: TtsProvider;
  /** Something changes: her own voice is not already exactly this, or her card owes another choice, which this one ends (as on her page). Nothing changing needs no consent and writes nothing. */
  changed: boolean;
  /**
   * I-288: what changes is only her instrument or its pitch (what she speaks with when her instrument voice stands in): the provider and its
   * voice stay as they are, so no new spending decision is made even when that provider is a paid one.
   */
  instrumentOnly: boolean;
}
/** The request is a spending decision: it sets a paid voice that is not already hers (the words and the dialog; no undo). */
export const characterVoiceSpends = (request: Pick<CharacterVoiceRequest, 'changed' | 'provider' | 'instrumentOnly'>): boolean =>
  request.changed && !request.instrumentOnly && isPaidProvider(request.provider);
/**
 * The voice written: her own voice with the new provider, as the 「她的声音」 form saves it (her description and reading stay; the provider's voice
 * id and pace are the ones she last had there, or the id given; none of both: the description picks one). 'default' takes her own voice away.
 */
export function characterVoiceNext(before: CharacterVoice | null, choice: CharacterVoiceChoice, voiceId?: string, instrument?: InstrumentChoice): CharacterVoice | null {
  if (choice === 'default') return null;
  return normalizeCharacterVoice({ ...voiceOnProvider(before ?? undefined, choice), ...(voiceId !== undefined ? { voiceId } : {}),
    ...(instrument?.instrument ? { instrument: instrument.instrument } : {}), ...(instrument?.pitch !== undefined ? { instrumentPitch: instrument.pitch } : {}) }) ?? { provider: choice, voiceId: '' };
}
/**
 * Her voice as the channel tells it: what she speaks with. A list of what may leave, not of what may not: her 声音描述 and reading map are
 * the card's own written text, and what the card keeps for other providers (`kept`) is not read out either.
 */
export type SpokenVoice = Pick<CharacterVoice, 'provider' | 'voiceId' | 'rate' | 'pitch' | 'instrument' | 'instrumentPitch'>;
export const spokenVoice = (voice: CharacterVoice | null): SpokenVoice | null => {
  if (!voice) return null;
  const { provider, voiceId, rate, pitch, instrument, instrumentPitch } = voice;
  return { provider, voiceId, ...(rate !== undefined ? { rate } : {}), ...(pitch !== undefined ? { pitch } : {}),
    ...(instrument !== undefined ? { instrument } : {}), ...(instrumentPitch !== undefined ? { instrumentPitch } : {}) };
};
/** 'default' takes her own voice off the card, and with it the 声音描述 and 读法 written there: that is deleting (the words and the dialog). */
export const characterVoiceErases = (request: Pick<CharacterVoiceRequest, 'changed' | 'next' | 'before'>): boolean =>
  request.changed && !request.next && !!(request.before?.description || request.before?.reading?.length);
/** I-288: set_character_voice may also name her instrument and its pitch (semitones); absent = as she has them. */
export interface InstrumentChoice { instrument?: InstrumentName; pitch?: number }
const withoutInstrument = (voice: CharacterVoice | null): string => {
  if (!voice) return 'null';
  const { instrument: _instrument, instrumentPitch: _pitch, ...rest } = voice;
  return JSON.stringify(rest);
};
export function characterVoiceRequest(settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId' | 'voiceOwed'>, card: { id: string; name: string },
  choice: CharacterVoiceChoice, voiceId?: string, instrument?: InstrumentChoice): CharacterVoiceRequest {
  const before = normalizeCharacterVoice((cards.cards.find(item => item.id === card.id) as { voice?: unknown } | undefined)?.voice) ?? null;
  const next = characterVoiceNext(before, choice, voiceId, instrument), fallback = paidVoice(settings);
  const provider = next?.provider ?? fallback, standing = voiceStanding(settings, cards, card.id), chosen = chosenVoice(standing);
  return { id: card.id, name: card.name, active: cards.activeId === card.id, before, next, standing, chosen, previousProvider: chosen?.provider ?? fallback, provider,
    ready: ttsProviderReady(ttsOf(settings), provider), readsWith: readerWith(settings, cards, card.id, next, provider), changed: !!standing.owed || JSON.stringify(before) !== JSON.stringify(next),
    instrumentOnly: !standing.owed && !!before && !!next && withoutInstrument(before) === withoutInstrument(next) };
}
/** The provider that will read this card once `voice` is on it. */
function readerWith(settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId'>, id: string, voice: CharacterVoice | null, provider: TtsProvider): TtsProvider {
  const card = { ...cards.cards.find(item => item.id === id), id, voice: voice ?? undefined };
  try { return characterTtsConfig(settings, card as unknown as VoiceSubject, id === cards.activeId ? settings.model?.path ?? '' : '').provider; } catch { return provider; }
}
const voiceWords = (voice: CharacterVoice | null, provider: TtsProvider): string => voice ? voiceLabel(voice, say) : say('新角色的默认声音（{0}）', say(PROVIDER_LABEL[provider]));
/** The dialog for a paid voice: from, to, how it is charged, Drama 3's limit and spending, a missing key. Never a key or an address. */
export function characterVoiceConfirmation(request: CharacterVoiceRequest, drama3: Drama3View, at: Date): { title: string; detail: string } {
  const label = say(PROVIDER_LABEL[request.provider]);
  const missing = request.ready ? '' : say(request.readsWith === 'fish' && drama3.reachedLimit ? '{0} 还没有填：填好之前她先用她自己的乐器声读（Drama 3 这个月被每月上限挡着，不花钱）。'
    : isPaidProvider(request.readsWith) ? '{0} 还没有填：填好之前她先用{1}读（这个照样计费）。' : '{0} 还没有填：填好之前她先用{1}读（不花钱）。',
    request.provider === 'fish' ? say('Drama 3 的 Key') : say('百炼的连接和 Key'), say(PROVIDER_LABEL[request.readsWith]));
  const erases = characterVoiceErases(request);
  return {
    title: say(request.next ? '{0} 请求把「{1}」的声音换成{2}' : '{0} 请求让「{1}」跟随新角色的默认声音（现在是{2}）', SLOT_AGENTS.channel.name, request.name, label),
    detail: [say('从：{0}', voiceWords(request.chosen, request.previousProvider)), say('改为：{0}', voiceWords(request.next, request.provider)), voiceCostLine(request.provider, at, say),
      request.provider === 'fish' ? drama3LimitLine(drama3) : '', missing,
      erases ? say('这张卡上她自己的声音会整个拿掉，里面写的声音描述和读法一起删掉。') : '',
      say('只改她的声音选择，不马上读，不碰任何 Key；你随时可以在「角色」页「她的声音」里改回免费的声音（她自己的乐器声或系统声音）。')].filter(Boolean).join('\n'),
  };
}

const FALLBACK_WORDS: Readonly<Record<string, string>> = { 'no-key': '还没有填 Key', 'no-voice-id': 'Drama 3 还没有声音编号', 'wrong-gender': '音色和她的性别对不上' };
/** One character's voice as the channel reads it: her own choice (or the default's), and what really reads for her now. */
export interface CharacterVoiceRow {
  id: string; name: string; active: boolean;
  /** Her own voice (provider and that provider's voice id); null = she follows the default voice for new characters. */
  own: { provider: TtsProvider; voiceId: string } | null;
  /** The provider she is set to speak with; `paid` when it costs money. */
  provider: TtsProvider; paid: boolean;
  /** What reads for her now, and why it is another one (no key, no Drama 3 voice id, this month's limit reached). */
  speaksWith: TtsProvider; because?: string;
}
export function characterVoiceRows(settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId'>, drama3: Drama3View): CharacterVoiceRow[] {
  return cards.cards.map(card => {
    const own = normalizeCharacterVoice((card as { voice?: unknown }).voice);
    return { id: card.id, name: card.name, active: card.id === cards.activeId, own: own ? { provider: own.provider, voiceId: own.voiceId } : null, ...voiceOf(settings, cards, card, drama3) };
  });
}

/** Which voice one character is set to, and which one really reads her this moment. */
export type VoiceNow = Pick<CharacterVoiceRow, 'provider' | 'paid' | 'speaksWith' | 'because'>;
/**
 * The one place that answers "which voice reads her now, and does that cost money" (2026-12-25 readings, channel 5): her card, the default for new
 * characters, the saved keys, the voice id, this month's limit. Every answer of the channel that names a voice or a price asks here, never
 * `tts.provider` alone: that is only the default for new characters. `card` null: nobody is on stage, the default speaks.
 */
function voiceOf(settings: AppSettings, cards: Pick<CharacterCardState, 'activeId'>, card: { id: string } | null, drama3: Drama3View): VoiceNow {
  const provider = normalizeCharacterVoice((card as { voice?: unknown } | null)?.voice)?.provider ?? paidVoice(settings);
  let speaksWith: TtsProvider = provider, because: string | undefined;
  try {
    const plan = characterTtsConfig(settings, card as unknown as VoiceSubject | null, card && card.id !== cards.activeId ? '' : settings.model?.path ?? '').voicePlan;
    if (plan) { speaksWith = plan.used; because = plan.fallback ? FALLBACK_WORDS[plan.fallback] : undefined; }
  } catch { /* A card the resolver cannot read: her own choice is still shown. */ }
  if (speaksWith === 'fish' && drama3.reachedLimit) { speaksWith = 'instrument'; because = drama3.recordUnreadable ? '本月的花费记录读写不了、又设了上限' : '本月 Drama 3 已经到上限'; } // I-288: the window's fallback (src/voice/fish-voice-fallback.ts)
  return { provider, paid: isPaidProvider(provider), speaksWith, ...(because ? { because } : {}) };
}
/** The character with the user (nobody: the default for new characters). */
export const voiceNow = (settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId'>, drama3: Drama3View): VoiceNow =>
  voiceOf(settings, cards, cards.cards.find(item => item.id === cards.activeId) ?? null, drama3);
/** Which voice really reads this one now (nobody: the default), someone beside her on stage too; the month's limit counted, but not for the reply that filled it: that one is still paid to its end. */
export const speaksNow = (settings: AppSettings, cards: Pick<CharacterCardState, 'activeId'>, card: { id: string } | null, budget: FishBudgetView | null | undefined, at = new Date()): TtsProvider =>
  voiceOf(settings, cards, card, { ...drama3View(settings, budget, at), ...(budget?.finishing ? { reachedLimit: false } : {}) }).speaksWith;
/** What each line she reads costs with this voice, in plain words. */
export function readingCostLine(voice: VoiceNow): string {
  const used = PROVIDER_LABEL[voice.speaksWith];
  if (isPaidProvider(voice.speaksWith)) return `她现在用${used}读，每读一句都会计费${voice.speaksWith !== voice.provider && voice.because ? `（她选的是${PROVIDER_LABEL[voice.provider]}，${voice.because}）` : ''}。`;
  return voice.paid ? `她选的是${PROVIDER_LABEL[voice.provider]}，但${voice.because ?? '现在用不了'}：先用${used}读，不花钱；能用了以后每读一句都会计费。` : `她现在用${used}读，不花钱。`;
}
/** A voice of the other gender is never read with (the resolver finds another): the answer to a call that set it has to say so. */
export const passedOverNote = (voice: { because?: string } | null | undefined): string =>
  voice?.because === FALLBACK_WORDS['wrong-gender'] ? '这个音色和她的性别对不上，存是存了，她读的时候没有用它，换成了最接近的一个。' : '';

/** The provider set to read this card (null: nobody is on stage). The month's limit is not asked: a voice it pauses is still a paid one. */
export function readerOf(settings: AppSettings, card: VoiceSubject | null): TtsProvider {
  try { return characterTtsConfig(settings, card, settings.model?.path ?? '').provider; }
  catch { return normalizeCharacterVoice(card?.voice)?.provider ?? paidVoice(settings); } // a card the resolver cannot read: her own choice
}

/**
 * set_voice_style's dialog, only when the change turns free reading into paid reading (2026-12-25): which company, that it costs money,
 * and the monthly limit. Never a key or an address.
 */
export function voiceStartsChargingConfirmation(name: string, from: TtsProvider, to: TtsProvider, drama3: Drama3View, at: Date): { title: string; detail: string } {
  const who = name ? say('「{0}」', name) : uiCopyIn('角色', '她'), paused = to === 'fish' && drama3.reachedLimit === true; // at the limit: nothing is billed until it lifts
  return {
    title: say(paused ? '{0} 请求改朗读声音的设置：以后朗读会花钱（{1}）' : '{0} 请求改朗读声音的设置：改完朗读会花钱（{1}）', SLOT_AGENTS.channel.name, say(PROVIDER_LABEL[to])),
    detail: [say(paused ? '{0}现在用{1}读，不花钱；改完选的是{2}，这个月被每月上限挡着（见下面），现在还不计费；下个月或调高上限后用它读，每读一句都会计费。'
      : '{0}现在用{1}读，不花钱；改完用{2}读，每读一句都会计费。', who, say(PROVIDER_LABEL[from]), say(PROVIDER_LABEL[to])), voiceCostLine(to, at, say),
      to === 'fish' ? drama3LimitLine(drama3) : say('每月上限：百炼在这里没有可设的每月上限，花多少看你的百炼账号。'),
      say('只改声音设置，不马上读，不碰任何 Key；你随时可以在「角色」页「她的声音」里改回免费的声音。')].join('\n'),
  };
}

/** list_settings' `voices`: the default for new characters, which keys are saved (never a key), Drama 3's limit and spending, each character. */
export function voiceSpendingView(settings: AppSettings, cards: Pick<CharacterCardState, 'cards' | 'activeId'>, budget: FishBudgetView | null | undefined, at: Date) {
  const tts = ttsOf(settings), drama3 = drama3View(settings, budget, at);
  return { newCharacterDefault: paidVoice(settings), keysSaved: { bailian: ttsProviderReady(tts, 'bailian'), fish: ttsProviderReady(tts, 'fish') }, drama3,
    characters: characterVoiceRows(settings, cards, drama3),
    how: '某个角色自己的声音用 set_character_voice 换；Drama 3 每月上限用 set_setting 的 drama3_monthly_limit 改（都要用户原话，会弹窗）。Key、百炼的连接地址和地域只能用户自己在控制窗口填。' };
}
