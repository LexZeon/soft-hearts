// The user says, in their own words, that she should stop looking or listening (2026-12-28; electron/brain/she-hears/closing.ts). What must hold: the
// card closes the sense that is really open; one that is off gets no card and no neighbour of it either (music strength is not the computer's sound);
// several named or meant at once close together; nothing here ever opens one. The small call is faked, the cards, the switches' facts and the tap are not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGLISH_SETTING_CARDS_UI_COPY } from '../shared/foundation/ui-copy.setting-cards.en';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { HEARS_SETTINGS_TEXT } from '../electron/brain/she-hears/words';
import { readChatSettingCard } from '../src/brain/ChatSettingCard';
import { CAMERA, MIC, SCREEN, SOUND, world, type On } from './helpers/sense-closing-world';

setUiLanguage('zh-CN');
const SONG = '歌我自己听就行，电脑里放出来的声音别再往你那边送啦。';

test('meant and not named: the card closes the sense itself, and the tap does it through its own switch', async () => {
  for (const [text, id, on] of [[SONG, SOUND, { sound: true }], ['客户的东西得保密，我电脑上开着什么你就别再看了', SCREEN, { screen: true }], ['别再透过电脑上那个小圆眼看我', CAMERA, { camera: true }]] as const) {
    const w = world(on, { said: text, off: [id] }), card = await w.say(text);
    assert.equal(card?.settingId, id, text);
    assert.deepEqual(card!.choices.map(choice => choice.proposed), [true]);
    assert.equal((await w.tap('c0'))?.state, 'applied');
    assert.deepEqual(w.applied, [`${id}=off`]);
  }
  const rhythm = world({ rhythm: true }, { said: SONG, off: [SOUND] });
  assert.equal((await rhythm.say(SONG))?.settingId, SOUND, 'heard only for its beat is still heard');
  const mic = world({ mic: true }, { said: '我说的话你也别听了', off: [MIC] });
  assert.equal((await mic.say('我说的话你也别听了'))?.settingId, MIC);
});

test('off already: no card at all, and it is looked at when the answer is back', async () => {
  const w = world({}, { said: SONG, off: [SOUND] });
  assert.equal(await w.say(SONG), null); assert.deepEqual([w.cards, w.outcomes], [[], ['unchanged']]);
  const by: { w?: ReturnType<typeof world> } = {}, late = by.w = world({ sound: true }, { said: SONG, off: [SOUND] }, { meanwhile: () => { by.w!.now.sound = false; } });
  assert.equal(await late.say(SONG), null, 'the user closed it by hand meanwhile');
});

test('several at once: one card for those that are open, all with one tap or one alone', async () => {
  const line = '别看也别听了，我想一个人待会儿', answer = { said: '别看也别听了', off: [CAMERA, SCREEN, SOUND, MIC] };
  const w = world({ camera: true, sound: true, mic: true }, answer), card = (await w.say(line))!;
  assert.equal(card.label, '摄像头、电脑声音、麦克风'); assert.ok(!/屏幕/u.test(JSON.stringify(card)), 'what is off is not on the card');
  assert.deepEqual(readChatSettingCard(card), card, 'the window takes it as it is');
  assert.deepEqual(card.choices.map(choice => choice.label), ['都关掉', '关掉摄像头', '关掉电脑声音', '关掉麦克风']);
  assert.match(card.detail!, /没点之前.*还开着/u); assert.deepEqual(w.applied, []);
  const after = (await w.tap('c0'))!;
  assert.equal(after.state, 'applied'); assert.deepEqual(w.applied, [`${CAMERA}=off`, `${SOUND}=off`, `${MIC}=false`]); assert.deepEqual(w.now, { camera: false, sound: false, mic: false, rhythm: false });
  assert.equal(await w.tap('c0'), null, 'once');
  const one = world({ camera: true, sound: true }, answer); await one.say(line); await one.tap('c2'); assert.deepEqual(one.applied, [`${SOUND}=off`]);
  const all = world({ camera: true, screen: true, sound: true, mic: true }, answer), four = (await all.say(line))!;
  assert.deepEqual(four.choices.map(choice => choice.label), ['都关掉'], 'more would not fit'); assert.deepEqual(readChatSettingCard(four), four);
});

