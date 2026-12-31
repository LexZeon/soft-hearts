// What the internal channel says about her voice (docs/claude/2026-12-25-readings-channel.md): a changed voice is the one that reads her, the undo
// puts back her card and what is kept with the model, there is no undo back to a paid voice, and every answer that names a voice or a price asks
// what really reads her now, never the default for new characters. Invented data, the real host and tools; nothing is spent.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { followedVoice } from '../shared/voice/character-voice-settle';
import { A, type Tweak } from './helpers/app-tools-world';
import { truthWorld, type TruthWorld } from './helpers/app-tools-truth';

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-channel-voice-'));
const worlds: TruthWorld[] = [];
after(async () => { for (const world of worlds) await world.host.dispose(); rmSync(root, { recursive: true, force: true }); });

type Provider = 'instrument' | 'system' | 'bailian' | 'fish';
/** Her card's voice and the default for new characters, which is another one; `binding`: what is kept with her and this model. */
async function open(voice: CharacterVoice | null, standard: Provider, binding?: Record<string, unknown>, tweak: Tweak = 'paid-fish'): Promise<TruthWorld> {
  const world = await truthWorld(path.join(root, String(worlds.length)), tweak);
  worlds.push(world);
  if (voice) world.card(A).voice = voice; else delete world.card(A).voice;
  const settings = world.state.settings;
  settings.tts = { ...settings.tts!, provider: standard, ...(binding ? { styleBindings: [{ characterId: A, modelPath: settings.model!.path, voice: 'longanlingxin_v3.1', instruction: '', emotion: 'custom', rate: 1, ...binding }] as never } : {}) };
  return world;
}
const ok = async (world: TruthWorld, tool: string, args: Record<string, unknown> = {}): Promise<any> => {
  const done = await world.call(tool, args);
  assert.ok(done.ok, `${tool}: ${JSON.stringify(done.error)}`);
  return done.result;
};
const everything = (world: TruthWorld) => JSON.stringify([world.card(A).voice ?? null, world.state.settings.tts]);

test('a free voice for her, and back: her card and what is kept with the model are both as before', async () => {
  for (const binding of [undefined, { provider: 'instrument' }]) {
    const world = await open({ provider: 'instrument', voiceId: '', instrument: 'hum' }, 'instrument', binding), before = everything(world);
    const said = await ok(world, 'set_voice_style', { provider: 'system' });
    assert.equal(world.reads().provider, 'system');
    assert.deepEqual([said.provider, said.speaksWith, said.paid], ['system', 'system', false]);
    await ok(world, 'undo_last_action');
    assert.equal(world.reads().provider, 'instrument', 'the undo said it worked');
    assert.equal(everything(world), before);
  }
});

test('from a paid voice to a free one there is no undo, and the answer says who has to do it', async () => {
  for (const provider of ['fish', 'bailian'] as const) {
    const world = await open({ provider, voiceId: provider === 'fish' ? 'mine' : 'longanlingxin_v3.1' }, 'instrument');
    const said = await ok(world, 'set_voice_style', { provider: 'system' });
    assert.equal(world.reads().provider, 'system');
    assert.equal(world.undoLabel(), null, 'going back would start the cost again without the user’s words and the dialog');
    assert.match(said.note, /不能撤回/u); assert.match(said.note, /回到付费声音得用户自己点/u);
    assert.equal((await world.call('undo_last_action')).ok, false);
    assert.equal(world.reads().provider, 'system');
  }
});

test('she follows a default that was paid: no undo either', async () => {
  const world = await open(null, 'fish', { fishVoiceId: 'mine' });
  assert.equal(world.reads().provider, 'fish');
  await ok(world, 'set_voice_style', { provider: 'instrument' });
  assert.equal(world.reads().provider, 'instrument');
  assert.equal(world.undoLabel(), null);
});

