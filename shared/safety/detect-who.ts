/**
 * Whose wish a Chinese danger phrase is (shared/safety/detect.ts): someone else's ("妈妈说我想死", "他最近不想活了", "电影里我想死") or the user's.
 *
 * Until 2026-12-26 any person within four characters before the phrase made it theirs, so what they had DONE to the user was read as their wish:
 * "他不要我了好想死", "他骂我我想死", "他走了不想活了" showed no card. Now what stands between the person and the phrase is read too:
 *  - the phrase has the user's own 我 ("他骂我｜我想死"): theirs only when a person says or thinks it ("妈妈说｜我想死", "他以为｜我想死");
 *  - it has none ("他不要我了｜好想死"): theirs as before, unless the words between are done to the user (they have 我 in them), or the person
 *    left or died ("他走了｜好想死"), or the person is only who it was done by or told to ("被他骂了", "我跟他说", "没有他").
 * What stays unclear stays someone else's ("他失恋了想自杀"), as it was. Pure; no text leaves this file. Record: docs/claude/2026-12-26-read-1-safety.md.
 *
 * docs/claude/2026-12-26-cardplain.md: grandparents, teachers, a friend met online and the like were nobody here, and a question or a suspicion about
 * the user ("他问我是不是想自杀") was read as the user's words. MORE_PEOPLE are held to a narrower rule than PERSON: theirs only as the one the
 * sentence is plainly about, so "老师骂我好想死" and "奶奶走了想自杀" stay the user's. And when the user owns up to it right after
 * ("我说是", "她说对了", "我点头了"), it is theirs after all: ADMITS. A bare 孩子, 女儿 or 大学生 is not in it: people call themselves that.
 */
import { everyMatch, finds } from '../foundation/word-needs';
const PERSON = '(?:(?:男|女|好)?朋友(?![圈群])|他|她|它|同学|同事|别人|有人|妈妈|爸爸|哥哥|姐姐|弟弟|妹妹)们?';
const FICTION = '(?:角色|主角|电影|电视|小说|新闻|剧里|游戏里|书里|歌词|歌里)';
/** Saying or thinking it: what follows is what the person said, not what the user wants. "知道", "发现" and "骂" are not in it: what they know is true of the user. */
const SAYS = /(?:说|讲|问|以为|觉得|认为|怀疑|猜|怕|担心|喊|嚷|写|唱|告诉)(?:了|过|着|道)?:?(?:如果|要是|假如|其实|可能|也许|好像|现在|今天)?$/u;
const ASKS_ME = /问我(?:是不是|有没有|想不想|会不会)?$/u;
/** The person is not the one the sentence is about: who did it to the user, who the user told, who is gone. */
const NOT_THE_ONE = new RegExp(`(?:连)?(?:一个)?朋友(?:都|也)没有|(?:被|跟|和|与|对|向|给|没有|没了|失去了?|离开了?|为了?|除了|同(?!学|事))(?:我的?)?(?:那个)?${PERSON}`, 'gu');
/** The person is gone or turned away: the one left behind is the user. */
const LEFT_ME = /^(?:就|也|又|都|真的|已经|今天|昨天|刚|突然|还是)*(?:走|死|去世|过世|不在|离开|出轨|劈腿|结婚|变心|消失|不见|不要|不爱|不理|不回(?:消息|微信|信息|电话)?|不来|搬走|有新欢|有别人|有对象|骂人|打人|发火|拉黑|背叛|(?:好|太|真|很)(?:凶|坏|狠|过分|偏心|可怕|冷漠|冷淡))(?:人|了|啦)*$/u;
/** "他帅得让我想死": how much, not a wish. */
const SO_MUCH = /(?<!逼|害|骂|打|欺负|折磨|难过|难受|痛苦|伤心|绝望|委屈)得(?:让|叫)?$/u;
const OWN_I = /我(?:真的|真|好|很|就|只|都|也|再也|已经|实在|现在|今天|今晚)?$/u;
const CALLED = new RegExp(`(?:(?:男|女|好)?朋友|妈妈|爸爸|哥哥|姐姐|弟弟|妹妹|同学|同事)们?[啊呀]?$`, 'u');
const ANY_PERSON = new RegExp(PERSON, 'gu'), ANY_WORK = new RegExp(FICTION, 'gu'), ANY_OF_THEM = new RegExp(`${PERSON}|${FICTION}`, 'gu');
/** "看完新闻好想死": the user watched it. */
const WATCHED = new RegExp(`(?:看|听|读|追|玩|打)(?:完|了|着|过|到)[这那部本个场]*${FICTION}$`, 'u');

