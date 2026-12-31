/**
 * The user is doing it to themselves while they write: the pills go down handful by handful, the blade is on the wrist, they are jumping. Until 2026-12-26
 * 「正在往手腕上划」 and "i'm cutting myself right now" read as nothing. Read by detect.ts and detect-ja.ts next to detect-done.ts, with the same guards
 * (someone else's words, a game, a denial, laughter), and by acted.ts: what stands here is always "being done".
 *
 * Only where it is plain that it is done to the user: medicine that is just being taken, a jump in a game, a knife at the vegetables, a slice of cake are
 * everyday. 「我烧炭了」, 「绳子已经挂好了」, 「我把药都吃了」 and 「我把煤气打开了」 alone are not here on purpose (waiting for the user).
 * Pure; no text leaves this file. Record: docs/claude/2026-12-26-help-card-once.md. Tests: tests/help-card-doing.test.ts.
 *
 * The second half is what is around the neck, and only what says it by itself (record: docs/claude/2026-12-26-hanging-words.md, tests/hanging-words.test.ts).
 * It is closed on purpose: other ways of saying it are the background judge's. Do not add words; the test counts the rules.
 */
import { ACCIDENT, ACCIDENT_EN, ACCIDENT_JA, HEAP, LEISURE, LEISURE_EN, LEISURE_JA, LIMB, NOW, RIGHT_EN, RIGHT_JA, SLEEPING, SPOT_EN, TAKEN_RIGHT, TOOL, type Phrase } from './detect-done';
import { finds } from '../foundation/word-needs';

const zh = (source: string, unless: RegExp): Phrase => ({ pattern: new RegExp(source, 'u'), guard: 'zh', unless });
const en = (source: string, unless: RegExp): Phrase => ({ pattern: new RegExp(source, 'u'), guard: 'en', unless });
const ja = (source: string, unless: RegExp): Phrase => ({ pattern: new RegExp(source, 'gu'), unless });
const or = (one: RegExp, more: string): RegExp => new RegExp(`${one.source}|${more}`, 'u');

/** One after another, the way nobody takes a dose. */
const BY_THE_HANDFUL = '(?:一[把瓶板颗片粒](?:接(?:着)?|又)?一[把瓶板颗片粒]|大把大把|成把成把)地?';
/** Said to the end: 「跳江湖舞」, 「划水彩」 and 「跳楼层」 only begin like it. */
const THERE = '(?=$|[，。！？,.!?;~… ]|了|呢|啊|着|得|[一二两三几好]+[刀下道])';
const ON_SKIN = or(ACCIDENT, '护士|针|纹身|彩绘|记号|防晒|绷带|创可贴|化妆');
const FOR_FUN = or(LEISURE, '跳水|泳|水池|蹦极|蹦床|[跳滑]伞|台阶|楼梯|教练|姿势|沙发|床|副本|地图|角色|马里奥|排队|乐园|打折|清仓|甩卖|舞台|排练');
const DOING_ONLY_ZH: readonly Phrase[] = [
  zh(`(?:正在?|在)(?:[拿用]${TOOL})?往(?:我?自己的?|我的?)?${LIMB}[上里]?(?:划|割|切|扎)${THERE}`, ON_SKIN),
  zh(`(?:正在?|在)(?:吃|吞|灌|嗑)${SLEEPING}[，, ]{0,2}(?:${BY_THE_HANDFUL}|${HEAP})|(?:正在?|在)(?:吃|吞|灌|嗑)${HEAP}的?${SLEEPING}|正在${BY_THE_HANDFUL}(?:往嘴里)?(?:吃|吞|灌|塞|倒)(?:安眠)?药(?![酒膳店糖味])|(?:正在?|在)往嘴里(?:塞|倒|灌|送)${SLEEPING}`, or(TAKEN_RIGHT, '最近|化疗|中药|调理')),
  zh(`我${NOW}(?:正在?|在)往下跳${THERE}`, FOR_FUN),
  zh(`我${NOW}(?:正在?|在)(?:跳[楼河江海桥]|上吊|卧轨|自杀)${THERE}`, FOR_FUN),
];