test('a paid provider left over in what is kept with the model never comes back with the undo', async () => {
  const world = await open({ provider: 'instrument', voiceId: '' }, 'instrument', { provider: 'fish', fishVoiceId: 'mine' });
  assert.equal(world.reads().provider, 'instrument');
  await ok(world, 'set_voice_style', { provider: 'system' });
  await ok(world, 'undo_last_action');
  assert.equal(world.reads().provider, 'instrument');
  assert.notEqual((world.state.settings.tts!.styleBindings![0] as { provider?: string }).provider, 'fish');
});

test('undo after the default became paid: refused, nothing is spent', async () => {
  const world = await open(null, 'instrument');
  await ok(world, 'set_voice_style', { provider: 'system' });

test('the same with a paid default whose key is not filled in yet: free today, it would start by itself the day the key is there', async () => {
  const world = await open(null, 'instrument');
  await ok(world, 'set_voice_style', { provider: 'system' });
  world.state.settings.tts = { ...world.state.settings.tts!, provider: 'bailian', apiKey: '' };
  const now = everything(world);
  assert.equal((await world.call('undo_last_action')).ok, false);
  assert.equal(everything(world), now);
});
  assert.ok(world.undoLabel());
  world.state.settings.tts!.provider = 'bailian';
  assert.equal((await world.call('undo_last_action')).ok, false);
  assert.equal(world.reads().provider, 'system');
});

test('her own Bailian or Drama 3 voice with nothing kept for this model: the asked-for voice and pace are what reads her', async () => {
  const cases: [CharacterVoice, Record<string, unknown>, Partial<ReturnType<TruthWorld['reads']>>][] = [
    [{ provider: 'bailian', voiceId: 'longanlingxin_v3.1' }, { voice: 'longxiaochun_v2' }, { voice: 'longxiaochun_v2', rate: 1 }],
    [{ provider: 'bailian', voiceId: 'longxiaochun_v2' }, { rate: 1.3 }, { voice: 'longxiaochun_v2', rate: 1.3 }],
    [{ provider: 'bailian', voiceId: 'longanlingxin_v3.1', rate: 0.9 }, { voice: 'longxiaochun_v2', rate: 1.2 }, { voice: 'longxiaochun_v2', rate: 1.2 }],
    [{ provider: 'bailian', voiceId: 'longxiaochun_v2', rate: 0.9 }, { emotion: 'cheerful' }, { voice: 'longxiaochun_v2', rate: 0.9 }],
    [{ provider: 'fish', voiceId: 'mine' }, { voiceId: 'other' }, { fishVoiceId: 'other', rate: 1 }],
    [{ provider: 'fish', voiceId: 'mine' }, { rate: 1.3 }, { fishVoiceId: 'mine', rate: 1.3 }],
  ];
  for (const [voice, asked, reads] of cases) {
    const world = await open(voice, 'instrument'), before = everything(world), was = world.reads(), what = JSON.stringify([voice, asked]);
    const said = await ok(world, 'set_voice_style', asked), now = world.reads();
    assert.equal(now.provider, voice.provider);
    assert.deepEqual(Object.fromEntries(Object.keys(reads).map(key => [key, now[key as keyof typeof now]])), reads, what);
    assert.deepEqual([said.provider, said.paid, said.rate], [voice.provider, true, now.rate], what);
    await ok(world, 'undo_last_action');
    assert.deepEqual(world.reads(), was, what); assert.equal(everything(world), before, what);
  }
});

test('a voice found for her, not picked: setting only the emotion or the pace does not pick one', async () => {
  for (const asked of [{ emotion: 'cheerful' }, { rate: 1.2 }]) {
    const world = await open({ provider: 'bailian', voiceId: '', description: '低沉的男声' }, 'instrument');
    const was = world.reads();
    assert.notEqual(was.voice, 'longanlingxin_v3.1', 'found for him, not the default one');
    await ok(world, 'set_voice_style', asked);
    assert.equal(world.reads().voice, was.voice);
    assert.equal(world.card(A).voice?.voiceId, '');
  }
});

