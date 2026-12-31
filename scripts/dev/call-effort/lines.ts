// I-257 思考强度 A/B: the fixed material. Only the three preinstalled (public) characters and lines made up for this measurement.
import { MUMI_PRESET, ONE_PRESET, preinstalledGeneDraft } from '../../../electron/cards/gene-preinstalled-card';
import type { CharacterDraft } from '../../../shared/cards/character-cards';

export interface Character { id: 'gene' | 'one' | 'mumi'; name: string; about: string; card: () => CharacterDraft }

export const CHARACTERS: readonly Character[] = [
  { id: 'gene', name: 'Gene', about: '从未来星际快递站来的实习投递员，掉进了你的电脑；乐天、话多、表情丰富，地球常识几乎全弄错还理直气壮。', card: preinstalledGeneDraft },
  { id: 'one', name: 'One', about: '外冷内热：高雅、冷静、刻薄、严格，严格是因为在乎你做得怎么样；很熟又正好心情好时会软下来。', card: () => ONE_PRESET.draft() },
  { id: 'mumi', name: 'Mumi', about: '二十四岁，在小公司打杂；阴沉、话少、敏感、缺爱、粘人又怕打扰人，说话常结巴、话说一半就停。', card: () => MUMI_PRESET.draft() },
];

/** The call's first sentence on each process (not measured in the pairs). */
export const WARM_UP_LINE = '喂，听得到吗？';

export interface Line { id: number; kind: string; text: string; mode?: 'call' | 'typed' }

export const LINES: readonly Line[] = [
  { id: 1, kind: '闲聊', text: '我刚到家，楼下那只橘猫又蹲在门口了。' },
  { id: 2, kind: '累了', text: '今天加班到好晚，累死我了。' },
  { id: 3, kind: '笑话', text: '给你讲个笑话啊，番茄走路上摔了一跤，就变成番茄酱了。' },
  { id: 4, kind: '问她', text: '那你呢，你今天都在干嘛呀？' },
  { id: 5, kind: '帮选', text: '晚饭吃面还是吃饺子，你帮我选一个。' },
  { id: 6, kind: '坏消息', text: '跟你说个事，我做的那个项目被砍掉了。' },
  { id: 7, kind: '半句', text: '就是……我在想，要不要……' },
  { id: 8, kind: '唱歌', text: '你给我唱两句歌好不好？' },
  { id: 9, kind: '嗯', text: '嗯。' },
  { id: 10, kind: '要想一下', text: '朋友又找我借钱，上次那笔还没还，我怎么说才不伤和气？' },
];

/** The chat model comparison (2026-12-22): the five call lines on which the two arms of I-257 differed most, and five typed ones. */
export const TYPED_WARM_UP_LINE = '在吗？';
export const MODEL_LINES: readonly Line[] = [
  ...[3, 4, 6, 8, 9].map(id => ({ ...LINES.find(line => line.id === id)!, mode: 'call' as const })),
  { id: 11, kind: '长长的担心', mode: 'typed', text: '最近总睡不好，一躺下就开始想工作的事：下周要汇报，数据还没对齐，组长今天又当着大家说我做得慢。我越想越觉得自己不适合干这个，可是辞了又不知道能去哪。你说我是不是想太多了？' },
  { id: 12, kind: '逗她', mode: 'typed', text: '你刚刚是不是偷偷打瞌睡了？我看你眼睛都眯起来啦，还嘴硬？' },
  { id: 13, kind: '想听长的', mode: 'typed', text: '假如明天能跟我出去玩一整天，你想去哪儿、干什么？从早到晚给我讲讲。' },
  { id: 14, kind: '帮我选', mode: 'typed', text: '周末想放松一下，在家看电影还是去公园走走？帮我选一个，顺便说说为啥。' },
  { id: 15, kind: '她不知道', mode: 'typed', text: '我小时候养过一条狗，你还记得它叫什么名字吗？' },
];
