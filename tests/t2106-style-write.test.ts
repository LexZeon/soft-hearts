// Only synthetic in-memory stores. The user's write owns the real host queue while the agent plans its save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FISH, HER, MODEL, OTHER, fish, world } from './helpers/own-voice-pace-world';

const binding = (characterId = HER) => ({ characterId, modelPath: MODEL, voice: 'test', instruction: '', emotion: 'custom', rate: 1, fishVoiceId: FISH });
const style = 'set_voice_style';
const mixed = { rate: 0.85, actingStyle: '轻一点' };
const saved = { ...fish, rate: 0.7 };
const queued = () => new Promise<void>(done => setImmediate(done));

test('style write: the card pace already saved by the user wins the card-only turn', async () => {
  const w = world({ voice: fish }), gate = w.ahead(() => {});
  const user = w.bridge.saveCharacterVoice(HER, saved, () => {});
  const call = w.agent.call(style, { rate: 0.85 });
  await queued(); await gate.land(); await user;
  const result = await call;
  assert.equal(w.voice()?.rate, 0.7);
  assert.deepEqual([result.ok, w.written, w.undo.length], [false, [HER], 0]);
  if (!result.ok) assert.match(result.error.message, /什么都没改/u);
});

test('style write: the same binding changed ahead, so neither store is overwritten', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [binding()] } }), gate = w.ahead(() => {});
  const user = w.save(s => { s.tts!.styleBindings![0]!.fishActingStyle = '清楚一点'; });
  const call = w.agent.call(style, mixed);
  await queued(); await gate.land(); await user;
  const result = await call;
  assert.equal(w.settings().tts!.styleBindings![0]!.fishActingStyle, '清楚一点');
  assert.deepEqual([result.ok, w.voice(), w.written, w.undo.length], [false, fish, ['settings'], 0]);
});

test('style write: a card change ahead of the settings step stops the whole mixed request', async () => {
  const w = world({ voice: fish }), gate = w.ahead(() => w.wear(saved));
  const call = w.agent.call(style, mixed);
  await queued(); await gate.land();
  const result = await call;
  assert.deepEqual([w.voice(), w.written, result.ok], [saved, [], false]);
});

test('style write: changing model while queued also stops a card-only write', async () => {
  const w = world({ voice: fish }), gate = w.ahead(() => { w.settings().model!.path = 'C:/m/new.pmx'; });
  const call = w.agent.call(style, { rate: 0.85 });
  await queued(); await gate.land();
  assert.deepEqual([(await call).ok, w.voice(), w.written], [false, fish, []]);
});

test('style write: a different reader or a different system voice cannot be silently substituted', async () => {
  const w = world({ voice: fish }), gate = w.ahead(() => { w.settings().tts!.fishApiKey = ''; });
  const pace = w.agent.call(style, { rate: 0.85 });
  await queued(); await gate.land();
  assert.deepEqual([(await pace).ok, w.voice(), w.written], [false, fish, []]);

  const v = world({ voice: fish }), ahead = v.ahead(() => { v.settings().voice.voiceURI = 'synthetic-user-choice'; });
  const provider = v.agent.call(style, { provider: 'system' });
  await queued(); await ahead.land();
  assert.deepEqual([(await provider).ok, v.voice(), v.written], [false, fish, []]);
});

test('style write: a synthetic credential becoming available would start paid reading in either save path', async () => {
  for (const model of [true, false]) {
    const voice = { ...fish, voiceId: '' }, w = world({ voice, model, tts: { fishApiKey: '' } });
    const gate = w.ahead(() => { w.settings().tts!.fishApiKey = 'synthetic'; });
    const call = w.agent.call(style, { voiceId: FISH });
    await queued(); await gate.land();
    assert.deepEqual([(await call).ok, w.voice(), w.written, w.undo.length], [false, voice, [], 0]);
  }
});

test('style write: an intervening real card save after the first write is kept and reported as partial', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [binding()] } }), save = w.bridge.saveSettings;
  const gate = w.ahead(() => {});
  w.bridge.saveSettings = async (...args) => {
    const pending = save(...args);
    void w.bridge.saveCharacterVoice(HER, saved, () => {});
    return pending;
  };
  const call = w.agent.call(style, mixed);
  await queued(); await gate.land();
  const result = await call;
  assert.equal(w.voice()?.rate, 0.7);
  assert.deepEqual([w.settings().tts!.styleBindings![0]!.fishActingStyle, w.written, w.undo.length], ['轻一点', ['settings', HER], 1]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error.message, /设置已经保存.*没有继续/u);
  // The half that was saved has its own way back, and the user's pace is not part of it.
  await w.undo[0]!.run(() => {});
  assert.deepEqual([w.settings().tts!.styleBindings![0]!.fishActingStyle, w.voice()?.rate], [undefined, 0.7]);
});

test('style write: the second step alone would turn free reading into paid reading', async () => {
  const voice = { ...fish, voiceId: '' }, w = world({ voice, model: false, tts: { fishApiKey: '' } });
  const save = w.bridge.saveSettings;
  w.bridge.saveSettings = async (...args) => {
    const pending = save(...args);
    const ahead = w.ahead(() => { w.settings().tts!.fishApiKey = 'synthetic'; });
    const result = await pending; await ahead.land(); return result;
  };
  const result = await w.agent.call(style, { actingStyle: '轻一点', voiceId: FISH });
  assert.deepEqual([result.ok, w.voice(), w.written], [false, voice, ['settings']]);
});

test('style write: unrelated bindings survive and her own settings follow is accepted before the rate step', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [binding(), binding(OTHER)] } }), gate = w.ahead(() => {});
  const user = w.save(s => { s.tts!.styleBindings![1]!.rate = 1.25; });
  const call = w.agent.call(style, { ...mixed, voiceId: 'b'.repeat(32) });
  await queued(); await gate.land(); await user;
  const result = await call;
  assert.equal(result.ok, true);
  assert.deepEqual([w.voice()?.rate, w.voice()?.voiceId, w.settings().tts!.styleBindings!.find(b => b.characterId === OTHER)?.rate],
    [0.85, 'b'.repeat(32), 1.25]);
});

test('style write: an ordinary second write failure keeps the existing partial-save explanation', async () => {
  const w = world({ voice: fish });
  w.bridge.saveCharacterVoice = async () => { throw new Error('disk'); };
  const result = await w.agent.call(style, mixed);
  assert.equal(result.ok, true);
  if (result.ok) assert.match((result.result as { note: string }).note, /角色卡这次没有写进去/u);
  assert.deepEqual([w.written, w.voice()], [['settings'], fish]);
});
