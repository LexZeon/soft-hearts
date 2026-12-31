// DeepSeek c608 section 1 (1.1, 1.2, 1.3): the host side of a voice choice whose card write failed. The settings record is the only proof of the debt, so
// no other write may drop it (1.1), the start's voice fill may not give her card another voice while she owes the choice (1.2), and an old debt record is
// judged against the cards as paying left them (1.3). Real settings and card stores in a temp folder; `tests/card-voice-host-world.ts`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CARDS, OWED_FILE, SETTINGS, voiceOf, voiceWorld } from './card-voice-host-world';
import { until } from './helpers/until';

test('1.1 an unrelated write in flight does not drop a voice choice whose card write failed', async () => voiceWorld(async w => {
  const store = w.store(), old = structuredClone(store.current);
  w.failing.add(CARDS);
  let release!: () => void, settingsWrites = 0;
  w.setBeforeWrite(async name => { if (name !== SETTINGS) return; settingsWrites++; if (settingsWrites === 2) await new Promise<void>(resolve => { release = resolve; }); });
  const voiceSave = w.panel('voice-b');
  const unrelated = store.update(() => ({ ...old, appearance: old.appearance === 'dark' ? 'light' : 'dark' })); // an older snapshot, asked for while the save is in flight
  await voiceSave;
  await until(() => release, 'the older snapshot reaches the disk'); // let go before it is there, it would wait for ever (seen 2026-12-29)
  assert.deepEqual(w.pendingVoices(), ['voice-b']);
  release();
  await unrelated;
  w.setBeforeWrite(null); w.failing.clear();
  assert.deepEqual(w.pendingVoices(), ['voice-b'], 'the record is still there');
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
}));
test('1.1 an update is made from the settings as they are when its turn comes, not from the snapshot held while another write was in flight', async () => voiceWorld(async w => {
  const store = w.store();
  let release!: () => void, settingsWrites = 0;
  w.setBeforeWrite(async name => { if (name !== SETTINGS) return; settingsWrites++; if (settingsWrites === 1) await new Promise<void>(resolve => { release = resolve; }); });
  const first = store.update(current => ({ ...current, voice: { ...current.voice, volume: current.voice.volume + 0.25 } }));
  const second = store.update(current => ({ ...current, persona: `${current.persona}!` }));
  const before = { volume: store.current.voice.volume, persona: store.current.persona };
  await until(() => release, 'the first write reaches the disk');
  release(); await Promise.all([first, second]);
  assert.equal(store.current.voice.volume, before.volume + 0.25);
  assert.equal(store.current.persona, `${before.persona}!`, 'neither change takes the other away');
}));
test('1.1 only the settings save may change the choices; a failed earlier write does not stop the next one', async () => voiceWorld(async w => {
  const store = w.store();
  w.failing.add(CARDS); await w.panel('voice-b'); w.failing.clear();
  const wipe = { ...structuredClone(store.current), cardVoiceChoices: undefined };
  await store.update(() => wipe);
  assert.deepEqual(w.pendingVoices(), ['voice-b'], 'a write that does not carry them keeps them');
  w.failing.add(SETTINGS);
  await assert.rejects(store.update(current => ({ ...current, appearance: current.appearance === 'dark' ? 'light' : 'dark' })));
  w.failing.clear();
  await store.update(current => ({ ...current, appearance: current.appearance === 'dark' ? 'light' : 'dark' }));
}));

test('1.2 a start whose payment fails once does not let the voice fill give her card another model\'s voice', async () => voiceWorld(async w => {
  await w.cards().save({ name: '没有声音', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' } as never);
  const bare = w.cards().publicState().cards.find(card => card.name === '没有声音')!.id;
  await w.cards().activate(bare);
  w.failing.add(CARDS);
  await w.panel('voice-b', 'fish', bare);
  assert.deepEqual(w.pendingVoices(), ['voice-b']);
  w.failing.clear();
  await w.bindModel('two', bare, 'voice-c');
  w.failNextCardWrite(1); // the start's payment fails; nothing else is written meanwhile
  await w.restart();
  assert.equal(w.voice(bare), undefined, 'the fill leaves the card she still owes alone');
  assert.deepEqual(w.view().voiceSetAside, [], 'her choice is not set aside');
  await w.restart();
  assert.equal(w.voice(bare), 'voice-b', 'the next start pays it');
}));

test('1.3 an old debt record for the voice the start just paid is dropped without a notice, and its file goes', async () => voiceWorld(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  await writeFile(path.join(w.directory, OWED_FILE), JSON.stringify({ version: 1, owed: [{ id: w.id, voice: voiceOf('voice-b'), cardWas: voiceOf('voice-a') }] }));
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
  assert.deepEqual(w.view().voiceSetAside, []);
  assert.equal(await w.onDisk(OWED_FILE), null);
}));
