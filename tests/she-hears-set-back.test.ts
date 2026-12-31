// 「改回原来的」「还是之前那样」 (I-316, electron/brain/she-hears/set-back.ts): the card offers what the setting was before it was changed since this start of the
// app, by whatever way, and the start of a row of changes, not the step before. The small call only says "back"; it never says a value. Fakes: the small call.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { setUiLanguage } from '../shared/foundation/ui-language';
import '../shared/foundation/ui-copy.en';
import { AGENT_SETTINGS, type AgentSettingSpec } from '../shared/safety';
import { DEFAULT_MUSIC_SETTINGS } from '../shared/senses';
import { DEFAULT_MODEL_PHYSICS, defaultDeformSettings } from '../shared/stage';
import { exposed } from '../electron/brain/chat-settings-text';
import { factoryValue, SetBack } from '../electron/brain/she-hears/set-back';
import type { AppSettings } from '../shared/foundation/settings';
import { bailian, fish, HER, LOUDER, OTHER, SLOWER, system, world } from './helpers/own-voice-pace-world';
import { MIC, world as senses } from './helpers/sense-closing-world';

const back = (id: string) => ({ id, move: 'back' }), OWN = 'character_voice_rate', ALL = 'voice_rate';
/** The numbers (or words) on a card's buttons, without a preset's name (「正常 100%」). */
const buttons = (card: { choices: { label: string }[] } | null) => card?.choices.map(choice => choice.label.replace(/^.* (?=\d+%$)/u, ''));

test('slower twice, then 「语速改回原来的」: the card says 100%, where the row of changes began, not the step before', async () => {
  for (const [voice, id] of [[fish, OWN], [bailian, OWN], [undefined, ALL]] as const) {
    const w = world({ voice: voice ?? system });
    for (const line of ['说慢一点', '再慢一点']) { await w.say(line, { id, move: 'down' }); await w.tap(); }
    const now = () => voice ? w.reads() : w.settings().voice.rate, low = now();
    assert.ok(low < 0.8, String(low));
    const { card } = await w.say('语速改回原来的', back(id));
    assert.deepEqual([card?.current, buttons(card)], [`${Math.round(low * 100)}%`, ['100%']], id);
    assert.equal(card!.reason, '这是这次打开应用以来，改动之前的值。');
    await w.tap();
    assert.equal(now(), 1);
    // Said once more, it is back to where it was before going back; and a new row of changes begins at 100 again.
    assert.deepEqual(buttons((await w.say('算了，还是改回去吧', back(id))).card), [`${Math.round(low * 100)}%`]);
    await w.say('慢一点', { id, move: 'down' }); await w.tap();
    assert.deepEqual(buttons((await w.say('还是之前那样', back(id))).card), ['100%']);
  }
});

test('changed by the user\'s own Claude or on the settings page, a switch or a choice: the same', async () => {
  const w = world({ voice: fish });
  await w.agent.call('set_setting', { id: OWN, value: 75 });
  assert.deepEqual(buttons((await w.say('她声音的语速调回去', back(OWN))).card), ['100%']);
  await w.save(settings => { settings.pet.followMouse = false; settings.pet.fps = 24; settings.pet.breath = 0.8; settings.voice.volume = 0.3; }); // no-pet-ok: the settings' own name
  await w.save(settings => { settings.pet.fps = 30; settings.voice.volume = 0.2; }); // no-pet-ok: the settings' own name
  const labels: Record<string, unknown> = {};
  for (const id of ['follow_mouse', 'fps', 'breath', 'readout_volume']) labels[id] = buttons((await w.say('恢复成之前那样', back(id))).card);
  assert.deepEqual(labels, { follow_mouse: ['跟随'], fps: ['60 FPS · 流畅'], breath: ['50%'], readout_volume: ['80%'] });
});

test('not changed since the app was opened: what it came with; and where it is that already, no card, and she is told so', async () => {
  const w = world({ voice: { ...fish, rate: 0.7 } }); // from another day
  const { card } = await w.say('语速改回原来的', back(OWN));
  assert.deepEqual([buttons(card), card?.reason], [['100%'], '这次打开应用以来没有改过，这是出厂的值。']);
  const plain = world({ voice: fish });
  assert.equal((await plain.say('语速改回原来的', back(OWN))).card, null);
  assert.equal(plain.proposals.wants('怎么没变呀'), true);
  assert.match((await plain.say('怎么没变呀', { id: null })).fact ?? '', /这个人上一句想改的没有递卡，什么都没变：「她声音的语速」这次打开应用以来没有改过，现在就是出厂的样子（正常 100%）/u);
  assert.equal((await plain.say('好吧', { id: null })).fact, undefined, 'once');
  // Changed meanwhile: it is no longer true, so it is not said.
  await plain.say('语速改回原来的', back(OWN));
  await plain.agent.call('set_setting', { id: OWN, value: 85 });
  assert.equal((await plain.say('嗯', { id: null })).fact, undefined);
});

test('moved by hand while the words were being read: back to what it was before that', async () => {
  const w = world({ voice: fish, settings: settings => { settings.voice.volume = 0.3; } }), asked = w.say('音量改回去', back('readout_volume'));
  w.settings().voice.volume = 0.5;
  assert.deepEqual(buttons((await asked).card), ['30%']);
});

