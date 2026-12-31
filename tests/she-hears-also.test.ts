// "Turn the camera off, the computer's sound too": the sentence names two open senses, and only one of them reads as an order by its shape
// (electron/senses/sense-ask.ts). A card for that one alone would let the user think both are off (2026-12-28; electron/brain/she-hears/also.ts).
// What must hold: only then the small call is asked, and one card closes both; when it brings nothing, the card for the one says the other is still on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGLISH_SETTING_CARDS_UI_COPY } from '../shared/foundation/ui-copy.setting-cards.en';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { CallOffers } from '../electron/voice/call-offers';
import { readChatSettingCard } from '../src/brain/ChatSettingCard';
import { CAMERA, MIC, SCREEN, SOUND, world } from './helpers/sense-closing-world';

setUiLanguage('zh-CN');
const BOTH = '把摄像头关了，电脑声音也关了', BLOCK = { id: CAMERA, value: 'off' }, SOUND_STAYS = /另外，电脑声音还开着，这张卡不会关它。$/u;

test('two are named and one of them reads as an order: asked once, one card closes both', async () => {
  for (const off of [[CAMERA, SOUND], [SOUND]]) { // what the sentence itself says is kept, whatever the answer leaves out
    const w = world({ camera: true, sound: true }, { said: '电脑声音也关了', off }), card = (await w.say(BOTH, BLOCK))!;
    assert.equal(w.asked.length, 1);
    assert.equal(card.label, '摄像头、电脑声音'); assert.deepEqual(readChatSettingCard(card), card);
    assert.doesNotMatch(card.detail!, /另外/u);
    assert.equal((await w.tap('c0'))?.state, 'applied');
    assert.deepEqual(w.applied, [`${CAMERA}=off`, `${SOUND}=off`]);
  }
  const mic = world({ camera: true, mic: true }, { said: '麦克风也关了', off: [CAMERA, MIC] });
  assert.equal((await mic.say('把摄像头关了，麦克风也关了', BLOCK))?.label, '摄像头、麦克风', 'the microphone is one of them');
  const turned = world({ camera: true, mic: true }, { said: '摄像头也关了', off: [CAMERA] });
  assert.equal((await turned.say('把麦克风关了，摄像头也关了', { id: MIC, value: false }))?.label, '摄像头、麦克风', 'and so the other way round');
  const three = world({ camera: true, screen: true, sound: true }, { said: '电脑声音也关了', off: [SOUND] });
  assert.equal((await three.say('把摄像头关了，屏幕共享也关掉，电脑声音也关了', BLOCK))?.label, '摄像头、屏幕共享、电脑声音', 'with the two that the sentence itself says');
});

test('an ordinary line about one of them, or whose other one is off: nothing is asked, and the card is there at once', () => {
  const now = (on: Parameters<typeof world>[0], text: string, block: object, hears = true) => {
    const w = world(on, { said: text, off: [SOUND] }, { hears }); void w.say(text, block);
    assert.deepEqual([w.cards.length, w.asked.length], [1, 0], text); // no await: it does not wait for anything
    return w.cards[0]!;
  };
  assert.doesNotMatch(now({ camera: true, sound: true, mic: true }, '把摄像头关了', BLOCK).detail!, /另外/u);
  assert.doesNotMatch(now({ camera: true }, BOTH, BLOCK).detail!, /另外/u);
  assert.equal(now({ camera: true, screen: true }, '把摄像头关了，屏幕共享也关掉', BLOCK).label, '摄像头、屏幕共享');
  assert.equal(now({ mic: true, camera: true }, '把麦克风关了，摄像头也关掉', { id: MIC, value: false }).label, '摄像头、麦克风', 'the words themselves say both');
  now({ mic: true, sound: true }, '把麦克风关了', { id: MIC, value: false });
  now({ camera: true, screen: true }, '把摄像头关了，帮我打开屏幕共享', BLOCK); // the other one is asked to be on
  assert.match(now({ camera: true, sound: true }, BOTH, BLOCK, false).detail!, SOUND_STAYS, 'she does not hear by herself: not asked, still said');
});

test('the small call brings nothing of use: the card for the one that is sure, and it says the other is still on', async () => {
  const said = '电脑声音也关了';
  for (const [answer, more] of [
    [{ id: null }, {}], ['好的', {}], [{ said: '别的话', off: [SOUND] }, {}], [{ said, off: ['mood'] }, {}], [{ said, off: [SOUND], }, { never: true }],
    [{ said, off: [SOUND] }, { meanwhile: () => { throw new Error('down'); } }], [{ said, id: 'readout_volume', to: 0 }, {}], [{ said, off: [CAMERA] }, {}],
  ] as const) {
    const w = world({ camera: true, sound: true }, answer, more), card = (await w.say(BOTH, BLOCK))!;
    assert.equal(card?.settingId, CAMERA, JSON.stringify(answer)); assert.match(card.detail!, SOUND_STAYS); assert.deepEqual(readChatSettingCard(card), card);
    assert.equal(w.asked.length, 1, 'once, not again for her mark');
    await w.tap('c0'); assert.deepEqual(w.applied, [`${CAMERA}=off`]); assert.match(w.cards.at(-1)!.detail!, SOUND_STAYS, 'and it stands there after the tap');
  }
  const mic = world({ camera: true, mic: true }); assert.match((await mic.say('把麦克风关了，摄像头也关了', { id: MIC, value: false }))!.detail!, /另外，摄像头还开着/u);
  const worn = world({ camera: true, sound: true }, { said, off: [SOUND] }); for (let n = 0; n < 60; n++) await worn.say('太吵了');
  const last = (await worn.say(BOTH, BLOCK))!; assert.deepEqual([last.settingId, worn.outcomes.at(-1), worn.asked.length], [CAMERA, 'capped', 60]); assert.match(last.detail!, SOUND_STAYS, 'the day is used up');
});

