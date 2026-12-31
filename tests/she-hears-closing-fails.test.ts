// The user wants her to stop looking or listening and something goes wrong on the way (2026-12-28, from an independent review of the closing cards): the
// small call fails, it names only a neighbour, a switch hangs, the user was quicker, the call hangs up with its microphone. Whatever is still open is
// said, or gets its card; nobody is left to think she has stopped (electron/brain/she-hears/also.ts, closing-tap.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGLISH_SETTING_CARDS_UI_COPY } from '../shared/foundation/ui-copy.setting-cards.en';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { closeAll } from '../electron/brain/she-hears/closing-tap';
import { sectionById } from '../src/settings/panel-registry';
import { CAMERA, MIC, SCREEN, SOUND, world } from './helpers/sense-closing-world';

setUiLanguage('zh-CN');
const ALL = { camera: true, screen: true, sound: true, mic: true }, DOWN = { meanwhile: () => { throw new Error('down'); } };

test('named by the words themselves: its card comes without the small call, which costs the day nothing', async () => {
  for (const [text, id] of [['别看我的屏幕了', SCREEN], ['把摄像头关掉', CAMERA], ['把麦克风关掉吧', MIC]] as const) {
    const w = world(ALL, 'sorry'); assert.equal((await w.say(text))?.settingId, id, text); assert.deepEqual([w.asked.length, w.outcomes], [0, []]);
  }
  for (const text of ['he said "别看我的屏幕"', '```\n别看我的屏幕\n```', '我妈跟我弟说别看我的屏幕']) { // it may be somebody else's: read first, and without an answer nobody's
    const w = world(ALL, 'sorry'); assert.equal(await w.say(text), null, text); assert.equal(w.asked.length, 1, text);
  }
  assert.equal((await world(ALL, 'sorry').say('我跟你说，别看我的屏幕了'))?.settingId, SCREEN);
  let here = true; const gone = world(ALL); here = false; assert.equal(await gone.say('别看我的屏幕了', undefined, undefined, () => here), null); assert.deepEqual(gone.cards, []);
});

test('said round about, and the small call comes to nothing: what the plain words refuse and is open gets its closing card', async () => {
  const ways = [['', {}], ['sorry', {}], [{ said: '别的话', off: [CAMERA] }, {}], [{ said: '别看了', off: ['mood'] }, {}], [{ said: '别看了' }, { never: true }], [{}, DOWN]] as const;
  for (const [answer, more] of ways) {
    const card = (await world(ALL, answer, more).say('你别老盯着我了'))!; assert.equal(card?.label, '摄像头、屏幕共享', JSON.stringify(answer));
    assert.deepEqual(card.choices.map(choice => choice.label), ['都关掉', '关掉摄像头', '关掉屏幕共享']);
  }
  assert.equal((await world({ sound: true, camera: true }, '').say('别再偷听了'))?.settingId, SOUND);
  assert.equal((await world({ sound: true, camera: true }, '').say('please stop listening'))?.settingId, SOUND);
  const worn = world({ camera: true }, { id: null }); for (let n = 0; n < 60; n++) await worn.say('太吵了');
  assert.equal((await worn.say('别老盯着我'))?.settingId, CAMERA, 'the day is used up'); assert.equal(worn.outcomes.at(-1), 'capped');
  assert.equal(await world({}, '').say('别老盯着我'), null, 'nothing is open');
});

test('it may be about something else, or it was answered: no card is guessed', async () => {
  for (const text of ['说慢点', '别念了，难听', '声音别那么大', '别弄得那么好看', '你别听不懂', '把眼睛捂上', '他说「别看我」', '看看我嘛', '你听听看', '为什么不看我'])
    { const w = world(ALL, 'sorry'); assert.equal(await w.say(text), null, text); assert.deepEqual(w.cards, [], text); }
  assert.equal(await world(ALL, { id: null }).say('你别老盯着手机看'), null, 'the small call answered that it is no such wish');
  const by: { w?: ReturnType<typeof world> } = {}, late = by.w = world(ALL, '', { meanwhile: () => { by.w!.proposals.newWords(); } }); assert.equal(await late.say('别看了'), null, 'they have said more');
  let here = true; assert.equal(await world(ALL, '', { meanwhile: () => { here = false; } }).say('别看了', undefined, undefined, () => here), null, 'she has gone');
});

test('a setting beside a sense is turned off while the sense is on: its card says so', async () => {
  const said = '歌我自己听就行', line = `${said}，别再往你那边送啦`;
  const w = world({ sound: true }, { said, off: ['music_strength'] }), card = (await w.say(line))!;
  assert.equal(card.settingId, 'music_strength'); assert.match(card.detail!, /电脑声音还开着，这张卡不会关它/u);
  assert.equal(await world({}, { said, off: ['music_strength'] }).say(line), null, 'she hears no music: how much she moves with it changes nothing (in-force.ts)');
  assert.doesNotMatch((await world({ sound: true }, { said, id: 'music_strength', to: 100 }).say(line))?.detail ?? '', /还开着/u, 'only when it is turned off');
});