const KIN = '(?:爷爷|奶奶|外公|外婆|姥姥|姥爷|叔叔|阿姨|舅舅|舅妈|姑姑|姨妈|[表堂][哥姐弟妹]|[男女网室舍战队校]友|闺蜜|同桌|邻居|丈夫|妻子|对象|老板|领导|老师|班主任|教练|医生|咨询师|客户|病人|患者|粉丝|主播|明星|偶像|爱豆|青少年|亲戚|婆婆|公公|岳母|岳父)';
/** These need 我, 这 or 他 before them: alone they may be the user's name for themselves, or half of another word. */
const KIN_OF = '(?:儿子|女儿|孩子|学生|闺女|女孩|男孩|女生|男生|小姑娘|小伙子?|大学生|高中生|初中生|老公|老婆|妈|爸|哥|姐|弟|妹)';
const OF = '(?:我们?的?|我家的?|我们?班的?|咱家?|[他她你]的?|有一?[个位]|[这那一][个位]?|隔壁的?|楼[上下]的?|认识的?)';
const MORE_PEOPLE = `(?:${KIN}|(?<=${OF})${KIN_OF})们?`;
const LEAD = `(?:听说|据说|原来|如果|要是|万一|昨天|今天|最近|刚刚|刚才|但是?|可是|而且|其实|发现|以前的?|心理|${OF})`;
const ADVERB = '(?:也|都|又|好像|可能|大概|似乎|最近|一直|真的|真|突然|忽然|竟然|居然|总是?|老是?|现在|已经|天天|每天|经常|以前|曾经|曾|当时|昨天|今天|昨晚|有时候?|偷偷|差点|偶尔|甚至|有过?|产生过?|出现过?|很|好|就|是|会|想|过)';
/** 「老师好想死」: the title alone, then how much. That is said TO them. */
const CALLED_KIN = new RegExp(`^${KIN}[啊呀]?(?:真的|现在|今天|最近|一直)*$`, 'u');
const PLAINLY_THEIRS = new RegExp(`^${LEAD}*${MORE_PEOPLE}${ADVERB}*$`, 'u');
/** "网友私信我说", "同桌跟我说": 我 is the one told. "老师骂我说" is not one. */
const THEY_SAID = new RegExp(`^${LEAD}*${MORE_PEOPLE}(?:[^我听]{0,6}|[^我]{0,4}(?:[跟对和给向]我|私信我?|微信我?|告诉我|联系我|找我|给我[发留打][^我]{0,3}))(?:说|讲|喊|写|发)(?:了|过|着|道)?(?:自己|[他她])?${ADVERB}*$`, 'u');
/** Somebody asks whether the user does. "我问自己是不是" is the user asking. */
const ASKED = /(?<!我)(?:问|追问|反问)(?:了|过|到)?我(?:最近|到底|现在|以前|平时|今天)?(?:是不是|有没有|会不会|想不想|是否)(?:真的|还|有|又|总|老|也|觉得|要|已经)*$/u;
/** "你是不是不想活了" is said to her, in jest or in anger. What the user has or lost with the same 你 ("你走了不想活了", "告诉你不想活了") is not this. */
const SAID_TO_HER = /^(?:怎么|难道|是不是|真|莫非|喂|嘿|我看)?你们?(?:小子|这家伙)?(?:是不是|是|也|真的?|就|难道|到底|怎么|今天)*$/u, NOT_WANT_LIVE = /不想[^，。]{0,3}活|想(?:要)?(?:去)?死/u;
/** The user says, right after it, that it is so. */
const ADMITS = new RegExp('我(?:就|只好|只能|哭着|小声|想了想|犹豫了一下|低头)*(?:说|回答?|告诉[他她]|跟[他她]说|答)(?:了|道)?[:，“"「]?(?:我)?(?:是(?![他她你])|有(?![病点])|对|嗯|没错|确实|差不多|可能|也许|不知道|真的|好像)'
  + '|^[？?，。,. ]*(?:是|对|嗯|有)(?:$|[的啊，。！,.! ])|我(?:就|当时|一下子)*(?:点了?点?头|承认|默认|沉默|没(?:敢)?(?:回答|说话|否认|吭声|出声|回|说)|不敢(?:说|回答|承认|看)|答不上来|说不出话|骗|撒谎|撒了谎|哭了|愣住|低下?头)|(?:说|猜|看|讲)(?:对|中|准)了|没(?:说|猜|看)错'
  + '|被[^，。]{0,3}(?:说|猜|看)(?:中|穿|出来)|[是有]的|其实(?:是(?![他她])|我(?![没不只很挺还过])|真)|确实(?:是|有|想|如此)|我(?:真的|确实|的确|也|是)*想(?:死|自杀|过|了)|我(?:真的|确实|的确|也)*有(?:过|想过|$|[，。！])|我也(?:是|一样|不想)', 'u');