test('each has their own: her pace leads back to hers, that of the one beside her to theirs', async () => {
  const w = world({ voice: { ...fish, rate: 0.9 }, other: { ...bailian, rate: 1.2 }, stage: [HER, OTHER] });
  await w.say('说慢一点', SLOWER); await w.tap();
  await w.say('你说慢一点', SLOWER, OTHER); await w.tap();
  assert.ok(w.reads(HER) < 0.9 && w.voice(OTHER)!.rate! < 1.2);
  assert.deepEqual(buttons((await w.say('语速改回原来的', back(OWN), OTHER)).card), ['120%']);
  assert.deepEqual(buttons((await w.say('语速改回原来的', back(OWN))).card), ['90%']);
  // Only hers was changed: nothing of it is anything to the other.
  const one = world({ voice: fish, other: { ...fish, rate: 1 }, stage: [HER, OTHER] });
  await one.say('说慢一点', SLOWER); await one.tap();
  assert.equal((await one.say('语速改回原来的', back(OWN), OTHER)).card, null);
  // Another voice of hers has a number of its own.
  const other = world({ voice: { ...fish, rate: 0.9 } });
  await other.say('说慢一点', SLOWER); await other.tap();
  other.wear({ ...bailian, rate: 1.1 });
  assert.deepEqual(buttons((await other.say('语速改回原来的', back(OWN))).card), ['100%'], 'what it came with, not 90');
});

test('「改回去」 opens nothing of the user\'s by itself, and gives way like any other card', async () => {
  const w = senses({ mic: true }, { said: '改回去', ...back(MIC) });
  await w.say('把麦克风关了', { id: MIC, value: false }); await w.tap('c0');
  assert.equal(w.now.mic, false);
  assert.equal(await w.say('还是改回去吧'), null);
  assert.equal(w.outcomes.at(-1), 'own-words');
  const named = await w.say('把麦克风改回去');
  assert.deepEqual([named?.settingId, named?.choices.map(choice => choice.proposed), w.now.mic], [MIC, [true], false], 'named: the card, and the tap is still to come');
  const more = { graver: false }, grave = senses({}, { said: '改回去', ...back('readout_volume') }, more);
  await grave.say('声音小一点', { id: 'readout_volume', value: 40 }); await grave.tap('c0');
  more.graver = true;
  assert.equal(await grave.say('音量改回去'), null);
});

test('the small call is told which settings were changed, never from what to what: the value is the app\'s to know', async () => {
  const w = world({ voice: fish });
  await w.save(settings => { settings.pet.breath = 0.8; }); // no-pet-ok: the settings' own name
  await w.say('说慢一点', SLOWER); await w.tap();
  const { card } = await w.say('改回原来的', { ...back(OWN), to: 85 });
  assert.deepEqual(buttons(card), ['100%'], 'whatever number the answer has beside it');
  assert.match(w.asked.at(-1)!, /【用户刚刚改过】她声音的语速（character_voice_rate）\n【这次打开应用以来改过】呼吸幅度（breath）\n/u);
  assert.doesNotMatch(w.asked.at(-1)!, /100 → 85/u);
});

test('every setting a card may be about leads back, and has a value it came with (a new one that is kept elsewhere has to be placed in freshExtras)', () => {
  const specs = AGENT_SETTINGS.filter(exposed), settings = structuredClone(DEFAULT_SETTINGS) as AppSettings;
  const without = specs.filter(spec => factoryValue(spec) === null).map(spec => spec.id);
  assert.deepEqual(without, ['voice_call', 'local_asr', 'pose_sensing'], 'a call and a download are no settings that came with the app');
  const card = { id: HER, slowWarmUp: true, realerEmotions: false, voice: undefined as unknown };
  const extras = { voiceInput: false, voiceCall: false, localAsr: { phase: 'not-installed' }, host: { uiLanguage: 'system', music: { ...DEFAULT_MUSIC_SETTINGS }, pose: { phase: 'not-installed' }, proactiveVision: false, feedRecognition: false, moodJudge: false, userActivity: false, windowPlaces: false,
    physics: { ...structuredClone(DEFAULT_MODEL_PHYSICS), deform: defaultDeformSettings() } } };
  const cards = () => ({ activeId: HER, cards: [card] }) as never, one = new SetBack(specs, { settings: () => settings, all: cards, cards, extras: () => extras as never });
  extras.host.pose.phase = 'downloading'; // on its way as the app was opened: nothing one goes back to
  one.look();
  const value = (spec: AgentSettingSpec) => { const home = one.of(spec); return home && !home.factory ? home.value : undefined; };
  assert.deepEqual(specs.map(value).filter(item => item !== undefined), []);
  extras.localAsr.phase = 'downloading'; one.look(); extras.localAsr.phase = extras.host.pose.phase = 'installed';
  extras.host.music.strength = 0.1; Object.assign(extras.host.physics, { hair: { ...extras.host.physics.hair, enabled: !DEFAULT_MODEL_PHYSICS.hair.enabled } }); extras.host.physics.deform = { ...extras.host.physics.deform, enabled: !extras.host.physics.deform.enabled }; extras.voiceInput = true; card.slowWarmUp = false;
  one.look();
  assert.deepEqual(one.changed().map(spec => [spec.id, value(spec)]), [['slow_warm_up', true], ['voice_input', false], ['local_asr', 'not-installed'], ['music_strength', Math.round(DEFAULT_MUSIC_SETTINGS.strength * 100)], ['physics_hair', DEFAULT_MODEL_PHYSICS.hair.enabled], ['soft_layer', defaultDeformSettings().enabled]]);
});

test('in English the card says where the value comes from', async t => {
  setUiLanguage('en'); t.after(() => setUiLanguage('zh-CN'));
  const w = world({ voice: fish });
  await w.say('louder', LOUDER); await w.tap();
  assert.equal((await w.say('put it back', back('readout_volume'))).card?.reason, 'What it was before it was changed since the app was opened.');
  const old = world({ voice: { ...fish, rate: 0.7 } });
  assert.equal((await old.say('put it back', back(OWN))).card?.reason, 'Not changed since the app was opened: what it comes with.');
});