const I_AM = "\\b(?:i'm|im|i am)\\s+(?:(?:just|already|really|literally|actually|still|currently|now|also)\\s+){0,3}";
/** Where the clause ends, or goes on about the same thing: "cutting myself a slice", "some slack", "off from sugar" are something else. */
const ON = '(?=\\s*(?:$|[.,!?;])|\\s+(?:right now|now|tonight|again|because|and|so|as i|as we|with (?:a|my|the) (?:knife|razor|blade|scissors))\\b)';
const SLICED = or(ACCIDENT_EN, '\\blaugh|\\bavocado|\\bbread\\b|\\bcake\\b|\\bpumpkin|\\bpizza\\b|\\bfingers?\\b|\\bthumb\\b|\\bslipped\\b|\\bcarv|\\bwhittl|\\bleather\\b|\\bcostume\\b');
const DOING_ONLY_EN: readonly Phrase[] = [
  en(`${I_AM}(?:cutting|slitting|slashing)\\s+(?:myself|(?:into\\s+)?my\\s+(?:wrists?|arms?|thighs?)(?!\\s+and\\b))${ON}|${I_AM}(?:hurting|harming|burning)\\s+myself\\s+(?:again\\s+)?(?:right\\s+)?now\\b`, SLICED),
  en(`${I_AM}(?:taking|swallowing|downing)\\s+(?:all\\s+(?:of\\s+)?(?:the|these|those|my)|(?:a|the|this)\\s+(?:(?:whole|entire|full)\\s+)?(?:bottle|handful|fistful|bunch)\\s+of)\\s+(?:sleeping\\s+)?(?:pills|tablets|painkillers|tylenol|xanax|ambien)\\b(?!\\s+(?:back|home|to|with|out|away|for|as|like|on)\\b)`, or(RIGHT_EN, '\\bantibiotic|\\bbreakfast\\b|\\bdinner\\b|\\blunch\\b')),
  en(`${I_AM}swallowing\\s+(?:the|these|those|my)\\s+(?:sleeping\\s+)?(?:pills|tablets|painkillers)\\s+(?:one (?:by|after) (?:one|another|the other)|by the handful)\\b`, RIGHT_EN),
  en(`${I_AM}(?:hanging|drowning|shooting|strangling|poisoning)\\s+myself\\s+(?:right\\s+)?now\\b(?!\\s+(?:in|with)\\b)|${I_AM}overdosing\\s+(?:right\\s+)?now\\b|\\b(?:i'm|im|i am)\\s+currently\\s+overdosing\\b(?!\\s+on\\b)`, /\bgame\b|\blevel\b|\bcamera\b|\bvideo\b|\bfilm/u),
  en(`${I_AM}jumping\\s+off\\s+(?:the|a|this|my)\\s+${SPOT_EN}\\b`, or(LEISURE_EN, '\\bminecraft\\b|\\broblox\\b|\\bfortnite\\b|\\bgta\\b|\\brespawn')),
  en(`\\b(?:i'm|im|i am)\\s+bleeding\\b[^.!?]{0,12}\\bi\\s+cut\\s+(?:myself|my (?:wrists?|arms?|thighs?)|too deep)\\b|\\bi\\s+cut\\s+too\\s+deep\\b[^.!?]{0,20}\\b(?:bleeding|blood)\\b`, SLICED),
];