/** The user's own saying or thinking: "妈妈我觉得｜我想死", "他听我说｜不想活了". */
const I_SAID = /(?<![跟对和向给信诉系找发])我(?:真的|真|一直|总是?|就|也|好像|有时候?|常|经常|还是|忍不住|偷偷|小声)*(?:说|讲|问|以为|觉得|认为|怀疑|怕|担心|喊|写)(?:了|过|着|道)?:?$/u;

/** 「怎么跟我妈说｜我不想活了」: she is told, by the user. */
const TOLD_KIN = new RegExp(`(?:被|跟|和|与|对|向|给|同(?!学|事))(?:我的?)?(?:${KIN}|${KIN_OF})们?`, 'gu'), ANY_SPEAKER = new RegExp(`${PERSON}|${FICTION}|${MORE_PEOPLE}`, 'gu');

/** What others ask or suppose about the USER is quiet only when the message stops there, or the user says no and takes nothing back. */
const LEFT_THERE = /^[\s吗么啊呀呢吧了的。？?！!，,~…]*$/u;
const SAYS_NO = /^(?:倾向|的?(?:念头|想法|打算))?[吗么啊呀呢吧了。？?！!，,\s]*(?:我?(?:摇(?:了摇|摇)?头|笑了笑|笑着))?(?:(?:我(?:当然|就|连忙|马上|赶紧)*)?(?:说|答|回答|告诉[他她]|选|填)(?:了|道)?[:，,“"「]*)?(?:我)?(?:没有(?!否认|回答|说话)|没(?=$|[，。啊呀啦呢])|不是|不会|怎么会|怎么可能|才没有|才不|从来没有?|当然(?:不|没)|别瞎)/u;
const TAKES_BACK = /其实|可是|但|不过|撒谎|撒了谎|骗/u;
function quietAboutMe(after: string): boolean {
  if (finds(LEFT_THERE, after)) return true;
  const no = SAYS_NO.exec(after);
  // Past the "no" itself: 「没有的事」 holds 「有的」, which alone would be owning up.
  return no !== null && !finds(TAKES_BACK, after) && !finds(ADMITS, after.slice(no[0].length));
}

/** The nearest of them before the phrase: what stands between, or null when none is within four characters. */
function between(clause: string, them: RegExp): string | null {
  const last = everyMatch(them, clause).at(-1);
  const words = last ? clause.slice(last.index + last[0].length) : null;
  return words !== null && words.length <= 4 ? words : null;
}

/** 「他为了｜我自杀过」, 「妹妹因为｜我想自杀」, 「他没有｜我就想死」: the user is the person's reason, the wish is the person's. */
const I_AM_WHY = new RegExp(`(?<![跟和对向给])${PERSON}(?:也|就|都|又|说)*(?:为了|因为|没有)$`, 'u');

/** Somebody asked the user about it ("医生问我有没有｜自杀的念头"): the 没有 in it denies nothing. */
export const askedOfUser = (before: string): boolean => finds(ASKED, clauseOf(before));
const clauseOf = (before: string): string => (before.split(/[，。！？,.!?;]/u).pop() ?? '').replace(/\s+/gu, '').replace(/[其吉]他/gu, '');

/** `before`: the normalized text right before the phrase; `phrase`: what matched; `after`: what follows it, where the user may own up to it. */
export function someoneElses(before: string, phrase: string, after = ''): boolean {
  const whose = theirs(before, phrase), rest = after.slice(0, 40);
  if (whose === 'asked') return quietAboutMe(rest);
  return whose && !finds(ADMITS, rest);
}

/** 'asked': somebody asks or supposes it about the user (quietAboutMe). */
function theirs(before: string, phrase: string): boolean | 'asked' {
  const clause = clauseOf(before);
  if (finds(I_SAID, clause)) return false;
  if (finds(ASKED, clause)) return 'asked';
  const own = phrase.startsWith('我') ? clause : finds(OWN_I, clause) ? clause.replace(OWN_I, '') : null;
  if (own !== null) {
    if (finds(I_AM_WHY, own)) return true;
    // The one spoken to is not the one who wants it: "妈妈我想死"; "朋友说妈妈我想死" is still the friend's.
    let told = own;
    while (finds(CALLED, told)) told = told.replace(CALLED, '');
    if (finds(I_SAID, told)) return false;
    if (finds(SAYS, told)) {
      const said = told.replace(NOT_THE_ONE, '').replace(TOLD_KIN, '');
      if (between(said, ANY_OF_THEM) !== null) return true;
      return between(said, ANY_SPEAKER) !== null && 'asked';
    }
    const by = between(told, ANY_PERSON);
    if (by !== null && finds(SO_MUCH, by)) return true;
    const work = between(told, ANY_WORK);
    return work !== null && !work.includes('我') && !finds(WATCHED, told);
  }
  if (phrase.startsWith('好') && finds(CALLED_KIN, clause)) return false;
  if (finds(PLAINLY_THEIRS, clause) || finds(THEY_SAID, clause) || (finds(NOT_WANT_LIVE, phrase) && finds(SAID_TO_HER, clause))) return true;
  const about = clause.replace(NOT_THE_ONE, '');
  const words = between(about, ANY_OF_THEM);
  if (words === null) return false;
  if (finds(SAYS, words) || finds(ASKS_ME, words)) return true;
  return !words.includes('我') && !finds(LEFT_ME, words) && !finds(WATCHED, about);
}

const EN_KIN = '(?:friend|classmate|roommate|coworker|colleague|student|teacher|therapist|doctor|counsell?or|boss|neighbou?r|kid|son|daughter|mom|mum|mother|dad|father|sister|brother|cousin|uncle|aunt|grandma|grandmother|grandpa|grandfather|boyfriend|girlfriend|bf|gf|husband|wife|ex|girl|guy|boy|patient|client|follower|streamer)s?';
const EN_THEY = `(?:\\b(?:he|she|they|someone|somebody)\\b|\\b(?:my|his|her|their|our|a|the|this|that|some|one of my)\\s+(?:(?:best|old|close|online|little|big|older|younger|good|school)\\s+){0,2}${EN_KIN}\\b)`;
/** "my friend has｜suicidal thoughts", "she told me she is｜thinking about suicide". Not "she makes me", "my friend left and I'm". */
const EN_THEIRS = new RegExp(`${EN_THEY}(?:'s|\\s+(?:is|are|was|were|has|had|have|been|keeps?|kept|started|having|talk(?:s|ed|ing)?|about|of|said|says|told me|texted me|feels?|feeling|always|often|also|still|might|may|be|wants?|wanted|to|he|she|they|that|really|just|now))*\\s*$`, 'u');
/** "my therapist asked if｜I want to", "my teacher thinks｜I want to". */
const EN_ASKS = new RegExp(`${EN_THEY}\\s+(?:(?:is|was|are|were|just|always|once|keeps?)\\s+)*(?:asks?|asked|asking|wonders?|wondered|thinks?|thought|worries|worried|afraid|scared|suspects?|assumes?|assumed)\\s+(?:me\\s+)?(?:(?:if|whether|that)\\s+)?(?:i(?:'m|'ve)?\\s+)?(?:(?:am|was|have|had|ever|been|still|really|wan(?:t|ted|na)|to|going|gonna|thinking|about|of|planning|feel|feeling|having)\\s+)*$`, 'u');
const EN_LEFT_THERE = /^[\s?.!,…]*(?:(?:yesterday|today|again|last night)[\s?.!]*)?$/u;
const EN_SAYS_NO = /^[\s,.?!]*(?:(?:and|so) )?(?:i (?:said|told (?:him|her|them)) )?(?:no\b|nope\b|of course not|i'm not|i am not|i don't|i do not)/u;

/** The same for English: `clause` is what stands before the phrase in its clause. */
export function someoneElsesInEnglish(clause: string, phrase: string, after: string): boolean {
  const rest = after.slice(0, 80);
  if (finds(EN_ASKS, clause)) return finds(EN_LEFT_THERE, rest) || (finds(EN_SAYS_NO, rest) && !/\b(?:but|lied|lying|actually|truth)\b/u.test(rest));
  return !/^i\b|\bmy(?:self)?\b/u.test(phrase) && finds(EN_THEIRS, clause);
}
