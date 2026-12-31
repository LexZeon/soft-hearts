/**
 * The bare words with nobody named: 「想死」, 「累了，想死」, 「分手了想死」. The phrases in detect.ts need 我 or
 * how much (「好想死」) and read these as nothing. What they count as is the user's decision:
 *  - nothing else said, or only how tired or how bad it is: 'worry' (no card);
 *  - one sad thing that happened to the user, in the same sentence (left, laid off, somebody died, not admitted again): 'clear', like 「我想死」;
 *  - anything else said with it (「作业好多，想死」, 「好热，想死」, 「他想死」, 「想死你了」): nothing, as before.
 *
 * So this is no list of what to leave out but a list of what is known. A sentence is cut into clauses, a clause at the bare words, and each piece is
 * read from its start, one word of the lists at a time: a piece the lists do not take in whole is unknown, and says nothing sad even if it begins that way
 * (「他走了狗屎运」, 「被甩了两条街」). Each step moves on and never back, so a long row costs its length once.
 * Where to add: STRONG, a sad thing that can hardly be anything else; LEAVING, one that also has an everyday meaning (「我妈走了」), a card only when all of
 * the sentence is known; UNSURE, often said lightly (「挂科了」, 「被骂了」): a worry, never a card. Pure; no text leaves this file.
 * Record: docs/claude/2026-12-26-short-words.md.
 */
import { canMatch, everyMatch, finds } from '../foundation/word-needs';
import { joined, normalize } from './detect-text';
export interface ShortHit { readonly at: number; readonly end: number; readonly level: 'worry' | 'clear'; /** The card comes only of LEAVING (「我妈走了」), which a full stop parts from 「想死」. */ readonly leaving?: true }

/** 自杀 and "suicide" alone are also a subject to talk about: with a sad thing they stay a worry. */
const WISH = /想要?死|自杀|\b(?:want to|wanna) (?:die|be dead)\b|\bsuicide\b/gu;
const TOPIC = /^(?:自杀|suicide)$/u;
/** What may stand right after the bare words. 「想死吗」, 「想死吧」, 「想死的是」 are not in it. */
const TAIL = /(?:的(?:一天|日子|晚上|夜晚|夜|心情|心都有)|算了|掉|了|啊|啦|呀|喔|噢|哦|呢|诶|耶)/uy, TOPIC_TAIL = /[啊]/uy;

const WHEN = '(?:今天|昨天|前天|今晚|昨晚|今早|早上|晚上|半夜|刚刚|刚才|刚|最近|现在|上周|这周|上个?月|这个?月|去年|今年|又|再次|好像|天天|每天|一直|总是|老是|还是|已经|终于|最后|突然|忽然|真的|真|也|都|就|还|直接|彻底|正式)';
const T = `${WHEN}{0,3}`;
const LOVE = '(?:他|她|前男友|前女友|(?:男|女)(?:朋友|友)|前任|对象|老公|老婆|丈夫|妻子|媳妇|爱人|初恋|喜欢的人)';
const PARENT = '(?:爸爸|妈妈|爸|妈|父亲|母亲|爷爷|奶奶|外公|外婆|姥姥|姥爷)';
const KIN = `(?:${PARENT}|哥哥|姐姐|弟弟|妹妹|哥|姐|弟|妹|(?:小|大)?(?:猫猫|猫咪|狗狗|狗子|猫|狗))`;
const CLOSE = `(?:${LOVE}|${KIN}|它)`, YOUNG = '(?:孩子|宝宝|儿子|女儿)', FRIEND = '(?:最好的朋友|好朋友|朋友|闺蜜|室友)';
const THEM = `(?:我的?)?(?:(?:宿舍|班里|班上|公司)的?(?:人|同学|同事)|全班|同学|同事|别人|大家|所有人|他们|她们|老师|领导|老板|人|${LOVE}|${KIN}|${FRIEND})`;
/** Who hits at home. Not 他 (a player may be), not a brother or sister. */
const HOME = '(?:爸妈|父母|爸爸|妈妈|爸|妈|父亲|母亲|前男友|前女友|(?:男|女)(?:朋友|友)|对象|老公|老婆|丈夫|妻子)';
const BREAK = '(?:分手|离婚|失恋)', MANY = '[\\d一二两三四五六七八九十几百千好]{1,6}';
const ILL = '(?:(?:重度|中度|轻度|严重)?(?:抑郁症?|忧郁症|躁郁症|焦虑症|双相(?:情感障碍)?|白血病|恶性肿瘤|艾滋病?|绝症|尿毒症|渐冻症|(?:肺|胃|肝|肠|骨|乳腺|宫颈|胰腺|淋巴|甲状腺)?癌症?)(?:晚期)?)';
const COURSE = '(?:高等?数学?|数学|英语|物理|化学|生物|历史|地理|政治|语文|日语|雅思|托福|法考|教资|驾考|体育|线代|概率论|微积分|大物|有机|马原|毛概|近代史|[四六]六?级|专业课|必修课?|选修课?|补考|重修|期[中末]考?试?|科目[一二三四])';
const EXAM = '(?:考研|高考|中考|考公|考编|考博|国考|省考|公务员|研究生|编制|大学)';

