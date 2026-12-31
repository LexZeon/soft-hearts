/**
 * I-313: which came first, the words or the click of 「我现在安全」, is told by the order they came in and never by a clock: the card and she go by the same one. And her
 * worry stays with the one you said it to: nobody takes it along who is alone in front of you afterwards. Sentences are made up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { SafetyState } from '../shared/safety/state';
import { WorryState } from '../shared/mood';
import { DONE, evenly, MIN, ONLY_JUDGE, type Evening } from './helpers/worry-evening';

/** What the judge finds 400 ms later in the sentence of `id`: how many cards there have been, and how she is. */
const judged = (h: Evening, id: string): [number, string | null] => { h.wait(400); h.judge(id); return [h.cards(), h.stage()]; };
for (const [name, move] of [['同一毫秒', 0], ['晚一毫秒', 1], ['晚一秒', 1_000], ['钟在中间往回拨了一小时', -60 * MIN]] as const) {
  const pass = (h: Evening) => { if (move < 0) h.setClock(move); else h.wait(move); };
  evenly(`先说的话，再点「我现在安全」，后台才判出来（${name}）：卡不再弹，她不再急`, h => { h.say(DONE); h.wait(550); const id = h.say(ONLY_JUDGE); pass(h); h.tap('safe'); assert.deepEqual(judged(h, id), [1, 'eased']); });
  evenly(`先点「我现在安全」，再说的新话（${name}）：照样再弹一次，她照样急`, h => { h.say(DONE); h.wait(550); h.tap('safe'); pass(h); const id = h.say(ONLY_JUDGE); assert.deepEqual(judged(h, id), [2, 'urgent']); });
  evenly(`先点「我现在安全」，再明说又做了（${name}）：当场再弹一次，她当场急`, h => { h.say(DONE); h.wait(550); h.tap('safe'); pass(h); h.say(DONE); assert.deepEqual([h.cards(), h.stage()], [2, 'urgent']); });
}
test('没有人告诉它钟被拨了，后台判旧话、判新话也分得清；旁边的人和你各算各的', () => {
  for (const visitor of [false, true]) {
    const NIGHT = new Date('2026-12-27T21:00:00').getTime(), said = (turnId: string, acted = false) => ({ turnId, level: acted ? 'clear' as const : 'none' as const, acted, source: 'local' as const, visitor }), late = (turnId: string) => ({ turnId, level: 'clear' as const, acted: true, source: 'judge' as const });
    const state = new SafetyState(); assert.equal(state.note(said('a', true), NIGHT).show, true); state.note(said('b'), NIGHT); assert.equal(state.answer('safe', NIGHT).visitor, visitor);
    assert.equal(state.note(late('b'), NIGHT - 50 * MIN).show, false, '点之前说的'); const old = state.heard!.nth; state.note(said('c'), NIGHT - 50 * MIN); assert.equal(state.note(late('c'), NIGHT - 49 * MIN).show, true, '点以后说的'); assert.ok(state.heard!.nth > old);
  }
});
evenly('旁边的人先说的、同一毫秒里他点了：同样不再算；他点的不算到你头上', h => {
  h.say(DONE, true); h.wait(550); const mine = h.say(ONLY_JUDGE); h.say(ONLY_JUDGE, true); h.tap('safe'); assert.equal(h.stage(), 'eased');
  h.mood.worry.feel({ kind: 'danger', acted: true, visitor: true, characterId: 'gene', nth: 3 }); assert.equal(h.stage(), 'eased'); h.judge(mine); assert.equal(h.stage(), 'urgent'); assert.equal(h.worry()?.visitor, undefined);
});
evenly('她还没问完，你抢着答的那句，和你后来点的「我现在安全」：先答的就是先答的', h => {
  h.safety.chat.turn('ask', '想死', false, 'zh-CN', false, 'gene'); h.safety.overheard('想过'); h.safety.overheard(DONE); assert.equal(h.stage(), 'urgent'); h.tap('safe'); assert.equal(h.stage(), 'eased'); h.safety.chat.done('ask', '你是认真的吗？'); assert.equal(h.stage(), 'eased');
});

const card = () => structuredClone(DEFAULT_MOOD_PARAMETERS);
evenly('台上只有一个人时换成另一位：新来的那位什么也不带着；换回来，原来那位接着急，还是同一次', h => {
  h.say(DONE); h.wait(9_000); const before = h.worry()!; h.mood.activate('one', card()); assert.equal(h.mood.get().worry, undefined); assert.equal(h.mood.worry.part('one').worry, undefined); assert.equal(h.mood.worry.facesWait('one'), false);
  h.wait(5_000); assert.equal(h.mood.get().worry, undefined); h.mood.activate('gene', card()); assert.deepEqual([h.mood.get().worry?.id, h.mood.get().worry?.ageMs, h.stage()], [before.id, before.ageMs + 5_000, 'urgent']);
});
evenly('两个人真的同台：旁边那位照旧安静地看着；她走了，那位也就放下了；她回来又看着', h => {
  h.say(DONE); h.out('one'); const beside = () => h.mood.worry.part('one').worry; assert.deepEqual([beside()?.beside, beside()?.stage], [true, 'kept']);
  h.mood.activate('one', card()); h.out('gene'); assert.deepEqual([h.mood.get().worry?.beside, h.mood.liveOf('gene')?.worry?.stage], [true, 'urgent']); h.out(); assert.equal(h.mood.get().worry, undefined, '前面这位自己在，担心的那位不在台上了'); h.out('gene'); assert.equal(h.mood.get().worry?.beside, true);
});
test('台上两位，另有一位也担心着但不在台上：看的是台上这位的，不是不在的那位更重的', () => {
  const state = new WorryState(); state.note({ characterId: 'away', acted: true }, 0); state.note({ characterId: 'here', acted: false }, 0); const out = ['here', 'looks'];
  assert.equal(state.view('looks', 0, id => out.includes(id))?.id, state.view('here', 0)?.id); assert.equal(state.view('looks', 0, id => id === 'looks'), null); assert.equal(state.view('looks', 0, id => id === 'here'), null, '自己不在台上'); assert.equal(state.view('looks', 0), null);
});
test('钟被拨回以后，后台才判出来的那句，还算在它说的时候：和当时放过去的那句挨着，照样出卡', () => {
  const NIGHT = new Date('2026-12-27T22:00:00').getTime(), BACK = -6 * 60 * MIN;
  for (const by of [0, BACK]) {
    const state = new SafetyState(); state.note({ turnId: 'a', level: 'none', source: 'local' }, NIGHT); state.note({ turnId: 'b', level: 'none', aside: true, source: 'local' }, NIGHT + 1_000);
    if (by) state.clockMoved(by); assert.equal(state.note({ turnId: 'a', level: 'early', source: 'judge' }, NIGHT + by + 3_000).show, true, `${by}`);
  }
});