test('the microphone in a call: the card says that the call ends; without one it does not', async () => {
  const answer = { said: '我说话你也别听', off: [MIC] }, both = { said: '我说话你也别听', off: [MIC, SOUND] };
  assert.match((await world({ mic: true, call: true }, answer).say('我说话你也别听'))!.detail!, /会挂断这通电话/u);
  assert.match((await world({ mic: true, sound: true, call: true }, both).say('我说话你也别听'))!.detail!, /会挂断这通电话/u, 'on a card for several');
  assert.doesNotMatch((await world({ mic: true }, answer).say('我说话你也别听'))!.detail ?? '', /电话/u);
  assert.doesNotMatch((await world({ sound: true, call: true }, both).say('我说话你也别听'))!.detail ?? '', /电话/u, 'nor on one that leaves it alone');
});

test('a switch that hangs keeps no other open, and is said not to be off', async () => {
  const w = world(ALL, { said: '别看也别听了', off: [CAMERA, SCREEN, SOUND, MIC] }, { hangs: CAMERA }); await w.say('别看也别听了');
  void w.tap('c0'); for (let n = 0; n < 10; n++) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([w.now.screen, w.now.sound, w.now.mic], [false, false, false]);
  let given: ReturnType<typeof setTimeout> | undefined; const ever = new Promise(resolve => { given = setTimeout(resolve, 3_000, 'it waits for ever'); });
  const end = await Promise.race([ever, closeAll([CAMERA, MIC], async () => ({ ok: true, result: { previous: true, value: false } }) as never, () => new Promise(() => {}), 5)]); clearTimeout(given);
  assert.deepEqual(end, { state: 'failed', message: '已关掉麦克风。没有关掉摄像头，请到设置里关。' });
});

test('the user was quicker: what was off before the tap is not said to be this tap\'s doing', async () => {
  const answer = { said: '别看也别听了', off: [CAMERA, SOUND, MIC] };
  const all = world(ALL, answer); await all.say('别看也别听了'); all.now.camera = all.now.sound = all.now.mic = false; const none = (await all.tap('c0'))!;
  assert.equal(none.state, 'unchanged'); assert.equal(none.message, '摄像头、电脑声音、麦克风本来就已经关着。');
  const one = world(ALL, answer); await one.say('别看也别听了'); one.now.camera = false; const some = (await one.tap('c0'))!;
  assert.equal(some.state, 'applied'); assert.equal(some.message, '已关掉电脑声音、麦克风。摄像头本来就已经关着。以后想开再跟她说，或者点桌宠上的开关。');
});

test('where to turn it on again: the page\'s own name for those that are not on her window', async () => {
  const FACE = 'sense_face_check', page = sectionById('face-check')!, windows = sectionById('window-places')!;
  assert.deepEqual([page.page, windows.page], ['voice-senses', 'voice-senses']);
  const w = world({ face: true }, { said: '别认我的脸了', off: [FACE] }); await w.say('别认我的脸了'); const alone = (await w.tap('c0'))!.message!;
  assert.ok(alone.includes(`控制窗口的「声音与感知 → ${page.title}」`), alone); assert.doesNotMatch(alone, /桌宠上的开关/u);
  const closed = async (ids: Parameters<typeof closeAll>[0]) => (await closeAll(ids, async () => ({ ok: true, result: { previous: true } }) as never, async () => ({ ok: true, result: { before: false, after: true } }) as never)).message;
  assert.ok((await closed([CAMERA, FACE])).endsWith(`或者点桌宠上的开关；「${page.title}」在控制窗口的「声音与感知」里开。`));
  assert.ok((await closed(['window_places'])).endsWith(`「声音与感知 → ${windows.title}」里开。`));
});

test('the words are there in English', () => {
  for (const words of ['现在正在通话，关掉麦克风会挂断这通电话。', '已关掉{0}。', '{0}本来就已经关着。', '以后想开再跟她说，或者点桌宠上的开关。', '以后想开再跟她说，或者到控制窗口的「声音与感知 → {0}」里开。',
    '以后想开再跟她说，或者点桌宠上的开关；「{0}」在控制窗口的「声音与感知」里开。', '已{0}。以后想开再跟她说，或者到控制窗口的「声音与感知 → 认出是不是你」里开。']) assert.ok(ENGLISH_SETTING_CARDS_UI_COPY[words], words);
});
