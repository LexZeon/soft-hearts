// Her pace while her card still owes a voice the user picked in the settings (docs/claude/2026-12-29-voice-queue.md): 「你念得太快」, 「改回原来的」 and
// set_setting character_voice_rate go onto the voice picked last, never back to the one it replaced. The host's own stores and queue
// (tests/helpers/own-voice-pace-world.ts); a card write fails as in the app: it is logged and stays owed. No key, no request, no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import '../shared/foundation/ui-copy.en';
import type { AppSettings } from '../shared/foundation/settings';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { FISH, HER, MODEL, bailian, fish, SLOWER, system, world } from './helpers/own-voice-pace-world';

type W = ReturnType<typeof world>;
const RATE = 'character_voice_rate';
const pace = (w: W, value: number) => w.agent.call('set_setting', { id: RATE, value });
const undo = (w: W) => w.undo.at(-1)!.run(() => {});
const kept = (provider?: 'system' | 'instrument' | 'fish' | 'bailian') => ({ characterId: HER, modelPath: MODEL, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom' as const, rate: 1, fishVoiceId: FISH, ...(provider ? { provider } : {}) });
/** A voice picked for her in the settings (her own binding names it: shared/voice/character-voice-settle.ts followedVoice). */
const picking = (provider: 'system' | 'instrument' | 'fish' | 'bailian') => (settings: AppSettings) => { settings.tts!.styleBindings = [{ ...kept(), ...settings.tts!.styleBindings?.[0], provider }]; };
/** The same, with her card not written: it is owed. */
const picks = async (w: W, change: (settings: AppSettings) => void) => {
  w.cardFails(1);
  await w.save(change);
  assert.equal(w.owed().length, 1, 'the pick is owed');
};

test('a free voice just picked and not on her card yet, then 「慢一点」: that voice at the new pace, and nothing owed', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  await picks(w, picking('system'));
  const done = await pace(w, 85);
  assert.ok(done.ok, JSON.stringify(done));
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate, w.owed()], ['system', 0.85, []]);
  assert.deepEqual([(done.result as { previous: number }).previous, (done.result as { value: number }).value], [100, 85]);
  await undo(w); // the number alone: her voice stays the one picked
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate, w.owed()], ['system', undefined, []]);
  await w.retry();
  assert.equal(w.voice()?.provider, 'system', 'nor at the next start');
});

test('the same said to her: the tap on the card of 「你念得太快」 does not bring the paid voice back', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  assert.ok((await w.say('你念得太快', SLOWER)).card);
  await picks(w, picking('system'));
  await w.tap();
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate, w.owed()], ['system', 0.85, []]);
});

test('「改回原来的」 after a free voice was picked: the voice picked, at the pace from before', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  w.proposals.beginTurn('你好');
  assert.equal((await pace(w, 70)).ok, true);
  await picks(w, picking('system'));
  const { card } = await w.say('改回原来的', { id: RATE, move: 'back' });
  assert.ok(card);
  await w.tap();
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate ?? 1, w.owed()], ['system', 1, []]);
});

test('the pace she has already in the voice picked: it is put on her card all the same, and she stops being read in the paid one', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  await picks(w, picking('system'));
  const done = await pace(w, 100);
  assert.ok(done.ok, JSON.stringify(done));
  assert.deepEqual([w.voice()?.provider, w.owed()], ['system', []]);
  assert.equal(w.calls.at(-1)?.unchanged, undefined, 'another voice reads her now: the 撤回 of something older does not stand for it');
  assert.match((done.result as { note?: string }).note ?? '', /选的声音.*写进去了/, 'and it is said');
  assert.equal((await pace(w, 100)).ok, true);
  assert.equal(w.calls.at(-1)?.unchanged, true, 'once more: nothing to write any more');
});

test('her instrument voice picked: no pace of its own, said so, and the pick is still owed', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  await picks(w, picking('instrument'));
  const done = await pace(w, 85);
  assert.equal(done.ok, false);
  if (!done.ok) assert.match(done.error.message, /设置里刚选的声音没有自己的语速，什么都没改/u);
  assert.deepEqual([w.voice(), w.owed()[0]?.provider], [fish, 'instrument']);
  await w.retry();
  assert.equal(w.voice()?.provider, 'instrument');
});

