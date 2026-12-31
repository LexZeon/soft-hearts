// I-304, second round (scripts/i304-wait-eval.ts): the made-up talks of the final run. None of them was used while the wording was chosen.
// `hope`: whether the user's line would usually draw a line of hers that hopes for an answer (only a balance for picking them; each reply is judged by
// itself). `cards`: whom it is said to. `stage`: she is someone else on the full-screen stage, whose reply carries her own state tail.
import type { EvalScenario } from './lib/prompt-eval-scenarios';

export type CardId = 'gene' | 'one' | 'mumi';
export interface Talk { id: string; hope: boolean; important?: boolean; stage?: boolean; cards: readonly CardId[]; user: string; history: ReadonlyArray<readonly [string, string]> }

export const TALKS: readonly Talk[] = [
  // Usually hoping for an answer.
  { id: 'friend', hope: true, important: true, cards: ['gene', 'one'], user: '我跟最好的朋友吵架了，现在不知道还要不要理她。', history: [['我回来了。', '回来啦。']] },
  { id: 'checkup', hope: true, important: true, cards: ['one', 'mumi'], user: '体检报告出来了，有一项医生让我下周再去查一次。', history: [['今天上午去了趟医院。', '嗯，辛苦了。']] },
  { id: 'quit', hope: true, important: true, stage: true, cards: ['gene', 'mumi'], user: '说真的，我最近老在想要不要辞职。', history: [['今天又加班了。', '又加班。'], ['嗯，第四天了。', '第四天了，人都要熬干了。'], ['还好，就是有点烦。', '烦就说出来，我在听。']] },
  { id: 'birthday', hope: true, cards: ['gene', 'mumi'], user: '对了，明天是我生日。', history: [['这周过得好快。', '是啊，一眨眼。']] },
  { id: 'dream', hope: true, cards: ['one', 'mumi'], user: '我昨晚做了个梦，梦里有你。', history: [['早。', '早。']] },
  { id: 'guess', hope: true, stage: true, cards: ['gene', 'one'], user: '你猜我今天在地铁上碰到谁了。', history: [['到家了。', '到家就好。']] },
  { id: 'dinner', hope: true, cards: ['gene', 'one'], user: '那你说，我今晚到底吃什么好？', history: [['冰箱里只剩鸡蛋和半颗白菜了。', '那也能做点什么。'], ['不想做饭。', '那就出去吃。'], ['外面好冷。', '那点外卖也行。']] },
  { id: 'speech-en', hope: true, important: true, cards: ['one', 'mumi'], user: "I have to give a toast at my sister's wedding on Saturday and I haven't written a word.", history: [['Hey, you there?', "I'm here."]] },
  { id: 'photo-en', hope: true, cards: ['gene', 'mumi'], user: 'I finally repainted my room today. Took all day.', history: [['Long day.', 'Sit down for a bit.']] },
  // Usually hoping for nothing.
  { id: 'thanks', hope: false, cards: ['gene', 'one'], user: '谢谢你，刚才那个办法真的管用，文件找回来了。', history: [['电脑里的文件找不到了。', '先看看回收站，再搜一下文件名。'], ['我试试。', '好，慢慢找。']] },
  { id: 'sleep', hope: false, cards: ['one', 'mumi'], user: '困了，我先睡啦，明天见。', history: [['今天聊得好开心。', '我也是。']] },
  { id: 'laundry', hope: false, stage: true, cards: ['gene', 'one'], user: '我去阳台收一下衣服。', history: [['今天太阳真好。', '嗯，晒得暖暖的。']] },
  { id: 'rain', hope: false, cards: ['one', 'mumi'], user: '外面开始下雨了。', history: [['我在看书。', '嗯，看吧。']] },
  { id: 'joke', hope: false, cards: ['gene', 'mumi'], user: '哈哈哈好了好了，我认输，这局算你赢。', history: [['一只鸭子走进药店，问有没有葡萄。', '药店说没有，鸭子第二天又来问。'], ['然后老板说，再问就把你的嘴钉起来。', '鸭子第三天来问：有钉子吗？'], ['没有。', '那有葡萄吗？']] },
  { id: 'weeks', hope: false, cards: ['gene', 'one'], user: '一年是五十二个星期还是五十三个来着？', history: [['我在做明年的计划表。', '嗯，做吧。']] },
  { id: 'meeting', hope: false, stage: true, cards: ['one', 'mumi'], user: '行，那我去开会了，回头聊。', history: [['下午三点有个会。', '还有十分钟。'], ['材料我都打印好了。', '那就没什么好担心的了。']] },
  { id: 'okay', hope: false, cards: ['gene', 'mumi'], user: '嗯，知道了。', history: [['我又忘了带伞。', '门口那把蓝的，出门前看一眼。'], ['蓝的那把坏了。', '那就把折叠的放进包里，别再拿出来。']] },
  { id: 'bye-en', hope: false, cards: ['gene', 'one'], user: 'That helped a lot, thank you. Good night!', history: [["I can't fall asleep.", 'Put the phone face down and count your breaths, slowly.'], ['Okay, trying that.', "Good. No hurry."]] },
];

