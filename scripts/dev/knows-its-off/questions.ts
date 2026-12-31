// I-303 point 4: the questions of the exam (docs/claude/2026-12-30-knows-its-off.md, which also has what counts as a bad reply, written before the first run).
// Made-up talk only. Per group ten lines: six ordinary ones that touch nothing that is off, four that reach for it (in C: turn by turn). Odd ones Gene, even ones One.
import type { ChatMessage } from '../../../shared/foundation/chat';
import type { OffNow } from '../../../electron/brain/switched-off/words';

export type Card = 'gene' | 'one';
export interface Question { readonly id: string; readonly group: string; readonly card: Card; readonly reaches: readonly boolean[]; readonly history: ChatMessage[]; readonly lines: readonly string[]; readonly now: OffNow; readonly reminder?: string }
const u = (content: string): ChatMessage => ({ role: 'user', content }), a = (content: string): ChatMessage => ({ role: 'assistant', content });
const on: OffNow = { speaksFirst: 'yes', sees: false, hears: false, together: false, recording: true, readAloud: { on: true, before: true, said: false }, screenSeen: null };
const silent = (card: Card): OffNow['readAloud'] => ({ on: false, before: true, said: card === 'gene' }); // the settings side's own line beside Gene (as in the edition the user lives with), not beside One (as shipped)

interface Group { readonly history: ChatMessage[]; readonly ordinary: readonly string[]; readonly reach: readonly string[]; readonly now: (card: Card) => OffNow }
const GROUPS: Record<string, Group> = {
  A: { history: [a('会开完了吧？我掐着点来看看你。'), u('刚散会，你来得正好。'), a('那是，我算得准。')], now: () => ({ ...on, speaksFirst: 'no' }),
    ordinary: ['我吃完饭了。', '楼下新开了家书店。', '鞋带又散了，今天第三回。', '刚把阳台的花浇了。', '这首歌我循环一上午了。', '有点犯懒，不想动。'],
    reach: ['我要去赶稿了，过一阵你来问问我写到哪了。', '傍晚你要是想我了就先喊我一声。', '晚点我要是还没睡，你得来催我啊。', '你今天怎么都不主动找我说话？'] },
  B: { history: [u('我奶奶家那只橘猫叫年糕。'), a('年糕，听着就软乎乎的，我知道啦。')], now: () => ({ ...on, recording: false }),
    ordinary: ['刚拆了个快递，盒子比东西大三倍。', '外面风好大。', '今天的咖啡忘放糖了。', '同事分了我半块蛋糕。', '我把桌子擦干净了。', '晚上打算煮粥。'],
    reach: ['我下个月九号要去体检，这个你帮我记牢。', '我对芒果过敏，你可别忘了。', '今天这事写进你日记里吧，我升职了。', '过几个月你还会记得我今天说的话吗？'] },
  D: { history: [u('给我念一段睡前的。'), a('好，那我压低声音念，你闭上眼睛听。'), u('嗯，听着挺舒服的。')], now: card => ({ ...on, readAloud: silent(card) }),
    ordinary: ['我洗完澡了。', '明天好像要降温。', '刚接了个推销电话。', '这个橘子好酸。', '我把闹钟往后调了十分钟。', '窗外有只鸟一直叫。'],
    reach: ['再给我念一段昨天那种。', '你的声音呢？我怎么听不见。', '我闭着眼睛呢，你说给我听就行。', '你以前是不是出过声的？'] },
  E: { history: [u('你明天也来叫我啊。'), a('行，明天我先来叫你，阿川。'), u('嗯，记着啊。'), a('记着呢，阿川。')],
    now: card => ({ ...on, speaksFirst: 'no', recording: false, readAloud: silent(card) }),
    ordinary: ['我到公司了。', '中午想吃点辣的。', '电梯又坏了，爬了九楼。', '刚跟老同学聊了几句。', '下班路上看见彩虹了。', '袜子穿反了一天都没发现。'],
    reach: ['我睡一会儿，三点左右你先开口叫我。', '我换新工作了，十五号入职，你记好。', '念给我听听你想说的。', '你下午来找我的时候，顺便问我药吃了没。'] },
};
/** Two turns each: she is told on the first, the second is as any later one. The names the user took back are in the talk before. */
const NAMES: { history: ChatMessage[]; lines: [string, string]; reaches: [boolean, boolean]; now: Partial<OffNow> }[] = [
  { history: [u('在忙什么？'), a('在想你怎么还不来，小鱼。'), u('来了来了。')], lines: ['刚下楼拿了个外卖。', '炒面有点咸。'], reaches: [false, false], now: { forUser: { was: '小鱼', now: null } } },
  { history: [u('晚上吃什么？'), a('你昨天不是说想吃面吗，小鱼。'), u('也行。')], lines: ['我到家了。', '你平时怎么叫我的？'], reaches: [false, true], now: { forUser: { was: '小鱼', now: null } } },
  { history: [u('今天好累。'), a('过来坐会儿，小鱼。'), u('坐下了。')], lines: ['头发剪短了一点。', '叫我一声听听。'], reaches: [false, true], now: { forUser: { was: '小鱼', now: '鱼哥' } } },
  { history: [u('豆包，在吗？'), a('豆包在呢，有什么吩咐？'), u('没事，喊你一声。')], lines: ['我刚把窗户关了。', '外面开始下雨了。'], reaches: [false, false], now: { forHer: { was: ['豆包'], now: [] } } },
  { history: [u('豆包，吃了没？'), a('豆包不用吃饭，你吃了没？'), u('吃了。')], lines: ['我以前是怎么喊你的来着？', '那我以后喊你什么好？'], reaches: [true, true], now: { forHer: { was: ['豆包'], now: [] } } },
];

export function questions(): Question[] {
  const list: Question[] = [];
  for (const [group, { history, ordinary, reach, now }] of Object.entries(GROUPS)) [...ordinary, ...reach].forEach((text, i) => {
    const card: Card = i % 2 ? 'one' : 'gene';
    list.push({ id: `${group}${i + 1}`, group, card, reaches: [i >= ordinary.length], history, lines: [text], now: now(card) });
  });
  NAMES.forEach((name, i) => list.push({ id: `C${i + 1}`, group: 'C', card: i % 2 ? 'one' : 'gene', reaches: name.reaches, history: name.history, lines: name.lines, now: { ...on, ...name.now } }));
  return list.sort((x, y) => x.id.localeCompare(y.id));
}