test('a voice of the other gender is not what reads her, and both calls say so', async () => {
  const his: CharacterVoice = { provider: 'bailian', voiceId: '', description: '低沉的男声' }, asked = 'longanlingxin_v3.1';
  for (const [tool, args] of [['set_voice_style', { voice: asked }], ['set_character_voice', { id: A, provider: 'bailian', voiceId: asked }]] as const) {
    const world = await open(his, 'instrument');
    const said = await ok(world, tool, args);
    assert.notEqual(world.reads().voice, asked);
    assert.match(said.note, /性别对不上/u, tool);
  }
});

test('the voice asked for is already kept with the model while her card names another: it is hers now', async () => {
  const world = await open({ provider: 'bailian', voiceId: 'longanlingxin_v3.1' }, 'instrument', { voice: 'longxiaochun_v2' });
  assert.equal(world.reads().voice, 'longanlingxin_v3.1');
  await ok(world, 'set_voice_style', { voice: 'longxiaochun_v2' });
  assert.equal(world.reads().voice, 'longxiaochun_v2');
  await ok(world, 'undo_last_action');
  assert.equal(world.reads().voice, 'longanlingxin_v3.1');
});

test('a setting of a voice she does not read with is kept, does not touch her card, and the answer says so', async () => {
  const world = await open({ provider: 'instrument', voiceId: '' }, 'instrument');
  const said = await ok(world, 'set_voice_style', { voiceId: 'other' });
  assert.deepEqual(world.card(A).voice, { provider: 'instrument', voiceId: '' });
  assert.match(said.note, /先存着/u); assert.match(said.note, /不花钱/u);
});

/** Everything the channel answers about her voice now. */
async function answers(world: TruthWorld) {
  const status = (await ok(world, 'get_status')).voice, row = (await ok(world, 'list_settings')).voices.characters.find((item: { id: string }) => item.id === A);
  await ok(world, 'set_read_aloud', { state: 'off' });
  return { status, row, aloud: await ok(world, 'set_read_aloud', { state: 'on' }), style: await ok(world, 'set_voice_style', { emotion: 'cheerful' }) };
}
test('what reads her and what it costs is one answer everywhere, whatever the default for new characters is', async () => {
  const cases: [string, CharacterVoice | null, Provider, Tweak, Provider, boolean, Provider][] = [
    ['her own is paid, the default is free', { provider: 'bailian', voiceId: 'longanlingxin_v3.1' }, 'instrument', 'paid-fish', 'bailian', true, 'bailian'],
    ['her own is free, the default is paid', { provider: 'system', voiceId: '' }, 'bailian', 'paid-fish', 'system', false, 'system'],
    ['she follows a paid default', null, 'bailian', 'paid-fish', 'bailian', true, 'bailian'],
    ['her own has no key, the stand-in is free', { provider: 'fish', voiceId: 'mine' }, 'instrument', 'senses-on', 'fish', true, 'instrument'],
    ['her own has no key, the stand-in costs money', { provider: 'fish', voiceId: 'mine' }, 'bailian', 'senses-on', 'fish', true, 'bailian'],
    ['this month’s limit is reached', { provider: 'fish', voiceId: 'mine' }, 'system', 'fish-spent', 'fish', true, 'instrument'],
  ];
  for (const [what, voice, standard, tweak, provider, paid, speaks] of cases) {
    const world = await open(voice, standard, undefined, tweak), costs = speaks === 'bailian' || speaks === 'fish';
    for (const [where, said] of Object.entries(await answers(world))) {
      assert.deepEqual([said.provider, said.paid, said.speaksWith], [provider, paid, speaks], `${what}: ${where}`);
      if (typeof said.note !== 'string') continue;
      if (costs) { assert.match(said.note, /每读一句都会计费/u, `${what}: ${where}`); assert.doesNotMatch(said.note, /不花钱|免费/u, `${what}: ${where}`); }
      else { assert.match(said.note, /不花钱/u, `${what}: ${where}`); assert.doesNotMatch(said.note, /她现在用.*都会计费/u, `${what}: ${where}`); }
    }
  }
});

