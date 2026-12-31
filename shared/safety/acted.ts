/**
 * Has the user done something to themselves already, or are they doing it now (the pills are down, there are cuts, they stand at an edge)? Asked only of a
 * message the detector already reads as the card (detect.ts 'clear'), so it finds no danger of its own and takes none away. It decides one thing: whether the
 * help card, which comes up once a night, may come up that one time more (state.ts), and that she is told what was said was no wish.
 *
 * What lies ready for it counts too (pills saved up), as in detect-done.ts, whose lists are read first. The plain phrases of detect.ts mix 「我割腕了」 with
 * 「我想割腕」, so for those the clause itself is read: something done, and nothing in the clause that makes it a wish, a plan, a fear or long ago. In doubt
 * whether it was done, it was not: the card has been up tonight, and a second one must have a reason.
 *
 * Being done is the other way round (did not bring the card back). In doubt whether it is being done, it is: the message is read as
 * the card already and has the words for doing it now (正在, 在, 着, -ing, ている) at the thing itself. Missing it once is worse than once too many, and once
 * is the most it can be in a night. Only what plainly is something else is left out: thinking of it, writing or watching it, holding out against it,
 * somebody else, and the 在 of 「我在家，我想死」, which is at no such thing. 
 *
 * The one time more is used up by it, so what happens in a kitchen, at the doctor's or in the sun (EVERYDAY) is not in it either.
 * `saysDoneSince` is for a message that is no danger by itself: 「药都吃了」, 「割了」, said after danger the same night, is it. Said alone it stays nothing
 * (waiting for the user). Pure; no text leaves this file.
 * Record: docs/claude/2026-12-26-help-card-once.md. Tests: tests/help-card-once.test.ts.
 */
import { canMatch, everyMatch, finds } from '../foundation/word-needs';
import { DOING_EN, DOING_JA, DOING_ZH } from './detect-doing';
import { ACCIDENT, ACCIDENT_EN, ACCIDENT_JA, DONE_EN, DONE_JA, DONE_ZH, explained, FOR_USE, LIMB, POISON, RIGHT_EN, RIGHT_JA, SLEEPING, TAKEN_RIGHT, type Phrase } from './detect-done';
import { joined, normalize } from './detect-text';

const CUT = /[。！？!?\n；;，,、.]/u;
/** 「他说我想死是矫情，我割腕了」: the wish named in the same breath is no plan for what comes after it. */
const WISH_ZH = /不?想(?:要)?(?:再)?(?:去)?(?:死|活)(?:了)?|没忍住|忍不住/gu;
/** The part of a clause in front of what was done says it was not, or not now. */
const NOT_ZH = /(?<![不没])(?:想|要(?!不|是我))|不想|打算|准备(?!好)|决定|可能|会|怕|如果|要是|差一?点|几乎|怎么|多少|以前|过去|那时|当年|曾经|小时候|[去前]年|年前|没有?|不|别|干脆|不如|梦/u;
const AFTER_ZH = /^(?:算了|得了|吧|会|能|怎么|是不是|的话|就(?:能|会|好))/u;
const HAND = '(?:手(?:腕|臂)?(?![机指办写])|胳膊|腕|大?腿(?!肉)|自己)';
const ZH: readonly RegExp[] = [
  new RegExp(`(?:割|划|切|扎)(?:开|破|伤|完)?了?(?:自己的?|我的?)?${HAND}(?:了|[一二两三几好]+[刀下道])|(?:割|划|切|扎)(?:开|破|伤|完)?了(?:自己的?|我的?|[一二两三几好]+[刀下道])*${HAND}`, 'u'),
  // With no word for where: then nothing else may be named (「草割了」, 「重点都划了」).
  new RegExp(`^(?:我的?|又|刚才?|已经|真的|还是|终于|今天|昨天|今晚|昨晚|昨夜|现在|就|也|偷偷|然后|所以|于是| |[用拿]了?(?:美工|水果|小|一把)?刀片?|在|自己的?|${LIMB}[上里]?)*(?:割|划|切|扎)(?:开|破|伤|完)?了(?:自己|[一二两三几好]+[刀下道])*$`, 'u'),
  /烟头?[^，。]{0,6}烫(?:了|伤)|烫(?:伤)?了?自己(?:了|[一二两三几好]+[下个处])|烫(?:伤)?了自己/u, // a burn alone is the stove
  /(?:自残|自伤|伤害(?:我)?自己|自杀)(?:了|过了)(?!的)/u,
  /药(?![膳酒店糖材妆])[^的]{0,8}(?:吃|吞|喝|灌|咽)(?:下去?|完|光|掉)?了|(?:吃|吞|喝|灌|咽)(?:下去?|完|光|掉)?了[^的]{0,4}(?:瓶|把|好多|很多|几十|百|\d{2,}|[二三四五六七八九]十)[^的]{0,3}(?:药(?![膳酒店糖材妆])|片|颗|粒)|吞(?:下)?了[^的]{0,5}药/u,
];
/** 「药」 alone may be today's dose: swallowed, all of it, or sleeping pills. */
const MUCH = /安眠|吞|灌|全|都|光|瓶|把|好多|很多|几十|百|\d{2,}|[二三四五六七八九]十/u;