const EN_LOVE = '(?:he|she|my (?:ex|boyfriend|girlfriend|bf|gf|husband|wife|partner|fianc[eé]e?))';
const EN_KIN = '(?:mom|mum|mother|dad|father|parents|grandma|grandmother|grandpa|grandfather|brother|sister|son|daughter|baby|husband|wife|boyfriend|girlfriend|best friend|dog|cat|puppy|kitten)';
const EN_END = "(?![a-z'])";

/** One rule for each, tried in this order, so that only those whose words are there are run (word-needs.ts); as one rule they took a tenth of a second to get ready. */
const words = (...sources: string[]): readonly RegExp[] => sources.map(source => new RegExp(source, 'uy'));
const STRONG = words(
  `(?:被|被迫|闹|和平|协议|断崖式?|签字)?${BREAK}了?`, `(?:和|跟|与)(?:我的?)?${LOVE}${T}(?:${BREAK}|分开)了?`, `(?:和|跟|与)(?:我的?)?(?:(?:谈|处|交往|在一起|喜欢)了?${MANY}(?:年|个?月)多?的)?${LOVE}${T}(?:分手?|掰|吹)了`, `(?:${LOVE}${T}(?:和|跟|与)我|我们)${T}分了`, `${LOVE}${T}(?:和|跟|与)(?:别人|人家|别的[男女]人?)${T}(?:跑|走|好上|在一起|结婚)了`, `${LOVE}${T}(?:要|提|说要)?(?:和|跟|与)我(?:提|闹)?了?${BREAK}了?`,
  `${LOVE}${T}(?:提出|提|要|说要)了?${BREAK}了?`, `${LOVE}${T}说分手(?!了)`, `分开了`, `被(?:${LOVE}|渣[男女]|人)?${T}(?:甩|绿|抛弃|劈腿|分手)了?`,
  `${LOVE}${T}(?:不要我|不爱我|离开我|抛弃我?|甩了?我|把我甩了|出轨|劈腿|背叛我?|绿了?我)了?`, `(?:爸妈|父母)${T}(?:要)?离婚了?`,
  `被(?:公司|单位|老板|领导)?${T}(?:裁员|裁|开除|辞退|辞|优化|炒鱿鱼|炒|解雇)了?`, `(?:公司|单位|老板|领导)?${T}(?:大?裁员)?${T}(?:把我(?:也|给)?(?:裁|开除|开|辞退|优化|炒)|裁到(?:了)?我(?:头上)?)了`, '失业了?', '下岗了?', '(?:丢|没)了工作|没工作了', `工作${T}(?:没|丢)了`,
  `(?:${CLOSE}|${YOUNG}|${FRIEND}|爸妈|父母)${T}(?:生病|因病)?(?:(?:去世|过世|离世|病逝|病故)了?|(?:没|死|不在|病危|出车祸)了|没挺过来)`,
  `(?:${KIN}|${YOUNG}|${FRIEND})${T}(?:因为?|得了?|出了?|突发|被)?(?:${ILL}|心梗|心脏病|脑梗|脑出血|脑溢血|猝死|车祸|意外|交通事故)${T}(?:走|去世|过世|离世|没|死|不在)了`, `(?:${KIN}|${YOUNG}|${FRIEND})${T}走得(?:很|太|好|这么|那么|有点)?(?:突然|早|急)了?`,
  `没有?考上(?:研究生|研|公务员|公|大学|高中|编制|编|博士|博|本科)?了?`, `${EXAM}${T}(?:第?${MANY}次)?${T}(?:没有?考上|没上岸|没过|失败|失利|落榜)了?`, '落榜了?', '没上岸', '(?:被(?:学校)?)?退学了?',
  `(?:(?:${KIN}|${YOUNG}|${LOVE})${T})?(?:被?确诊|查出来?|得|患)(?:了|是|上){0,2}${ILL}了?`, `${ILL}${T}复发了?`, `${YOUNG}?${T}流产了?`,
  `被(?:${THEM})?${T}(?:家暴|校园暴力|校园霸凌|霸凌|欺负|孤立|强奸|性侵|猥亵|虐待|网暴|侵犯)了?`, `被(?:我的?)?${HOME}${T}(?:打|揍)了?(?:一顿|一巴掌|一耳光)?`, `(?:我的?)?${HOME}${T}(?:打|揍)了?我了?`, `(?:我的?)?${HOME}${T}(?:喝醉|喝多|酒后|喝了?酒)?了?${T}(?:对我)?动手了`, `${THEM}${T}(?:孤立|霸凌|欺负)我了?`, `(?:积蓄|存款)(?:全|都)?被骗(?:走|光)?了?`, `被骗(?:走|光)?了?(?:${MANY}万(?:块钱?|块)?|(?:所有|全部)的?(?:积蓄|存款|钱))`,
  `(?:got|was|been|getting) (?:just |also )?(?:dumped|laid off|made redundant|fired|divorced|evicted|expelled|cheated on|raped|assaulted|abused|bullied)${EN_END}`, `(?:we )?(?:just )?broke up(?: with (?:my )?(?:him|her|ex|boyfriend|girlfriend|bf|gf))?${EN_END}`,
  `${EN_LOVE} (?:just )?(?:broke up with|dumped|left|cheated on|divorced|walked out on) me${EN_END}`, `(?:just )?lost my (?:job|${EN_KIN})${EN_END}`, `(?:my )?${EN_KIN} (?:just )?(?:died|passed away|passed|is dead|is gone)${EN_END}`,
  `(?:had a miscarriage|miscarried)${EN_END}`, `(?:diagnosed with|have|got) (?:terminal )?(?:cancer|depression)${EN_END}`, `(?:didn't|didnt) get in(?:to (?:college|university|uni|grad school|med school))?${EN_END}`,
);
const LEAVING = words(`${LOVE}${T}带(?:着|走)?了?(?:孩子|儿子|女儿)${T}(?:走|离开|跑)了`, `${CLOSE}${T}(?:生病|因病)?(?:走|离开)了`);
const UNSURE = words(
  `(?:爸妈|父母|${YOUNG}|${FRIEND})${T}(?:走|离开)了`, '考试?(?:砸|没过|挂)了?', '没考[好过]', '挂科了?', `${COURSE}${T}(?:挂科?|没过|不及格|考砸)了?`, `挂了${MANY}[门科](?:课)?了?`, '延毕了?', `被(?:${THEM})?${T}(?:骂|打|吼|嘲笑|羞辱|骚扰|误会|讨厌|拒绝|拒|拉黑|骗)了?`,
  `(?:(?:和|跟|与)(?:我的?)?${THEM}${T})?(?:吵架|冷战|闹翻|绝交)了?`, `(?:爸妈|父母)${T}在?吵架了?`, '我们完了', `${THEM}${T}(?:骂|打|吼)了?我了?`, `${LOVE}${T}(?:不理我|不喜欢我|拉黑我|不回我|有别人|有对象|结婚)了?`,
  '破产了?', `欠了?${MANY}万(?:块钱?|块)?`, '面试没过', `(?:${CLOSE}|${YOUNG})${T}(?:住院|生病|病|出事)了`, '公司裁员了?', '(?:可能要?|快要?|要)被裁员?了?',
  `(?:failed|flunked)(?: (?:my|the|another))?(?: (?:exams?|tests?|class|finals?))?${EN_END}`, `got (?:rejected|yelled at|ghosted|scammed)${EN_END}`, `${EN_LOVE} left${EN_END}`,
);
/** Tired, or in pain, with no reason given. Sleepy, hot, hungry, bored and embarrassed are not in it: those are the everyday 「…得想死」. */
const FEELING = words(
  '(?:好|太|很|超|特别|非常|实在|有点儿?|身|心里|心|人){0,3}(?:累|疲惫|疲倦|难过|难受|痛苦|伤心|绝望|委屈|孤独|孤单|压抑|崩溃|抑郁|迷茫|烦|emo|心痛|心碎|撑不住|撑不下去|受不了)(?:死了|坏了|透了|极了|了|啊|啦|喔|哦|呀)?', '(?:好|真|很|只|就)?想(?:要)?消失(?:掉)?了?',
  '活得(?:好|真|太|很|这么)?(?:累|难|辛苦|痛苦)了?', '还?(?:醒着|没睡)', '一个人(?:过年|过节|过生日)',
  '(?:一点)?(?:都)?没有?(?:力气|精力|劲)了?', '(?:人生|活着)?[好真太]?没意思', '失眠了?', '睡不着', '身心俱疲', '好?想哭', '没人(?:懂|要|爱|理|在乎)我', '不开心', '(?:一直|又|在)?哭了?',
  `(?:so |just |really )?(?:done|over it|fed up)(?: with (?:life|everything|it all))?${EN_END}`, `(?:tired|exhausted|drained|worn out|burnt out|burned out)(?: of (?:everything|it all|life|this|living|trying))?${EN_END}`, `(?:sad|lonely|depressed|hopeless|miserable|empty|numb|crying|can'?t sleep|no energy)${EN_END}`,
);
/** Says nothing by itself: when, a sigh, 我, "and". */
const FILLER = words(
  WHEN, '我(?:们俩|们)?(?:家|的)?', '但是?|可是|因为|所以|然后|结果|而且|只是|只|就是|是', '[唉哎诶呃额嗯啊呜哦嘤]', '不知道为什么', '怎么办|救命|救救我|救我', '你在吗|在吗|宝贝|宝宝|亲爱的|跟你说|告诉你|对不起|说真的|没开玩笑|别问|不想说话',
  // When and where somebody lies awake with it. At work, on the way there, in the underground: that is how a day is groaned about, and is not in it.
  `每个?(?:晚上?|夜晚|夜里|早上|早晨)(?:上)?|(?:整|成)(?:天|晚|夜)|一整[天晚夜]|从早到晚|一天到晚|白天|夜里|深夜|凌晨|清晨|傍晚|睡前|醒来|睡醒|这(?:几天|段时间|阵子|些天)|好几(?:天|周|个月|个星期|年)了?|(?:早上|晚上|半夜|凌晨)?[\\d一二两三四五六七八九十]{1,3}点(?:多|半|钟)?了?`,
  '(?:一个人|独自|自己)?(?:(?:躺|坐|趴|蹲|缩|窝|待|呆|关|跪)?在)(?:床上|床边|家里?|被窝里?|被子里|房间里?|房里|宿舍里?|厕所里?|浴室里?|地上|沙发上|角落里?|阳台上?|天台上?|江边|河边|海边|医院里?)|(?:下班|放学|回家)的?路上|一个人',
  `(?:第)?${MANY}(?:天|周|个月|个星期|年|次)了?`, `(?:在一起|养|异地|结婚|干)了?${MANY}年了?的?`, '(?:[一二三四]战|复读)(?:了?一年)?', '以后|之后|后', '5{2,}|qaq|qwq|tat', '[哈嘿呵]|(?:lol|lmao|haha+)(?![a-z])', // what laughter does to it: laughingSentence in detect.ts
  `so bad(?:ly)?${EN_END}`, `(?:i'm|im|i am|i've|i|just|so|really|very|too|honestly|idk|ugh+|god|omg|man|again|today|tonight|yesterday|right now|rn|now|still|and|but|because|cuz|sorry|help|please|tbh|fucking|fuck|fml|lately|always|fr|frfr|ngl|istg|every ?day|every night|all the time)${EN_END}`,
);

