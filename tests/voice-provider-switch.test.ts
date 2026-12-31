// Trying another provider for her voice and coming back (2026-12-12, docs/claude/2026-12-12-i288-trial-and-c518.md): the voice id she had with the
// provider she leaves stays on her card, so a Drama 3 voice survives an afternoon with her instrument. Real card store in a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { saveCharacterVoice } from '../electron/cards/character-voice-save';
import { characterVoiceNext } from '../electron/safety/agent-channel/tools/voice-spend';
import { normalizeCharacterVoice, portableCharacterVoice, sameCharacterVoice, voiceOnProvider, withKeptVoices, type CharacterVoice } from '../shared/foundation/character-voice';
import { voiceFormOf, voiceFormOnProvider, voiceFormUnchanged, voiceFromForm } from '../shared/voice/character-voice-form';
import { movedVoice } from '../shared/voice/instrument-migration';

const HERS: CharacterVoice = { provider: 'fish', voiceId: 'g6two', rate: 0.9, description: '二十出头的女生' };
async function withStore(run: (store: CharacterCardStore, directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-voice-switch-'));
  try { const store = new CharacterCardStore(directory, 'legacy persona'); await store.load(); await run(store, directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}
const voiceOf = (store: CharacterCardStore, id: string) => store.publicState().cards.find(card => card.id === id)!.voice;

test('the page: her instrument saved, then Drama 3 chosen again shows the voice id and pace she had, after a restart too', async () => withStore(async (store, directory) => {
  const id = store.publicState().activeId;
  await saveCharacterVoice(store, id, HERS);
  await saveCharacterVoice(store, id, voiceFromForm(voiceFormOnProvider(voiceFormOf(voiceOf(store, id), undefined), 'instrument')));
  assert.equal(voiceOf(store, id)!.provider, 'instrument');
  const restarted = new CharacterCardStore(directory, 'legacy persona'); await restarted.load();
  const back = voiceFormOnProvider(voiceFormOf(voiceOf(restarted, id), undefined), 'fish');
  assert.deepEqual([back.voiceId, back.rate, back.description], ['g6two', 0.9, '二十出头的女生']);
  await saveCharacterVoice(restarted, id, voiceFromForm(back));
  assert.deepEqual(voiceOf(restarted, id), HERS, 'exactly the voice she had');
}));

test('a writer that knows nothing about kept voices loses none of them, and an unsaved look at another provider is not a change', async () => withStore(async store => {
  const id = store.publicState().activeId;
  await saveCharacterVoice(store, id, HERS);
  await saveCharacterVoice(store, id, { provider: 'instrument', voiceId: '' });
  await saveCharacterVoice(store, id, { provider: 'system', voiceId: 'Microsoft Huihui' });
  assert.deepEqual(voiceOf(store, id)!.kept, { fish: { voiceId: 'g6two', rate: 0.9 } });
  await saveCharacterVoice(store, id, { provider: 'bailian', voiceId: 'longanhuan_v3.1' });
  assert.deepEqual(voiceOf(store, id)!.kept, { system: { voiceId: 'Microsoft Huihui' }, fish: { voiceId: 'g6two', rate: 0.9 } });
  for (const through of ['instrument', 'system', 'bailian'] as const) {
    const form = voiceFormOnProvider(voiceFormOnProvider(voiceFormOf(HERS, undefined), through), 'fish');
    assert.ok(voiceFormUnchanged(HERS, form), `fish → ${through} → fish leaves nothing to save`);
  }
  assert.ok(!voiceFormUnchanged(HERS, voiceFormOnProvider(voiceFormOf(HERS, undefined), 'instrument')), 'her instrument chosen is a change');
}));

test('an id typed on the page and not saved yet is still there after looking at another provider', () => {
  const typed = { ...voiceFormOf(HERS, undefined), voiceId: 'newone' };
  assert.equal(voiceFormOnProvider(voiceFormOnProvider(typed, 'instrument'), 'fish').voiceId, 'newone');
});

test('the agent channel: "换成乐器声" and back keeps her Drama 3 voice; an id that is given wins; the move from the system voice keeps that one', () => {
  const onInstrument = characterVoiceNext(HERS, 'instrument')!;
  assert.deepEqual(characterVoiceNext(onInstrument, 'fish'), HERS);
  assert.equal(characterVoiceNext(onInstrument, 'fish', 'other')!.voiceId, 'other');
  assert.equal(characterVoiceNext(HERS, 'bailian')!.voiceId, '', 'a provider she never had starts without a voice');
  assert.equal(voiceOnProvider(movedVoice({ provider: 'system', voiceId: 'Microsoft Huihui', rate: 1.2, pitch: 1.1 }), 'system').voiceId, 'Microsoft Huihui');
});

test('what is kept follows the same rules as a voice: no path, no other provider, never hers now, never in an export, and not part of "the same voice"', () => {
  const odd = normalizeCharacterVoice({ ...HERS, kept: { fish: { voiceId: 'mine' }, instrument: { voiceId: 'x' }, openai: { voiceId: 'x' }, bailian: 'x', system: { voiceId: 'C:\\voices\\a.wav', apiKey: 'no' } } })!;
  assert.deepEqual(odd, HERS);
  const onInstrument = withKeptVoices(HERS, { provider: 'instrument', voiceId: '', description: HERS.description });
  assert.deepEqual(onInstrument.kept, { fish: { voiceId: 'g6two', rate: 0.9 } });
  assert.ok(!JSON.stringify(portableCharacterVoice(onInstrument)).includes('g6two'));
  assert.ok(sameCharacterVoice(onInstrument, { provider: 'instrument', voiceId: '', description: HERS.description }));
});
