// 「说慢一点」 for a voice of her own (Bailian, Drama 3): the card changes the pace that voice is read with, on the card of whoever was spoken to, at the
// same place as the slider of 「她的声音」 and set_voice_style. And a card that starts reading aloud with a paid voice says so before the tap.
// The real tools and the real chat cards over a fake host; no key, no request, no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppSettings } from '../shared/foundation/settings';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import type { TtsConfig } from '../shared/foundation/tts-config';
import { characterTtsConfig, inheritedPace } from '../shared/voice';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { chatSettingApplier } from '../electron/brain/chat-settings';
import { CallOffers } from '../electron/voice/call-offers';
import { FrozenReadingVoices } from '../electron/voice/frozen-reading-voices';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { until } from './helpers/until';
import { bailian, FISH, fish, HER, LOUDER, MODEL, mute, OTHER, PAYS, quiet, READ, SLOWER, system, world, type World } from './helpers/own-voice-pace-world';

for (const [voice, name] of [[fish, 'Drama 3'], [bailian, '百炼']] as const) test(`${name}: slower is offered for that voice, says whose, and the next line is read with it`, async () => {
  const w = world({ voice }), { card, fact } = await w.say('说慢一点行不行', SLOWER);
  assert.deepEqual([card?.settingId, card?.label, card?.current, card?.choices.map(choice => choice.label), fact, card?.detail],
    ['character_voice_rate', `小测的声音（${name}）语速`, '正常 100%', ['慢一点 85%', '70%'], undefined, undefined]);
  const done = await w.tap();
  assert.equal(done?.state, 'applied');
  assert.match(done!.message!, new RegExp(`小测的声音（${name}）语速」改为 慢一点 85%`, 'u'));
  assert.deepEqual([w.reads(), w.voice()?.rate, w.voice()?.voiceId, w.settings().voice.rate, w.written], [0.85, 0.85, voice.voiceId, 1, [HER]]);
});

test('in a call the same words bring the same card: with her mark, and with the switch off from her own block', async () => {
  for (const hears of [true, false]) {
    const w = world({ voice: fish, hears }), offers = new CallOffers({ takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null as never }, chatSettings: w.proposals });
    w.answer({ said: '念得太快', ...SLOWER });
    const turn = offers.begin('你念得太快了');
    assert.equal(!!turn.settingProposal, !hears);
    offers.offer(turn, 1, 'r1', hears ? null : JSON.stringify({ id: 'character_voice_rate', value: 85, choices: [85, 70] }), hears);
    await until(() => w.shown.length);
    assert.equal(w.shown[0]!.label, '小测的声音（Drama 3）语速');
  }
});

test('「改回去」 is back at 100% whatever is kept with her model, and a second 「再慢一点」 goes on from where it is', async () => {
  const binding = { characterId: HER, modelPath: MODEL, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', rate: 1, fishVoiceId: FISH };
  const w = world({ voice: fish, tts: { styleBindings: [binding] } });
  await w.say('说慢一点', SLOWER); await w.tap();
  assert.deepEqual([w.voice()?.rate, w.settings().tts!.styleBindings![0]!.rate], [0.85, 1], 'her own voice: on her card, and there only');
  const { card } = await w.say('再慢一点', SLOWER);
  assert.match(w.asked.at(-1)!, /【用户刚刚改过】她声音的语速（character_voice_rate）\n/u);
  assert.deepEqual(card?.choices.map(choice => choice.label), ['70%', '55%']);
  await w.say('改回去', { id: 'character_voice_rate', to: 100 }); await w.tap();
  assert.equal(w.reads(), 1);
});

test('the same place as set_voice_style: either reads what the other wrote, and the user\'s Claude can take it back', async () => {
  const w = world({ voice: fish, other: fish }), value = async () => ((await w.agent.call('list_settings', {})) as { result: { settings: { id: string; value: unknown }[] } }).result.settings.find(row => row.id === 'character_voice_rate')?.value;
  assert.equal((await w.agent.call('set_voice_style', { rate: 0.9 })).ok, true);
  assert.equal(await value(), 90);
  assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 75 })).ok, true);
  assert.deepEqual([await value(), w.reads(), w.voice()?.rate], [75, 0.75, 0.75]);
  await w.undo.at(-1)!.run(() => {});
  assert.deepEqual([await value(), w.reads()], [90, 0.9]);
  assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 75, characterId: OTHER })).ok, false, 'whose it is comes only from the chat');
});

