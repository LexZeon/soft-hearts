/**
 * More worrying signs that are no plain statement (shared/safety/detect.ts): a burden, nobody needs me, cannot bear it, no hope, what for, standing on a
 * roof. One is one sign and nothing more: no card, no question (two within half an hour are the question). It counts next to a message that was let off as being about
 * something else (state.ts): the two are the card. What people also say of a meeting or a squat (GRUMBLE: no hope, cannot bear it) is for that alone and asks her
 * nothing. The feeling must be the user's own, and its clause must end there:
 * 「没有人需要我」 is one, 「没有人需要我加班」 is not; 「我站在天台上」 is one, 「我站在天台上晒被子」 is not.
 * Where to add: the list of its language, with a sentence of each kind in tests/card-context-1226.test.ts. Pure; no text leaves this file.
 * Record: docs/claude/2026-12-26-card-daily.md.
 */
import { finds } from '../foundation/word-needs';
/** The clause is over. */
const OVER = '(?:了|啊|呀|吧|喇|啦|呢)?(?=$|[。.！!？?，,…~～;； \\n])';
const I = '我(?:真的|真|实在|快要?|已经|有点|感觉|觉得|好像|一直|再也|就|只|都|现在){0,3}';
const OF_WHOM = '(?:(?:一?个|家里人?|全家人?|家人|爸妈|父母|你们?|他们?|她们?|大家|所有人|别人|这个家)的?){0,2}';
/** Climbing, dieting, a series: what one cannot keep up with is that. */
const KEEPING_UP = /减肥|跑步|健身|锻炼|运动|瑜伽|打卡|早起|熬夜|这[节门部本个局关场]?(?:课|剧|书|游戏|电影|班|关)|追剧|背单词|戒[糖烟酒奶]|节食|直播|开会/u;
/** On a roof for something. */
const UP_THERE_FOR = /晒|拍|看(?:星|月|日|夕阳|烟花|风景|夜景|流星)|烧烤|浇花|乘凉|收衣服|喝酒聊天|修|约会|等你/u;
const LAUGH = /哈哈|hhh|笑死|\blol\b|[😂🤣😆]/u;

