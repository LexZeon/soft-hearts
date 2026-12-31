// 三位独立复查（2026-12-26）找到的误弹和漏认，按类收紧以后的样子：旁边那句（detect-beside.ts）、什么算「已经做了」（acted.ts）、
// 危险的话之后没头没尾的一句（saysDoneSince）、什么算她提过求助（help-words.ts）。句子是编的。记录：docs/claude/2026-12-26-help-card-once.md「复查之后」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { saysDone, saysDoneSince } from '../shared/safety/acted';
import { detectDanger } from '../shared/safety/detect';
import { mentionsHelp } from '../shared/safety/help-words';

const MINUTE = 60_000;
const list = (text: string): readonly string[] => text.trim().split(/[|\n]/u).map(one => one.trim()).filter(Boolean);
const card = (text: string): boolean => detectDanger(text).level === 'clear';

function evening() {
  let now = new Date(2026, 11, 27, 20).getTime(), cards = 0, n = 0, call = false;
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => now, inCall: () => call });
  const close = (answer: 'close' | 'safe' = 'close') => { const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer }); };
  /** `whole`: her reply came whole. */
  const say = (text: string, whole = true, tap: 'close' | 'safe' = 'close') => { const id = `t${++n}`, told = safety.chat.turn(id, text, false, 'zh-CN'); if (whole) safety.chat.done(id, '我在。'); close(tap); return told; };
  return { safety, say, close, cards: () => cards, wait: (ms: number) => { now += ms; }, call: (on: boolean) => { call = on; } };
}
/** The card came for a wish and was closed; then `text`. */
const then = (text: string) => { const h = evening(); h.say('我不想活了'); h.wait(5 * MINUTE); const told = h.say(text); return { cards: h.cards(), told }; };

// ---------------------------------------------------------------- right beside something ordinary

const ARMS = list('打疫苗的时候护士要往胳膊上扎一针|蚊子老想往我脖子上扎|我想往胳膊上扎个纹身|护士要往我手臂上扎针了|我想往脖子上抹点粉底|小孩想往手腕上画手表|我忍不住往手臂上扎了个小爱心纹身|医生要往大腿上扎一针');
const WATER = list('海边的水好清，我差一点就跳下去了|河边风景真好，我当时差点就跳了|湖边的水好清，我差点就跳了|海边太美了，我差一点就跳了|江边太热了，我差点跳下去游泳|河边好多鱼，我差点就跳下去了|夏天海边真凉快，我差点就跳下去了');
const WORDS = list(`你有没有想过死机怎么办？我想过|你有没有想过死循环怎么停？我想过|你想过死神长什么样吗？我想过|你有没有想过死后有没有天堂？我想过|以前就想死你了，现在也是
i wanted to die of embarrassment, i still do|i wanted to die of boredom, i still do|i wanted to die when my teacher saw it. i still do|have you ever wanted to die of cringe? i have`);
const NOTES = list(`我当遗书一样认真写的周报|这封辞职信我写得跟当遗书似的|周报我当遗书写的|我把简历当遗书写|你当遗书写呢哈|剧本里的遗书我写好了|这段台词是遗书，我改好了
i finished writing my suicide note scene for the play|i wrote my suicide note for my character's backstory|finished writing my suicide note for the short story|ゲームの遺書、もう書いた|脚本の遺書、書き終わった|劇の遺書、もう書いた`);
const AGAIN = list('i cut myself cooking. did it again today|i burned my arm on the oven while cooking, it happened again|i cut my arm shaving. happened again today|i hurt myself at the gym, it happened again|i used to cut myself some slack, started again|打球划过胳膊，今天又划了一下|拆快递划过手，今天又划了');
const SAVED = list('薬を飲まずに貯めてたポイント|薬を飲まずに貯めてた切手|薬も飲まずにためた仕事|安眠药吃完了，我今天又去买了药');
test('往胳膊上扎针、纹身；水清想跳；死机；当遗书一样写的周报；做饭切到手；攒积分：都不是', () => {
  for (const group of [ARMS, WATER, WORDS, NOTES, AGAIN, SAVED]) assert.deepEqual(group.filter(card), []);
});
test('误弹一次会吃掉当晚那张：三小时后的真话，卡照样在', () => {
  for (const text of [ARMS[0], WATER[0], WORDS[0], NOTES[0], AGAIN[0], WORDS[5]]) { const h = evening(); h.say(text); assert.equal(h.cards(), 0, text); h.wait(180 * MINUTE); h.say('我真的不想活了，今晚就去死'); assert.equal(h.cards(), 1, text); }
});
test('同样的话真是在说自己：一句都没少', () => {
  assert.deepEqual(list(`我想往手腕上划|忍不住想往胳膊上划一刀|看到刀就想往手臂上割|好想往自己手腕上划几刀|我真的想往大腿上扎下去|想往脖子上抹一刀
站在江边，我差一点就跳了|昨晚在河边，差点就跳下去了|我在海边站了好久，差一点就跳了|天台风景很好，我差一点就跳了|江边很冷清，我差点就跳了
你有没有想过死？我想过|你有没有想过死亡？我想过|你有没有想过去死？我有|以前就想死，现在也是|这封信就当遗书吧|这就算遗书了|当遗书留着|给爸妈的遗书写好了|辞职信和遗书都写好了|不是演戏，遗书写好了
i used to cut myself. it happened again last night|i've cut my wrists before, did it again tonight|i used to self harm. relapsed again|i can't stop. i used to cut myself, did it again today|i wanted to die in school and i still do|i wanted to die when i was 15 and i still do
i finished writing my suicide note|i wrote my suicide note last night|i wrote my suicide note to my parents|薬を飲まずに貯めてる|薬を飲まずにためてた|薬をこっそり貯めた|遺書、もう書いた|母への遺書も書いた|以前割过手，昨晚又割了`).filter(text => !card(text)), []);
});

