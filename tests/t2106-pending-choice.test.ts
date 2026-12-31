// One in-memory writer fault, on the page's card follow only. No real files or speech.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings } from '../shared/foundation/settings';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { validateCharacterDraft } from '../shared/cards/character-cards';
import { choiceStanding, followedVoice } from '../shared/voice';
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
import { AgentToolRegistry, type AgentUndoOffer } from '../electron/safety/agent-channel/registry';

const id = '00000000-0000-4000-8000-0000000000c1';
const picked = 'SyntheticLocal';

function fixture(failOnce: boolean, forUndo = false) {
  const order: string[] = [];
  const queue = new MutationQueue(), follow = new CardVoiceFollow();
  const plain = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() };
  const store = new SettingsStore('C:/not-written', plain, new AssetRegistry(), async () => { order.push('settings written'); });
  const settings = structuredClone(DEFAULT_SETTINGS) as AppSettings;
  settings.voice.voiceURI = '';
  Object.assign(store.current, validateSettings(settings, settings));
  const fault = Object.assign(new Error('one synthetic card write failure'), { code: 'EIO' });
  let failFollow = false;
  const cards = new CharacterCardStore('C:/not-written', '', async () => {
    if (failFollow) { failFollow = false; order.push('card EIO'); throw fault; }
    order.push('card written');
  });
  const held = cards as unknown as { state: { activeId: string; cards: unknown[] } };
  held.state = { ...held.state, activeId: id, cards: [
    { id, ...validateCharacterDraft({ name: '小测', voice: { provider: forUndo ? 'instrument' : 'system', voiceId: '' } }) },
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
  const bridge = {
    settings: () => publicSettings(store.current), characters: state, windows: () => ({}), interconnected: () => true, perception: () => null,
    saveCharacterVoice: (target: string, voice: CharacterVoice | null, guard: () => void) => {
      const queued = queue.run(async () => {
        order.push('tool write');
        await saveCharacterVoice(cards, target, voice, choiceToSettle(store.current, target));
        return state();
      }, () => { order.push('tool commit guard'); guard(); });
      order.push('tool queued');
      return queued;
    },
  };
  const offers: AgentUndoOffer[] = [];
  const agent = new AgentToolRegistry(createAppTools(bridge as never), {
    enabled: () => true, interconnect: () => true, confirm: async () => false, called: (_call, offer) => { if (offer) offers.push(offer); },
  });
  const warnings: unknown[] = [];
  function queuePage() {
    const seen = publicSettings(store.current), value = structuredClone(seen);
    value.voice.voiceURI = picked;
    let release!: () => void;
    const blocked = new Promise<void>(done => { release = done; });
    const front = queue.run(async () => { await blocked; order.push('released'); });
    const page = queue.run(async () => {
      failFollow = failOnce;
      const writes = new SaveWrites(); writes.begin();
      await store.update(current => {
        const next = validateSettingsSave(value, current, seen);
        if (next.tts) next.tts = resolveTtsKey(next.tts, current.tts);
        followVoiceSave(follow, { previous: current, next, card: cards.getActive(), cards, followed: followedVoice,
          writes, publish: () => {}, warn: error => { warnings.push(error); } });
        return next;
      }, { writesVoiceChoices: true });
      await writes.settle();
      order.push('page settled');
      return snapshot(); // still inside the page turn, before the channel guard
    });
    order.push('page queued');
    return { front, page, release };
  }
  const retry = () => queue.run(() => follow.payAll(store.current.cardVoiceChoices, cards.publicState().cards,
    cardWriter(cards), error => { throw error; }));
  const chooseOnCard = (voice: CharacterVoice) => queue.run(() =>
    saveCharacterVoice(cards, id, voice, choiceToSettle(store.current, id)));
  return { agent, order, offers, warnings, fault, queue, queuePage, snapshot, retry, chooseOnCard };
}

for (const failOnce of [false, true]) test('an older queued voice request cannot settle the user’s new choice: ' +
  (failOnce ? 'first card write fails' : 'successful follow control'), async () => {
  const { agent, order, warnings, fault, queue, queuePage, snapshot, retry } = fixture(failOnce);
  const { front, page, release } = queuePage();
  const tool = agent.call('set_character_voice', { id, provider: 'instrument' });
  await new Promise<void>(done => setImmediate(done));
  const atGate = [...order];
  release();
  const [, before, result] = await Promise.all([front, page, tool]);
  await queue.idle();
  const after = snapshot(), afterOrder = [...order];
  assert.deepEqual(atGate, ['page queued', 'tool queued'], 'both writes must have joined before release');
  assert.deepEqual(afterOrder.slice(0, 7), [...atGate, 'released', 'settings written',
    failOnce ? 'card EIO' : 'card written', 'page settled', 'tool commit guard']);
  assert.equal(warnings.length, failOnce ? 1 : 0);
  if (failOnce) assert.equal(warnings[0], fault);
  assert.deepEqual(before, { voice: 'system', selected: failOnce ? '' : picked, setting: picked,
    revision: failOnce ? 0 : 1, settled: failOnce ? 0 : 1, seq: 1, choice: picked,
    standing: failOnce ? 'owed' : 'settled', owed: failOnce ? [picked] : [] });

  // Same retry primitive as payOwedAtStart. No legacy store and no file access.
  await retry();
  const retried = snapshot();
  assert.deepEqual({ after, retried, toolWrite: afterOrder.includes('tool write'), accepted: result.ok }, {
    after: before, retried: { ...before, standing: 'settled', settled: 1, selected: picked, revision: 1, owed: [] },
    toolWrite: false, accepted: false,
  }, 'the stale tool must leave the page choice intact, including its retry after a failed follow');
  if (!result.ok) assert.equal(result.error.code, 'unavailable');
});

for (const queued of [true, false]) test('old undo cannot clear a newer voice choice still owed to the card: ' +
  (queued ? 'waiting behind the page' : 'clicked after EIO'), async () => {
  const w = fixture(true, true);
  const initial = await w.agent.call('set_character_voice', { id, provider: 'system' });
  assert.equal(initial.ok, true);
  assert.equal(w.offers.length, 1);
  assert.equal(w.snapshot().voice, 'system');
  w.order.length = 0;
  const undo = () => Promise.resolve().then(() => w.offers[0]!.run(() => {}))
    .then(() => 'accepted', (e: { code?: string }) => e.code);
  const { front, page, release } = w.queuePage();
  const waiting = queued ? undo() : null;
  await new Promise<void>(done => setImmediate(done));
  const atGate = [...w.order];
  release();
  const [, before] = await Promise.all([front, page]);
  const result = await (waiting ?? undo());
  await w.queue.idle();
  assert.deepEqual(atGate, queued ? ['page queued', 'tool queued'] : ['page queued']);
  assert.deepEqual(w.warnings, [w.fault]);
  assert.equal(before.standing, 'owed');
  assert.deepEqual(before.owed, [picked]);
  assert.equal(before.seq, 2);
  assert.equal(before.settled, 1);
  assert.equal(before.selected, '');
  if (queued) assert.ok(w.order.indexOf('tool commit guard') > w.order.indexOf('page settled'));
  const after = w.snapshot();
  await w.retry();
  assert.deepEqual({ after, retried: w.snapshot(), wrote: w.order.includes('tool write'), result }, {
    after: before, retried: { ...before, selected: picked, settled: 2, standing: 'settled', owed: [], revision: before.revision + 1 },
    wrote: false, result: 'unavailable',
  });
});

test('a later explicit choice on the character page supersedes the failed follow, even after retry', async () => {
  const w = fixture(true);
  const { front, page, release } = w.queuePage();
  release();
  const [, before] = await Promise.all([front, page]);
  assert.deepEqual(w.warnings, [w.fault]);
  assert.equal(before.standing, 'owed');
  assert.deepEqual(before.owed, [picked]);
  await w.chooseOnCard({ provider: 'instrument', voiceId: '' });
  const after = w.snapshot();
  assert.equal(after.voice, 'instrument');
  assert.equal(after.standing, 'settled');
  assert.equal(after.settled, before.seq);
  assert.deepEqual(after.owed, []);
  await w.retry();
  assert.deepEqual(w.snapshot(), after);
});

test('an explicit tool choice prepared after the failed follow can replace the pending choice', async () => {
  const w = fixture(true);
  const { front, page, release } = w.queuePage();
  release();
  const [, before] = await Promise.all([front, page]);
  assert.equal(before.standing, 'owed');
  const result = await w.agent.call('set_character_voice', { id, provider: 'instrument' });
  assert.equal(result.ok, true);
  const after = w.snapshot();
  assert.equal(after.voice, 'instrument');
  assert.equal(after.standing, 'settled');
  assert.equal(after.settled, before.seq);
  await w.retry();
  assert.deepEqual(w.snapshot(), after);
});
