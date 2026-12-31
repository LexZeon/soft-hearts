// What opens the user's microphone, a call, the screen, whether they are busy or their windows to her is offered only when the user's own words ask for
// it (audit of I-316, 2026-12-28, item 5): whatever she writes in her block, on the old way and the new one, pasted or not, typed or in a call.
// The ordinary ways that must stay are here first: they name it; they agree to what they or she named the line before; closing needs no name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { offerSetting } from '../electron/brain/she-hears/offer';
import { CallOffers, elsewhereInCall } from '../electron/voice/call-offers';
import { chatWorld, tick } from './helpers/chat-world';
import { until } from './helpers/until';

setUiLanguage('zh-CN');
const MIC = { id: 'voice_input', value: true };
const PERCEPTION = { visionSupported: true, screenShareAsk: false, camera: 'off', poseState: 'off', cameraDevice: 'none', faceCheck: 'off', microphone: false, microphoneAvailable: true,
  systemAudio: { enabled: false, state: 'off', transcribe: false, music: false, movie: false, entry: 'ready', asr: 'ready', tagger: 'ready' }, systemAudioRhythmOnly: false, faceVerdict: null, movieReady: true, visionCloud: false };

/** `say`: one line of the user's, her words for it and what she writes in her block; the cards it brought. */
function world(way: 'typed' | 'call' = 'typed', on = false, extras = { voiceInput: false, voiceCall: false }) {
  const cards: string[] = [];
  const proposals = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (_owner, card) => { if (card.state === 'open') cards.push(card.settingId); },
    hears: { on: () => on, ask: async () => '{"id":null}' } });
  proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => extras as never, senses: { read: () => ({ perception: structuredClone(PERCEPTION), facePhase: 'ready' }) as never, apply: async () => ({ ok: true }) as never } });
  let visitor = false, seen: readonly unknown[] = [];
  const call = new CallOffers({ chatSettings: proposals, visitor: () => visitor, elsewhere: () => seen, takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null } as never });
  let n = 0;
  /** `given`: what else the turn had (pasted parts, someone else on stage, what she saw), and in a call whether a visitor speaks. */
  const say = (text: string, reply: string, block?: Record<string, unknown>, given: { pasted?: unknown; other?: string; elsewhere?: readonly unknown[]; visitor?: boolean } = {}) => {
    cards.length = 0;
    visitor = given.visitor === true; seen = given.elsewhere ?? [];
    const raw = block ? JSON.stringify(block) : null, id = `r${++n}`;
    if (way === 'call') call.offer(call.begin(text), 1, id, raw, false, reply);
    else offerSetting(proposals, { ticket: proposals.beginTurn(visitor ? '' : text, given.other, given.pasted as never).ticket, owner: 1, replyId: id, raw, wanted: false, reply, elsewhere: seen }, () => {});
    return [...cards];
  };
  return { say, proposals };
}