test('a paid voice picked and not on her card yet: a pace alone does not start the paying, and the pick is not lost', async () => {
  const w = world({ voice: system, tts: { provider: 'system', fishVoiceId: FISH } });
  await picks(w, picking('fish'));
  const done = await pace(w, 85);
  assert.equal(done.ok, false);
  if (!done.ok) assert.match(done.error.message, /付费/u);
  assert.deepEqual([w.voice(), w.owed()[0]?.provider, w.written.filter(item => item !== 'settings')], [system, 'fish', []]);
});

test('taken back while a newer pick is owed: the newer pick stays, whether it is of the same kind or not', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  assert.equal((await pace(w, 85)).ok, true);
  await picks(w, picking('system'));
  await assert.rejects(undo(w), /声音之后又改过了，没有撤回/u);
  assert.deepEqual([w.voice()?.provider, w.owed()[0]?.provider], ['fish', 'system']);

  const v = world({ voice: system, tts: { provider: 'system' } });
  assert.equal((await pace(v, 85)).ok, true);
  await picks(v, settings => { settings.voice.voiceURI = 'Zira'; });
  await undo(v);
  assert.deepEqual([v.voice()?.voiceId, v.voice()?.rate, v.owed()], ['Zira', undefined, []]);
});

test('a pick saved while the pace waits for its turn, its card not written: the pace goes onto the pick', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  w.cardFails(1);
  const save = w.save(picking('system')), done = pace(w, 85);
  await save;
  assert.ok((await done).ok);
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate, w.owed()], ['system', 0.85, []]);

  // Picked in the list of system voices: nothing but that name and what she owes tells it.
  const v = world({ voice: system });
  v.cardFails(1);
  const named = v.save(settings => { settings.voice.voiceURI = 'Zira'; }), then = pace(v, 85);
  await named;
  assert.ok((await then).ok);
  assert.deepEqual([v.voice()?.voiceId, v.voice()?.rate, v.owed()], ['Zira', 0.85, []]);
});

test('taken back while a paid voice is owed and a free one reads her: the paying does not start with it', async () => {
  const w = world({ voice: fish, tts: { provider: 'bailian', fishApiKey: '', styleBindings: [kept()] } });
  assert.equal((await pace(w, 85)).ok, true);
  w.wear(system);
  await picks(w, picking('bailian'));
  await assert.rejects(undo(w), /没有撤回/u);
  assert.deepEqual([w.voice(), w.owed()[0]?.provider], [system, 'bailian']);
});

test('the debt is paid while the pace waits: that is no change of the user\'s', async () => {
  const w = world({ voice: fish, tts: { provider: 'fish' } });
  await picks(w, picking('system'));
  const paid = w.retry(), done = pace(w, 85);
  await paid;
  assert.ok((await done).ok);
  assert.deepEqual([w.voice()?.provider, w.voice()?.rate], ['system', 0.85]);
});

test('kept with her model (a voice without its key is picked, another company stands in): the number there, and the pick stays hers', async () => {
  const w = world({ voice: bailian, tts: { provider: 'bailian', fishApiKey: '', styleBindings: [kept()] } });
  await picks(w, picking('fish'));
  w.cardFails(1);
  assert.equal((await pace(w, 85)).ok, true);
  assert.deepEqual([w.voice(), w.settings().tts!.styleBindings![0]!.rate, w.owed()[0]?.provider], [bailian, 0.85, 'fish']);
  await undo(w);
  assert.deepEqual([w.voice()?.provider, w.settings().tts!.styleBindings![0]!.rate], ['fish', 1], 'that save wrote what was owed');
});

test('what the internal channel reads is the pace the change starts from, and the refusals are in English too', async () => {
  const w = world({ voice: { ...fish, rate: 0.7 }, tts: { provider: 'fish' } });
  await picks(w, picking('instrument'));
  const listed = await w.agent.call('list_settings', {});
  assert.ok(listed.ok);
  assert.equal((listed.result as { settings: { id: string; value: unknown }[] }).settings.find(row => row.id === RATE)!.value, null, 'her instrument voice has none');
  const { uiHostLine } = await import('../src/foundation/host-line');
  setUiLanguage('en');
  try { for (const line of ['设置里刚选的声音没有自己的语速，什么都没改。', '设置里刚选的付费声音还没写进她的角色卡，写进去就开始花钱，语速没有改。请在「角色」页「她的声音」里再选一次。', '她的声音刚刚又改过，语速没有改，请再试一次。', '这个版本还不能这样改她声音的语速，可以在「角色」页「她的声音」里改。']) assert.doesNotMatch(uiHostLine(line), /\p{Script=Han}/u, line); }
  finally { setUiLanguage('zh-CN'); }
});