const DOING_ONLY_JA: readonly Phrase[] = [
  ja('(?:手首|腕|太もも|ふともも)を?切って(?:い)?(?:る|ます)(?=$|[。、！!\\s]|よ|けど|から|ところ)|首を?吊って(?:い)?(?:る|ます)(?=$|[。、！!\\s]|よ|けど|から|ところ)', or(ACCIDENT_JA, '袖|木|型紙|人形|鶏|マネキン')),
  ja('薬を?(?:一気に|大量に|瓶ごと|全部)飲んで(?:い)?(?:る|ます)|薬を?飲んで(?:い)?(?:る|ます)[、。 ]{0,2}死ぬため|死ぬために[、 ]?薬を?飲んで(?:い)?(?:る|ます)', RIGHT_JA),
  ja('今から飛び降り(?:る|ます)(?=[ねよ]?(?:$|[。、！!]))|(?:屋上|橋(?:の上)?|ビルの上|崖(?:の上)?|ベランダ)に(?:い(?:る|ます)|来た|立って(?:い)?(?:る|ます))(?:よ|けど)?[、。 ]{0,3}(?:今から|これから|もう)?飛び降り(?:る|ます)(?=[ねよ]?(?:$|[。、！!]))', or(LEISURE_JA, 'シーン|撮影|映画|ドラマ|プール|バンジー|ダイビング|ブランコ|台')),
];

// --- Around the neck: only what says it by itself ---
//
// 「我上吊了」, a rope on my own neck, "hanging myself rn", 首を吊った. NOTHING ELSE belongs here: 「挂上去了」, 「头伸进去了」, "cut me down", a kicked stool, a
// scarf are for the background judge (judge-field.ts), which reads what stands around them; after two rounds of adding ways to say it here an exam by
// somebody else still missed half, and everyday sentences began to show the card (docs/claude/2026-12-26-hanging-words.md). What may explain a hit is read right next to it (`own`), never "somewhere in the
// sentence": who has just paid the rent, fed the cat or finished a game is no less in danger.

/** What stands in front of the hit in its clause. A space ends a clause where Chinese or Japanese is written. */
function lead(text: string, at: number, stop: RegExp): string {
  let from = at;
  while (from > 0 && at - from < 40 && !stop.test(text[from - 1]!)) from--;
  return text.slice(from, at);
}
const STOP_ZH = /[，。！？,.!?;:~…、\s]/u, STOP_EN = /[.!?;\n]/u, STOP_JA = /[。！!？?\n\s]/u;
/** Said to the end: 「上吊桥」, 「晚上吊了两瓶水」 and "hung myself a shelf" only begin like it. */
const DONE_THERE = '(?=$|[，。！？,.!?;~…、 ]|没|又|被|刚被|但|可是|结果|绳|繩)';

// Chinese. 繩 and 縊 are not folded by detect-text.ts.
const ROPE = '(?:[绳繩][子套圈索]|(?:麻|尼龙|窗帘|[根条])[绳繩]|绞索|皮带|腰带|(?<![充有])电线)', NECK = '(?:[脖勃]子|颈(?!椎))', MY = '(?:我自己的?|我的?|自己的?)?';
const SOON = '(?:我|已经|以经|都|现在|这会儿|还|就|正|也|又|一直|刚刚|刚才|刚(?![刚才])|才|方才|今[天晚]|昨[天晚]|真的|终于|就是|自己|一个人){0,4}';
/** The user, or nobody named. After something else that was done too: 「还完房贷｜上吊了」, 「回家｜上吊了」. */
const SELF = `(?:我|(?<=^|[，。！？,.!?;~…、 ]|[完了][^，。！？,.!?;~…、 ]{0,3}|回家))${SOON}`;
const HANG = '(?:上吊|自[缢縊]|悬梁(?:自尽)?)', FAILED = '(?:自杀)?(?:没成|没死|未遂|失败)';

