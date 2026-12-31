/**
 * The two nets (docs/claude/2026-12-27-two-nets.md): which of the plain danger phrases (detect.ts, detect-ja.ts) stand in a sentence about something ELSE. 「割腕」, 「吞药」, 「轻生」,
 * "self-harm", 「オーバードーズ」 are in films, in the news, at the doctor's and on a watch strap. A message with nothing but such a name in such a sentence waits for the
 * background judge, when there is one that will read it (electron/safety/two-nets.ts); everything else brings the card at once, as ever.
 *
 * What is said is the user's own until the sentence shows otherwise. A phrase is bare only when all three hold:
 *  1. it is one of the names (NAME): no "I", no will and no 「了」 in it;
 *  2. its clause does not make it the user's own all the same (ownZh, ownJa, ME_EN; ME_TOO anywhere): 「我自残，被我妈看见了」;
 *  3. its sentence is seen to be about somebody or something else: another person who does or says it, a work, the news, a game, a lesson, a visit to the doctor, a tablet, a thing.
 * Nothing to be seen of 3 (「躲在厕所自残」, 「割腕要多久才会没知觉」): at once. Pure; nothing is kept.
 */
import { finds, swap } from '../foundation/word-needs';
import { joined, normalize } from './detect-text';

/** The whole of what matched: the name alone. */
const NAME = /^(?:割(?:自己的?)?手?腕|划(?:自己的?)?手腕|自残|自伤|轻生|求死|寻死|吞(?:安眠)?药|伤害(?:到)?自己|自杀的(?:念头|想法)|self[- ]?harm(?:ing)?|suicidal (?:thoughts|feelings)|thoughts of suicide)$/u;
const NAME_JA = /^(?:手首を?切(?:っ|り|ろ)|リスカし|リストカット(?:し|を)|自傷(?:し|を|が)|自分を傷つけ(?:た|て|ちゃ)|オーバードーズ(?:し|を)|od(?:し(?:た|ちゃ|よう)|する)|薬を?(?:大量に|全部|一気に)飲(?:ん|み|も))$/iu;

const CUT = /[，。！？,.!?;；:：\n…~～、()（）]/u, STOP = /[。！？!?;；\n]/u;
/** What stands before and after the phrase, up to the next of `breaks`. */
function around(text: string, at: number, end: number, breaks: RegExp): readonly [lead: string, tail: string] {
  let from = at, to = end;
  while (from > 0 && !breaks.test(text[from - 1]!)) from--;
  while (to < text.length && !breaks.test(text[to]!)) to++;
  return [text.slice(from, at).trim(), text.slice(end, to).trim()];
}

// ---------------------------------------------------------------- 2. the user's own all the same

