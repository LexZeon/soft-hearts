// 「跟随默认」 chosen for her stays chosen (docs/claude/2026-12-25-approval-card.md, 3): the start's fill gives a card without a voice the one she speaks with
// now, which is right for a card nobody ever chose for and wrong for one the user just told to follow the default. The real stores on real files, the
// real start steps (pay, fill through the start door, the instrument move).
import assert from 'node:assert/strict';
import test from 'node:test';
import { voiceWorld } from './card-voice-host-world';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import { characterTtsConfig, type VoiceSubject } from '../shared/voice/character-voice-resolver';

type World = Parameters<Parameters<typeof voiceWorld>[0]>[0];
const standard = (w: World, provider: 'instrument' | 'system' | 'fish') => w.store().update(now => ({ ...now, tts: { ...now.tts!, provider } }));
const reads = (w: World) => characterTtsConfig(w.store().current, w.card() as unknown as VoiceSubject).provider;
const move = (w: World) => migrateToInstrumentVoice({ settings: () => w.store().current, savedSettings: true, unreadable: null, update: change => w.store().update(change), hold: change => w.store().hold(change),
  cards: () => w.cards().publicState().cards.map(card => ({ id: card.id, voice: card.voice })), presetInstruments: async () => new Map([[w.id, 'hum' as const]]),
  setVoices: voices => w.startCards().setVoicesCounted(voices).then(result => result.applied), now: () => new Date(0), log: () => {} });

test('told to follow the default, she still does after two restarts, and goes along when the default changes', async () => voiceWorld(async w => {
  await standard(w, 'instrument');
  await w.editCard(null);
  for (let i = 0; i < 2; i++) { await w.restart(); await move(w); assert.equal(w.card()!.voice, undefined, `start ${i + 1} wrote a voice on her card`); }
  assert.equal(reads(w), 'instrument');
  await standard(w, 'system');
  assert.equal(reads(w), 'system');
}));

test('a paid voice kept with her model does not come back over 「跟随默认」 at the next start', async () => voiceWorld(async w => {
  await w.panel('voice-b', 'fish'); // the model's own settings name Drama 3 for her
  await standard(w, 'instrument');
  await w.editCard(null);
  assert.equal(reads(w), 'instrument');
  await w.restart();
  assert.equal(reads(w), 'instrument', 'she would cost money again without anybody saying so');
}));

test('a card nobody chose a voice for (an older version, a new card) still gets the one she speaks with now', async () => voiceWorld(async w => {
  await w.cards().save({ name: '另一位', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' });
  const other = w.cards().publicState().cards.find(card => card.name === '另一位')!;
  assert.deepEqual([other.voice, other.voiceSettled], [undefined, undefined], 'fixture: never chosen');
  await w.restart();
  assert.equal(w.card(other.id)!.voice?.provider, 'fish');
}));

test('a voice chosen again after 「跟随默认」 is hers again after a restart', async () => voiceWorld(async w => {
  await w.editCard(null);
  await w.editCard({ provider: 'fish', voiceId: 'voice-c' });
  await w.restart();
  assert.equal(w.voice(), 'voice-c');
}));

test('「跟随默认」 said of a card nobody had chosen for yet also stays after a restart', async () => voiceWorld(async w => {
  await w.cards().save({ name: '另一位', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' });
  const other = w.cards().publicState().cards.find(card => card.name === '另一位')!;
  await w.editCard(null, other.id);
  await w.restart();
  assert.equal(w.card(other.id)!.voice, undefined);
}));