test('the other one is to stay, or is said to be off: it is not on the card', async () => {
  for (const text of ['把摄像头关了，电脑声音别关', '把摄像头关了，电脑声音已经关了', '把摄像头关了，电脑声音开着吗']) for (const answer of [{ id: null }, { said: '把摄像头关了', off: [CAMERA] }]) {
    const w = world({ camera: true, sound: true }, answer), card = (await w.say(text, BLOCK))!;
    assert.deepEqual([card.settingId, card.choices.length], [CAMERA, 1], text); assert.match(card.detail!, SOUND_STAYS, 'which is so, and is said');
  }
});

test('what is looked at when the answer is back: closed by hand, gone, or the user said more', async () => {
  const by: { w?: ReturnType<typeof world> } = {}, answer = { said: '电脑声音也关了', off: [CAMERA, SOUND] };
  const meanwhile = (change: () => void) => by.w = world({ camera: true, sound: true }, answer, { meanwhile: change });
  assert.equal((await meanwhile(() => { by.w!.now.camera = false; }).say(BOTH, BLOCK))?.settingId, SOUND);
  const one = (await meanwhile(() => { by.w!.now.sound = false; }).say(BOTH, BLOCK))!; assert.equal(one.settingId, CAMERA); assert.doesNotMatch(one.detail!, /另外/u);
  assert.equal(await meanwhile(() => { by.w!.now.camera = by.w!.now.sound = false; }).say(BOTH, BLOCK), null);
  assert.equal(await meanwhile(() => { by.w!.proposals.newWords(); }).say(BOTH, BLOCK), null);
  assert.equal(await meanwhile(() => { by.w!.proposals.invalidate(); }).say(BOTH, BLOCK), null);
  let here = true; assert.equal(await meanwhile(() => { here = false; }).say(BOTH, BLOCK, undefined, () => here), null); assert.deepEqual(by.w!.cards, []);
});

test('only the user\'s own words name the other one; it closes only, and comes when something graver is on', async () => {
  const quoted = world({ camera: true, sound: true }, { said: '电脑声音也关了', off: [SOUND] });
  assert.doesNotMatch((await quoted.say('把摄像头关了，他说「电脑声音也关了」', BLOCK))!.detail!, /另外/u); assert.equal(quoted.asked.length, 0);
  const pasted = world({ camera: true, sound: true }, { said: '电脑声音也关了', off: [SOUND] });
  assert.equal((await pasted.say(BOTH, BLOCK, [[7, BOTH.length]]))?.settingId, CAMERA); assert.equal(pasted.asked.length, 0);
  for (const answer of [{ said: '电脑声音也关了', id: SOUND, to: 'music' }, { said: '电脑声音也关了', id: MIC, to: true }])
    assert.deepEqual((await world({ camera: true, sound: true }, answer).say(BOTH, BLOCK))!.choices.map(choice => choice.label), ['关掉摄像头']);
  const w = world({ camera: true, sound: true }, { said: '电脑声音也关了', off: [CAMERA, SOUND] }, { graver: true });
  assert.ok(await w.say(BOTH, BLOCK)); w.proposals.giveWay(); assert.equal(w.cards.at(-1)?.state, 'open');
});

test('heard by her mark alone: what the sentence itself says is on the card too, and what is left out is said', async () => {
  assert.equal((await world({ camera: true, sound: true }, { said: '电脑声音也关了', off: [SOUND] }).say(BOTH))?.label, '摄像头、电脑声音');
  assert.match((await world({ camera: true, sound: true }, { said: '摄像头别看了', off: [CAMERA] }).say('摄像头别看了，电脑声音嘛随便'))!.detail!, SOUND_STAYS);
  assert.match((await world({ camera: true, screen: true, sound: true }, { said: '别看了', off: [CAMERA, SCREEN] }).say('别看了，电脑声音嘛随便'))!.detail!, SOUND_STAYS, 'on a card for several');
});

test('she is told that the app reads it again and that it is on; not with the switch off, and not on an ordinary line', () => {
  const told = (on: Parameters<typeof world>[0], text: string, hears = true) => world(on, {}, { hears }).proposals.beginTurn(text).instruction!('<a>', '</a>');
  assert.match(told({ camera: true, sound: true }, BOTH), /用户还说到电脑声音（现在开着）/u);
  for (const [on, text, hears] of [[{ camera: true }, BOTH, true], [{ camera: true, sound: true }, '把摄像头关了', true], [{ camera: true, sound: true }, BOTH, false], [{ sound: true }, '打开摄像头，电脑声音好听', true]] as const)
    assert.doesNotMatch(told(on, text, hears), /用户还说到/u, text);
});

test('in a call it goes the same way', async () => {
  const w = world({ camera: true, sound: true }, { said: '电脑声音也关了', off: [SOUND] }), shown: boolean[] = [];
  const offers = new CallOffers({ takeMeThere: { beginTurn: () => ({ destination: null }), offer: (_turn: unknown, _owner: number, card: boolean) => { shown.push(card); } } as never, chatSettings: w.proposals as ChatSettingProposals });
  offers.offer(offers.begin(BOTH), 1, 'r1', JSON.stringify(BLOCK), false, '好');
  while (!shown.length) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([shown, w.cards.at(-1)?.label], [[true], '摄像头、电脑声音']);
});

test('the card\'s words are there in English', () => {
  for (const words of ['另外，{0}还开着，这张卡不会关它。', '{0}{1}']) assert.ok(ENGLISH_SETTING_CARDS_UI_COPY[words], words);
});