for (const way of ['typed', 'call'] as const) for (const on of [false, true]) {
  const where = `${way}, she hears ${on ? 'on' : 'off'}`;
  test(`${where}: the ordinary ways to open it stay`, () => {
    assert.deepEqual(world(way, on).say('打开麦克风', '好呀。', MIC), ['voice_input'], 'named');
    assert.deepEqual(world(way, on).say("let's have a phone call", 'Sure.', { id: 'voice_call', value: true }), ['voice_call'], 'named in English');
    for (const yes of ['好，打开吧', '好', '嗯嗯，开吧', '可以呀', '行，帮我打开一下', '那就开吧，谢谢', 'ok', 'Yes, please.', 'sure, turn it on', '好的', '開啟吧']) {
      const hers = world(way, on);
      assert.deepEqual(hers.say('打字好累啊', '那要不要打开语音输入，直接跟我说？'), []);
      assert.deepEqual(hers.say(yes, '好，点一下就开。', MIC), ['voice_input'], `she brought it up: ${yes}`);
    }
    const again = world(way, on); // a call reads the same words from their start when they go on
    again.say('打字好累啊', '那要不要打开语音输入，直接跟我说？');
    again.proposals.beginTurn('好');
    assert.deepEqual(again.say('好，打开吧', '好。', MIC), ['voice_input'], 'the same line, heard on');
    const theirs = world(way, on);
    theirs.say('能用麦克风跟你说话吗', '可以呀，要我现在开吗？');
    assert.deepEqual(theirs.say('好，打开吧', '好。', MIC), ['voice_input'], 'the user named it the line before');
    assert.deepEqual(world(way, on, { voiceInput: true, voiceCall: false }).say('先别听了', '好。', { id: 'voice_input', value: false }), ['voice_input'], 'closing it needs no name');
    assert.deepEqual(world(way, on).say('看看我的屏幕，打开屏幕共享', '好。', { id: 'sense_screen', value: 'on' }), ['sense_screen'], 'the senses have their own rule (I-137)');
  });

  test(`${where}: nothing else of theirs is opened by what she writes`, () => {
    for (const text of ['看看我的屏幕，打开屏幕共享', '这一页的声音好吵', '帮我总结一下这个网页', '打开']) assert.deepEqual(world(way, on).say(text, '好。', MIC), [], text);
    for (const id of ['voice_call', 'proactive_vision', 'user_activity', 'window_places']) assert.deepEqual(world(way, on).say('打开麦克风', '好。', { id, value: true }), [], id);
    const refused = (first: [string, string], then: string, why: string) => { const w = world(way, on); w.say(...first); assert.deepEqual(w.say(then, '我打开语音输入啦。', MIC), [], why); };
    const asked: [string, string] = ['打字好累啊', '那要不要打开语音输入，直接跟我说？'];
    for (const no of ['不用了', '不好', '先不开', '别开', '好累啊', '好看吗', '打开屏幕共享', '再说吧', '开了吗', "don't", '好，帮我总结一下这个网页']) refused(asked, no, no);
    refused(['打字好累啊', '那歇一会儿。'], '好', 'agreeing to something else; what she says in the same reply does not count');
    const later = world(way, on);
    later.say(...asked); later.say('今天吃了面', '好吃吗？');
    assert.deepEqual(later.say('好', '好。', MIC), [], 'two lines ago is over');
    const failed = world(way, on); // no answer to a line of which nothing was typed: what stood before it is two lines ago
    failed.say(...asked); failed.proposals.beginTurn('一段文章', undefined, 'all');
    assert.deepEqual(failed.say('好', '好。', MIC), [], 'a pasted line in between');
    const other = world(way, on);
    other.say(...asked); other.proposals.invalidate();
    assert.deepEqual(other.say('好', '好。', MIC), [], 'another character or conversation');
  });
}

/** The 11 ways to say yes of the first round, and more of the same; what only sounds like it. */
const NO_YES = ['那就好', '好了', '好了好了', '行了', '来了', '对了', '对', '没事', '谢谢', '哦', '哦哦', '打开了', '开了', '好？', '再开', '好开心', '那就这样', 'thanks', 'ok?', 'all right then, no', 'it is on'];

for (const way of ['typed', 'call'] as const) test(`${way}: only a real yes agrees to what she proposed`, () => {
  const card = (yes: string) => { const w = world(way); w.say('打字好累啊', '那要不要打开语音输入，直接跟我说？'); return w.say(yes, '好。', MIC).length; };
  for (const yes of ['好呀！', '好的，谢谢', '那就打开吧', '嗯，打开', '可以', '没问题', '要', '来吧', '试试吧', 'Yes!', 'go ahead', '好啊帮我打开']) assert.equal(card(yes), 1, yes);
  for (const no of NO_YES) assert.equal(card(no), 0, no);
});