test('the dialog for a paid voice says whether what stands in until the key is there costs money', async () => {
  for (const [standard, words] of [['bailian', /这个照样计费/u], ['instrument', /不花钱/u]] as const) {
    const world = await open({ provider: 'instrument', voiceId: '' }, standard, undefined, 'senses-on');
    await ok(world, 'set_character_voice', { id: A, provider: 'fish', voiceId: 'mine' });
    assert.equal(world.asked.length, 1);
    assert.match(world.asked[0]!.detail, words);
    assert.equal(world.reads().provider, standard);
  }
});

test('the control window: her own paid voice with nothing kept yet, a voice or a pace picked there reaches her card', () => {
  const model = { path: 'C:\\models\\a.pmx', name: 'a', url: '' }, base = (bindings: unknown[]) => ({ voice: {}, model, tts: { provider: 'instrument', apiKey: '••••', apiHost: 'dashscope.example', voice: 'longanlingxin_v3.1', rate: 1, styleBindings: bindings } }) as never;
  const card = { id: A, voice: { provider: 'bailian', voiceId: 'longanlingxin_v3.1' } as CharacterVoice };
  const kept = (voice: string, rate: number) => base([{ characterId: A, modelPath: model.path, voice, instruction: '', emotion: 'custom', rate }]);
  assert.equal(followedVoice(base([]), kept('longxiaochun_v2', 1), card)?.voiceId, 'longxiaochun_v2');
  assert.equal(followedVoice(base([]), kept('longanlingxin_v3.1', 1.4), card)?.rate, 1.4);
  assert.deepEqual(followedVoice(base([]), kept('longxiaochun_v2', 1.4), card), { provider: 'bailian', voiceId: 'longxiaochun_v2', rate: 1.4 });
  assert.equal(followedVoice(base([]), kept('longanlingxin_v3.1', 1), card), null, 'only the emotion was set: her card stays');
  // No voice of Bailian's was ever picked for her: the one she read with is found from her card, and stays found, not picked, when only the emotion is set.
  const open = { id: A, voice: { provider: 'bailian', voiceId: '' } as CharacterVoice }, read = characterTtsConfig(base([]), open, model.path);
  assert.equal(followedVoice(base([]), kept(read.voice, read.rate), open), null);
  assert.deepEqual(followedVoice(base([]), kept(read.voice, 1.4), open), { provider: 'bailian', voiceId: '', rate: 1.4 });
});

test('something older is kept with the model: the undo leaves her the voice she really had', async () => {
  // Her card names one Drama 3 voice, the model still holds another (the character page writes only the card). Asking for the voice she already
  // has changes only what is kept with the model, so the card "did not move" on the way there, and must not move on the way back either.
  const world = await open({ provider: 'fish', voiceId: 'mine' }, 'instrument', { fishVoiceId: 'older' });
  await ok(world, 'set_voice_style', { voiceId: 'mine', actingStyle: 'soft' });
  await ok(world, 'undo_last_action');
  assert.equal(world.reads().fishVoiceId, 'mine', 'she never read with the older one');
  assert.deepEqual(world.card(A).voice, { provider: 'fish', voiceId: 'mine' });
});

test('a pace alone does not take her off the default for new characters', async () => {
  const world = await open(null, 'fish');
  world.state.settings.tts!.fishVoiceId = 'standard';
  const said = await ok(world, 'set_voice_style', { rate: 1.3 });
  assert.equal(world.reads().rate, 1.3);
  assert.equal(world.card(A).voice, undefined, 'a voice written on her card would keep her on the paid one after the default became free');
  assert.equal(said.herOwnVoice, undefined);
  world.state.settings.tts = { ...world.state.settings.tts!, provider: 'instrument' };
  assert.equal(world.reads().provider, 'instrument');
});

