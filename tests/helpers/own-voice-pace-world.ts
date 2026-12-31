// The world of the pace tests (I-316): the real tools, the real chat cards and the real voice resolver over the host's own two stores and its one queue. A save
// goes the way it goes in the app (electron/wiring/settings-wiring.ts saveSettings, electron/wiring/card-voice-owed-wiring.ts): in its turn, read by the save's
// own validator against what the sender had seen, her card following it once it is written. Only the files are not there: nothing reaches a disk.
// No key, no request, no sound.
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { AppSettings } from '../../shared/foundation/settings';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import type { TtsConfig } from '../../shared/foundation/tts-config';
import type { ChatSettingCardView } from '../../shared/brain/chat-settings';
import { characterTtsConfig, fishMonthKey, followedVoice } from '../../shared/voice';
import { validateCharacterDraft } from '../../shared/cards/character-cards';
import { AssetRegistry } from '../../electron/foundation/assets';
import { MutationQueue } from '../../electron/foundation/mutation-queue';
import { publicSettings, SettingsStore } from '../../electron/settings/settings';
import { validateSettings } from '../../electron/settings/validation';
import { validateSettingsSave } from '../../electron/settings/save-form';
import { SaveWrites } from '../../electron/settings/save-steps';
import { cardWriter, choiceToSettle, followVoiceSave } from '../../electron/settings/card-voice-owed-host';
import { CardVoiceFollow } from '../../electron/settings/card-voice-follow';
import { CharacterCardStore } from '../../electron/cards/character-cards';
import { saveCharacterVoice } from '../../electron/cards/character-voice-save';
import { withVoiceRevisions } from '../../electron/cards/voice-revision';
import { resolveTtsKey } from '../../electron/voice/tts';
import { createAppTools } from '../../electron/safety/agent-channel/app-tools';
import { AgentToolRegistry } from '../../electron/safety/agent-channel/registry';
import { ChatSettingProposals, chatSettingApplier } from '../../electron/brain/chat-settings';
import { offerSetting } from '../../electron/brain/she-hears/offer';
import type { FishBudgetView } from '../../shared/voice/fish-voice';