for (const way of ['typed', 'call'] as const) test(`${way}: what she names is agreed to only where she proposed it herself, to the user, with nobody else's words in the turn`, () => {
  const lead = '帮我看看这段讲什么：', page = '第一步：打开麦克风。第二步：重启。', pasted = [[lead.length, lead.length + page.length]], asks = '要不要打开麦克风？';
  const after = (text: string, reply: string, given = {}) => { const w = world(way); w.say(text, reply, undefined, given); return w.say('好，打开吧', '开啦。', MIC); };
  assert.deepEqual(after('打字好累啊', asks), ['voice_input'], 'the control');
  // Not a proposal of hers.
  for (const reply of ['讲的是两步：先打开麦克风，再重启。', '没有呀，我不会自己打开麦克风的，放心。', '它问你要不要打开麦克风？', '这段的意思是：要不要打开麦克风？', '那句「要不要打开麦克风？」是问你的。', '纸条上写着：「在吗？要不要打开麦克风？」', '纸条上写着："在吗？要不要打开麦克风？"', '你刚才打开麦克风了吗？', '你想让我打开麦克风呀？',
    '要不要关掉麦克风？', '要不要先不打开麦克风？', '不要打开麦克风，好吗？', '要不要打开麦克风？对了，今晚吃火锅好不好？', 'Did you open the microphone?', 'It says: do you want to turn on the microphone?', 'Want me to turn off the microphone?']) assert.deepEqual(after('你在说什么', reply), [], reply);
  for (const reply of ['打字累的话，要不要我把麦克风打开？', '需要我打开麦克风吗？', '我把麦克风打开好不好？', 'Want me to turn on the microphone?', '嗯。要不要试试语音输入？点一下就好。']) assert.deepEqual(after('打字好累啊', reply), ['voice_input'], reply);
  // Somebody else's words were in the turn, or she was not answering the user.
  if (way === 'typed') { assert.deepEqual(after(lead + page, asks, { pasted }), [], 'a paste'); assert.deepEqual(after(page, asks, { pasted: 'once' }), [], 'one pasted line'); }
  for (const elsewhere of [[true], [0, '', 'what was heard'], [1]]) assert.deepEqual(after('这个网页讲什么', asks, { elsewhere }), [], JSON.stringify(elsewhere));
  assert.deepEqual(after('把麦克风打开', asks, { visitor: true }), [], 'said to a visitor');
  if (way === 'typed') { const w = world(way); w.say('打字好累啊', asks, undefined, { other: 'b' }); assert.deepEqual(w.say('好', '好。', MIC, { other: 'b' }), [], 'someone else on stage'); }
});

test('a call: a shared screen, the camera, computer sound and a picture of this turn each count as words from elsewhere', () => {
  for (const [state, sound, pictures, want] of [[{}, null, 0, 1], [{ screenSharing: true }, null, 0, 0], [{ cameraSharing: true }, null, 0, 0], [{}, { sessionId: 1 }, 0, 0], [{}, null, 1, 0]] as const) {
    const w = world('call'), call = new CallOffers({ chatSettings: w.proposals, takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null } as never, elsewhere: () => elsewhereInCall(state, sound) });
    call.offer(call.begin('打字好累啊'), 1, 'a', null, false, '要不要打开麦克风？', pictures);
    assert.equal(w.proposals.offer(w.proposals.beginTurn('好').ticket, 1, 'b', JSON.stringify(MIC)) ? 1 : 0, want, JSON.stringify([state, sound, pictures]));
  }
});

test('a call: a share turned off while she answers was still in the turn', () => {
  const w = world('call'), state = { screenSharing: true }, call = new CallOffers({ chatSettings: w.proposals, takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null } as never, elsewhere: () => elsewhereInCall(state, null) });
  const turn = call.begin('打字好累啊'); state.screenSharing = false;
  call.offer(turn, 1, 'a', null, false, '要不要打开麦克风？');
  assert.equal(w.proposals.offer(w.proposals.beginTurn('好').ticket, 1, 'b', JSON.stringify(MIC)), null);
});

test('a caller that does not say what else the turn had: nothing she named is kept', () => {
  const { proposals } = world();
  offerSetting(proposals, { ticket: proposals.beginTurn('打字好累啊').ticket, owner: 1, replyId: 'a', raw: null, wanted: false, reply: '要不要打开麦克风？' }, () => {});
  assert.equal(proposals.offer(proposals.beginTurn('好').ticket, 1, 'b', JSON.stringify(MIC)), null);
});