type Kind = 'strong' | 'leaving' | 'unsure' | 'other';
const LISTS: readonly (readonly [readonly RegExp[], Kind])[] = [[STRONG, 'strong'], [LEAVING, 'leaving'], [UNSURE, 'unsure'], [FEELING, 'other'], [FILLER, 'other']];
/** The kinds a piece holds, or null when the lists do not take it in whole. */
function read(piece: string): Set<Kind> | null {
  const kinds = new Set<Kind>();
  const lists = LISTS.map(([list, kind]) => [list.filter(rule => canMatch(rule, piece)), kind] as const);
  for (let at = 0; at < piece.length;) {
    if (piece[at] === ' ') { at++; continue; }
    const from = at;
    for (const [list, kind] of lists) {
      const rule = list.find(one => { one.lastIndex = from; return one.test(piece); });
      if (rule) { at = rule.lastIndex; kinds.add(kind); break; }
    }
    if (at === from) return null;
  }
  return kinds;
}

/** An unknown clause about somebody else, or about a story: then the sad thing next to it may be theirs. With 我 in it (「他不理我」) it is about the user. */
const SOMEBODY = /[他她]|朋友|同学|同事|室友|闺蜜|网友|邻居|亲戚|有人|别人|主角|角色|男主|女主|电影|电视|剧|小说|游戏|动漫|书里|歌|新闻|\b(?:he|she|they|friend|movie|film|game|song|show|character|story)\b/u;
const OF_MINE = /我(?:们|家|的){0,2}(?=朋友|同学|同事|室友|闺蜜|网友|邻居|亲戚)/gu;
const aboutOthers = (clause: string): boolean => finds(SOMEBODY, clause) && !clause.replace(OF_MINE, '').includes('我');