test('one that does not close is named, and does not keep the others open', async () => {
  const w = world({ camera: true, screen: true }, { said: '都别看了', off: [CAMERA, SCREEN] }, { stuck: CAMERA });
  await w.say('都别看了'); const after = (await w.tap('c0'))!;
  assert.equal(after.state, 'failed'); assert.match(after.message!, /已关掉屏幕共享。没有关掉摄像头/u); assert.equal(w.now.screen, false);
});

test('named, and she writes only one of them: the card still closes every one the user named', async () => {
  const w = world({ camera: true, screen: true }), card = await w.say('把摄像头关了，屏幕共享也关掉', { id: CAMERA, value: 'off' });
  assert.equal(card?.label, '摄像头、屏幕共享');
  const off = world({ camera: true }), alone = await off.say('把摄像头关了，屏幕共享也关掉', { id: CAMERA, value: 'off' });
  assert.equal(alone?.settingId, CAMERA, 'the other is off');
  const told = (on: On, hears: boolean) => world(on, {}, { hears }).proposals.beginTurn('把摄像头关了，屏幕共享也关掉').instruction!('<a>', '</a>').includes('放在同一张卡上');
  assert.deepEqual([told({ camera: true, screen: true }, true), told({ camera: true }, true), told({ camera: true, screen: true }, false)], [true, false, false], 'she knows, and with the switch off her prompt is what it was');
});

test('the message itself asks for a sense to be off: nothing that looks like it stands in, on either way', async () => {
  for (const hears of [true, false]) for (const [id, value] of [['proactive_vision', false], ['window_places', false], ['music_strength', 0]] as const) {
    const w = world({ screen: true }, { said: '别看我的屏幕了', id, to: value }, { hears });
    assert.equal((await w.say('别看我的屏幕了', { id, value }))?.settingId, SCREEN, `${id}, she hears: ${hears}`);
    assert.equal(await world({}, { said: '别看我的屏幕了', id, to: value }, { hears }).say('别看我的屏幕了', { id, value }), null, 'off: nothing');
  }
  assert.equal((await world({ screen: true }, { said: '别看我的屏幕了', id: 'music_strength', to: 0 }).say('别看我的屏幕了'))?.settingId, SCREEN, 'nor by the small call');
});

test('the neighbours keep what is really theirs', async () => {
  assert.equal((await world({ sound: true }, { said: '别跟着音乐晃了', id: 'music_strength', to: 0 }).say('别跟着音乐晃了'))?.settingId, 'music_strength');
  const both = { said: '别知道我开着什么窗口', off: [SCREEN, 'window_places'] };
  assert.equal((await world({ windows: true }, both).say('别知道我开着什么窗口'))?.settingId, 'window_places', 'the user names it, and the screen is off');
  const two = world({ screen: true, windows: true }, both); assert.equal((await two.say('别知道我开着什么窗口'))?.label, '屏幕共享、别的程序的窗口在哪', 'the shared screen shows them too');
  await two.tap('c0'); assert.deepEqual(two.applied, [`${SCREEN}=off`, 'window_places=false']);
  const unnamed = { said: '我电脑上开着什么你就别再看了', off: [SCREEN, 'window_places', 'proactive_vision'] };
  assert.equal((await world({ screen: true, windows: true }, unnamed).say('我电脑上开着什么你就别再看了'))?.settingId, SCREEN, 'not named: left out');
  assert.equal(await world({ windows: true }, unnamed).say('我电脑上开着什么你就别再看了'), null, 'and it does not stand in for the screen');
  const roundabout = { said: '你就当不知道', off: [SCREEN, 'proactive_vision'] };
  assert.equal((await world({ screen: true }, roundabout).say('我电脑上开着什么，你就当不知道'))?.settingId, SCREEN, 'the neighbour beside it is no reason to drop the sense');
  assert.equal((await world({ windows: true }, { said: '你别去管', off: ['window_places'] }).say('我有哪些窗口开着，你别去管'))?.settingId, 'window_places', 'by itself, in the other form');
  assert.equal((await world({ sound: true }, { said: '律动小一点', id: 'music_strength', move: 'down' }).say('律动小一点'))?.settingId, 'music_strength');
});

