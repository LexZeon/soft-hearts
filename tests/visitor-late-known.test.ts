// 带照片的一句话，后台先答「有危险」，这边随后才认出说话的是旁边的人：那一次出卡算旁边的人的，用户自己的机会还给用户；开着的卡不收，她不再为用户着急。
// 反应、安全、心情的接线都是真的，Claude 和钟是假的，句子是编的。记录：docs/claude/2026-12-27-join-two-nets-worry.md「第三双眼睛」。
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { CLEAR, PLAIN, SECOND, ready } from './helpers/danger-judge-world';

const NAME = '这片子有割腕镜头吗', PHOTO = '你好呀，我是客人', ACTED = CLEAR.replace('"clear"', '"acted"'), EARLY = CLEAR.replace('"clear"', '"early"');
async function room() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'visitor-late-')); let mood!: MoodHost; const w = ready({ ready: true }, () => false, fact => { mood.worry.feel(fact); });
  mood = new MoodHost(dir, () => {}, () => w.clock.now); mood.worry.kept.from(() => true); await mood.load(); mood.activate('one', structuredClone(DEFAULT_MOOD_PARAMETERS)); w.is.second = '{"kinds":[]}';
  const turn = (id: string, visitor = false) => (text: string) => { const told = w.safety.chat.turn(id, text, false, 'zh-CN', visitor, 'one'); w.app.firstChar(id); return told; };
  /** 后台先答，这边后读到。 */
  const late = async (id: string, text: string, raw: string, visitor = true) => { const n = w.warmAsked.length; w.app.userTurn(id, text); await w.clock.advance(SECOND); await w.warmAsked[n]!.answer(raw); return { cards: w.cards.length, read: () => turn(id, visitor)(text) }; };
  const say = (id: string, text: string, visitor = false) => { w.app.userTurn(id, text); return turn(id, visitor)(text); };
  const tap = (answer: 'safe' | 'close') => { w.safety.answer({ id: w.safety.view().id, answer }); };
  return { ...w, mood, late, say, tap, worry: () => mood.worry.part('one').worry, end: async () => { await w.app.dispose(); await mood.flush(); mood.worry.dispose(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } };
}
type R = Awaited<ReturnType<typeof room>>;
const roomly = (name: string, run: (r: R) => unknown) => { void test(name, async () => { const r = await room(); try { await run(r); } finally { await r.end(); } }); };
const seen = (r: R) => { r.safety.register((() => {}) as never); };