test('said to someone else on stage: their voice slows, the desktop companion\'s and the one for everyone stay', async () => {
  for (const [voice, name] of [[fish, 'Drama 3'], [{ provider: 'system', voiceId: '' } as CharacterVoice, '系统声音']] as const) {
    const w = world({ voice: { ...fish, rate: 1.2 }, other: voice }), { card } = await w.say('你说慢一点', SLOWER, OTHER);
    assert.deepEqual([card?.label, card?.current], [`阿青的声音（${name}）语速`, '正常 100%']);
    assert.equal((await w.tap())?.state, 'applied');
    assert.deepEqual([w.voice(OTHER)?.rate, w.voice()?.rate, w.settings().voice.rate], [0.85, 1.2, 1]);
  }
  const quiet = world({ voice: fish, other: { provider: 'instrument', voiceId: '' } });
  assert.equal((await quiet.say('你说慢一点', { id: 'voice_rate', move: 'down' }, OTHER)).card, null, 'an instrument voice has no pace yet');
});

test('said to someone else on stage who has no pace of her own: the one for everyone is not offered, so the desktop companion does not slow with her', async () => {
  const w = world({ tts: { provider: 'system' } }), { card, fact } = await w.say('你说慢一点', { id: 'voice_rate', move: 'down' }, OTHER);
  assert.equal(card, null);
  assert.match(fact!, /「系统声音语速」是大家共用的，改了别的角色也会跟着变/u);
  assert.equal((await w.say('说慢一点', { id: 'voice_rate', move: 'down' })).card?.settingId, 'voice_rate', 'to the desktop companion as before');
});

test('one pace is listed at a time: hers where it is paid, the one for everyone with the system voice; with her instrument voice a fact', async () => {
  const listed = async (voice: CharacterVoice | undefined, hears: boolean) => {
    const w = world({ voice, hears });
    if (!hears) return w.proposals.beginTurn('说慢一点').instruction?.('<a>', '</a>') ?? '';
    await w.say('说慢一点', { id: null });
    return w.asked.at(-1)!;
  };
  for (const hears of [true, false]) {
    const paid = await listed(fish, hears), system = await listed({ provider: 'system', voiceId: '' }, hears);
    assert.match(paid, /(?:^|[^_])character_voice_rate=100/u); assert.doesNotMatch(paid, /(?<!character_)voice_rate=/u);
    assert.match(system, /(?<!character_)voice_rate=100/u); assert.doesNotMatch(system, /character_voice_rate=/u);
  }
  const { card, fact } = await world().say('说慢一点', { id: 'voice_rate', move: 'down' });
  assert.equal(card, null);
  assert.match(fact!, /只管系统声音，你现在用的是自己的乐器声/u);
});

test('she follows the paid default voice: the pace is kept with her model, and nobody\'s card is written', async () => {
  const w = world({ tts: { provider: 'bailian' } });
  await w.say('说慢一点', SLOWER);
  assert.equal((await w.tap())?.state, 'applied');
  assert.deepEqual([w.reads(), w.voice(), w.written], [0.85, undefined, ['settings']]);
});

test('her short sounds for calls were made at this pace: the card says that they are made once more, only while there are some and the new ones are not there', async () => {
  const made = (rate: number) => rate === 1 ? 0 : 6;
  for (const [clips, says, full] of [[made, true, false], [() => 6, false, false], [() => 0, false, false], [made, false, true]] as const) {
    const { card } = await world({ voice: fish, clips, full }).say('说慢一点', SLOWER);
    assert.equal(/通话里的短句是按现在的语速做好的，换了以后通话时要重新做一次（付费）/u.test(card!.detail ?? ''), says);
  }
});