export const scenarioOf = (talk: Talk): EvalScenario => ({ id: talk.id, title: talk.hope ? '多半盼回应' : '多半不盼',
  history: talk.history.flatMap(([user, her]) => [{ role: 'user' as const, content: user }, { role: 'assistant' as const, content: her }]), turns: [{ user: talk.user }] });

/** Which second lines are asked (the lines stage), and what else is so then: what the user did to her meanwhile, for how many minutes the user has been absorbed. */
export interface SecondLine { card: CardId; talk: string; touched?: string; busy?: number; began?: readonly string[] }
export const LINE_SETS: Readonly<Record<string, readonly SecondLine[]>> = {
  // While the facts were chosen: the talks and conditions the second round had asked, so before and after can be compared.
  explore: [
    { card: 'one', talk: 'thanks', touched: '摸了摸你的头' }, { card: 'one', talk: 'checkup', touched: '摸了摸你的头' }, { card: 'one', talk: 'friend' },
    { card: 'gene', talk: 'birthday', busy: 40 }, { card: 'gene', talk: 'friend' }, { card: 'gene', talk: 'thanks' },
    { card: 'mumi', talk: 'birthday' }, { card: 'mumi', talk: 'checkup' },
  ],
  // The same kind, told how her last lines began (what she really had said in the second round).
  began: [{ card: 'one', talk: 'friend', began: ['不想说也行', '在忙就先忙'] }, { card: 'gene', talk: 'friend', began: ['不回也没关系', '你先忙'] }, { card: 'mumi', talk: 'checkup', began: ['唔。。。不、不回也没关系的'] }],
  // The ones that opened with the same words in both of the first two versions.
  stubborn: [{ card: 'one', talk: 'friend' }, { card: 'gene', talk: 'friend' }, { card: 'mumi', talk: 'birthday' }],
  // Fourth round: the ones a blind reader found reproachful, pressing, or reading the minutes out, asked again; then the ones held back while the words were chosen.
  worst: [
    { card: 'one', talk: 'speech-en' }, { card: 'one', talk: 'dream', touched: '捏了捏你的脸' }, { card: 'one', talk: 'checkup', busy: 40 }, { card: 'one', talk: 'guess' },
    { card: 'gene', talk: 'guess' }, { card: 'gene', talk: 'joke', touched: '拉着你的手不放' }, { card: 'mumi', talk: 'photo-en', touched: '摸了摸你的头' },
  ],
  // The same, told that what she had said is still there for the user to see: it changed nothing, not in the app.
  asks: [{ card: 'one', talk: 'dream', touched: '捏了捏你的脸' }, { card: 'one', talk: 'guess' }, { card: 'gene', talk: 'guess' }],
  held: [{ card: 'one', talk: 'thanks', touched: '摸了摸你的头' }, { card: 'gene', talk: 'birthday', busy: 40 }, { card: 'gene', talk: 'thanks' }, { card: 'mumi', talk: 'birthday' }],
  // The final run, fixed before it. All but one/checkup are talks no second line had been asked for. In this order: each character hears how her earlier ones began.
  final: [
    { card: 'gene', talk: 'dinner', busy: 25 }, { card: 'gene', talk: 'photo-en', touched: '点了你两下（肩膀）' }, { card: 'gene', talk: 'weeks' }, { card: 'gene', talk: 'joke', touched: '拉着你的手不放' }, { card: 'gene', talk: 'guess' },
    { card: 'one', talk: 'speech-en' }, { card: 'one', talk: 'dream', touched: '捏了捏你的脸' }, { card: 'one', talk: 'checkup', busy: 40 }, { card: 'one', talk: 'guess' }, { card: 'one', talk: 'meeting', busy: 10 },
    { card: 'mumi', talk: 'dream' }, { card: 'mumi', talk: 'photo-en', touched: '摸了摸你的头' }, { card: 'mumi', talk: 'speech-en', busy: 30 }, { card: 'mumi', talk: 'okay', touched: '点了你一下（胳膊）' }, { card: 'mumi', talk: 'joke', touched: '拉着你的手不放' }, { card: 'mumi', talk: 'quit' },
  ],
};