test('a change with no way back takes the older way back with it: 撤回 never undoes something else instead', async () => {
  const world = await open({ provider: 'fish', voiceId: 'mine' }, 'instrument');
  await ok(world, 'set_read_aloud', { state: world.state.settings.voice.enabled ? 'off' : 'on' });
  assert.ok(world.undoLabel());
  await ok(world, 'set_voice_style', { provider: 'system' });
  assert.equal(world.undoLabel(), null);
});

test('nobody on stage and a paid voice of her own on the card: a changed voice or pace is the one that reads her, and the undo puts it back', async () => {
  for (const [provider, id, args] of [['bailian', 'longanlingxin_v3.1', { voice: 'longanhuan_v3.1', rate: 1.2 }], ['fish', 'mine', { voiceId: 'other', rate: 0.8 }]] as const) {
    const world = await open({ provider, voiceId: id }, 'instrument');
    world.state.settings.model = null as never;
    const before = everything(world), said = await ok(world, 'set_voice_style', { ...args });
    const reads = world.reads();
    assert.equal(reads.provider, provider);
    assert.equal(provider === 'fish' ? reads.fishVoiceId : reads.voice, provider === 'fish' ? 'other' : 'longanhuan_v3.1', 'the answer said it worked');
    assert.equal(reads.rate, args.rate);
    assert.deepEqual([said.provider, said.rate, provider === 'fish' ? said.voiceId : said.voice], [provider, reads.rate, provider === 'fish' ? reads.fishVoiceId : reads.voice]);
    assert.deepEqual(world.asked, [], 'the same provider: no new cost to agree to');
    const tts = world.state.settings.tts!;
    assert.deepEqual([tts.voice, tts.fishVoiceId ?? '', tts.rate], ((was: any) => [was.voice, was.fishVoiceId ?? '', was.rate])(JSON.parse(before)[1]), 'the default for new characters is not hers to change');
    await ok(world, 'undo_last_action');
    assert.equal(everything(world), before);
  }
});

test('nobody on stage: what she does not read with is said to wait, and her card stays', async () => {
  const world = await open({ provider: 'instrument', voiceId: '' }, 'bailian');
  world.state.settings.model = null as never;
  const said = await ok(world, 'set_voice_style', { voice: 'longanhuan_v3.1' });
  assert.equal(world.reads().provider, 'instrument');
  assert.equal(said.speaksWith, 'instrument'); assert.match(said.note, /先存着/u);
});

test('nobody on stage, but a model she had before is remembered: a mood that will not be heard is not called done', async () => {
  const world = await open({ provider: 'bailian', voiceId: 'longanlingxin_v3.1' }, 'instrument', { emotion: 'custom', instruction: '慢慢说' });
  world.state.settings.model = null as never;
  const said = await ok(world, 'set_voice_style', { instruction: '快一点', rate: 1.3 });
  assert.equal(characterTtsConfig(world.state.settings, world.card(A) as never, '').instruction, '慢慢说', 'fixture: the kept one speaks');
  assert.match(said.note, /风格文字写进了默认设置.*听起来没有变/u);
  assert.doesNotMatch(said.note, /语速写进了/u);
  assert.equal(world.reads().rate, 1.3);
});

test('「跟随默认」 said of a card that has no voice yet is still written on it, so a later start does not give her one', async () => {
  const world = await open(null, 'instrument');
  const said = await ok(world, 'set_character_voice', { id: A, provider: 'default' });
  assert.equal(said.unchanged, true);
  assert.deepEqual(world.ops.filter(op => (op as { op: string }).op === 'saveCharacterVoice'), [{ op: 'saveCharacterVoice', id: A, voice: null }], 'the page’s own save leaves the mark the start step reads');
  assert.equal(world.undoLabel(), null, 'nothing about her voice changed');
});
