// An earlier style request wants the instrument already bound to this model. The card reads with
// a system voice. A later user choice lands ahead of the card write, but its first follow fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings } from '../shared/foundation/settings';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { validateCharacterDraft } from '../shared/cards/character-cards';
import { choiceStanding, followedVoice, DEFAULT_TTS_CONFIG } from '../shared/voice';
import { AssetRegistry } from '../electron/foundation/assets';
import { MutationQueue } from '../electron/foundation/mutation-queue';
import { publicSettings, SettingsStore } from '../electron/settings/settings';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { SaveWrites } from '../electron/settings/save-steps';
import { cardWriter, choiceToSettle, followVoiceSave } from '../electron/settings/card-voice-owed-host';
import { CardVoiceFollow } from '../electron/settings/card-voice-follow';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { saveCharacterVoice } from '../electron/cards/character-voice-save';
import { resolveTtsKey } from '../electron/voice/tts';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';

const id = '00000000-0000-4000-8000-0000000000c1';
const picked = 'SyntheticLocal';

for (const two of [false, true]) test('set_voice_style preserves a new owed choice ' +
  (two ? 'between its settings and card writes' : 'ahead of its card-only write'), async () => {
  const order: string[] = [];
  const queue = new MutationQueue(), follow = new CardVoiceFollow();
  const plain = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() };
  const store = new SettingsStore('C:/not-written', plain, new AssetRegistry(), async () => { order.push('settings written'); });
  const settings = structuredClone(DEFAULT_SETTINGS) as AppSettings;
  settings.voice.voiceURI = '';
  const modelPath = 'C:/not-written/synthetic.pmx';
  settings.model = { path: modelPath, url: '', name: '' };
  settings.tts = { ...DEFAULT_TTS_CONFIG, introduced: true, styleBindings: [
    { characterId: id, modelPath, provider: 'instrument', voice: 'test', instruction: '', emotion: 'custom', rate: 1 },
  ] };
  Object.assign(store.current, validateSettings(settings, settings));
  const fault = Object.assign(new Error('one synthetic card write failure'), { code: 'EIO' });
  let attempts = 0;
  const cards = new CharacterCardStore('C:/not-written', '', async () => {
    attempts++;
    if (attempts === 1) { order.push('card EIO'); throw fault; }
    order.push('card written');
  });
  const held = cards as unknown as { state: { activeId: string; cards: unknown[] } };
  held.state = { ...held.state, activeId: id, cards: [
    { id, ...validateCharacterDraft({ name: '小测', voice: { provider: 'system', voiceId: '' } }) },
  ] };
  const state = () => {
    const raw = cards.publicState();
    return { ...raw, ...follow.forWindows(store.current.cardVoiceChoices, raw.cards) };
  };
  const snapshot = () => {
    const s = state(), card = s.cards.find(c => c.id === id)!, choice = store.current.cardVoiceChoices?.[id];
    return { voice: card.voice?.provider, selected: card.voice?.voiceId, setting: store.current.voice.voiceURI,
      revision: card.voiceRev ?? 0, settled: card.voiceSettled ?? 0, seq: choice?.seq, choice: choice?.voice.voiceId,
      standing: choiceStanding(choice, card), owed: s.voiceOwed.map(o => o.voice.voiceId) };
  };
  const warnings: unknown[] = [];
  const save = async (value: AppSettings, seen: AppSettings) => {
    const writes = new SaveWrites(); writes.begin();
    await store.update(current => {
      const next = validateSettingsSave(value, current, seen);
      if (next.tts) next.tts = resolveTtsKey(next.tts, current.tts);
      followVoiceSave(follow, { previous: current, next, card: cards.getActive(), cards, followed: followedVoice,
        writes, publish: () => {}, warn: error => { warnings.push(error); } });
      return next;
    }, { writesVoiceChoices: true });
    await writes.settle();
    return publicSettings(store.current);
  };
  const read = () => publicSettings(store.current);
  const bridge = {
    settings: read, characters: state, windows: () => ({}), interconnected: () => true, perception: () => null,
    saveSettings: (next: AppSettings, guard: () => void, seen: AppSettings) => {
      order.push('style queued');
      return queue.run(() => save(next, seen), guard);
    },
    saveCharacterVoice: (target: string, voice: CharacterVoice | null, guard: () => void) => {
      order.push('card queued');
      return queue.run(async () => {
        order.push('tool write');
        await saveCharacterVoice(cards, target, voice, choiceToSettle(store.current, target));
        return state();
      }, () => { order.push('card guard'); guard(); });
    },
  };
  const agent = new AgentToolRegistry(createAppTools(bridge as never), {
    enabled: () => true, interconnect: () => true, confirm: async () => false, called: () => {},
  });
  const seen = read(), edit = structuredClone(seen);
  edit.voice.voiceURI = picked;
  const tick = () => new Promise<void>(done => setImmediate(done));
  let open!: () => void, commit!: () => void;
  const gate = new Promise<void>(done => { open = done; });
  const pageGate = new Promise<void>(done => { commit = done; });
  const front = queue.run(() => gate);
  function pageSave() {
    order.push('page queued');
    return queue.run(async () => {
      await pageGate;
      await save(edit, seen);
      order.push('page settled');
      return snapshot();
    });
  }
  // In the mixed case the settings part goes first. The page still has its old baseline.
  const first = two ? null : pageSave();
  const tool = agent.call('set_voice_style', { provider: 'instrument', ...(two ? { instruction: '轻一点' } : {}) });
  await tick();
  const page = first ?? pageSave();
  open(); await tick();
  const queued = [...order];
  commit();
  const [, before, result] = await Promise.all([front, page, tool]);
  await queue.idle();
  const after = snapshot(), written = order.includes('tool write');
  assert.deepEqual(queued, two ? ['style queued', 'page queued', 'settings written', 'card queued']
    : ['page queued', 'card queued'], 'the old request must be waiting before the page writes');
  assert.deepEqual(order.slice(queued.length, queued.length + 4), ['settings written', 'card EIO', 'page settled', 'card guard']);
  assert.equal(warnings.length, 1); assert.equal(warnings[0], fault);
  assert.equal(store.current.tts?.styleBindings?.[0]?.instruction, two ? '轻一点' : '');
  assert.deepEqual(before, { voice: 'system', selected: '', setting: picked, revision: 0, settled: 0,
    seq: 1, choice: picked, standing: 'owed', owed: [picked] });

  await queue.run(() => follow.payAll(store.current.cardVoiceChoices, cards.publicState().cards,
    cardWriter(cards), error => { throw error; }));
  assert.deepEqual({ after, retried: snapshot(), written, accepted: result.ok }, {
    after: before, retried: { ...before, standing: 'settled', settled: 1, selected: picked, revision: 1, owed: [] },
    written: false, accepted: false,
  }, 'the pending user choice must survive the stale style request and reach the card on retry');
  if (!result.ok) assert.equal(result.error.code, 'unavailable');
});