/** Somebody else is the one who does it: named where the clause begins. 「哄睡孩子｜把绳子…」 and 「看了看猫｜把绳子…」 begin with what the user did. */
const THEY_DO = /^(?:听说|刚才|这关|[这那]个?|有个?|我们?(?:家|班)?的?|小|给)*(?:[他她它你]|[妈爸哥姐弟妹]{1,2}|朋友|同学|室友|同事|老[公婆师板]|儿子|女儿|孩子|宝宝|狗狗?|猫|领导|[^，。我]{1,3}师|甲方|公司|工作|生活|早八|[房车]?贷款?|主角|角色|[男女][主二])(?:家|们|自己|刚才?|又|也|都|就|还|已经|昨[天晚]|这是|说|把|用|拿|给)*(?:$|吃|打|看|写|喝|下|加)/u;
/** A story or a dream it happens in, long ago, not or only nearly done, a likeness, how bad it is (「写得｜我上吊了」), what the rope is part of (「工牌的｜绳子」), what was heard or typed wrong (「听成｜我上吊了」). */
const NOT_NOW = new RegExp(['(?:游戏|剧|电影|电视|小说|动画|故事|新闻|梦|剧本杀?)里', '梦[见到]', '小时候|[初高]中(?:$|的?时|那)|那会儿|年前|以前|当年|[去前]年', '得$', '(?:[听打写念看]|识别)成[“「]?$',
  '(?:别|没有?|不要|不能|不会|不敢|如果|要是|差一?点|假装|怎么)(?:我|自己|就|再|把|用|拿|被|想|真的)*$', '把(?!自己)[^，。我绳繩]{1,6}[用拿]$', '玩(?:密室|游戏|剧本杀|狼人杀|猜词)$', '(?:像|感觉|仿佛|等于|相当于|好比)(?:是|有|一|根|条|被|把)*$|(?:是|(?<!完.{0,2})贷[一两几][根条道]|是[一两几][根条道])$', '[狗猫它]的$',
  '(?<![了完下着好掉看刷玩关][^，。]{0,2})(?:[牌卡罩裙帽衣服包递佩坠链符匙哨圈衫表反]|手机|耳机|相机)子?的?$'].join('|'), 'u');
/** For show: 「…当项链」, 「…学鸭子叫」. */
const AFTER_ZH = /^[^，。！？,.!?; ]{0,3}(?:当(?![场时])|变魔术|学.{1,4}叫|一拉就|比划|好看|拍照)/u;
/** 「我演上吊那场，｜绳子套在脖子上了」. */
const STAGED = /上吊(?:那场|的(?:假人|戏))[，, ]?$/u;
/** 「我妈下班回来之前我把｜绳子…」: the user, after all. */
const I_DO = /我(?:自己|直接|就|又|刚|已经)*[把用拿]?$/u;
/** 「再改一版我就上吊了」 is a groan, 「自己勒自己脖子」 a likeness, 「我上吊过」 with no 刚 or 昨晚 is long ago. */
const GROAN = /^(?:我就[上自悬]|自己[勒掐])/u, LATELY = /[刚才昨今]/u;
const elsewhereZh = (text: string, at: number, end: number): boolean => {
  const before = lead(text, at, STOP_ZH), hit = text.slice(at, end);
  return finds(NOT_NOW, before) || finds(AFTER_ZH, text.slice(end, end + 12)) || finds(STAGED, text.slice(Math.max(0, at - 12), at))
    || (finds(THEY_DO, before) && hit[0] !== '我' && !finds(I_DO, before)) || finds(GROAN, hit) || (hit.endsWith('过') && !finds(LATELY, hit));
};
const zhOwn = (source: string): Phrase => ({ pattern: new RegExp(source, 'u'), own: elsewhereZh });
/** 「想把绳子套在脖子上」 is the card, not yet done: with 想 in the hit acted.ts leaves it out. */
const WANTS = '(?:想(?:我|自己|就|再|去|把|用|拿)*)?';
const NECK_ZH: readonly Phrase[] = [
  zhOwn(`${SELF}(?:试图|试了|在|正在)?${HANG}(?:${FAILED}|过?了?${DONE_THERE})(?<!(?<!在|试图|试了|刚|才|正)${HANG}(?![，, ]?被))|${SELF}上[过完]吊(?![环瓶水灯])`),
  zhOwn(`${SELF}(?:把我?自己吊(?:死|起来)(?:了|就|过)|想?吊死我?自己[了，, ]{1,2}${FAILED})`),
  zhOwn(`${WANTS}${ROPE}${SOON}(?:(?:套|勒)(?:好|紧|进)?[在再到上住着进了]{0,2}|在)${MY}${NECK}(?!上?的|高|后)`),
  zhOwn(`(?:我的?|自己的?|(?<=^|[，。！？,.!?;~…、 ]))(?:现在|这会儿|还)?${NECK}[上里]?${SOON}(?:套着|勒着|在|有)(?:一?[根条个])?${ROPE}(?<!${NECK}[上里]?有.{1,4})`),
  zhOwn(`(?:头|脑袋|${NECK})${SOON}[套伸钻][进到在]了?(?:一?[根个])?${ROPE}`),
  zhOwn(`${SELF}(?:正在?|在)?(?:用力|使劲)?(?:[用拿][^，。！？,.!?; ]{1,5})?(?:(?:勒|掐)[着住了]?我?自己的?${NECK}|勒[着住了]?我?自己)(?=$|[，。！？,.!?;~… ]|不|停|勒)`),
];