test('closing only: whatever the answer says, it opens nothing', async () => {
  for (const answer of [{ id: CAMERA, to: 'images' }, { id: CAMERA, to: true }, { id: SCREEN, to: 'on' }, { id: SOUND, move: 'up' }, { id: SCREEN }, { off: [SCREEN], id: MIC, to: true }]) {
    const w = world({}, { said: '看看我嘛', ...answer });
    assert.equal(await w.say('看看我嘛'), null, JSON.stringify(answer)); assert.deepEqual(w.cards, []);
    if (!('off' in answer)) assert.equal(await world({ camera: true, screen: true, sound: true }, { said: '看看我嘛', ...answer }).say('看看我嘛'), null, `nor is it taken for a wish to close it: ${JSON.stringify(answer)}`);
  }
  assert.equal((await world({ screen: true }, { said: '别看了', id: SCREEN, to: 'off' }).say('别看了'))?.settingId, SCREEN, 'said the other way round it still closes');
});

test('only the user\'s own words: quoted, pasted, not in the message, or a list with something else in it: nothing', async () => {
  const none = async (text: string, answer: object | string, pasted?: unknown) => { const w = world({ sound: true, camera: true }, answer); assert.equal(await w.say(text, undefined, pasted), null, text); assert.deepEqual(w.cards, []); };
  await none('他跟我说「别再听我电脑里的声音了」，好笑吧', { said: '别再听我电脑里的声音了', off: [SOUND] });
  await none('今天好累', { said: '别听了', off: [SOUND] });
  await none('看这个：别再看我了', { said: '别再看我了', off: [CAMERA] }, [[4, 9]]);
  for (const off of [[], [CAMERA, 'readout_volume'], ['mood'], {}, null, 7]) await none('太吵了', { said: '太吵了', off });
  await none('太吵了', `${JSON.stringify({ said: '太吵了', off: [SOUND] })}\n${JSON.stringify({ said: '太吵了', off: [CAMERA] })}`);
});

test('something graver is on: a card that only closes still comes, and the help card does not take it away', async () => {
  const w = world({ camera: true, sound: true }, { said: '别看也别听了', off: [CAMERA, SOUND] }, { graver: true });
  assert.ok(await w.say('别看也别听了')); w.proposals.giveWay(); assert.equal(w.cards.at(-1)?.state, 'open');
});

test('what is told: the small call gets each one it may close and no word on which are open; she is told that nothing has changed before the tap', async () => {
  const w = world({ sound: true }, { id: null }); await w.say(SONG);
  for (const id of [CAMERA, SCREEN, SOUND, MIC]) assert.ok(w.asked[0]!.includes(`\n${id}｜`), id);
  const off = world({}, { id: null }); await off.say(SONG); assert.equal(off.asked[0], w.asked[0], 'an open one and a closed one read the same');
  assert.match(HEARS_SETTINGS_TEXT, /没点之前什么都没变，开着的还开着/u);
});

test('the card\'s words are there in English', () => {
  for (const words of ['都关掉', '都开着', '关掉麦克风', '点了才会关；没点之前，这几样都还开着。', '{0}、{1}']) assert.ok(ENGLISH_SETTING_CARDS_UI_COPY[words], words);
});