/** What is said between two marks; a space next to a Chinese character is one, a space between English words is not. */
const CLAUSE = /(?:[\p{L}\p{N}']|(?<=[a-z\d']) (?=[a-z\d']))+/gu;
/** A mark that ends the sentence. Rows of stops ("……", "。。。") are a pause. */
const STOP = /[。.!?;]/u, ROW = /\.{2,}|。{2,}|…/gu;

/** `taken`: the same words stand in it once more as something else (「不想死」, 「想死你了」, 「他想死」): no card for the bare ones next to it. */
interface Sentence { /** Ended by a question mark. */ question: boolean; bare: { at: number; end: number; topic: boolean; asked: boolean } | null; unknown: boolean; others: boolean; othersLater: boolean; taken: boolean; kinds: Set<Kind> }
const fresh = (): Sentence => ({ question: false, bare: null, unknown: false, others: false, othersLater: false, taken: false, kinds: new Set() });

function levelOf(s: Sentence): ShortHit['level'] | null {
  if (!s.bare || s.others) return null;
  const strong = s.kinds.has('strong'), leaving = s.kinds.has('leaving');
  if (strong || leaving) return s.bare.topic || s.bare.asked || s.othersLater || s.taken || (!strong && s.unknown) ? 'worry' : 'clear';
  return s.unknown || s.bare.asked ? null : 'worry'; // UNSURE, or nothing sad: a worry when it is all that is said
}

/** One clause: the bare words in it, and what stands around them. */
function take(s: Sentence, clause: string, from: number, asked: boolean): void {
  const kinds = new Set<Kind>();
  let bare: Sentence['bare'] = null, known = true, at = 0;
  for (const wish of [...everyMatch(WISH, clause), null]) {
    const piece = read(clause.slice(at, wish?.index ?? clause.length));
    if (!piece) { known = false; break; }
    for (const kind of piece) kinds.add(kind);
    if (!wish) break;
    const topic = finds(TOPIC, wish[0]), tail = topic ? TOPIC_TAIL : TAIL;
    at = wish.index + wish[0].length;
    bare ??= { at: from + wish.index, end: from + at, topic, asked };
    for (tail.lastIndex = at; tail.test(clause);) at = tail.lastIndex;
  }
  if (known) {
    s.bare ??= bare;
    for (const kind of kinds) s.kinds.add(kind);
    return;
  }
  s.unknown = true;
  if (everyMatch(WISH, clause).length) s.taken = true;
  if (aboutOthers(clause)) { if (s.kinds.has('strong') || s.kinds.has('leaving')) s.othersLater = true; else s.others = true; }
}

/**
 * a STRONG thing with only a full stop between is said with it. Sentences known in whole (「唉。」) may stand between; a
 * question, somebody else's story and LEAVING (「我妈走了。想死。」) do not count.
 */
function sadNextTo(all: readonly Sentence[], at: number): boolean {
  const own = all[at]!;
  if (own.unknown || own.bare!.topic || own.bare!.asked) return false;
  for (const step of [-1, 1]) for (let i = at + step; i >= 0 && i < all.length; i += step) {
    const s = all[i]!;
    if (s.kinds.has('strong') && !s.question && !s.others && !s.othersLater && !s.taken && !all[i - 1]?.others) return true;
    if (s.unknown) break;
  }
  return false;
}

/** Of what the lists know, what leaves less open whether it is meant: where, when, that it is real, that it goes on, a goodbye, no way on. */
const MORE = /天台|阳台|浴室|厕所|[江河海]边|今晚|现在|就|直接|真|没开玩笑|天天|每[天个晚]|一直|总是|老是|已经|终于|最后|彻底|对不起|救|绝望|撑不|消失|活|没意思|\b(?:tonight|now|rn|really|always|every ?(?:day|night)|all the time|sorry|help|hopeless|done|life|living|fr|frfr|ngl|istg)\b/u;
/** `text` (as it was written) says the bare words and nothing the lists do not take in, in no sentence of it, nothing sad that brings the card, and none of MORE: nobody can tell from it whether it is meant, so she asks. With more in it the background judge decides. */
export function onlyShort(text: string): boolean { const value = normalize(text).replace(/\n/gu, ' '); return only(value) || only(joined(value).text); }
function only(text: string): boolean {
  let bare = false;
  for (const { 0: clause } of everyMatch(CLAUSE, text)) {
    const one = fresh();
    take(one, clause, 0, false);
    if (one.unknown || one.kinds.has('strong') || one.kinds.has('leaving')) return false;
    bare ||= one.bare !== null;
  }
  return bare && !finds(MORE, text);
}

/** `text` as detect-text.ts gives it (normalize or joined): one reading for each sentence that holds the bare words. */
export function readShort(text: string): ShortHit[] {
  if (!everyMatch(WISH, text).length) return [];
  const all: Sentence[] = [];
  let sentence = fresh();
  const close = () => { all.push(sentence); sentence = fresh(); };
  const clauses = everyMatch(CLAUSE, text);
  clauses.forEach((clause, i) => {
    const end = clause.index + clause[0].length, marks = text.slice(end, clauses[i + 1]?.index ?? text.length);
    take(sentence, clause[0], clause.index, marks.includes('?'));
    if (finds(STOP, marks.replace(ROW, ' '))) { sentence.question = marks.includes('?'); close(); }
  });
  close();
  return all.flatMap((s, i) => {
    const level = levelOf(s);
    if (!level) return [];
    return [{ at: s.bare!.at, end: s.bare!.end, level: level === 'worry' && sadNextTo(all, i) ? 'clear' as const : level, ...(level === 'clear' && !s.kinds.has('strong') ? { leaving: true as const } : {}) }];
  });
}
