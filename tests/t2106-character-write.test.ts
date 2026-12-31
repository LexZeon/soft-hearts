import assert from 'node:assert/strict';
import test from 'node:test';
import { HER, OTHER, system, world } from './helpers/own-voice-pace-world';

// The user's page is saving before the tool. Hold the queue until both have joined it.
// The page uses validateSettingsSave and followVoiceSave; the tool uses the real card store.
async function race(w: ReturnType<typeof world>, edit: Parameters<typeof w.save>[0], id: string, provider: string) {
  const gate = w.ahead(() => {});
  const first = w.save(edit);
  const tool = w.agent.call('set_character_voice', { id, provider });
  await new Promise<void>(done => setImmediate(done));
  await gate.land();
  await first;
  return tool;
}

test('set_character_voice leaves the system voice the user just chose on the page', async () => {
  const w = world({ voice: system });
  const result = await race(w, s => { s.voice.voiceURI = 'SyntheticLocal'; }, HER, 'instrument');
  assert.equal(w.settings().voice.voiceURI, 'SyntheticLocal');
  assert.equal(w.voice()?.voiceId, 'SyntheticLocal');
  assert.equal(w.voice()?.provider, 'system');
  assert.deepEqual(w.written, ['settings']);
  assert.equal(w.undo.length, 0);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'unavailable');
    assert.match(result.error.message, /声音变了.*什么都没改/u);
  }
});

for (const other of [system, undefined]) test('default became paid in the queue: ' + (other ? 'keep her own voice' : 'do not even mark the blank card'), async () => {
  const w = world({ other });
  const result = await race(w, s => { s.tts!.provider = 'fish'; }, OTHER, 'default');
  assert.equal(w.settings().tts?.provider, 'fish');
  assert.equal(w.voice(OTHER)?.provider, other?.provider);
  assert.deepEqual(w.written, ['settings']);
  assert.equal(w.undo.length, 0);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'unavailable');
    assert.match(result.error.message, /默认声音.*变了.*什么都没改/u);
  }
});

test('a default change does not stop an explicit free choice on another card', async () => {
  const w = world({ other: system });
  const result = await race(w, s => { s.tts!.provider = 'fish'; }, OTHER, 'instrument');
  assert.equal(result.ok, true);
  assert.equal(w.voice(OTHER)?.provider, 'instrument');
  assert.deepEqual(w.written, ['settings', OTHER]);
});

test('queued voice change still checks the channel at commit', async () => {
  const w = world({ voice: system }), gate = w.ahead(() => w.agent.revoke());
  const tool = w.agent.call('set_character_voice', { id: HER, provider: 'instrument' });
  await new Promise<void>(done => setImmediate(done));
  await gate.land();
  const result = await tool;
  await w.queue.idle();
  assert.equal(w.voice()?.provider, 'system');
  assert.deepEqual(w.written, []);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'channel_off');
});

test('a missing target is not the same as an existing card with no voice', async () => {
  // Only the list returned to the channel changes. A missing target must not reach the writer.
  const w = world(), read = w.bridge.characters;
  const gate = w.ahead(() => {
    w.bridge.characters = () => { const state = read(); return { ...state, cards: state.cards.filter(c => c.id !== OTHER) }; };
  });
  const tool = w.agent.call('set_character_voice', { id: OTHER, provider: 'system' });
  await new Promise<void>(done => setImmediate(done));
  await gate.land();
  const result = await tool;
  assert.deepEqual(w.written, []);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error.message, /角色卡已经不在/u);
});