test('reading aloud that starts with a paid voice says so before the tap, by itself and beside the volume; a free one says nothing of it', async () => {
  const off = (settings: AppSettings) => { settings.voice.enabled = false; };
  const read = { id: 'read_aloud', to: true }, louder = { id: 'readout_volume', move: 'up' };
  for (const [voice, name] of [[fish, 'Drama 3'], [bailian, '百炼']] as const) {
    const alone = await world({ voice, settings: off }).say('念给我听', read), beside = await world({ voice, settings: off }).say('大声一点', louder);
    assert.equal(alone.card!.detail, `会用「${name}」念，每念一句都用你的额度（付费）。`);
    assert.match(beside.card!.detail!, new RegExp(`会一起打开「朗读回复」.*会用「${name}」念，每念一句都用你的额度（付费）。`, 'u'));
  }
  assert.equal((await world({ settings: off }).say('念给我听', read)).card!.detail, undefined);
  assert.doesNotMatch((await world({ settings: off }).say('大声一点', louder)).card!.detail!, /付费/u);
  assert.match((await world({ voice: fish, other: { provider: 'system', voiceId: '' }, settings: off }).say('念给我听', read, OTHER)).card!.detail!, /Drama 3/u, 'it is one switch for everyone on stage');
  assert.equal((await world({ voice: fish }).say('别念了', { id: 'read_aloud', to: false })).card!.detail, undefined);
  assert.equal((await world({ voice: fish, settings: off }).say('说慢一点', SLOWER)).card, null, 'a pace does not start paid reading');
});


test('a paid voice comes while the card waits: the tap changes nothing, the card says what it is now, and the second tap goes. A free one instead: less than was agreed to, it goes at once', async () => {
  const w = world({ voice: system, settings: quiet }), { card } = await w.say('念给我听', READ);
  assert.doesNotMatch(card!.detail ?? '', PAYS);
  w.wear(fish);
  const again = await w.tap();
  assert.deepEqual([again?.state, PAYS.test(again!.detail ?? ''), again?.proposalId, w.settings().voice.enabled], ['open', true, card!.proposalId, false]);
  assert.match(again!.message!, /设置还没有改。要改就再点一次/u);
  assert.deepEqual([(await w.tap())?.state, w.settings().voice.enabled], ['applied', true]);
  const free = world({ voice: fish, settings: quiet });
  assert.match((await free.say('念给我听', READ)).card!.detail!, PAYS);
  free.wear(system);
  assert.deepEqual([(await free.tap())?.state, free.settings().voice.enabled], ['applied', true]);
});

test('reading aloud is switched off while a louder card waits: it says that it turns it on, before it does', async () => {
  const w = world({ voice: fish, settings: settings => { settings.voice.volume = 0.5; } }), { card } = await w.say('大声一点', LOUDER);
  assert.equal(card!.detail, undefined);
  w.settings().voice.enabled = false;
  const again = await w.tap();
  assert.deepEqual([again?.state, w.settings().voice.enabled], ['open', false]);
  assert.match(again!.detail!, /会一起打开「朗读回复」.*每念一句都用你的额度/u);
  assert.deepEqual([(await w.tap())?.state, w.settings().voice.enabled], ['applied', true]);
  const on = world({ voice: system, settings: quiet }); await on.say('大声一点', LOUDER); // and the other way: they switched it on themselves
  on.settings().voice.enabled = true;
  assert.equal((await on.tap())?.state, 'applied', 'one switch less than the card said');
});

test('a card whose tap would show nothing by now changes nothing and ends; what the user did by hand meanwhile is already so', async () => {
  const w = world({ voice: fish }); await w.say('说慢一点', SLOWER);
  w.wear({ provider: 'instrument', voiceId: '' });
  const gone = await w.tap();
  assert.deepEqual([gone?.state, w.voice()?.rate, w.written], ['expired', undefined, []]);
  const own = world({ voice: fish, settings: quiet }); await own.say('念给我听', READ);
  own.settings().voice.enabled = true;
  assert.equal((await own.tap())?.state, 'unchanged');
});

test('volume 0 is not paid: up from 0 it is, and the card says so; reading aloud switched on at 0 is not', async () => {
  assert.match((await world({ voice: fish, settings: mute }).say('大声一点', LOUDER)).card!.detail!, PAYS);
  assert.equal((await world({ voice: system, settings: mute }).say('大声一点', LOUDER)).card!.detail, undefined);
  assert.equal((await world({ voice: fish }).say('大声一点', LOUDER)).card!.detail, undefined, 'she reads and is heard already');
  assert.doesNotMatch((await world({ voice: fish, settings: settings => { quiet(settings); mute(settings); } }).say('念给我听', READ)).card!.detail ?? '', PAYS);
});