// Public channel requests validate card IDs even when both cards live only in memory.
export const HER = '00000000-0000-4000-8000-0000000000c1', OTHER = '00000000-0000-4000-8000-0000000000c2', FISH = 'a'.repeat(32), MODEL = 'C:/m/her.pmx';
export const PAID = { provider: 'instrument', apiHost: 'https://x.example', region: 'cn', model: 'm', voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', rate: 1, apiKey: 'k', introduced: true, fishApiKey: 'x' };
export interface Card { id: string; name: string; voice?: CharacterVoice }
export interface World { voice?: CharacterVoice; other?: CharacterVoice; tts?: object; model?: boolean; hears?: boolean; clips?: (rate: number) => number; full?: boolean; /** On stage with her. */ stage?: string[]; /** Drama 3's month is at the user's limit. */ limit?: () => boolean; /** The month as the host counts it. */ month?: () => FishBudgetView; settings?: (settings: AppSettings) => void; /** The reply being read now and the voice it was started in. */ reading?: () => { characterId: string | null; voice: TtsConfig } | null }

export function world(more: World = {}) {
  const settings = structuredClone(DEFAULT_SETTINGS) as AppSettings; let answer: object = { id: null };
  settings.tts = { ...PAID, ...more.tts } as never; settings.voice.enabled = true; if (more.model !== false) settings.model = { path: MODEL, url: '', name: '' };
  more.settings?.(settings);
  let failing = 0; const warned: unknown[] = []; // the card file taken for this many writes; what the app would only write to its log
  const nowhere = async () => {}, plain = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (bytes: Buffer) => bytes.toString() };
  const store = new SettingsStore('C:/not-written', plain, new AssetRegistry(), nowhere), cards = new CharacterCardStore('C:/not-written', '', async () => { if (failing > 0) { failing--; throw Object.assign(new Error('the card file is taken'), { code: 'EBUSY' }); } }), queue = new MutationQueue(), follow = new CardVoiceFollow();
  Object.assign(store.current, validateSettings(settings, settings));
  const held = cards as unknown as { state: { cards: Card[]; activeId: string } }; // as if read from their files
  const card = (id: string, name: string, voice?: CharacterVoice) => ({ id, ...validateCharacterDraft({ name, ...(voice ? { voice } : {}) }) }) as Card;
  held.state = { ...held.state, activeId: HER, cards: [card(HER, '小测', more.voice), card(OTHER, '阿青', more.other)] };
  const state = () => { const now = cards.publicState(); return { ...now, ...follow.forWindows(store.current.cardVoiceChoices, now.cards) }; }, written: string[] = [], shown: ChatSettingCardView[] = [];
  /** A save of the whole settings, in its turn. */
  const save = (value: AppSettings, guard?: () => void, seen?: AppSettings, cardStays?: boolean) => queue.run(async () => {
    const writes = new SaveWrites(); writes.begin(cardStays);
    await store.update(current => {
      const next = validateSettingsSave(value, current, seen);
      if (next.tts) next.tts = resolveTtsKey(next.tts, current.tts);
      followVoiceSave(follow, { previous: current, next, card: cards.getActive(), cards, followed: followedVoice, writes, publish: () => {}, warn: error => { warned.push(error); } });
      return next;
    }, { writesVoiceChoices: true });
    written.push('settings');
    await writes.settle();
    return publicSettings(store.current);
  }, guard);
  const bridge = { settings: () => publicSettings(store.current), characters: state, windows: () => ({}), interconnected: () => true, perception: () => null,
    saveSettings: (next: AppSettings, guard: () => void, seen?: AppSettings, cardStays?: boolean) => save(next, guard, seen, cardStays),
    commitReadoutVolume: (percent: number, guard: () => void) => queue.run(async () => { await store.update(current => ({ ...current, voice: { ...current.voice, volume: percent / 100 } })); return { persistence: 'saved', presentation: 'not-requested', value: percent }; }, guard),
    saveCharacterVoice: (id: string, voice: CharacterVoice | null, guard: () => void) => queue.run(async () => { const now = await saveCharacterVoice(cards, id, voice, choiceToSettle(store.current, id)); written.push(id); return now; }, guard) };
  const undo: { run(guard: () => void): Promise<void> }[] = [], calls: { unchanged?: true }[] = [];
  const agent = new AgentToolRegistry(createAppTools(bridge as never), { enabled: () => true, interconnect: () => true, confirm: async () => false, called: (call, offer) => { calls.push(call); if (offer) undo.push(offer as never); } });
  const proposals = new ChatSettingProposals({ settings: () => store.current, cards: (() => cards.publicState()) as never, send: (_owner, card) => { shown.push(card); },
    ...(more.clips ? { clips: (_id, voice) => ({ missing: more.clips!(voice.rate), all: 6, full: more.full }) } : {}),
    stage: () => ({ out: !!more.stage, soft: null, ...(more.stage ? { ids: more.stage } : {}) }), budget: () => more.month ? more.month() : ({ month: fishMonthKey(new Date()), bytes: 0, spentMicroUsd: more.limit?.() ? 9_000_000 : 0 }) as never,
    reading: () => more.reading?.() ?? null,
    hears: { on: () => more.hears !== false, ask: async prompt => { asked.push(prompt); return JSON.stringify(answer); } } });
  const asked: string[] = [];
  proposals.connect(chatSettingApplier(createAppTools(bridge as never, { settingVia: 'chat' }), { confirm: async () => false }));
  const say = async (text: string, picked: object, to?: string) => {
    answer = { said: text, ...picked };
    const turn = proposals.beginTurn(text, to);
    const came = await new Promise<boolean>(done => offerSetting(proposals, { ticket: turn.ticket, owner: 1, replyId: 'r1', raw: null, wanted: true }, done));
    return { card: came ? shown.at(-1)! : null, fact: turn.fact };
  };
  const tap = (choiceId = shown.at(-1)!.choices[0]?.choiceId ?? 'c0') => proposals.choose(1, { proposalId: shown.at(-1)!.proposalId, choiceId });
  const voice = (id = HER) => held.state.cards.find(card => card.id === id)!.voice, reads = (id = HER) => characterTtsConfig(store.current, { id, voice: voice(id) }).rate;
  /** Her voice is this one from now on: what the user did meanwhile, at once. */
  const wear = (next?: CharacterVoice, id = HER) => { held.state = { ...held.state, cards: withVoiceRevisions(held.state.cards, held.state.cards.map(card => card.id === id ? { ...card, voice: next } : card)) }; };
  /** A save of the user's own whose turn is now and that is still on its way; `land` lets it be written, and whatever waited behind it goes next. */
  const ahead = (change: () => void | Promise<unknown>) => { let go!: () => void; const gate = new Promise<void>(done => { go = done; }), saved = queue.run(async () => { await gate; await change(); }); return { land: async () => { go(); await saved; } }; };
  /** The next writes of the card file fail (the file is taken); what the card still owes is written by `retry`, as the next start does. */
  const cardFails = (times: number) => { failing = times; }, retry = () => queue.run(() => follow.payAll(store.current.cardVoiceChoices, cards.publicState().cards, cardWriter(cards), error => { throw error; }));
  return { calls, cardFails, retry, warned, owed: () => state().voiceOwed.map(row => row.voice), say, tap, shown, wear, ahead, queue, save: (change: (settings: AppSettings) => void) => { const next = publicSettings(store.current), seen = structuredClone(next); change(next); return save(next, undefined, seen); }, answer: (picked: object) => { answer = picked; }, reads, written, asked, agent, bridge, undo, proposals, voice, settings: () => store.current };
}
export const fish: CharacterVoice = { provider: 'fish', voiceId: FISH }, bailian: CharacterVoice = { provider: 'bailian', voiceId: 'longanhuan_v3.6' };
export const SLOWER = { id: 'character_voice_rate', move: 'down' };
export const system: CharacterVoice = { provider: 'system', voiceId: '' }, READ = { id: 'read_aloud', to: true }, LOUDER = { id: 'readout_volume', move: 'up' };
export const quiet = (settings: AppSettings) => { settings.voice.enabled = false; }, mute = (settings: AppSettings) => { settings.voice.volume = 0; };
export const PAYS = /会用「Drama 3」念，每念一句都用你的额度（付费）/u;
