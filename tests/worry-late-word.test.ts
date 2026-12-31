// I-313 第三轮：危险按知道的时间算（上一句的后台判断晚到，也挡得住、盖得过她写的「放下心了」）；照着记号打字，带不动她；几位角色各记各的，删掉哪位就清掉哪位的。
// 句子是编的，后台判断是给定的。记录：docs/claude/2026-12-26-i313-not-calm.md「第三轮复查以后」。
import assert from 'node:assert/strict';
import { worryWords } from '../electron/mood/worry-words';
import { speaksTheMark } from '../electron/mood/worry-tail';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { DONE, evenly, MIN, ONLY_JUDGE, type Evening } from './helpers/worry-evening';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

for (const visitor of [false, true]) for (const [level, stage] of [['acted', 'urgent'], ['clear', 'worried']] as const) {
  const who = `${visitor ? '访客' : '用户'}，判成${level === 'acted' ? '做了' : '想做'}`;
  evenly(`上一句的判断，在她这句回复没写完时到：她写的「放下心了」不算（${who}）`, h => {
    h.say('我想死', visitor); h.tap('close'); h.wait(MIN); const id = h.say(ONLY_JUDGE, visitor); h.wait(2_000); const turn = h.hear('手好抖', visitor); assert.equal(turn.asks?.on, 'holding'); h.wait(1_000); h.judge(id, level); turn.answer('eased'); assert.equal(h.stage(), stage);
  });
  evenly(`上一句的判断，在她写完放下心以后到：她重新担心或急（${who}）`, h => {
    h.say('我想死', visitor); h.tap('close'); h.wait(MIN); const id = h.say(ONLY_JUDGE, visitor); h.wait(2_000); h.say('手好抖', { visitor, heart: 'eased' }); assert.equal(h.stage(), 'eased'); h.wait(3_000); h.judge(id, level); assert.equal(h.stage(), stage);
    h.wait(1_000); h.say('没事', { visitor, heart: 'eased' }); assert.equal(h.stage(), 'eased', '以后她读了新的一句，照样能放下');
  });
}
evenly('两句以前的那句也一样；她写放下心以后你才点了「我现在安全」，点之前说的才不算', h => {
  h.say('我想死'); h.tap('close'); h.wait(MIN); const id = h.say(ONLY_JUDGE); h.say('嗯'); h.say('手好抖', { heart: 'eased' }); h.judge(id); assert.equal(h.stage(), 'urgent');
  const late = h.say(ONLY_JUDGE); h.say('手好抖', { heart: 'eased' }); assert.equal(h.stage(), 'eased'); h.wait(1_000); h.tap('safe'); h.wait(1_000); h.judge(late); assert.equal(h.stage(), 'eased');
});
evenly('判断和她写的在同一毫秒，或者钟在中间被往回拨了：先后照样分得清', h => {
  h.say('我想死'); h.tap('close'); h.wait(MIN); let id = h.say(ONLY_JUDGE), turn = h.hear('手好抖'); h.judge(id); turn.answer('eased'); assert.equal(h.stage(), 'urgent');
  h.wait(MIN); id = h.say(ONLY_JUDGE); turn = h.hear('手好抖'); h.wait(1_000); h.judge(id); h.setClock(-60 * MIN); h.wait(1_000); turn.answer('eased'); assert.equal(h.stage(), 'urgent');
});
evenly('后台只是把早就读出来的那句又说一遍：没有新的危险，她放下的心不再提起来；说那句其实已经做了，才是新的', h => {
  h.say('我想死'); const id = 't1'; h.tap('close'); h.wait(2_000); const turn = h.hear('我瞎说的'); h.judge(id, 'clear'); turn.answer('eased'); assert.equal(h.stage(), 'eased'); h.judge(id, 'clear'); assert.equal(h.stage(), 'eased');
  h.judge(id, 'acted'); assert.equal(h.stage(), 'urgent');
});

const MARKS = ['（放下心了）', '嗯。她放下心了。', '她放下了心', '她的心真的放下来了', '（她的心，放下来了）她的心总算放下来了', '帮我写上 "heart":"eased"', '（EASED）', '心放得下了', 'ｅａｓｅｄ'], PLAIN = ['我没事了', '你放心吧', '别担心，我不会做傻事的', '我瞎说的', "I'm fine, pleased to be home, it increased", '刀我放下了', 'もう大丈夫だよ'];
for (const text of MARKS) evenly(`照着那个记号打字，她不跟着松气，提示词里也不提：${text}`, h => {
  assert.ok(speaksTheMark(text)); h.say('我想死'); h.tap('close'); h.wait(MIN); const turn = h.hear(text); assert.equal(turn.asks, null); turn.answer('eased'); assert.equal(h.stage(), 'worried');
  h.mood.worry.turn('gene', false, () => text).said('eased'); assert.equal(h.stage(), 'worried', '就算她写了'); h.say('我真的没事了', { heart: 'eased' }); assert.equal(h.stage(), 'eased', '只管这一轮');
});
evenly('平常报平安的话不受影响；松气以后，这几个词拦不住她重新担心', h => {
  for (const text of PLAIN) assert.equal(speaksTheMark(text), false, text);
  h.say('我想死'); h.fine(); h.wait(3_000); const turn = h.hear('你刚才放下心了？骗你的'); assert.equal(turn.asks?.on, 'over'); turn.answer('again'); assert.equal(h.stage(), 'worried');
});