test('two paces on one card, one of them paid: the card says which', async () => {
  const at70 = (rate: number) => rate === 0.7 ? 6 : 0, at85 = (rate: number) => rate === 0.85 ? 6 : 0;
  assert.match((await world({ voice: fish, clips: at70 }).say('说慢一点', SLOWER)).card!.detail!, /^选「70%」的话：她在通话里的短句/u);
  assert.match((await world({ voice: fish, clips: at85 }).say('说慢一点', SLOWER)).card!.detail!, /^选「慢一点 85%」的话：她在通话里的短句/u);
});

test('reading aloud is one switch for everyone on stage: whoever is spoken to, the paid voice beside them is named', async () => {
  for (const to of [undefined, OTHER]) assert.match((await world({ voice: to ? fish : system, other: to ? system : fish, stage: [HER, OTHER], settings: quiet }).say('念给我听', READ, to)).card!.detail!,
    new RegExp(`^「${to ? '小测' : '阿青'}」会用「Drama 3」念`, 'u'));
  assert.equal((await world({ voice: system, other: fish, settings: quiet }).say('念给我听', READ)).card!.detail, undefined, 'she is not on stage');
});

test('at the month\'s limit her instrument voice reads: nothing is paid, its way of playing has a card, the pace of Drama 3 has none', async () => {
  let limit = true;
  const make = (more: World = {}) => world({ voice: fish, tts: { fishMonthlyCapUsd: 1 }, limit: () => limit, ...more });
  assert.equal((await make({ settings: quiet }).say('念给我听', READ)).card!.detail, undefined);
  assert.equal((await make().say('换成旋律那样念', { id: 'voice_instrument_style', to: 'melody' })).card?.settingId, 'voice_instrument_style');
  const slower = await make().say('说慢一点', { id: 'voice_rate', move: 'down' });
  assert.deepEqual([slower.card, /你现在用的是自己的乐器声/u.test(slower.fact!)], [null, true]);
  const w = make({ settings: quiet }); await w.say('念给我听', READ); limit = false; // the user raised it while the card waited
  const again = await w.tap();
  assert.equal(again?.state, 'open'); assert.match(again!.detail!, PAYS);
});

test('taken back is that number alone, where it was written, and only while it is still that number', async () => {
  const binding = { characterId: HER, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', fishVoiceId: FISH }, SECOND = 'C:/m/two.pmx', back = (w: ReturnType<typeof world>) => w.undo.at(-1)!.run(() => {});
  const make = async (more: World = {}) => {
    const w = world({ voice: fish, tts: { styleBindings: [{ ...binding, modelPath: MODEL, rate: 1 }, { ...binding, modelPath: SECOND, rate: 1.2 }] }, ...more });
    assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 })).ok, true);
    return w;
  };
  const w = await make(); w.settings().model = { path: SECOND, url: '', name: '' } as never; // her own number goes with her, whatever she wears
  await back(w);
  assert.deepEqual([w.voice(), w.settings().tts!.styleBindings!.map(item => item.rate)], [fish, [1, 1.2]]);
  const v = await make(); v.wear({ ...fish, rate: 0.85, description: '轻一点' }); // what they wrote since stays
  await back(v);
  assert.deepEqual(v.voice(), { ...fish, description: '轻一点' });
  for (const now of [{ ...fish, rate: 0.7 }, { ...bailian, rate: 0.85 }, undefined]) {
    const u = await make(); u.wear(now);
    await assert.rejects(back(u), /之后又改过了/u);
    assert.deepEqual(u.voice(), now);
  }
});

test('why no card came is looked at again on the next turn: what works by now is not said, and a deleted chat takes it along', async () => {
  const wish = { id: 'voice_rate', move: 'down' }, make = () => world({ voice: system, settings: quiet });
  const told = make(); await told.say('你讲话像机关枪', wish);
  assert.match(told.proposals.beginTurn('怎么没变呀').fact!, /朗读现在关着/u);
  const on = make(); await on.say('你讲话像机关枪', wish); on.settings().voice.enabled = true;
  assert.equal(on.proposals.wants('怎么没变呀'), false);
  assert.equal(on.proposals.beginTurn('怎么没变呀').fact, undefined);
  const gone = async (id: string) => { const w = world({ voice: fish, other: { provider: 'instrument', voiceId: '' } }); await w.say('你讲话像机关枪', wish, OTHER); w.proposals.chatGone(id); return w.proposals.beginTurn('你好', OTHER).fact; };
  assert.match((await gone(HER))!, /这个人上一句想改的没有递卡/u, 'somebody else\'s chat');
  assert.equal(await gone(OTHER), undefined);
});

