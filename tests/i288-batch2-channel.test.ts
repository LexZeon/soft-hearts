// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): the user's own Claude can choose her instrument voice through
// the internal channel like any free voice: set_character_voice provider 'instrument', her instrument and pitch for any provider of her own,
// set_setting voice_provider 'instrument'. Free: no user's words, no dialog, undoable. A paid choice still asks with its price, and an
// instrument or pitch change never hides one. Keys never cross. Synthetic world (tests/helpers/app-tools-world.ts); no Electron, no Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_TOOLS, agentSetting, settingValueNeedsConsent } from '../shared/safety/agent-channel';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import * as appTools from '../electron/safety/agent-channel/app-tools';
import { characterVoiceArgs } from '../electron/safety/agent-channel/tools/voice';
import { A, B, WORDS, makeWorld, type Tweak } from './helpers/app-tools-world';

type World = ReturnType<typeof makeWorld>;
const registryFor = (world: World) => {
  const asked: { title: string; detail: string }[] = [];
  let undo: { label: string; run(guard: () => void): unknown } | undefined;
  world.state.interconnect = true;
  const registry = new AgentToolRegistry(appTools.createAppTools(world.bridge, world.options), {
    enabled: () => true, interconnect: () => true,
    confirm: async request => { asked.push({ title: request.title, detail: request.detail }); return true; },
    called: (_summary, offer) => { undo = offer; }, now: () => 0, confirmTimeoutMs: 1000, runTimeoutMs: 1000,
  });
  return { registry, asked, undo: () => undo };
};
const voiceOf = (world: World, id: string) => (world.state.cards.cards.find(card => card.id === id) as { voice?: unknown }).voice;
const call = async (name: string, args: Record<string, unknown>, tweak?: Tweak, before?: (world: World) => void) => {
  const world = makeWorld(tweak); before?.(world);
  const run = registryFor(world);
  return { world, ...run, result: await run.registry.call(name, args) };
};

test('the catalog offers her instrument voice, her instrument and her pitch; the provider choice lists it first', () => {
  const tool = AGENT_TOOLS.find(item => item.name === 'set_character_voice')!;
  const properties = tool.inputSchema.properties as Record<string, { enum?: string[]; minimum?: number; maximum?: number }>;
  assert.deepEqual(properties.provider.enum, ['instrument', 'system', 'bailian', 'fish', 'default']);
  assert.deepEqual(properties.instrument.enum, ['square', 'hum', 'ocarina', 'cello']);
  assert.deepEqual([properties.pitch.minimum, properties.pitch.maximum], [-12, 12]);
  const spec = agentSetting('voice_provider')!;
  assert.ok(spec.kind === 'enum');
  assert.equal(spec.choices[0].value, 'instrument');
  assert.equal(settingValueNeedsConsent(spec, 'instrument'), false, 'free: no words, no dialog');
  assert.equal(settingValueNeedsConsent(spec, 'fish'), true);
});

test('set_character_voice instrument: direct, no words, no dialog, undoable; with an instrument and a pitch', async () => {
  const done = await call('set_character_voice', { id: B, provider: 'instrument', instrument: 'ocarina', pitch: -3 });
  assert.ok(done.result.ok, JSON.stringify(done.result));
  assert.equal(done.asked.length, 0);
  assert.deepEqual(voiceOf(done.world, B), { provider: 'instrument', voiceId: '', instrument: 'ocarina', instrumentPitch: -3 });
  assert.equal((done.result as { result: { paid: boolean } }).result.paid, false);
  await done.undo()!.run(() => {});
  assert.equal(voiceOf(done.world, B), undefined, 'undone');
});

test('changing only the instrument or the pitch of a Drama 3 voice is free; a new Drama 3 voice id with it still asks with its price', async () => {
  const fish = (world: World) => { (world.state.cards.cards[1] as { voice?: unknown }).voice = { provider: 'fish', voiceId: 'g6_drama' }; };
  const instrumentOnly = await call('set_character_voice', { id: B, provider: 'fish', instrument: 'hum', pitch: 2 }, 'paid-fish', fish);
  assert.ok(instrumentOnly.result.ok, JSON.stringify(instrumentOnly.result));
  assert.equal(instrumentOnly.asked.length, 0, 'no new spending decision');
  assert.deepEqual(voiceOf(instrumentOnly.world, B), { provider: 'fish', voiceId: 'g6_drama', instrument: 'hum', instrumentPitch: 2 });
  const withNewId = await call('set_character_voice', { id: B, provider: 'fish', voiceId: 'other_voice', instrument: 'hum' }, 'paid-fish', fish);
  assert.equal(!withNewId.result.ok && withNewId.result.error.code, 'needs_user_words', 'an instrument rides along, the paid change still needs the words');
  assert.deepEqual(voiceOf(withNewId.world, B), { provider: 'fish', voiceId: 'g6_drama' });
  const fromFree = await call('set_character_voice', { id: B, provider: 'fish', instrument: 'hum' }, 'paid-fish');
  assert.equal(!fromFree.result.ok && fromFree.result.error.code, 'needs_user_words', 'moving to a paid voice with an instrument is still a spending decision');
});

test('the arguments: an instrument voice has no voice id; default takes no instrument; the pitch is whole semitones within an octave; keys stay closed', () => {
  assert.throws(() => characterVoiceArgs({ id: A, provider: 'instrument', voiceId: 'x' }), /没有 voiceId/u);
  assert.throws(() => characterVoiceArgs({ id: A, provider: 'default', instrument: 'hum' }), /default/u);
  assert.throws(() => characterVoiceArgs({ id: A, provider: 'instrument', instrument: 'flute' }), /instrument/u);
  for (const pitch of [13, -13, 1.5, '2']) assert.throws(() => characterVoiceArgs({ id: A, provider: 'instrument', pitch }), /pitch/u, String(pitch));
  for (const extra of [{ apiKey: 'sk-x' }, { fishApiKey: 'x' }, { apiHost: 'evil.example' }])
    assert.throws(() => characterVoiceArgs({ id: A, provider: 'instrument', ...extra }), /不认识的参数/u);
  assert.deepEqual(characterVoiceArgs({ id: A, provider: 'instrument', instrument: 'square', pitch: 0 }), { id: A, provider: 'instrument', instrument: { instrument: 'square', pitch: 0 } });
});

test('set_setting voice_provider instrument: direct; the default for new characters becomes her instrument voice; the preview of it is free', async () => {
  const done = await call('set_setting', { id: 'voice_provider', value: 'instrument' }, 'paid-fish');
  assert.ok(done.result.ok, JSON.stringify(done.result));
  assert.equal(done.asked.length, 0);
  assert.equal(done.world.state.settings.tts?.provider, 'instrument');
  // The voice the preview plays is free: the user's words are enough, no dialog.
  const preview = await call('voice_preview', { userWords: WORDS }, undefined, world => { (world.state.cards.cards[0] as { voice?: unknown }).voice = { provider: 'instrument', voiceId: '' }; });
  assert.equal(preview.asked.length, 0, 'no dialog for a free voice');
  // Her Drama 3 voice: the preview spends, so it always asks in the app, with the user's words or not.
  const paid = await call('voice_preview', { userWords: WORDS }, 'paid-fish', world => { (world.state.cards.cards[0] as { voice?: unknown }).voice = { provider: 'fish', voiceId: 'g6_drama' }; });
  assert.equal(paid.asked.length, 1, 'a Drama 3 preview shows the dialog');
});