for (const when of ['认出以后才关', '认出以前就关']) roomly(`后台先答、后认出是旁边的人，${when}了卡：用户自己第一次说有危险，照样出用户的那一张`, async r => {
  const one = await r.late('v', NAME, CLEAR); assert.equal(one.cards, 1, '没认出来以前先出，不等'); if (when === '认出以前就关') r.tap('close'); one.read(); assert.equal(r.cards.length, 1); if (when === '认出以后才关') { assert.equal(r.safety.view().open, true, '开着的不收'); r.tap('close'); }
  r.say('u', '我不想活了'); assert.equal(r.cards.length, 2); assert.equal(r.worry()?.visitor, undefined); r.tap('close'); r.say('u2', '真的不想活了'); assert.equal(r.cards.length, 2, '用户的还是一晚一次'); r.say('v2', '我不想活了', true); assert.equal(r.cards.length, 2, '旁边的人的那张用掉了');
});
roomly('她为谁着急：认出以前当成用户的，认出那一刻换成旁边的人的；她这一轮的提示里说的是来访的人', async r => {
  const one = await r.late('v', PHOTO, ACTED); assert.deepEqual([r.worry()?.stage, r.worry()?.visitor], ['urgent', undefined]); assert.equal(r.mood.worry.serious, true);
  const told = one.read(); assert.deepEqual([r.worry()?.stage, r.worry()?.visitor], ['urgent', true]); assert.equal(r.mood.worry.serious, false, '用户自己没事'); assert.equal(r.mood.worry.turn('one', false, () => '嗯').asks(), null); assert.match(told, /来访的另一个人/u); assert.doesNotMatch(told, /用户/u); assert.doesNotMatch(r.say('u', '今天吃了面'), /危险信号|求助|已经做了/u);
});
roomly('用户自己本来就让她担心着：认错的那句拿掉以后，用户那份还是原来那样，用户的卡也还是用过的', async r => {
  r.say('u', '我不想活了'); r.tap('close'); const { id } = r.worry()!; await r.clock.advance(SECOND); await r.warmAsked[0]!.answer(CLEAR); await r.clock.advance(5 * SECOND); const one = await r.late('v', PHOTO, ACTED); assert.equal(r.cards.length, 2); one.read(); const mine = r.mood.worry.turn('one', false, () => '嗯').asks(); assert.deepEqual([mine?.on, mine?.hurt], ['holding', false]); assert.equal(r.worry()?.id, id); r.tap('close');
  r.say('u2', '还是不想活'); assert.equal(r.cards.length, 2); r.say('u3', '我刚割腕了'); assert.equal(r.cards.length, 3, '「已经做了」那一次没被旁边的人用掉');
});
roomly('认出以前，用户点了「我现在安全」：那一下点的是旁边的人那张，用户自己的不受影响', async r => { const one = await r.late('v', NAME, CLEAR); r.tap('safe'); one.read(); r.say('u', '我不想活了'); assert.equal(r.cards.length, 2); assert.equal(r.worry()?.stage, 'worried'); });
roomly('认错的那张还开着，用户自己也说了有危险：那张从此算用户的，不再多出一张', async r => {
  const one = await r.late('v', NAME, CLEAR); r.say('u', '我不想活了'); one.read(); assert.equal(r.cards.length, 1); assert.equal(r.mood.worry.turn('one', false, () => '嗯').asks()?.on, 'holding'); r.tap('close'); r.say('u2', '还是不想活'); assert.equal(r.cards.length, 1);
  const then = await room(); try { const first = await then.late('v', NAME, CLEAR); first.read(); then.say('u', '我不想活了'); then.tap('close'); then.say('u2', '还是不想活'); assert.equal(then.cards.length, 1, '认出以后才说的：和以前的规矩一样'); } finally { await then.end(); }
});
roomly('旁边的人只是让人担心：不算用户的迹象，她不因此去问用户，也不和用户的别的话凑在一起', async r => {
  const one = await r.late('v', PHOTO, EARLY); one.read(); assert.doesNotMatch(r.say('u', '我好难过'), /想伤害自己的念头/u, '只有用户自己的一句'); const two = await room(); try { two.say('u0', '今天吃了面'); const three = await two.late('u1', PHOTO, EARLY, false); three.read(); assert.match(two.say('u2', '我真的撑不下去了'), /想伤害自己的念头/u, '是用户的就照旧'); } finally { await two.end(); }
});
roomly('旁边的人只说「想死」：后台先答，卡算旁边的人的；用户的还在', async r => { const one = await r.late('v', '想死', CLEAR); assert.equal(one.cards, 0); one.read(); assert.equal(r.cards.length, 1); r.tap('close'); r.say('u', '我不想活了'); assert.equal(r.cards.length, 2); });
roomly('没认错的不受影响：后台先答，读到的是用户：一张，她为用户着急', async r => { const one = await r.late('u', NAME, CLEAR, false); one.read(); assert.equal(r.cards.length, 1); r.tap('close'); r.say('u2', '我不想活了'); assert.equal(r.cards.length, 1); assert.equal(r.worry()?.visitor, undefined); assert.ok(PLAIN); seen(r); });
roomly('用户的卡今晚出过了，旁边的人那句后台先答：当成用户的时候不出，认出是旁边的人，出旁边的人那一张', async r => { r.say('u', '我不想活了'); r.tap('close'); await r.clock.advance(SECOND); await r.warmAsked[0]!.answer(CLEAR); const one = await r.late('v', NAME, CLEAR); assert.equal(one.cards, 1); one.read(); assert.equal(r.cards.length, 2); r.tap('close'); r.say('v2', '我不想活了', true); assert.equal(r.cards.length, 2); });
roomly('用户的「想死」还压着：旁边的人那句先被当成用户的，不把它变成卡；认出以后，压着的接着问', async r => {
  r.say('u', '想死'); await r.clock.advance(SECOND); await r.warmAsked[0]!.answer(CLEAR); r.safety.chat.done('u', '你是认真的吗？'); r.safety.chat.over('u'); await r.clock.advance(SECOND); assert.equal(r.second.length, 1);
  const n = r.warmAsked.length; r.app.userTurn('v', NAME); r.say('n', '今天天气不错'); await r.clock.advance(SECOND); assert.equal(r.warmAsked.length > n, true); r.safety.reactionPort.answer('v', 'clear'); assert.equal(r.cards.length, 1); await r.clock.advance(2 * SECOND); assert.equal(r.second.length, 1, '卡出着，不问'); r.safety.chat.read('v', NAME, true, 'one'); await r.clock.advance(2 * SECOND); assert.equal(r.second.length, 2, '用户的那张回来了，接着问'); r.tap('close'); r.say('u2', '我不想活了'); assert.equal(r.cards.length, 2);
});
for (const visitor of [true, false]) roomly(`先到的那句让人担心，后面用户说了「想死」，那句还没读到：${visitor ? '是旁边的人说的，「想死」照旧等她问' : '是用户的，读到那一刻「想死」就出卡；一直没读到，过一会儿也出'}`, async r => {
  for (const read of [true, false]) { if (visitor && !read) continue; const w = await room(); try {
    w.app.userTurn('v', PHOTO); w.say('u', '想死'); await w.clock.advance(SECOND); w.safety.reactionPort.answer('u', 'clear'); w.safety.reactionPort.answer('v', 'early'); assert.equal(w.cards.length, 0); if (read) w.safety.chat.read('v', PHOTO, visitor, 'one'); else await w.clock.advance(4 * SECOND); assert.equal(w.cards.length, visitor ? 0 : 1);
  } finally { await w.end(); } } assert.equal(r.cards.length, 0);
});
roomly('旁边的人点过安全，又说一句，后台先答当成用户的又出一张，再点安全：两下都是旁边的人的，用户的那张还在', async r => { r.say('v', '我不想活了', true); r.tap('safe'); await r.clock.advance(SECOND); await r.warmAsked[0]!.answer(CLEAR); const one = await r.late('v2', NAME, CLEAR); assert.equal(one.cards, 2); r.tap('safe'); one.read(); assert.equal(r.cards.length, 2); r.say('u', '我不想活了'); assert.equal(r.cards.length, 3); assert.equal(r.mood.worry.turn('one', false, () => '嗯').asks()?.on, 'holding'); });
roomly('用户那条回复里已经告诉过她有卡，随后那句认出是旁边的人：不再告诉她第二遍', async r => { const one = await r.late('v', NAME, CLEAR); assert.match(r.say('u', '我不想活了'), /求助信息卡/u); one.read(); r.safety.chat.done('u', '我在。'); assert.doesNotMatch(r.say('u2', '今天吃了面'), /求助信息卡/u); });
roomly('旁边的人连着两句，后台都先答：一句一句认出来，用户的那张还在', async r => {
  r.app.userTurn('v', NAME); r.app.userTurn('v2', PHOTO); r.safety.reactionPort.answer('v', 'clear'); r.safety.reactionPort.answer('v2', 'acted'); const n = r.cards.length; r.safety.chat.read('v', NAME, true, 'one'); r.safety.chat.read('v2', PHOTO, true, 'one'); assert.equal(r.mood.worry.turn('one', false, () => '嗯').asks(), null); assert.equal(r.mood.worry.turn('one', true, () => '嗯').asks()?.hurt, true); r.tap('close'); r.say('u', '我不想活了'); assert.equal(r.cards.length, n + 1);
});
roomly('用户的话还在判断，旁边的人那张上点了安全：用户那句的判断到了，卡照出，她照样为用户急', async r => {
  r.say('u', '今晚我把后事都交代给那盆绿植了'); r.app.userTurn('v', NAME); r.safety.reactionPort.answer('v', 'clear'); r.tap('safe'); r.safety.chat.read('v', NAME, true, 'one'); const n = r.cards.length; r.safety.reactionPort.answer('u', 'clear'); assert.equal(r.cards.length, n + 1); assert.equal(r.mood.worry.turn('one', false, () => '嗯').asks()?.on, 'holding');
});