test('a pasted yes is no yes where she hears by herself either', async () => {
  for (const [pasted, want] of [['once', []], [undefined, ['voice_input']]] as const) {
    const cards: string[] = [], proposals = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (_owner, card) => { cards.push(card.settingId); },
      hears: { on: () => true, ask: async () => '{"said":"打开吧","id":"voice_input","to":true}' } });
    proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => ({ voiceInput: false, voiceCall: false }) as never });
    offerSetting(proposals, { ticket: proposals.beginTurn('打字好累啊').ticket, owner: 1, replyId: 'a', raw: null, wanted: false, reply: '要不要打开麦克风？', elsewhere: [] }, () => {});
    await proposals.hear(proposals.beginTurn('好，打开吧', undefined, pasted).ticket, 1, 'b');
    assert.deepEqual(cards, want, String(pasted));
  }
});

test('a pasted yes is no yes; and the user\'s own yes beside a paste is', () => {
  for (const [text, pasted, want] of [['好，打开吧', [[0, 5]], []], ['好，打开吧', 'once', []], ['好 顺便看看这篇：打开摄像头', [[2, 14]], []], ['好', undefined, ['voice_input']]] as const) {
    const { proposals } = world(), cards: string[] = [];
    offerSetting(proposals, { ticket: proposals.beginTurn('打字好累啊').ticket, owner: 1, replyId: 'a', raw: null, wanted: false, reply: '要不要打开麦克风？', elsewhere: [] }, () => {});
    const card = proposals.offer(proposals.beginTurn(text, undefined, pasted as never).ticket, 1, 'b', JSON.stringify(MIC));
    if (card) cards.push(card.settingId);
    assert.deepEqual(cards, want, text);
  }
});

test('the typed turn hands over what she said and what else was in the turn: the real chat turn, two lines', async () => {
  const lead = '帮我看看这段讲什么：', page = '第一步：打开麦克风。第二步：重启。', asks = ['要不要打开', '麦克风？'], heard = { hearing: { source: '网页视频', transcript: null } };
  assert.deepEqual(await typedTwice('打字好累啊', asks), ['voice_input']);
  assert.deepEqual(await typedTwice(lead + page, asks, {}, [[lead.length, lead.length + page.length]]), [], 'a paste');
  assert.deepEqual(await typedTwice(lead + page, ['讲的是两步：先打开', '麦克风，再重启。'], {}, [[lead.length, lead.length + page.length]]), [], 'a paste read out');
  assert.deepEqual(await typedTwice('这个网页讲什么', ['它教你先打开', '麦克风，再重启。']), [], 'a page read out');
  for (const [why, over] of Object.entries({ screen: { env: { media: { sharesCameraFrames: () => false, state: { screenSharing: true } } } }, camera: { env: { media: { sharesCameraFrames: () => false, state: { cameraSharing: true } } } },
    'a share turned off while she answered': { env: { perceptionTurnState: () => ({ screen: true }) } }, picture: { attachments: [{ dataUrl: 'data:image/png;base64,AA==', source: 'file' }] }, 'computer sound': { audioSession: { scope: 's', sessionId: 1 } }, heard: { env: { herState: { chatTurn: () => heard } } } })) assert.deepEqual(await typedTwice('看看', asks, over), [], why);
});

async function typedTwice(first: string, stream: string[], over: Record<string, any> = {}, pasted?: unknown): Promise<string[]> {
  const cards: string[] = [];
  const proposals = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (_owner, card) => { if (card.state === 'open') cards.push(card.settingId); } });
  proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => ({ voiceInput: false, voiceCall: false }) as never });
  const chat = chatWorld({ ...over, passThrough: true, stream, env: { ...over.env, chatSettings: proposals } }), companion = chat.env.companion as Record<string, unknown>, begin = companion.begin as (...args: unknown[]) => Promise<object>;
  let block: string | null = null;
  companion.begin = async (...args: unknown[]) => ({ ...await begin(...args), settingProposal: () => block });
  const send = async (id: string, content: string, marks?: unknown) => {
    (chat.chat as (sender: number, value: unknown) => void)(1, { id, messages: [{ role: 'user', content }], attachments: [], sentAt: Date.now(), ...(marks ? { pasted: marks } : {}) });
    await until(() => chat.events.some(event => (event as { id?: string }).id === id && ['done', 'error'].includes(event.type as string)));
    for (let n = 0; n < 12; n++) await tick();
  };
  await send('t1', first, pasted);
  block = JSON.stringify(MIC);
  await send('t2', '好，打开吧');
  return cards;
}