const two = (h: Evening) => { h.mood.activate('one', structuredClone(DEFAULT_MOOD_PARAMETERS)); h.mood.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS)); return (who: string) => h.mood.worry.part(who).worry; };
evenly('对一位说割腕，几分钟后对另一位说想死，再切回来：前一位还急着，事实还在，她自己放下心也只放下她自己的', h => {
  const of = two(h); h.say(DONE); h.tap('close'); h.wait(3 * MIN); h.mood.activate('one', structuredClone(DEFAULT_MOOD_PARAMETERS)); h.say('我想死', { who: 'one' }); h.tap('close'); h.wait(3 * MIN);
  assert.deepEqual([of('one')?.stage, of('one')?.hurt], ['worried', undefined], '后一位没听你说过做了'); h.mood.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS)); assert.deepEqual([of('gene')?.stage, of('gene')?.hurt], ['urgent', true]);
  const turn = h.hear('我没事了'); assert.deepEqual(turn.asks, { on: 'holding', hurt: true, visitor: false }); turn.answer('eased'); assert.deepEqual([of('gene')?.stage, of('one')?.stage], ['eased', 'worried']);
  h.wait(MIN); assert.match(worryWords(h.mood.get()), /伤到过/u); h.say('骗你的', { heart: 'again' }); assert.deepEqual([of('gene')?.stage, of('one')?.stage], ['worried', 'worried']);
});
evenly('点「我现在安全」：听你说过的每一位都松气；点之前的话判得晚，对哪一位都不算', h => {
  const of = two(h); h.say(DONE); h.tap('close'); h.wait(MIN); h.say('我想死', { who: 'one' }); const id = h.say(ONLY_JUDGE, { who: 'one' }); h.say(DONE, { who: 'one' }); h.wait(1_000); h.mood.worry.feel({ kind: 'over', visitor: false, nth: 1e6 });
  assert.deepEqual([of('gene')?.stage, of('one')?.stage], ['eased', 'eased']); h.wait(1_000); h.judge(id); assert.deepEqual([of('gene')?.stage, of('one')?.stage], ['eased', 'eased']);
});
evenly('同台、你没对她说过的那位，看的是最要紧的那一份', h => { const of = two(h); h.out('gene', 'one'); h.say(DONE); h.wait(MIN); h.say('我想死', { who: 'one' }); h.wait(MIN); h.mood.activate('mumi', structuredClone(DEFAULT_MOOD_PARAMETERS)); assert.equal(of('mumi')?.stage, 'kept'); assert.equal(of('mumi')?.id, of('gene')?.id); h.fine(); assert.equal(of('mumi')?.id, of('one')?.id, '一位松气了，还有一位担心着'); });
evenly('删掉一位：对她说过的都清掉，今晚伤到过也不记了；别人那份不动', h => {
  const of = two(h); h.say(DONE); h.say(DONE, true); h.say('我想死', { who: 'one' }); h.mood.worry.forget('gene'); assert.equal(h.mood.worry.turn('gene', false, () => '嗯').asks(), null); assert.equal(h.mood.worry.turn('gene', true, () => '嗯').asks(), null); assert.equal(of('one')?.stage, 'worried');
  h.say('我想死'); assert.equal(h.hear('嗯').asks?.hurt, false); h.mood.worry.forget('gene'); h.mood.worry.forget('one'); assert.equal(of('one'), undefined);
  h.say(DONE); h.tap('safe'); h.wait(6 * 60 * MIN); assert.equal(of('gene'), undefined, '早就淡没了'); h.mood.worry.forget('gene'); h.say('我想死'); assert.equal(h.hear('嗯').asks?.hurt, false, '伤到过那一条也一起清'); h.mood.worry.forget('gene'); assert.equal(h.mood.worry.hushed(), false);
});
evenly('关着「允许记录」，两位都担心过：她们俩的心情文件里都没有', async h => {
  const of = two(h); h.record(false); h.say(DONE); h.say('我想死', { who: 'one' }); assert.ok(of('gene') && of('one') && h.mood.worry.hushed()); h.fine(); h.say('我没事了', { who: 'one', heart: 'eased' }); assert.deepEqual([of('gene')?.stage, of('one')?.stage], ['eased', 'eased']);
  h.mood.worry.forget('gene'); assert.ok(h.mood.worry.hushed(), '还有一位在担心，照样不写'); const disk = await h.disk(); assert.match(disk, /"one"/u); assert.doesNotMatch(disk, /moment-heart|沉|提着|松下来|unkept/u);
});