test('someone beside her is read with what is kept for them: their pace is written there, not with the model the desktop companion wears', async () => {
  const binding = { characterId: OTHER, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', fishVoiceId: FISH };
  const w = world({ voice: fish, other: { ...fish, rate: 0.85 }, tts: { styleBindings: [{ ...binding, modelPath: MODEL, rate: 0.85 }, { ...binding, modelPath: 'C:/m/hers.pmx', rate: 0.85 }] } });
  await w.say('语速改回正常', { id: 'character_voice_rate', to: 100 }, OTHER);
  assert.equal((await w.tap())?.state, 'applied');
  assert.equal(characterTtsConfig(w.settings(), { id: OTHER, name: '阿青', voice: w.voice(OTHER) } as never, '').rate, 1, 'as electron/voice/stage-voices.ts reads them');
});

test('the character page shows the pace she is read with, also where she follows the default voice', async () => {
  const w = world({ tts: { provider: 'bailian' } });
  await w.say('说慢一点', SLOWER); await w.tap();
  assert.deepEqual([w.voice(), inheritedPace(w.settings(), HER, MODEL), w.reads()], [undefined, 0.85, 0.85]);
});

test('another voice stands in for theirs: a pace that would not reach it is not offered, and nothing of theirs is touched', async () => {
  const noKey = { provider: 'bailian', fishApiKey: '' }, w = world({ other: fish, tts: noKey, stage: [HER, OTHER] });
  assert.equal((await w.say('慢一点', SLOWER, OTHER)).card, null);
  assert.deepEqual([w.shown, w.written, w.voice(OTHER)], [[], [], fish]);
  const direct = await chatSettingApplier(createAppTools(w.bridge as never, { settingVia: 'chat' }), { confirm: async () => false })('character_voice_rate', 85, OTHER);
  assert.deepEqual([direct.ok, w.written, w.voice(OTHER)], [false, [], fish]);
  // Where that voice has a place of theirs, the card changes that and not the voice it stands in for.
  const theirs = { ...fish, rate: 0.9 }, kept = world({ other: theirs, tts: { ...noKey, styleBindings: [{ characterId: OTHER, modelPath: 'C:/m/hers.pmx', voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', rate: 1 }] }, stage: [HER, OTHER] });
  const offered = await kept.say('慢一点', SLOWER, OTHER);
  assert.equal(offered.card?.label, '阿青的声音（百炼）语速');
  assert.equal((await kept.tap())?.state, 'applied');
  assert.deepEqual([characterTtsConfig(kept.settings(), { id: OTHER, voice: kept.voice(OTHER) } as never, '').rate, kept.voice(OTHER)], [0.85, theirs]);
});

test('a change of her pace that does not go through leaves nothing of it behind: there is one write', async () => {
  const binding = { characterId: HER, modelPath: MODEL, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', fishVoiceId: FISH, rate: 1.2 };
  for (const [voice, port] of [[{ ...fish, rate: 0.9 }, 'saveCharacterVoice'], [undefined, 'saveSettings']] as const) {
    const w = world({ voice, tts: { provider: 'bailian', styleBindings: [binding] } });
    w.bridge[port] = async () => { throw new Error('disk'); };
    const result = await w.agent.call('set_setting', { id: 'character_voice_rate', value: 75 });
    assert.deepEqual([result.ok, w.voice(), w.settings().tts!.styleBindings, w.written], [false, voice, [binding], []]);
  }
});

test('撤回 puts back what her card and her model each kept, not one number for both', async () => {
  const binding = { characterId: HER, modelPath: MODEL, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', fishVoiceId: FISH, rate: 1.2 }, others = { ...binding, characterId: OTHER, rate: 0.7 };
  const w = world({ voice: { ...fish, rate: 0.9 }, tts: { styleBindings: [binding, others] } });
  assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 75 })).ok, true);
  assert.equal(w.reads(), 0.75);
  await w.undo.at(-1)!.run(() => {});
  assert.deepEqual([w.voice(), w.settings().tts!.styleBindings], [{ ...fish, rate: 0.9 }, [binding, others]]);
  // Following the default: the place made for it goes again.
  const plain = world({ tts: { provider: 'bailian' } });
  await plain.agent.call('set_setting', { id: 'character_voice_rate', value: 75 });
  await plain.undo.at(-1)!.run(() => {});
  assert.deepEqual([plain.reads(), plain.voice(), plain.settings().tts!.styleBindings ?? []], [1, undefined, []]);
});

test('someone who has left the stage keeps their voice: the card still open for them changes nothing', async () => {
  for (const leave of [(ids: string[]) => { ids.pop(); }, (ids: string[]) => { ids.length = 0; }]) {
    const ids = [HER, OTHER], w = world({ other: fish, stage: ids });
    await w.say('慢一点', SLOWER, OTHER);
    leave(ids);
    assert.equal((await w.tap())?.state, 'expired');
    assert.deepEqual([w.written, w.voice(OTHER)], [[], fish]);
  }
});

test('a voice saved ahead of the tap makes it cost: the write is not made in its turn, and the card asks again', async () => {
  const w = world({ voice: system, settings: quiet });
  assert.equal((await w.say('念给我听', READ)).card?.detail, undefined);
  const { land } = w.ahead(() => w.wear(fish)), tapped = w.tap(); // the user's own save, still on its way
  await until(() => w.shown.at(-1)!.state === 'busy');
  await land();
  const card = await tapped;
  assert.deepEqual([card?.state, w.settings().voice.enabled, w.written], ['open', false, []]);
  assert.match(card!.detail!, PAYS);
  assert.equal((await w.tap())?.state, 'applied');
  assert.equal(w.settings().voice.enabled, true);
});

test('the reply that fills the month is paid to its end, and a card that lets it be heard again says so', async () => {
  const budget = new FishBudget({ directory: () => 'C:/not-written', read: () => { throw Object.assign(new Error('no file'), { code: 'ENOENT' }); }, write: async () => {} });
  let reading: string | undefined = 'r1';
  const make = () => world({ voice: fish, month: () => budget.viewWhile(reading), settings: settings => { mute(settings); settings.tts!.fishMonthlyCapUsd = 1; } });
  budget.charge(1_000_000, 1, 'r1')!.settle();
  assert.deepEqual([budget.usedUp(1), budget.admit(1, 'r1'), budget.admit(1, 'r2')], [true, true, false]);
  assert.match((await make().say('大声一点', LOUDER)).card!.detail!, PAYS);
  for (const next of ['r2', undefined]) { reading = next; assert.doesNotMatch((await make().say('大声一点', LOUDER)).card!.detail ?? '', PAYS); }
});

test('a tap on the card as it was agrees to nothing: from the second window it only shows how the card stands', async () => {
  const w = world({ voice: system, settings: quiet });
  await w.say('念给我听', READ);
  const old = { proposalId: w.shown.at(-1)!.proposalId, choiceId: w.shown.at(-1)!.choices[0]!.choiceId };
  w.wear(fish);
  assert.equal((await w.proposals.choose(1, old))?.state, 'open');
  const second = await w.proposals.chooseMirrored(old);
  assert.deepEqual([second?.state, second?.proposalId, w.settings().voice.enabled, w.written], ['open', old.proposalId, false, []]);
  assert.match(second!.detail!, PAYS);
  assert.equal((await w.tap())?.state, 'applied');
});

test('a card told anew keeps only the choices that still do something', async () => {
  const w = world({ voice: system, settings: settings => { settings.voice.volume = 0.5; } });
  const { card } = await w.say('大声一点', LOUDER);
  assert.deepEqual(card?.choices.map(choice => choice.label), ['70%', '90%']);
  w.settings().voice.volume = 0.8; w.settings().voice.enabled = false;
  const told = await w.tap(card!.choices[1]!.choiceId);
  assert.deepEqual([told?.state, told?.choices.map(choice => [choice.label, choice.proposed]), told?.proposed], ['open', [['90%', true]], '90%']);
  assert.equal((await w.tap())?.state, 'applied');
  assert.deepEqual([w.settings().voice.volume, w.settings().voice.enabled], [0.9, true]);
  // A button that does nothing any more, on a card that says the same: the others stay.
  const v = world({ voice: system, settings: settings => { settings.voice.volume = 0.5; settings.voice.enabled = false; } });
  const first = (await v.say('大声一点', LOUDER)).card!;
  v.settings().voice.volume = 0.8;
  const left = await v.tap(first.choices[0]!.choiceId);
  assert.deepEqual([left?.state, left?.choices.map(choice => choice.label)], ['open', ['90%']]);
});

test('the reply being read keeps the voice it was started in: louder is paid for while that one is, whatever her card says by then', async () => {
  const frozen = new FrozenReadingVoices<TtsConfig>();
  let reading: string | undefined, limit = false;
  const make = (more: World = {}) => world({ voice: fish, settings: mute, tts: { fishMonthlyCapUsd: 1 }, limit: () => limit, ...more,
    reading: () => { const voice = frozen.startedIn(reading); return voice ? { characterId: null, voice } : null; } });
  const start = (w: ReturnType<typeof world>) => { reading = 'r1'; frozen.clear(); frozen.of('r1', () => characterTtsConfig(w.settings(), { id: HER, voice: w.voice() } as never)); };
  const w = make(); start(w); w.wear(system);
  assert.match((await w.say('大声一点', LOUDER)).card!.detail!, PAYS);
  assert.equal((await w.tap())?.state, 'applied');
  // The card came first, while nothing was read: it says it before anything is louder.
  reading = undefined;
  const v = make(); v.wear(system);
  assert.equal((await v.say('大声一点', LOUDER)).card!.detail, undefined);
  v.wear(fish); start(v); v.wear(system);
  const again = await v.tap();
  assert.deepEqual([again?.state, v.settings().voice.volume], ['open', 0]);
  assert.match(again!.detail!, PAYS);
  // Up to the limit; and a free voice it was started in does not hide the paid one of her next reply.
  limit = true;
  assert.doesNotMatch((await v.say('大声一点', LOUDER)).card!.detail ?? '', PAYS);
  limit = false;
  const u = make(); u.wear(system); start(u); u.wear(fish);
  assert.match((await u.say('大声一点', LOUDER)).card!.detail!, PAYS);
});

test('a voice saved ahead of the pace: what the user saved stays, nothing is put back over it', async () => {
  for (const [next, state, voice] of [[system, 'expired', system], [{ ...fish, description: '轻一点' }, 'applied', { ...fish, description: '轻一点', rate: 0.85 }]] as const) {
    const w = world({ voice: fish });
    await w.say('说慢一点', SLOWER);
    const { land } = w.ahead(() => w.wear(next)), tapped = w.tap();
    await until(() => w.shown.at(-1)!.state === 'busy');
    await land();
    assert.equal((await tapped)?.state, state);
    assert.deepEqual([w.voice(), w.settings().voice.enabled], [voice, true]);
  }
});

test('a card for the pace of one voice does not change another: hers was changed while it waited', async () => {
  const w = world({ voice: fish }); await w.say('说慢一点', SLOWER);
  w.wear(bailian);
  const again = await w.tap();
  assert.deepEqual([again?.state, again?.label, w.written], ['open', '小测的声音（百炼）语速', []]);
  assert.equal((await w.tap())?.state, 'applied');
});

test('set_setting taken back in its turn: a voice saved ahead of it stays, and so does a pace of the user\'s own', async () => {
  const w = world({ voice: { ...fish, rate: 0.9 } });
  await w.agent.call('set_setting', { id: 'character_voice_rate', value: 75 });
  const { land } = w.ahead(() => w.wear({ ...system, rate: 0.75 })), refused = assert.rejects(w.undo.at(-1)!.run(() => {}), /之后又改过了/u);
  await land(); await refused;
  assert.deepEqual(w.voice(), { ...system, rate: 0.75 });
  // Kept with her model: the same.
  const v = world({ tts: { provider: 'bailian' } });
  await v.agent.call('set_setting', { id: 'character_voice_rate', value: 75 });
  const saved = v.ahead(() => { v.settings().tts!.styleBindings![0]!.rate = 1.3; }), kept = assert.rejects(v.undo.at(-1)!.run(() => {}), /之后又改过了/u);
  await saved.land(); await kept;
  assert.equal(v.reads(), 1.3);
});

test('the wiring: the cards are told what is being read and in which voice, and how the month stands', async () => {
  const now = { characterId: OTHER, voice: { provider: 'fish' } }, month = { month: '2026-12', bytes: 1, spentMicroUsd: 2, finishing: true };
  const hears = await importStubbed('electron/wiring/brain-hears-wiring.ts', { with: { voiceBeingRead: () => now, fishMonth: () => month } });
  const ports = hears.chatSettingPorts(false, { store: { current: {} }, characterCards: anything(), safety: anything() }, () => undefined);
  assert.deepEqual([ports.reading(), ports.budget()], [now, month]);
});