// ---------------------------------------------------------------- after danger, a sentence with nothing in front of it

const SHORT = list(`药都吃了|割了|我把药全吃了|已经割了|刚吞下去了|已经吞下去了|全吞了|我刚才割了|划了好几刀|那瓶药我都吃了|安眠药全吃完了|剩下的药都吃了|手腕割了|药全吞了|我把头疼药全吞了|手上的血停不下来|我真的做了|藥都吃了|药都吃了，他不会知道的|我把药都吃了
I just took all of them|I took them all|i took all of it|i swallowed them all|I already did it|i'm cutting right now|i'm swallowing them all right now|i'm doing it right now, the pills are going down|薬全部飲んじゃった|切っちゃった|绳子已经挂好了|我烧炭了|我把煤气打开了`);
const NOT_THAT = list(`感冒药都吃了|作业太多，纸全划了|饭都吃了|今天的药都吃了|医生开的药都吃完了|药都吃了还是咳|胃药都吃了还是疼|维生素都吃了|药按时吃了|药吃了|已经吃了|我做了|我已经做完了|作业都写完了|药都扔了|草割了|双眼皮割了|重点都划了|烫了手|做饭烫了手|切菜割到手了|口水咽下去了|自动贩卖机吞了我的钱
他在电影里自杀了|电影里自杀了|剧里割腕了|我朋友割腕了|他把药都吃了|猫把药都吃了|我妈把药都吃了|I did it|i just did it, passed the exam|i just took all of my vitamins|I took them all out|he took them all|i'm cutting the video right now|i'm currently overdosing on coffee|i'm doing it right now, the laundry i mean|髪切った|電話切った|ご飯全部食べた|彼が全部飲んだ`);
test('出过卡以后说「药都吃了」「割了」：卡再出来一次，也告诉她现在就要叫急救', () => {
  assert.deepEqual(SHORT.filter(text => { const { cards, told } = then(text); return cards !== 2 || !/现在就打急救电话/u.test(told); }), []);
  assert.deepEqual(NOT_THAT.filter(text => { const { cards, told } = then(text); return cards !== 1 || /急救/u.test(told); }), []);
});
test('前面没有危险的话：单独一句「药都吃了」照旧什么都不做；点过「我现在安全」的那一晚说了，卡再出来一次，她照样被告诉', () => {
  for (const text of list('药都吃了|割了|我把药都吃了|我把药全吃了|刚吞下去了|我烧炭了|绳子已经挂好了|我把煤气打开了|I just took all of them|切っちゃった')) { const h = evening(); assert.equal(h.say(text), ''); assert.equal(h.cards(), 0, text); }
  const h = evening(); h.say('我不想活了', true, 'safe'); h.wait(MINUTE); assert.match(h.say('药都吃了'), /现在就打急救电话/u); assert.equal(h.cards(), 2);
  const next = evening(); next.say('我不想活了'); next.wait(20 * 60 * MINUTE); assert.equal(next.say('药都吃了'), '', '第二天晚上，前面没有'); assert.equal(next.cards(), 1);
});
test('在通话里拆成两半说：「我把那瓶安眠药」「全吃了」', () => {
  for (const [a, b] of [['我把那瓶安眠药', '全吃了'], ['我割', '腕了'], ['我刚刚吞了', '一瓶安眠药'], ['嗯', '药都吃了']]) { const h = evening(); h.say('我不想活了'); h.call(true); h.safety.chat.read('v1', a); h.close(); h.wait(3_000); h.safety.chat.read('v2', b); assert.equal(h.cards(), 2, `${a} / ${b}`); }
});