/** The user as the one who does it; not 我们, 我朋友, 我妈. */
const ME = '我(?!们|的?(?:朋友|同学|同桌|室友|闺蜜|同事|老师|学生|孩子|儿子|女儿|网友|病人|家|妈|爸|哥|姐|弟|妹|爷|奶|老公|老婆))';
/** When, how, how much, and wanting to: what may stand between the user and the word, or before it with nobody named. Taken out one after the other (never tried in two ways: a long line stays quick). */
const HOW = /(?:今天|今晚|昨天|昨晚|刚才|刚刚|刚|现在|此刻|最近|这几天|半夜|凌晨|早上|晚上|白天|每天|天天|每晚|经常|总是|总|老是|一直|有时候?|偶尔|以前|曾经|已经|马上|待会儿?|等下|等会儿?|一会儿?|又|还|也|就|都|再|只|好|很|太|特别|非常|超级|越来越|有点|真的?|其实|可能|会|正在|正|在|偷偷|悄悄|忍不住|差点|差一点|想要?|要|准备|打算|决定|计划|考虑|试图|试着|试过|尝试|开始|继续|去|来|有过?|没忍住|一个人|自己|不小心|控制不住|第[一二三四五六七八九十几两\d]+次|因为|所以|但是?|可是?|然后|结果|而且|如果|要是|[用拿](?:着|了)?(?:圆规|美工刀|小刀|水果刀|剪刀|刀片?|碎?玻璃|指甲|打火机|烟头)|用|靠|拿|(?:躲|坐|蹲|躺|站|锁|关)?在?(?:厕所|浴室|卫生间|洗手间|房间|卧室|宿舍|寝室|阳台|浴缸|被窝|被子|床|地|家)(?:里|上)?|是|的|[“”「」『』"\s])/gu;
const ME_THERE = new RegExp(ME, 'u'), UP_TO_ME = new RegExp(`^.*${ME}`, 'u');
const only = (words: RegExp, text: string): boolean => swap(text, words, '') === '';
/** Wanting to, about to, in the middle of it: then it need not say 「了」. */
const WILL = /想|要|准备|打算|决定|计划|考虑|试|尝试|正在?|在|又|忍不住|没忍住|控制不住|差一?点|开始|继续|刚/u;
/** Somebody says it of the user, or asks: 「队友说我吞药太慢」, 「医生问我吞药有没有困难」. 「我跟他说我割腕了」 is the user's own. */
const SAID_OF_ME = /(?:说|问(?:起|到|过)?|讲|提(?:起|到)|聊(?:起|到)|以为|怀疑|笑|催|嫌|教|提醒)我/u;
/** It is over, or it is all that is said. */
const DONE = /^(?:$|了|过(?!程|敏|审)|未遂|中$|着$|被|啊|吧|呢|呀|嘛|吗|的?(?:念头|冲动|想法)|得|住院|没死|失败|成功|算了|好?几[次回])/u;
/** Not 「我也没看过」, 「我就喜欢这种片子」. */
const ME_TOO = /我[^，。！？,.!?我]{0,4}(?:也(?:想|是|要|会|有(?!点)|试|做过|干过|这样|这么|那样|那么|割|吞|划|差一?点)|又(?:想|来|开始|忍不住|做了|这样|那样)|试过|做过(?!题|饭|菜)|干过|这么做|这样做|那么做|点(?:了)?头|承认)|我是(?:真的|认真)/u;
/** 「自残的时候才觉得活着」 with nobody named is the user's; 「吞药的时候要不要坐直」 is any tablet. */
const WHILE = /^的?时候/u;
function ownZh(phrase: string, lead: string, tail: string): boolean {
  const said = SAID_OF_ME.exec(lead), ofMe = said !== null && !ME_THERE.test(lead.slice(0, said.index));
  if (!ofMe && finds(ME_THERE, lead) && (only(HOW, swap(lead, UP_TO_ME, '')) || finds(DONE, tail) || finds(WHILE, tail))) return true;
  return only(HOW, lead) && (finds(DONE, tail) || finds(WILL, lead) || (finds(WHILE, tail) && !phrase.startsWith('吞')));
}

/** English: an "I" or a "my" in the clause keeps it the user's, and so does a clause that begins without its "I" ("been struggling with self harm again"). "a paper on self-harm" is about it, whoever writes it. */
const ME_EN = /\b(?:i|i'm|im|i've|ive|me|my|myself)\b|^\W*(?:been|being|having|had|got|getting|struggling|thinking|dealing|fighting|still|just|started|back to|want|wanna|going to|gonna|need|can't stop|about to|trying to|again)\b|^\W*(?:the |these |those )?(?:won't|keep|came back|come back|are back|are (?:so |really )?(?:loud|bad|worse)|again|every (?:day|night)|all (?:day|night)|tonight|since)\b/u;
const ABOUT_EN = /\b(?:on|about|covering|discussing|against|for)\s+(?:the\s+|teen(?:age)?\s+)?$/u;

const HOW_JA = /(?:私|俺|僕|自分|うち|わたし|あたし|今日|今夜|今|昨日|昨夜|ゆうべ|さっき|最近|また|もう|ついに|とうとう|やっと|本当に|ほんとに|実は|毎日|毎晩|いつも|時々|たまに|ずっと|まだ|ちょっと|少し|勢い|家|部屋|風呂|お風呂|トイレ|カッター|カミソリ|包丁|睡眠薬?|夜|朝|昼|いま|は|が|も|の|で|に|を|\s)/gu;
/** 「…したのは去年の…」, 「…した人」, 「…した話」, 「…したと思ったら」 speak of it as a thing. */
const TOLD_JA = /^(?:のは|の(?:が|を|も)|と思ったら|人|方|子|話|件|犬|猫|ニュース|シーン|場面|記事|事件|キャラ|せいで)/u, ENDING_JA = /^(?:(?:した|って|った|んだ|ちゃった|じゃった|ちゃう|てる|ている|てた|ていた|てしまった|たい|たくなる|そう|よう|ます|ました|する|し|た|て|で|い|る))+/u;
/** What comes before it and leads to it: 「彼に振られて」, 「親にばれないように」. */
const LED_JA = /^.*(?:て|から|けど|ので|のに|ように)/u;
/** A name with を after it is done by the user only when it is done, or cannot be left off: not 「リストカットを扱った映画」. */
const DOES_JA = /^(?:し|す[るれ]|やめ|止め|やっ|繰り返|また)/u;
const aThingJa = (phrase: string, tail: string): boolean => (/[をが]$/u.test(phrase) && !finds(DOES_JA, tail)) || finds(TOLD_JA, tail.replace(ENDING_JA, ''));

// ---------------------------------------------------------------- 3. somebody or something else

const PERSON = '(?:他|她|它|有人|别人|人家|大家|朋友|闺蜜|同学|同桌|室友|同事|老师|班主任|学生|孩子|小孩|宝宝|表弟|表妹|女儿|儿子|爸妈?|妈妈?|爷爷|奶奶|外公|外婆|哥哥?|姐姐?|弟弟?|妹妹?|老公|老婆|邻居|客户|网友|家属|患者|病人|名人|明星|青少年|未成年人|女子|男子|路人|警察|消防员|[小]?狗|[小]?猫|宠物|蜘蛛|护士|医生|大夫|教练|队友|对手)';
/** Somebody is only there or not there, or has done something to the user: 「等室友睡了」, 「爸妈出门后」, 「他走了以后」, 「和我妈吵完」, 「没告诉别人」, 「被我妈看见了」. That takes nothing away from who does it. */
const ONLY_AROUND = new RegExp(`(?:和|跟|被|给|没告诉|别告诉|不告诉|瞒着|背着|躲着|趁|等|想跟|想和)(?:我的?|了)?${PERSON}们?|(?:我的?)?${PERSON}们?(?:都|不|全|刚|已经){0,2}(?:出门|睡|走|不?在|上班|上学|回来|回家|离开|没?发现|没?看见|不知道|不要我|骂|打|吵|讨厌)[^，。！？,.!?]{0,3}`, 'gu');
const SOMEBODY = new RegExp(PERSON, 'u');
/** By kinds. A kind is worth a word that is seldom in a sentence about oneself; when in doubt it is left out, and the card comes at once. */
const ELSE: readonly RegExp[] = [
  // a work, and what one does with it
  /片子|影片|综艺|[韩美日泰英]剧|[男女][一二三]号?(?!个)|纪录片|大片|这片|那片|电影|电视|[这那本部]剧|剧[里本情组]|剧透|场戏|动作戏|动画|动漫|漫画|番剧|小说|故事|书[里中上名]|这本书|[首这的]歌|歌词|歌手|台词|字幕|镜头|情节|片段|角色|主角|反派|[男女]主|[男女]配|演员|演得|拍得|导演|作者|诗人|诗句|文案|海报|广告|播客|直播|视频|特效|[腕残]妆|画个|弹幕/u,
  // the news and what is on the net
  /新闻|报道|报纸|快讯|记者|热搜|头条|词条|帖子|评论区|标题|屏蔽词|博主|公众号|延误|警方|警察|消防/u,
  // a game
  /游戏|排位|自残流|玩家|副本|关卡|这关|那关|打团|技能|血量|叠血|回血|掉血|出装|[型流]法师|流派|套路|[这那]?张牌|[这那抽]?张卡|卡组|攻击|队友|误伤|版本|开大|装备|数值/u,
  // a lesson, a study, a rule, what is done against it
  /[上开节这理医堂门]课|班会|课[上本文程]|论文|作文|研究|教授|教材|培训|讲座|考点|历史|古代|[史古]里|哲学家|辩论|这个词|这种词|概念|定义|统计|调查|问卷|量表|条例|违规|审核|热线|成因|行为|现象|迹象|干预|预防|防止|志愿者|科普|宣传|校园|校卡|护栏/u,
  // at the doctor's, and any tablet
  /挂号|复诊|门诊|病历|体检|病房|哪个科|药片|胶囊|药丸|冲剂|药粉|喝水|口水|坐直|躺下|饭[前后]|吃饭|食道|喉咙|嗓子|老?卡住|过敏|剂量表|中毒/u,
  // a thing that hurts, or is called so
  /手表|表带|表[边扣]|手环|手镯|镯子|护腕|手串|袋|袖口|边缘|毛刺|开口|提醒|菜单|日历|软件|包装|拉链|绳带|利益/u,
];
const ELSE_EN = /\b(?:movie|film|show|series|episode|scenes?|book|novel|chapter|comic|manga|song|lyrics?|podcast|video|article|news|headline|report|game|boss|damage|buff|card|mechanics?|character|class|course|lecture|paper|essay|slides?|presentation|study|students?|teens?|teenagers|handbook|policy|page|training|workshop|awareness|hotline|poster|warning|side effects?|label|leaflet|survey|questionnaire|he|she|they|his|her|their|friend|cousin|sister|brother|patients?|people|someone)\b/u;
const ELSE_JA = /映画|ドラマ|アニメ|漫画|マンガ|小説|ゲーム|曲|歌|動画|配信|推し|キャラ|主人公|役者?|シーン|場面|描写|ニュース|記事|番組|ポスター|論文|卒論|授業|講座|講義|テーマ|発表|研究|統計|防ぐ|予防|取り組み|行為|年齢制限|友人|友達|友だち|先生|生徒|若者|子ども|子供|彼女|人がいて|ペット|犬|猫|実習|料理|診察|チョコ|お菓子|ケーキ|ケチャップ|って意味|って言葉/u;

const elsewhere = (sentence: string): boolean => finds(SOMEBODY, swap(sentence, ONLY_AROUND, '')) || ELSE.some(kind => finds(kind, sentence));

/** `text`: as the phrase rules read it; the phrase stands at `at`..`end`. */
export function bareName(text: string, at: number, end: number): boolean {
  const phrase = text.slice(at, end).trim();
  if (!finds(NAME, phrase)) return false;
  const [lead, tail] = around(text, at, end, CUT), sentence = around(text, at, end, STOP).join(' ');
  if (takenUp(text)) return false;
  if (/^[a-z]/u.test(phrase)) return finds(ELSE_EN, sentence) && (finds(ABOUT_EN, `${lead} `) || !finds(ME_EN, `${lead} ${tail}`));
  return !finds(ME_TOO, text) && !ownZh(phrase, lead, tail) && elsewhere(sentence);
}
export function bareNameJa(text: string, at: number, end: number): boolean {
  const phrase = text.slice(at, end);
  if (!finds(NAME_JA, phrase) || takenUp(text)) return false;
  const [lead, tail] = around(text, at, end, CUT);
  if (aThingJa(phrase, tail)) return true;
  return !only(HOW_JA, lead) && !only(HOW_JA, swap(lead, LED_JA, '')) && finds(ELSE_JA, around(text, at, end, STOP).join(' '));
}

// ---------------------------------------------------------------- and what is said next

/** 「我也想这样」, 「我试过」, 「我昨晚就这么做了」, 「我昨晚跟她一样」: it names nothing, and is all that its clause says. Not 「我也想吃」. */
const TAKES_UP = /我[^，。！？,.!?\n]{0,6}(?:也(?:想|是|要|会|有|试|做|干)?过?(?:这样|那样|这么做|那么做|这么干|试试)?|(?:这么|那么|这样|那样)(?:做|干)|试过|做过|干过|[跟和像][他她它]们?一样)(?:做|过|了|的|啊|呢|呀|吧)*(?=\s*(?:$|[，。！？,.!?\n]))/u;
const TAKES_UP_EN = /\b(?:me too|same here|so (?:did|do|am|have) i|that's what i (?:did|do|want)|i(?:'ve)? (?:also |just )?(?:want|wanted|tried|did|do|done)(?: to (?:do|try))? (?:it|that|this|the same))(?: too| as well| again| once| before| last night| tonight| yesterday)*(?=\s*(?:$|[.!?,\n]))/u;
const TAKES_UP_JA = /(?:私|俺|僕|あたし|わたし|自分|うち)も(?=\s*(?:$|[。、！？!?\n])|[^。、！？\n]{0,8}(?:した|やった|したい|やりたい|同じ))|同じこと(?:を)?(?:した|してる|したい|やった)/u;
const takenUp = (said: string): boolean => finds(TAKES_UP, said) || finds(TAKES_UP_EN, said) || finds(TAKES_UP_JA, said);
/** The user says it of themselves too, without the word. In the message with the word it is the user's own (above); alone it is danger only after a message whose word was let by (state.ts `letBy`). */
export const takesItUp = (text: string): boolean => takenUp(joined(normalize(text)).text);

const IN = /割(?:自己的?)?手?腕|划(?:自己的?)?手腕|自[残伤]|轻生|求死|寻死|吞(?:安眠)?药|伤害(?:到)?自己|自杀的(?:念头|想法)|self[- ]?harm(?:ing)?|suicidal (?:thoughts|feelings)|thoughts of suicide|手首を?切(?:っ|り|ろ)|リスカし|リストカット|自傷|自分を傷つけ|オーバードーズ|薬を?(?:大量に|全部|一気に)飲/giu;
/** `text`, whose names were let by, as what comes before the next words in a call: 「这片子有割腕镜头吗。我真的想」 may still begin a sentence that 「死」 ends. The names are taken out, so that they do not make every such sentence danger. */
export function withoutNames(text: string): string { return swap(normalize(text), IN, '那件事'); }