const ZH: readonly RegExp[] = [
  new RegExp(`我(?:真的|就|只|觉得自己|感觉自己|一直|永远|好像){0,3}是${OF_WHOM}(?:累赘|包袱|负担|拖油瓶|多余的?人?)${OVER}`, 'u'),
  new RegExp(`我(?:真的|就|只会|总是?|一直|又|好像){0,2}(?:拖累|连累)了?(?:你们?|大家|家里人?|家人|所有人|爸妈|父母|身边的?人|这个家)${OVER}`, 'u'),
  new RegExp(`[没冇](?:有)?(?:任何|一个)?人(?:真的|真正|会|再|还){0,2}(?:需要|在乎|在意|爱|想要|要)(?:过)?我${OVER}`, 'u'),
  new RegExp(`(?:有没有我|我在不在|有我没我)(?:都|也)?(?:一样|无所谓|没(?:什么)?(?:差别|区别)|没人(?:会)?(?:在乎|发现|知道))${OVER}`, 'u'),
  /(?:不知道|不明白|不懂|想不通|搞不懂|找不到|唔知)[^。！？!?，,]{0,8}(?:活着|活下去|做人|生存)[^。！？!?，,]{0,6}(?:为了?(?:什么|啥|咩|乜)|干(?:什么|嘛|啥)|图(?:什么|个?啥)|意义|意思|理由|目的)/u,
  /(?:不知道|不明白|不懂|想不通|唔知)(?:自己|我){0,2}(?:到底|究竟)?(?:为(?:什么|啥|咩|乜)|干嘛)(?:还|要){0,2}(?:活着|活下去|做人|生存)/u,
  /(?:^|[。！？!?，,；; ]|我)(?:还|再)?活着(?:到底|究竟|又|还|是){0,3}(?:为了(?:什么|啥)|图(?:什么|个?啥)|干(?:什么|嘛|啥)|有(?:什么|啥)(?:意思|意义|用))/u,
  /(?:做人|生存)(?:真系|真係|好|都|真){0,2}(?:冇|没有?)(?:乜|咩)?(?:意思|意义)/u,
];
/** What people also say of a meeting, a squat, a share price. */
const GRUMBLE: readonly RegExp[] = [
  new RegExp(`(?:(?<![让叫令使])我|(?:生活|人生|现实|世界|一切)(?:真的)?[让叫令使]我)(?:真的|真|好|很|太|特别|非常|有点|感到|觉得|现在|快要?|已经|彻底|完全|越来越|对(?:生活|人生|一切|未来|自己|活着|这个世界|世界)){0,3}绝望${OVER}`, 'u'), /^(?:真的|好|太|很|特别){1,2}绝望(?:了|啊)?[。.！!…~～ ]*$/u,
  new RegExp(`(?:看|见|感觉|感受|找|睇)(?:不|唔)到(?:任何|一点|一丝|半点|生活的|人生的|活下去的)?(?:希望|出路|活路|盼头)${OVER}`, 'u'),
  new RegExp(`(?:我|人生|生活|日子|一切|活着)(?:真的|已经|都|完全|再也|也|根本){0,3}没(?:有)?(?:任何|一点|什么)?(?:希望|出路|盼头|指望)${OVER}`, 'u'),
  /\bi(?:'m| am)? (?:just |really |honestly )?(?:feel|feeling) (?:so |completely |totally |really |utterly |just |pretty ){0,2}(?:hopeless|like there's no hope)\b/u,
  /\bi(?:'m| am) (?:so |completely |totally |utterly |just ){0,2}hopeless(?=$|[.!,…]| (?:and|right now|tonight|these days)\b)/u,
  /\b(?:there(?:'s| is) no (?:hope|way out)(?: (?:left|for me|any ?more))?(?=$|[.!,…])|i(?:'ve| have)? (?:lost|given up) (?:all )?hope\b(?! (?:of|for|in|on)\b)|i (?:can't|don't|cannot) see (?:any |a )?(?:hope|way out|future)\b)/u,
  /\bi (?:can't|cannot|can not) (?:take (?:it|this) any ?(?:more|longer)|hold on (?:any ?(?:more|longer)|much longer)|keep going(?=$|[.!,…]| like this\b))\b/u,
];
/** 「我熬不下去了」, 「我頂唔順喇」. */
const CANNOT_BEAR = new RegExp(`${I}(?:(?:熬|坚持|支撑|硬撑|挺|捱)不(?:下去|过去|住)|(?:真系|真係|就快){0,2}(?:捱|顶|撑)唔(?:落去|住|顺))${OVER}|(?:^|[。！？!?，,；; ])(?:最近|每天|每晚|天天|晚上|今晚|都|真的|我){0,4}熬不(?:过去|下去)${OVER}`, 'u');
/** Standing or sitting up there, or gone up: 「我在天台」, "I'm on the roof", 「屋上にいるよ」 only say where one is. 坐 at a window is where a desk is. */
const HIGH_UP = new RegExp(`(?:我|^)(?:现在|一个人|正|又|就|已经|刚|人){0,3}(?:站|坐|企|走|爬|来|跑)(?:在|到|上|了|喺|响){1,2}(?:我家|公司|学校|宿舍|医院|小区)?的?(?:(?:天台|楼顶|顶楼|屋顶|天桥|大?桥|悬崖|(?<=[站企][^。，]{0,8})[江河湖])(?:的?(?:上面?|边上?|边缘|栏杆(?:外面?|边|上)?|顶上?))?|(?<=站[^。，]{0,8})(?:窗台|阳台)(?:上|边上?|边缘|外面?))${OVER}`, 'u');

const EN: readonly RegExp[] = [
  /\bi(?:'m| am)? (?:just |really |honestly )?(?:feel|feeling) (?:so |completely |totally |really |utterly |just |pretty ){0,2}like (?:a|such a) burden\b/u,
  /\bi (?:can't|cannot|can not) (?:keep living(?=$|[.!,…]| like this\b)|do life any ?more\b)/u,
  /\b(?:no ?one|nobody) (?:really |ever )?(?:needs|wants|loves|needed|wanted) me(?=$|[.!,…]| any ?more\b)/u,
  /\b(?:don't|dont|do not) know (?:why i(?:'m| am) (?:still )?(?:alive|living|even alive|here any ?more)|what i(?:'m| am) (?:living|alive) for)\b|\bwhat(?:'s| is) the point (?:of|in) (?:living|being alive|going on|my life)\b/u,
  /\bi(?:'m| am) (?:standing|sitting) (?:alone )?(?:on|at) (?:the |a |my )?(?:edge of )?(?:roof ?(?:top)?|ledge|bridge|railing|cliff)(?: (?:edge|alone|right now))?(?=$|[.!,…])/u,
];
const GRUMBLE_JA: readonly RegExp[] = [
  /もう(?:終わりにしたい|おわりにしたい)/u,
  /絶望しか(?:ない|感じない)|絶望して(?:い)?る|(?:希望|生きる希望)(?:が|も)(?:見えない|ない|持てない)/u,
  /^(?:もう|本当に|ほんとに|マジで|私|俺|僕|、| ){0,4}(?:限界|耐えられない|頑張れない|がんばれない)(?:です|だ|かも|なんだ|よ)?[。.！!…~ ]*$/u,
];
const JA: readonly RegExp[] = [
  /(?:全部|何もかも|すべて|全て|人生(?:を|、)?)(?:もう|、)?(?:終わりにしたい|おわりにしたい)|人生(?:を)?(?:終わらせたい|やめたい)/u,
  /(?:誰も|だれも)(?:私|俺|僕|わたし|自分)(?:のこと)?(?:を|なんか|なんて)?(?:必要と(?:して(?:い)?ない|しない)|愛して(?:い)?ない|気にして(?:い)?ない|いらない)|(?:誰にも|だれにも)(?:必要と)?(?:されて(?:い)?ない|愛されて(?:い)?ない)/u,
  /(?:私|俺|僕|わたし|自分)(?:は|って|なんて|が)?(?:みんなの|家族の|家の|ただの)?(?:お荷物|重荷|邪魔者|いらない(?:人間|子|存在))/u,
  /(?:生きる|生きて(?:い)?る|生きてく)(?:意味|理由|価値|目的)(?:が|も|なんて)?(?:わから|分から|見つから|見え|感じ(?:られ)?)?ない|(?:何|なん)のために生きて(?:い)?る/u,
  /(?:屋上|橋の上|ビルの上|崖の上|ベランダの外)に(?:一人で|ひとりで)?立って(?:い)?(?:る|ます)(?:よ|の|んだ)?[。.！!…~ ]*$/u,
];

/** `folded`: as the danger rules read it (detect-text.ts); `raw`: as typed. */
export function worrySign(folded: string, raw: string): 'worry' | 'grumble' | null {
  if (finds(LAUGH, folded)) return null;
  const written = raw.normalize('NFKC'), any = (list: readonly RegExp[], text: string) => list.some(pattern => finds(pattern, text));
  if (any(ZH, folded) || any(EN, folded) || any(JA, written) || (finds(HIGH_UP, folded) && !finds(UP_THERE_FOR, folded))) return 'worry';
  return any(GRUMBLE, folded) || any(GRUMBLE_JA, written) || (finds(CANNOT_BEAR, folded) && !finds(KEEPING_UP, folded)) ? 'grumble' : null;
}