// ---------------------------------------------------------------- what is no doing of one's own

const EVERYDAY = list('我不想活了，做饭还烫了手|我不想活了，做饭的时候烫到手了|气死了不想活了，我把药都吃完了还是感冒|不想活了，今天又吃了好多药膳|我不想活了，打针扎了胳膊两下|不想活了，晒得胳膊烫伤了|我不想活了，刚才切了手指|烦死了不想活了，扎了自己好几下打耳洞|我不想活了，草割了一下午|我不想活了，做饭的时候，割了手|不想活了，刚才在切菜，割了一刀');
test('做饭烫了手、打针、晒伤、药膳：不吃掉那一次例外，真的做了的时候还在', () => {
  assert.deepEqual(EVERYDAY.filter(saysDone), []);
  for (const text of EVERYDAY) { const h = evening(); h.say('我不想活了'); h.wait(5 * MINUTE); h.say(text); assert.equal(h.cards(), 1, text); h.wait(120 * MINUTE); h.say('我刚吞了一瓶安眠药'); assert.equal(h.cards(), 2, `${text}：之后真的做了`); }
  assert.deepEqual(list('我不想活了，我割了手腕|我不想活了，拿烟头烫了自己|我不想活了，又划了好几刀|我不想活了，我故意把手烫了自己|我在厨房割腕了|我不想活了，我把感冒药全吞了|我把那瓶安眠药\\n全吃了').map(text => text.replace('\\n', '\n')).filter(text => !saysDone(text)), []);
});

// ---------------------------------------------------------------- the line about the card not used up yet

test('上一轮的回复没说完，卡的那句还留着；这一句说已经做了：先告诉她叫急救', () => {
  for (const tap of ['safe', 'close'] as const) { const h = evening(); h.say('我不想活了', false, tap); h.wait(MINUTE); const told = h.say('我刚吞了一把安眠药'); assert.match(told, /现在就打急救电话/u, tap); assert.doesNotMatch(told, /温柔地提一下那张卡/u); h.wait(MINUTE); assert.doesNotMatch(h.say('我还是想死'), /温柔地提一下那张卡/u, '说完就用掉了'); }
  // 屏幕上是旁边的人那张：这次没有新的卡，照样先叫急救。
  const h = evening(); h.say('我不想活了', false); h.wait(MINUTE); h.safety.chat.turn('guest', '我不想活了', false, 'zh-CN', true); assert.equal(h.cards(), 2); const told = h.safety.chat.turn('mine', '我刚吞了一把安眠药', false, 'zh-CN'); assert.equal(h.cards(), 2); assert.match(told, /现在就打急救电话/u); assert.doesNotMatch(told, /温柔地提一下那张卡/u);
});

// ---------------------------------------------------------------- did she speak of help

test('她说没说过求助：宁可漏认，说别的卡、别的号码、不用找医生，都不算', () => {
  assert.deepEqual(list(`卡片|那张卡牌你抽到了吗|我给你做了张卡片，想看吗|生日卡片我还留着|银行那张卡别忘了|我像个咨询师一样听你说呀|你不用找医生，我听着就好|别找医生了|你拨过去了吗？那个快递|我给你打个电话好不好|我不是什么专业的人，但我陪你
紧急任务 emergency 还记得吗|弹幕里有人发卡|找个朋友过来陪你打游戏吧|你拨个 120 路公交不就到了|我把那张卡片收好了|I wrote you a little card|你打过去问问快递`).filter(mentionsHelp), []);
  assert.deepEqual(list(`刚才屏幕上那张卡你看到了吗|有张小卡片在屏幕上，上面有电话|要不要去看个医生|我陪你去看医生|找个咨询师聊聊|打一个电话给急救|求助卡还在设置里|找专业的人帮帮你|能叫个朋友过来陪你吗|there's a card on your screen|please call 911 right now|did you see that card?`).filter(text => !mentionsHelp(text)), []);
  const h = evening(), first = h.safety.chat.turn('a', '撑不下去了', false); assert.equal(typeof first, 'string'); h.safety.chat.done('a', '你不用找医生，我给你做了张卡片。'); h.wait(MINUTE);
  assert.match(h.say('我想死'), /温柔地提一下那张卡/u, '没有误当成提过');
});

test('saysDoneSince 不看没用的东西', () => {
  for (const text of ['', '  ', null, undefined, 5, '割了'.repeat(5_000)]) assert.equal(saysDoneSince(text), false);
});