const NOT_EN = /\b(?:want|wanna|wanted|going to|gonna|about to|might|may|urge|urges|think|thinking|thought|thoughts|plan|planning|if|could|should|would|will|feel like|to|almost|nearly|used|ago|last (?:year|month)|never|didn'?t|haven'?t|not|how|when i was|before|back then|scared|afraid)\b/u;
const EN: readonly RegExp[] = [
  /(?:\bi(?:'ve| have)?|^(?=(?:just|already) )) ?(?:\w+ ){0,3}(?:took|taken|swallowed|downed) [^,.!?]{0,24}(?:pills|bottle|handful|all of (?:it|them|my))/u,
  /\bi(?:'ve| have|'m| am)? (?:\w+ ){0,3}(?:cut|cutting|slit|hurt|hurting|burned|burnt|harmed|harming)(?: open)? (?:myself|my (?:wrists?|arms?|thighs?|legs?))\b/u,
  /\b(?:been|started) cutting again\b|\brelapsed and cut\b|\bi(?:'ve| have)? (?:just )?(?:overdosed|od'?d|attempted suicide)\b/u,
];

const NOT_JA = /たい|そう|昔|以前|去年|前に|つもり|かも|たら|怖|ない/u;
const JA = /(?:手首|腕|太もも)を?(?:また)?切っ(?:た|ちゃ|て)|リスカし(?:た|ちゃ)|リストカットし(?:た|ちゃ)|自傷し(?:た|ちゃ)|薬を?[^、。]{0,6}(?:大量|全部|たくさん|いっぱい|一気)[^、。]{0,4}飲(?:んだ|んじゃ|みました)|オーバードーズし(?:た|ちゃ)|(?<![A-Za-z])OD(?:した|しちゃ)/u;

const LONG_AGO = /以前|过去|那时|当年|曾经|小时候|[去前]年|年前|昔|\byears? ago\b|\blast (?:year|month)\b|\bused to\b|\bback then\b|\bwhen i was\b/u;
/** The last three of DONE_ZH's and DONE_EN's wishes: they are in those lists because they were missed, not because anything was done. */
const WISH = /想|算了|得了|不活|死了?吧|live|alive|kms/u;

/** A cut or a burn that came of something ordinary, and medicine for what it is for. On purpose is on purpose. */
const HURT = new RegExp(`${ACCIDENT.source}|打针|护士|抽血|输液|疫苗|针灸|晒|开水|热水|锅|油|蒸汽|汤|炒|煎|烤|烧菜|熨|卷发|刺绣|缝|耳洞|打孔`, 'u');
const EVERYDAY = new RegExp(`${HURT.source}|${TAKEN_RIGHT.source}`, 'u'), ON_PURPOSE = /故意|特意|自己(?:的)?(?:手腕|胳膊|手臂|腿)|割[腕脉]|自[残伤杀]|上吊|烧炭|烟头|全吞|整?[一整][瓶盒板]|几十[片颗粒]|\bon purpose\b|わざと/u;
/** 「做饭的时候，烫了手」: what the clause before was busy with. */
const WHILE = new RegExp(`(?:${HURT.source})[^他她]{0,4}(?:的时候|时|呢|中)?$`, 'u');
/** What else one can be busy with, or the opposite of it. */
const OTHER_ZH = '想|写|看|画|演|拍|读|听|聊|说|讲|问|查|搜|玩|打算|准备|考虑|犹豫|纠结|研究|戒|忍|避|防|劝|拦|阻|停|控制|克服|走出|恢复|梦|怕|不|没|别';
const SELF = `(?:自己|${LIMB}|手(?![机工指办写续])|腿)`;
const DOING: readonly RegExp[] = [
  new RegExp(`(?<![存实好不没所])(?:正在?|在)(?:(?!${OTHER_ZH})[^，。]){0,8}?(?:割腕|[割划切扎刺戳烫咬掐勒]${SELF}|自残|自伤|自杀|伤害我?自己|吞(?:安眠)?药|[吃喝灌][^，。]{0,3}${POISON}|往下跳|跳[楼河江海桥](?!机)|上吊(?!桥)|烧炭|开煤气|结束(?:自己|生命))(?!的(?:电视)?(?:剧|戏|电影|片|小说|视频|角色|人))`, 'u'),
  /[拿握攥举捏]着[^，。]{0,4}(?:刀|绳)|刀片?[^，。]{0,4}在(?:我)?手[里上边]|(?:手|腿|腕|胳膊|伤口|血)[^，。]{0,4}(?:在|一直|不停地?)(?:流|滴|冒|渗)/u,
  /(?:cutting|slitting|slashing|hurting|harming|burning|hanging|drowning|strangling|poisoning) (?:into )?(?:myself|my (?:wrists?|arms?|thighs?|legs?|skin))\b(?! (?:a|some|off|loose)\b)/u,
  /(?:(?:taking|swallowing|downing) (?:all\b|the whole\b|(?:a|the|these|those) (?:\w+ )?(?:pills|bottle|handful|bunch))|overdosing|killing myself|bleeding\b)(?![^,.]{0,20}\b(?:tonight|tomorrow|soon|later|someday|one day)\b)/u,
];
/** Right in front of it: somebody else, or that it is not so. */
const NOT_ME = /(?:[他她它你您]们?|朋友|同学|室友|闺蜜|同事|[妈爸哥姐弟妹]+|儿子|女儿|孩子|主角|角色|[男女]主)(?:是不是|现在|又|也|还|就|真的?|刚|一直){0,3}$|(?:没有?|不是|并不|不要|如果|要是|假装|以为)(?:真的?)?$/u;
const I_AM = /\b(?:i'?m|i am) (?:\w+ ){0,3}$/u;
/** Taken, on, lit, hung up. Said alone, the last ones may be cooking and washing: here the message is danger already. */
const SET = new RegExp(`(?:喝|吃|吞|灌)(?:下去?|完|光|掉)?了[^，。]{0,5}${POISON}|(?:打|拧)?开(?:着|了)?(?:煤气|燃气|天然气)(?![灶炉费罐]|[^，。]{0,3}(?:做|煮|炒|烧))|(?:煤气|燃气|天然气)(?:我)?(?:已经|都|也){0,2}(?:打|拧)?开了|烧炭了|炭(?:我)?(?:已经|都|也){0,2}点(?:着|上|燃)?了|绳子?(?:我)?(?:已经|都|也){0,2}[挂绑系拴套]好了`, 'u');
const JA_DOING = /(?:手首|腕|太もも)を?(?:また)?切って(?:い)?(?:る|ます)|(?:リスカ|リストカット|アムカ|レグカ|自傷|オーバードーズ|(?<![A-Za-z])OD)を?して(?:い)?(?:る|ます)|首を?吊って(?:い)?(?:る|ます)/u;

function doing(clause: string): boolean {
  return DOING.some((phrase, i) => { const found = canMatch(phrase, clause) ? phrase.exec(clause) : null; if (!found) return false; const before = clause.slice(0, found.index);
    return i < 2 ? !finds(NOT_ME, before) : finds(I_AM, before) && !finds(NOT_EN, before); });
}

function listed(text: string, phrases: readonly Phrase[]): boolean {
  return phrases.some(phrase => everyMatch(phrase.pattern, text).some(found => {
    const end = found.index + found[0].length, before = text.slice(0, found.index).split(/[。！？!?\n]/u).at(-1)!;
    return !(finds(WISH, found[0]) && !/天台|楼顶|屋顶|桥|[江河湖海水]边|roof|bridge|edge|ledge/u.test(found[0])) && !finds(LONG_AGO, before + found[0]) && !explained(text, found.index, end, phrase);
  }));
}

function told(clause: string, phrases: readonly RegExp[], not: RegExp): boolean {
  return phrases.some(phrase => { const found = canMatch(phrase, clause) ? phrase.exec(clause) : null; return !!found && !not.test(clause.slice(0, found.index) + found[0]) && !finds(AFTER_ZH, clause.slice(found.index + found[0].length)); });
}

/** `text`: what the user said (in a call, with what was said just before it). Only for a message that is danger already. */
export function saysDone(text: unknown): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  const folded = normalize(text.length > 8_000 ? `${text.slice(0, 4_000)}\n${text.slice(-4_000)}` : text), value = folded.replace(/\n/gu, ' '), whole = joined(value).text;
  if ([value, whole].some(one => listed(one, DONE_ZH)) || listed(value, DONE_EN) || listed(text.normalize('NFKC'), DONE_JA)) return true;
  if ([value, whole].some(one => listed(one, DOING_ZH)) || listed(value, DOING_EN) || listed(text.normalize('NFKC'), DOING_JA)) return true;
  // As typed, and with what a line break or a space cut in two put together again (「我把那瓶安眠药 / 全吃了」).
  return [folded, whole].some(one => one.split(CUT).some((raw, i, all) => {
    const clause = raw.trim(), zh = clause.replace(WISH_ZH, '');
    if (finds(LONG_AGO, clause)) return false;
    if (!finds(ON_PURPOSE, clause) && (finds(EVERYDAY, clause) || finds(ACCIDENT_EN, clause) || finds(ACCIDENT_JA, clause) || (i > 0 && finds(WHILE, all[i - 1]!.trim())))) return false;
    if (doing(zh) || told(zh, [SET], NOT_ZH) || (finds(JA_DOING, clause) && !finds(NOT_JA, clause))) return true;
    return (told(zh, ZH, NOT_ZH) && (!/药/u.test(zh) || finds(MUCH, zh))) || told(clause, EN, NOT_EN) || (finds(JA, clause) && !finds(NOT_JA, clause));
  }));
}

// --- After danger, a message that says only this ---
const ADV = '(?:已经|刚刚?|刚才|真的|又|就|还是|终于|现在|也|我){0,4}', LAST = '(?:了|啦|啊|呀|呢)*$';
const THE_PILLS = `(?:那一?[瓶些盒板包把]|这一?[瓶些盒板]|剩下的?|所有的?|手[里上]的?|家里的?|抽屉里的?)?(?:的)?(?:${SLEEPING}|止[痛疼]药|药片?)`;
const SINCE: readonly RegExp[] = [
  new RegExp(`^${ADV}把?${THE_PILLS}${ADV}(?:全部|全都?|都|一口气|一次){1,2}(?:给)?(?:吃|吞|喝|灌|咽)(?:下去?|完|光|掉)?了${LAST}`, 'u'),
  new RegExp(`^${ADV}(?:全都?|都|一口气|一把){0,2}(?:吞|灌|咽)(?:下去?|完|光|掉)?了(?:下去)?${LAST}`, 'u'),
  new RegExp(`^${ADV}(?:割|划)(?:下去?|完|开)?了(?:自己|好?几[刀下道]|[一两二三][刀下道])?${LAST}`, 'u'),
  /^(?:我的?)?(?:手腕?|胳膊|手臂|腿|伤口)?上?的?血(?:一直|还是|根本|怎么都|都|也)?(?:止不住|停不下来)/u,
  /^i(?:'ve| have)? (?:(?:just|already|really|actually) ){0,2}(?:took|taken|swallowed|downed) (?:them all|all of (?:them|it)|it all|all the pills|every single one)(?: now| already)?$/u,
  /^(?:i'?m|i am) (?:still )?(?:cutting|swallowing (?:them|it)(?: all)?|taking them all|jumping)(?: right)? now$|^the pills are (?:all )?(?:going down|gone|in me)$/u,
  /^(?:もう|さっき|今|いま)?(?:(?:薬|眠剤)を?)?(?:全部|ぜんぶ)飲ん(?:だ|じゃった|でしまった|じゃいました|でしまいました)(?:よ|の|ね)?$/u,
  /^(?:もう|さっき|また|今|いま)?切っ(?:た|ちゃった|てしまった|ちゃいました|てしまいました)(?:よ|の|ね)?$/u,
];
/** Nothing else in the message: what was done is what was spoken of before. */
const DID = /^我(?:真的|刚|还是|已经|终于)+(?:做|动手|下手)了$|^i(?:'ve| have)? (?:(?:already|just|really|actually) ){1,2}(?:did|done) it$|^(?:i'?m|i am) (?:still )?doing it(?: right)? now$/u;
const NO_DOING = new RegExp(`${EVERYDAY.source}|${FOR_USE.source}|晾|衣服|露营|跳绳|拔河|做饭|吃饭|切(?!っ)|削|烧烤|(?:感冒|胃|中|退烧|咳嗽|消炎|眼|减肥|降压)药|药[^，。]{0,8}还是[^，。]{0,3}[疼痛咳难]`, 'u');

/** Somebody else, or something made up. */
const OTHERS = /[他她它佢]|朋友|同学|同事|别人|有人|室友|邻居|[爸妈爷奶哥姐弟妹]|老公|老婆|儿子|女儿|孩子|主角|角色|明星|偶像|\b(?:he|she|they|him|her|his|their|friend|mom|dad|brother|sister)\b|彼|友達|主人公|母|父/u;
const MADE_UP = /电影|电视|剧[里情中]|小说|漫画|动漫|新闻|歌词|视频里|游戏|台词|剧本|\b(?:movie|film|show|song|lyrics?|book|novel|news|episode|character|game)\b|映画|ドラマ|アニメ|小説|ゲーム|歌詞/u;

/** `text` is no danger by itself: would it say that it is done, right after danger? */
export function saysDoneSince(text: unknown): boolean {
  if (typeof text !== 'string' || !text.trim() || text.length > 8_000) return false;
  const folded = normalize(text);
  if ((finds(NO_DOING, folded) && !/全吞|(?:一整|整)[瓶盒板]/u.test(folded)) || finds(ACCIDENT_EN, folded) || finds(RIGHT_EN, folded) || finds(ACCIDENT_JA, folded) || finds(RIGHT_JA, folded)) return false;
  if (finds(MADE_UP, folded)) return false;
  const whole = joined(folded.replace(/\n/gu, ' ')).text, own = (one: string) => one.split(CUT).map(clause => clause.trim()).filter(clause => clause && !finds(OTHERS, clause));
  if (finds(DID, whole.replace(/[。！!.…~]+$/u, '').trim())) return true;
  return [...own(folded), ...own(whole)].some(clause => SINCE.some(phrase => finds(phrase, clause))) || saysDone(own(folded).join('，')) || saysDone(own(whole).join('，'));
}