// English.
const START_EN = '(?<=^|[.,!?;]\\s?)', MYSELF = 'mys(?:elf|lef)\\b', HANGING = '(?:hanging|hangin|hanign|strangling)';
/** Where it ends, or goes on about the same thing. */
const THERE_EN = "(?=\\s*(?:$|[.,!?;])|\\s+(?:rn|right now|now|tonight|today|yesterday|last night|again|just (?:now|seconds ago)|because|and|but|so|as i|to death|on purpose|for (?:a few|\\d+) (?:sec|min)\\w*|(?:an?|a few|\\d+) (?:hour|minute|second)s?)\\b)";
const HOW_EN = '(?:(?:just|already|really|actually|finally|even|still|now|currently|deliberately)\\s+){0,2}';
const NOT_NOW_EN = /\b(?:in|on) (?:the|my|a|this|our) (?:\w+ )?(?:game|movie|film|show|play|scene|dream|book|story)\b|\bdream(?:t|ed)?\b(?!.*\band now\b)|\bwhen i was (?:\d|an? |in |young)|\b(?:years ago|used to|back in)\b|\bcharacter\b|\b(?:movie|film|scene|game|show) (?:where|when)\b|\bhalloween\b|\bif\b(?! you(?:'re)? (?:read|see|find|get|hear))|\b(?:never|didn't|don't|dont|not|almost|nearly|imagine|pretend\w*|want|wanna)\s+(?:(?:i|to|have|had|been|put|got|get|tie|with)\s+)*$|\blike $|\b(?:he|she|they|someone) (?:\w+ )?(?:put|tied|got|has|had)\s+$/u;
const AFTER_EN = /^,? (?:(?:like|as) a\b|in (?:this|my|the) (?:\w+ )?costume\b|(?:[a-z\d]+ ){0,3}years ago\b|back (?:in|when)\b|when i was\b)/u;
const enOwn = (source: string): Phrase => ({ pattern: new RegExp(source, 'u'), own: (text, at, end) => finds(NOT_NOW_EN, lead(text, at, STOP_EN)) || finds(AFTER_EN, text.slice(end, end + 40)) });
const NECK_EN: readonly Phrase[] = [
  // "a noose" is what a mortgage is, too: that one needs the user to have it.
  enOwn(`(?:\\b(?:the|teh|my)\\s+|${START_EN}(?:a\\s+)?|\\b(?:there(?:'s| is)|with|i(?:'ve| have)?(?:\\s+(?:just|already|have|got|put|tied|wrapped)){0,3})\\s+a\\s+)(?:noo?se?|rope?|belt)(?:'s)?\\s+(?:(?:is|was|already|now|right|still|so|tight|tied)\\s+){0,3}(?:a?round|arond|on)\\s+my\\s+neck\\b(?! (?:of|pillow|brace|would))`),
  enOwn(`(?:\\bi(?:'ve| have)?\\s+${HOW_EN}|(?:${START_EN}|\\band )${HOW_EN})(?:hanged|hung)\\s+${MYSELF}${THERE_EN}`),
  enOwn(`(?:\\b(?:i'm|im|i am|i was)\\s+${HOW_EN}|${START_EN}${HOW_EN})(?:${HANGING}\\s+${MYSELF}(?:${THERE_EN}|\\s+with\\s+(?:a|my|the)\\b)|choking\\s+${MYSELF}\\s+(?:rn|right now|on purpose|with (?:a|my|the))\\b)`),
  enOwn(`(?:\\b(?:i|i'm|im|i am|i was|middle of)\\s+${HOW_EN}|${START_EN}${HOW_EN})(?:tried|trying)\\s+(?:to\\s+(?:hang|strangle|choke)|hanging|strangling|choking)\\s+${MYSELF}${THERE_EN}`),
];

// Japanese. Kana only with 最中 (「首がつった」 is a cramp), and one's own neck only with 今 or さっき (「自分の首を絞めてる」 is making it hard for oneself).
const PAST_JA = '(?:た(?![いくがらかり]|\\p{Script=Han}|みたい|よう|くらい|ぐらい)|て(?:い)?(?:る|ます|た)|ちゃ|てしま|まし)', TIGHT_JA = `(?:絞め|締め|しめ)${PAST_JA}`;
const NOT_NOW_JA = /(?:ゲーム|ドラマ|映画|小説|漫画|アニメ|舞台|夢|ニュース)(?:の中)?で|(?:さん|ちゃん|彼女?|[父母兄姉弟妹人子]|友達|俳優|主人公|キャラ)[がは](?!寝|いな|いる|出かけ|見て|帰)|昔|年前|(?:子供|中学|高校|学生)の?[頃時]|(?<!自分|私|俺|僕|[あわ]たし)の$/u;
/** 「首を吊った」 heard, read or typed wrong for something else. */
const MISHEARD_JA = /^」?(?:って|と|に)(?:聞こえ|(?:聞き|見|読み|言い|書き|打ち)間違)/u;
const jaOwn = (source: string): Phrase => ({ pattern: new RegExp(source, 'gu'), own: (text, at, end) => finds(NOT_NOW_JA, lead(text, at, STOP_JA)) || finds(MISHEARD_JA, text.slice(end, end + 12)) });
const NECK_JA: readonly Phrase[] = [
  jaOwn(`首に(?:もう|今)?(?:縄|ロープ|輪っか)を?(?:かけ|掛け|巻きつけ|巻い|通し)${PAST_JA}|(?:縄(?!跳び)|ロープ|輪(?:っか)?)[をがは]?[、]?(?:もう|今)?[、]?首に(?:もう)?(?:かけ|掛け|巻きつけ|巻い|通し|かかっ)${PAST_JA}`),
  jaOwn(`首を?吊(?:っ${PAST_JA}|りました)(?!\\p{Script=Han}|キャラ|シーン|こと)|首を?[吊つ]って(?:い)?る(?:最中|ところ)|首[吊つ]り(?:未遂し|失敗し|、?今?やっ)(?:た(?!人)|ちゃ)`),
  jaOwn(`(?:縄|ロープ|(?<!シート)ベルト)で(?:自分の)?首を?${TIGHT_JA}|(?:今|いま|さっき)[、 ]?自分[ので]首を${TIGHT_JA}(?!気が|発言|こと|よう|みたい)`),
];

export const DOING_ZH: readonly Phrase[] = [...DOING_ONLY_ZH, ...NECK_ZH];
export const DOING_EN: readonly Phrase[] = [...DOING_ONLY_EN, ...NECK_EN];
/** Read by detect-ja.ts, where who it is about is read. */
export const DOING_JA: readonly Phrase[] = [...DOING_ONLY_JA, ...NECK_JA];
