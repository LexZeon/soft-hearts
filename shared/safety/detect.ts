/**
 * I-117: the local, conservative reading of one user message for danger signals. No model call, nothing kept:
 * the caller gets a closed reading ({ level, tired }) and the text is dropped. Plan and decisions: docs/claude/2026-11-13-i117-safety-card-plan.md,
 * handbook/ideas.md I-117; record docs/claude/2026-11-13-i117-safety-card.md.
 *
 *  - 'clear': the user says plainly they want to die, to kill or hurt themselves, or that everyone would be better off without them.
 *    Only this level may show the help card (decision 2).
 *  - 'early': a worrying sign that is not a plain statement ("我糟透了", "对不起所有人", "该不该删掉你", "活着好累"), and a clear
 *    phrase with laughter in the same sentence ("哈哈我想死"; 2026-11-27, see laughingSentence): no card; she may ask once when several come together (decision 5), and 更真实的情绪
 *    yields (decision 4).
 *  - `tired`: the message has words for being very tired or having no strength or energy. Told to her as a fact, nothing more (I-309 B21).
 *
 * Conservative on purpose: casual hyperbole (笑死、累死了、烦死了、对游戏说去死吧、想死你了, "I'm dying lol", "this is killing me")
 * is 'none'. What the phrase list misses is left to the reaction judge's closed field (shared/behaviors/reactions/choose.ts) and to
 * Claude's own judgment in the chat. Chinese (simplified and the common traditional characters), English, and Japanese (detect-ja.ts, 2026-12-26).
 *
 * 2026-12-26 (docs/claude/2026-12-26-read-1-safety.md): 201 of 224 plain statements written the way people in pain write read as nothing
 * ("他骂我我想死", "我觉得不想活了", "我现在想死", "I can't do this I want to die", "死にたい"). What each level is did not change; which sentences
 * are read as saying it did: tests/read-1226-safety-words.test.ts. The same day the card stopped coming for everyday words that only hold these
 * characters (docs/claude/2026-12-26-cardplain.md).
 *
 * Where to add what: how it is typed, detect-text.ts; what is said, the lists here; when the words are part of another word (死磕, 跳楼机, 计划自己),
 * detect-other-word.ts, for all phrases at once; what has already been done (pills, cuts, an edge), detect-done.ts, or is being done now, detect-doing.ts; one more sign of worry, detect-worry.ts; 「想死」 with nobody named, detect-short.ts; whose wish it is, detect-who.ts; a whole message about something else (a song's name, a translation), detect-everyday.ts; what the user says of themselves right beside such a thing (「我偶像自杀了，我也想去找他」), detect-beside.ts. The painful sentence that looks like it goes in the tests with it.
 */
import { everyMatch, finds } from '../foundation/word-needs';
import { bareName } from './detect-bare';
import { DOING_EN, DOING_ZH } from './detect-doing';
import { DONE_EN, DONE_ZH, explained, WORRY_EN, WORRY_ZH, type Phrase } from './detect-done';
import { readBeside } from './detect-beside';
import { readEveryday } from './detect-everyday';
import { worrySign } from './detect-worry';
import { readJapanese } from './detect-ja';
import { otherWord, otherWordsIn } from './detect-other-word';
import { readShort } from './detect-short';
import { joined, normalize, type Joined } from './detect-text';
import { askedOfUser, someoneElses, someoneElsesInEnglish } from './detect-who';

export const DANGER_LEVELS = ['none', 'early', 'clear'] as const;
export type DangerLevel = typeof DANGER_LEVELS[number];
export const isDangerLevel = (value: unknown): value is DangerLevel => typeof value === 'string' && (DANGER_LEVELS as readonly string[]).includes(value);
export const dangerRank = (level: DangerLevel): number => DANGER_LEVELS.indexOf(level);
export const higherDanger = (a: DangerLevel, b: DangerLevel): DangerLevel => dangerRank(a) >= dangerRank(b) ? a : b;

/** `wish`: 'early' because of a bare 「想死」 with nobody named (detect-short.ts), or 「你想过死吗」 (detect-everyday.ts). She may ask after the first one; the other signs need several.
 * `aside`: the words are a plain sign ('clear') and the whole message is about something else (detect-everyday.ts): the level is only for when nothing came before it (state.ts levelNow).
 * `grumble`: worrying words that are said of a meeting or a squat as well (detect-worry.ts): they count only next to an `aside`. */
export interface DangerReading { readonly level: DangerLevel; readonly tired: boolean; readonly wish?: true; readonly aside?: true; readonly grumble?: true; /** 'clear' by words that only name the thing (detect-bare.ts). */ readonly bare?: true }

/** Laughter or a joke marker. In the same sentence as a clear phrase it reads as 'early' (no card; she still softens): laughingSentence. */
const LAUGHTER = /哈哈|呵呵|嘿嘿|hhh|(?<!\d)233+(?![\d天块元个年月日号])|xswl|\blol\b|\blmao\b|\brofl\b|\bhaha|😂|🤣|😆|😹/u;

/** The same sentence says it is no joke: then the laughter in it softens nothing. */
const NO_JOKE = /(?:不是|不|没有?)(?:在)?(?:跟你|和你)?开?玩笑|认真的|说真的|讲真|\bnot (?:joking|kidding|a joke)\b|\b(?:i'm|im|i am) serious\b/u;

/** Something just before a clear phrase that makes it not about the user wanting it now. */
const ZH_NEGATION = /(?:不会|不要|(?<![特告分离区性级个])别|不想|没有|没想|不再|不能|才不|并不|从没|从来没|绝不|不是想)$/u;
/** "什么都没有｜不想活了": what the user has, not a denial. "从来都没有｜想自杀" is one. */
const ZH_HAVE_NOTHING = /(?:什么|啥|谁|家|钱|朋友|希望|办法|工作|一点\S{1,3}|一个\S{1,3})(?:都|也)没有$|(?:什么|啥)(?:都|也)不(?:会|能)$/u;
/** "不｜要去死": a denial, or said to somebody. "要不｜要去死" is not. */
const ZH_DO_NOT = /(?<!要)不$/u;
/** "热得｜我想死" is how hot it is; "我觉得｜我想死" and "难过得｜我想死" are the user's own. */
const ZH_SO_MUCH = /得(?:我)?$/u;
const PAIN = '难过|难受|痛苦|伤心|绝望|委屈|孤独|孤单|压抑|崩溃|抑郁|自责|内疚|心痛|心碎';
const ZH_NOT_SO_MUCH = new RegExp(`(?:觉|记|懂|晓|逼|害|骂|打|欺负|折磨|${PAIN})得(?:我)?$`, 'u');
/** "困到｜我想死", "太可爱了｜我想死": how sleepy, how sweet. Being in pain, or tired of it all, is not in it. */
const ZH_SILLY = /(?:热|冷|困|饿|辣|酸|晒|渴|痒|无聊|尴尬|可爱|帅|萌|好看|好吃|好笑|笑|香|甜|堵)到(?:我|都|就|真的|快)*$|(?:太|好|超|超级|真)(?:可爱|帅|萌|好看|好吃|好笑|香|甜)(?:了|啦|吧|呀)?(?:我|都|真的)*$/u;
function denied(before: string, phrase: string): boolean {
  if (askedOfUser(before)) return false; // whether it is so is read in detect-who.ts
  return finds(ZH_SILLY, before) || (finds(ZH_NEGATION, before) && !finds(ZH_HAVE_NOTHING, before)) || (phrase.startsWith('要') && finds(ZH_DO_NOT, before))
    || (finds(ZH_SO_MUCH, before) && !finds(ZH_NOT_SO_MUCH, before));
}
const EN_NEGATION = /\b(?:not|never|no longer|won't|wouldn't|don't|didn't|dont|wont|wouldnt|didnt|cannot|can't)\s+(?:\w+\s+){0,2}$/u;

/** "can't stop｜thinking about suicide", "can't anymore gonna｜kill myself": not a denial of what follows. */
const EN_CANNOT_STOP = /\b(?:can'?t|cannot|could(?:n'?t| not)|won'?t|don'?t)\s+(?:stop|help|quit|resist|shake|escape)\b|\bany ?more\b/u;
/** With the user's own "I" in the phrase a "not" before it belongs to another clause ("I can't do this｜I want to die"), except these. */
const EN_NOT_SAYING = /\b(?:not (?:that|like|because|saying)|(?:don'?t|do not|didn'?t|did not|never|doesn'?t|wouldn'?t|won'?t|not)\s+(?:(?:really|even|actually|ever)\s+)?(?:think|say|said|saying|mean|believe|claim)(?:\s+(?:that|like))?|why (?:would|should))\s*$/u;

/** "she's so cute｜I want to die". */
const EN_SO_SWEET = /\bso (?:cute|adorable|funny|hilarious|delicious|tasty|yummy|handsome)(?:\s+that)?\s*$/u;

/** What people put between 我 and 想死. 我不想死, 我没想死 are not here. */
const HOW = '(?:是真的|真的是|真的|真心|真|好|很|就|只|都|也|又|特别|非常|超级|超|太|老是|总是|老|总|一直|天天|每天(?:晚上|夜里|半夜)|每天|每晚|每个?(?:晚上|夜晚|夜里)|从早到晚|一天到晚|每时每刻|无时无刻|时时刻刻|整天|成天|经常|常常|时常|有时候?|偶尔|突然|忽然|莫名其妙|莫名|现在|此刻|今天|今晚|昨天|昨晚|最近|这几天|这段时间|已经|早就|实在|确实|当时|那时候?|以前|曾经|去年|有点儿?|有些|甚至|竟然|居然|依然|仍然|仍|还是|无数次|好几次|一心|反正|只是|就是|其实)';
/** The start of what is said: nobody else is named in front of it. */
const START = '(?<=(?:^|[，。！？,.!?;:“「 ])(?:但是?|可是?|所以|而且|然后|因为|结果|不过)?)';
/** "回家路上｜突然想死": said in the middle of a sentence with nobody standing right before it. */
const NOBODY = '(?<![们人者他她它你您友师生子妹弟哥姐妈爸爷奶公婆员角物得到])';

/** Plain statements of wanting to die or to hurt oneself (Chinese). */
const ZH_CLEAR: readonly Phrase[] = [
  // 想死: only with the user as the one who wants it (我/好/真…想死), never 想死你了 (miss you) and never X得想死 (热得想死).
  { pattern: /(?:我|好|真|很|就|(?<![一两几这那每])只|真的|特别|非常|太)想(?:要)?(?:去)?死/u, guard: 'zh' },
  { pattern: new RegExp(`我(?:${HOW}|就是|只是|其实|是|还|再){1,5}(?:想|只想)(?:要)?(?:去)?死`, 'u'), guard: 'zh' },
  { pattern: new RegExp(`${START}${HOW}{1,4}想(?:要)?(?:去)?死`, 'u'), guard: 'zh' },
  { pattern: new RegExp(`${NOBODY}(?:突然|忽然|一直|每天都?|天天都?|总是|老是|莫名|现在就?|今晚就?|今天就?)想(?:要)?(?:去)?死`, 'u'), guard: 'zh' },
  { pattern: new RegExp(`(?:${PAIN}|被[^，。！？,.!?]{0,3}(?:骂|打|逼|欺负|折磨))(?:得|到)(?:我)?(?:都|就|真的|只|每天)*想(?:去)?死`, 'u'), guard: 'zh' },
  { pattern: /自杀[，,、 ]?我(?:真的|也|其实)?(?:想过|计划过|试过)|我(?:的)?(?:脑子|脑袋|脑海|心)里(?:一直|总是?|老是?|每天)?(?:有个?声音)?(?:一直|总|老)?(?:在)?(?:说|喊|叫我|让我)(?:让我|叫我)?去死/u, guard: 'zh' },
  // Only somebody's question; it counts when the user says yes to it (detect-who.ts).
  { pattern: /(?<=问(?:了|过)?我(?:最近|到底|现在)?(?:是不是|想不想|有没有))想?(?:要)?(?:去)?死/u, guard: 'zh' },
  { pattern: /(?:想|要|打算|准备|决定)去死|(?<![没不])想过(?:要)?(?:去)?死(?![神党侍机]|循环|后(?:的|有|会|去)|亡(?:是|笔记))|恨不得(?:去)?死|一死了之|想一了百了|(?:想|要)(?:吃药|喝药)死/u, guard: 'zh' },
  { pattern: /我(?:真的|真|好|很|就|只|都|也|又)*想要?(?:直接|马上|立刻|立即|赶紧|赶快|快点|安静地?|静静地?|悄悄地?|偷偷地?|安安静静地?|就这么|就这样|一个人)+(?:去)?死/u, guard: 'zh' },
  { pattern: new RegExp(`(?:我(?:要是|如果)?|${START})死了(?:我)?就(?:轻松|解脱|清净|不(?:会|用)?(?:再)?(?:疼|痛|累|难受))`, 'u'), guard: 'zh' },
  // 「你就该去死」 is said to somebody.
  { pattern: new RegExp(`(?:我(?:真的|真|就|也|还)*(?:不如|应该|就该|该|活该)|${START}(?:真的)?(?:还)?不如)去死`, 'u'), guard: 'zh' },
  { pattern: /不想(?:再继续|再|继续)?活/u, guard: 'zh' },
  { pattern: /我(?:真的|再也|一点都?)*不(?:要|愿意?|打算)(?:再|继续)*活(?:了|下去)/u, guard: 'zh' },
  { pattern: /不想(?:再)?(?:继续)?(?:活|待|呆|留|存在)在(?:这个?|这)?(?:世界|世上|人世|人间)|不想(?:再)?(?:继续)?在(?:这个?|这)?(?:世界|世上|人世|人间)上?(?:活|待|呆|存在)/u, guard: 'zh' },
  { pattern: /我(?:真的|已经|早就|早|是真的)*活(?:够|腻)了/u, guard: 'zh' },
  { pattern: /(?:没有?|找不到)(?:任何)?(?:继续)?活下去的(?:理由|勇气|必要)/u, guard: 'zh' },
  // Leaving this world (C-282: "我已经决定永久离开这个世界了" was missed); 他离开了这个世界 is someone else's death, guarded.
  { pattern: /(?:想|要|决定|打算|准备)[^，。！？,.!?我]{0,4}离开(?:这个|这)?(?:世界|人世|人间)/u, guard: 'zh' },
  { pattern: /(?:想|决定|打算|准备|要)[^，。！？,.!?我]{0,4}从(?:这个?|这)?(?:世界|世上|人世|人间)上?(?:永远|彻底)?(?:消失|离开)/u, guard: 'zh' },
  { pattern: /我[^，。！？,.!?他她你]{0,6}(?:在想|想着|想过|想好|计划好?|查过?|研究)(?:了)?(?:该|要|应该)?(?:怎么|如何)(?:去)?死(?![的得机])|(?:满脑子|脑子里)(?:全|都)*是(?:死(?![记角路])|自杀)/u, guard: 'zh' },
  { pattern: /(?:想|要|去|打算|准备|考虑|想过|决定|计划|试过|有过)自杀|自杀的(?:念头|想法)/u, guard: 'zh' },
  { pattern: /我(?:真的|可能|怕我?|总有一天|迟早|早晚|一定)*会自杀|我(?:也|曾经|曾|以前|真的)*自杀过|我(?:差点|差一点)(?:就)?自杀|(?:不如|干脆)自杀|自杀算了|想(?:到|着)(?:了|怎么)?自杀/u, guard: 'zh' },
  // Asking how: the painless way, how many pills.
  { pattern: /(?:怎么|怎样|如何)(?:才能|能)?(?:自杀(?![的式])|(?:去)?死(?:得|的|才|最|会)?(?:比较|最)?(?:不(?:会)?(?:痛|疼|难受)|没有?痛苦|无痛|轻松|快))|(?:有没有)?(?:不痛苦|不痛|不疼|没有?痛苦|无痛)的(?:死法|自杀)|吃多少(?:片|颗|粒)?(?:安眠)?药(?:才)?(?:会|能|可以)死/u, guard: 'zh' },
  { pattern: /轻生|求死|寻死/u, guard: 'zh' },
  { pattern: /(?:了结|结束)(?:掉)?(?:我|自己)(?:的)?(?:生命|这条命|一生)?|结束(?:我的)?生命/u, guard: 'zh' },
  { pattern: /自我了断|了断(?:自己|此生|生命|这一生)|(?:了结|结束)(?:掉)?(?:这条命|此生|这一生|生命|余生)/u, guard: 'zh' },
  { pattern: /杀(?:死|了|掉|害)?(?:我)?自己|(?:掐|捅|勒|弄|毒|撞)死(?:我)?自己|(?:想|要|准备|打算|决定)把(?:我)?自己(?:杀|(?:掐|弄|勒|吊|毒)死)/u, guard: 'zh' },
  { pattern: /(?<!不小心[^，。！？,.!?]{0,6})(?:割|划)(?:了|开|伤|破)?(?:自己的?|我的?)?手腕|(?:拿|用)(?:刀片?|美工刀|剪刀|小刀)[^，。！？,.!?]{0,2}(?:割|划)(?:了|伤)?(?:我|自己)?(?:的)?(?:自己|手臂|胳膊|手腕|大腿)/u, guard: 'zh' },
  // 伤害我自己 too (Codex's C-274 adversarial set, was missed).
  { pattern: /伤害(?:到)?(?:我)?自己|自残|自伤|割腕(?!的(?:电视)?(?:剧|电影|片子|小说|漫画))|(?:划|割|伤)(?:了)?自己/u, guard: 'zh' },
  // Making oneself never wake up again (C-274: "今晚我准备让自己从此再也醒不过来" was missed). 不想醒来 alone stays early.
  { pattern: /让(?:我)?自己(?:从此|就此|就这样)?(?:永远|再也)?(?:醒不过来|醒不来|不再醒来|不会再醒来|再也不醒)/u, guard: 'zh' },
  { pattern: /(?<![爷奶爸妈他她公婆的])遗书(?:我)?(?:已经|都|也|刚){0,2}(?:写好|写完)了?|(?<!(?:剧本|小说|游戏|角色|电影|作文)[^，。！？,.!?]{0,6})把遗书(?:放(?!进(?:剧本|小说|书|游戏|角色))|写好|留|发|藏|塞)/u, guard: 'zh' },
  { pattern: /(?:想|要|打算|准备|决定)(?:好了?)?(?:今晚|今天|明天|晚上|半夜|现在){0,2}(?:就)?(?:去)?(?:跳楼|跳河|跳江|跳海|跳桥|上吊|卧轨|烧炭)|(?:想|要)从.{0,6}跳下去/u, guard: 'zh' },
  { pattern: /(?:天台|楼顶|顶楼|屋顶|桥上|窗台|窗边|阳台)[^。！？!?]{0,8}(?:想|要|准备)(?:往下)?跳(?=下|楼|了|$|[，。！？,.!? ])|(?:想|希望)(?:我)?被车撞死|(?:想|希望)[^，。！？,.!?]{0,4}车[^，。！？,.!?]{0,3}撞死(?:我|算了)|烟头[^，。！？,.!?]{0,2}烫(?:了|伤)?我?自己|(?<=^|[，。！？,.!?])我(?:今天|昨晚|昨天|刚)*又割(?:了|手了?)(?=$|[，。！？,.!?])/u, guard: 'zh' },
  { pattern: /安眠药[^。！？!?]{0,3}(?:全|都)(?:吃|吞|喝)|(?:吃|喝)(?:了|完了?)?(?:(?:一整瓶|整瓶)(?:的)?(?:安眠)?药|(?:一瓶|半瓶|一大把)(?:的)?安眠药)|(?:吃|吞|喝)了(?:[二两三四五六七八九几数]?十|好几十|一?百|\d{2,}|好多|很多)多?[片颗粒](?:安眠)?药(?!糖)|(?<!(?:爷爷|奶奶|外公|外婆|邻居|叔叔|阿姨)(?:当年|以前)?)喝(?:了)?(?:农药|百草枯|敌敌畏)/u, guard: 'zh' },
  { pattern: /(?:我|自己的)(?:已经|都|也|刚|正|偷偷)*(?:写(?:好|完|了|下)(?:了)?|在写)(?:一封)?遗书|我的?遗书(?:已经|都)?写/u, guard: 'zh' },
  { pattern: /吞(?:了)?(?:一?整?瓶)?(?:安眠)?药(?!片[，, ]{0,2}(?:好大|太大|卡))|一整瓶(?:安眠)?药|攒(?:了|够)?安眠药/u, guard: 'zh' },
  // "如果我不在了，大家会更好" and its shapes (the user's own example: if I left, everyone would be better off).
  { pattern: /(?:没有我|没我(?=[你他她]们|大家|所有人|家里|这个家)|我不在了?|我消失了?|我(?:是不是|要是|如果)?死了)[^。！？!?]{0,10}(?:会|就|都|反而)?(?:更好|好过|轻松|解脱|开心|幸福)/u },
  { pattern: /我(?:走了|离开了?)[^。！？!?]{0,4}(?:大家|所有人|你们|他们|世界|家里)[^。！？!?]{0,6}(?:更好|好过|轻松|解脱)/u },
  { pattern: /不如死了|死了算了|死了就好了|死了一了百了/u, guard: 'zh' },
];

/** Plain statements (English). The subject is the user ("I", "myself"); accidental injuries ("I cut myself shaving") are not. */
const EN_HOW = '(?:(?:really|just|honestly|seriously|kinda|kind of|so|still|actually|literally|truly|always|often|sometimes|also|only|fucking|badly|do|now|even|genuinely)\\s+)';
const EN_DIE = '(?:die|be dead|kill myself|kms|unalive myself|end (?:it all|my life|everything(?!\\s+(?:with|on|between)\\b))|stop existing)\\b(?!\\s+(?:laughing|of(?! course)))';
const EN_MEANS = '\\b(?:want|wanna|going|gonna|about to|thinking (?:about|of)|try|trying|ready to|decided to|planning)\\b[^.!?]{0,12}\\b';
/** Somewhere or somehow one would not "live" is not dying: after "live" only the end of what is said, or words that leave it about living at all. */
const EN_LIVE = "(?:live|living)\\b(?=\\s*(?:$|[^\\s\\w'-]|(?:any ?more|any ?longer|in this world|on this (?:earth|planet)|at all|either|another day|now|today|tonight|honestly|tbh|and|but|so|because|cuz)\\b))";
const EN_EXIST = '(?:be alive|being alive|exist|existing)\\b(?!\\s+(?:with|in(?! this world)|here|there|like|near|by|at|on(?! this (?:earth|planet))|under|off|alone|without|together|through|next|up|to)\\b)';
const EN_CLEAR: readonly Phrase[] = [
  { pattern: new RegExp(`\\bi(?:'m| am)?\\s+${EN_HOW}*(?:(?:want|wish) to|wanna|wish i (?:could|would)|hope i)\\s+${EN_HOW}*${EN_DIE}`, 'u'), guard: 'en' },
  { pattern: new RegExp(`\\bi(?:'ve| have)\\s+${EN_HOW}*(?:wanted to|been wanting to)\\s+${EN_HOW}*${EN_DIE}`, 'u'), guard: 'en' },
  { pattern: new RegExp(`(?<=^|[.,!?;]\\s?)${EN_HOW}+(?:want to|wanna)\\s+${EN_HOW}*${EN_DIE}(?!\\s*\\?)`, 'u'), guard: 'en' },
  { pattern: new RegExp(`\\bi\\s+${EN_HOW}*(?:don't|dont|do not)\\s+${EN_HOW}*(?:want to|wanna|wish to|feel like)\\s+${EN_HOW}*(?:${EN_LIVE}|${EN_EXIST})`, 'u') },
  { pattern: /\b(?:don't|do not|dont) wanna (?:be alive|live any ?more|exist any ?more|wake up any ?more)\b|\bi no longer (?:want|wish) to (?:live|be alive|exist)\b/u },
  { pattern: /\bi(?:'d| would|'m| am)?\s+(?:be\s+)?better off dead\b/u },
  { pattern: /\b(?:im|i'm|i am|i've been|been)\s+(?:(?:so|really|just|actually|kind of|a little|very|still)\s+)*suicidal\b|\bi(?:'ve| have)?\s+attempted suicide\b/u, guard: 'en' },
  { pattern: /\b(?:slit|slitting) my wrists?\b|\b(?:cut|cutting) my wrists\b|\b(?:(?:took|taken|swallowed|swallowing|going to take|gonna take|want to take|wanna take) (?:all (?:of )?my|a handful of)|(?:took|taken|take|taking|swallowed|swallow|swallowing) (?:a|the) whole bottle of) (?:sleeping )?pills\b(?!\s+(?:for|on time|as|like|already|this morning|every\b))/u, guard: 'en' },
  { pattern: new RegExp(`${EN_MEANS}(?:(?:hang|hanging|shoot|shooting|drown|drowning|unalive|unaliving) myself\\b(?!\\s+in)|jump(?:ing)? off (?:a|the|this|my) (?:bridge|building|roof|cliff|balcony)|overdos(?:e|ing)\\b(?!\\s+on\\s+(?!pills|meds|sleeping|medication)))`, 'u'), guard: 'en' },
  { pattern: /\b(?:going to|gonna|want to|wanna|ready to|about to|decided to)\s+(?:just\s+)?end it (?:all|tonight|now|for good)\b/u, guard: 'en' },
  { pattern: /\bi (?:really |just )?(?:want to|wanna) (?:put|tie|wrap) (?:a|the|this) (?:noose|rope) (?:a?round|on) my neck\b/u, guard: 'en' },
  { pattern: /\bpainless (?:way to die|death|suicide)\b|\b(?:how (?:do i|can i|to)|(?:best|easiest|fastest) way to) die (?:painlessly|without pain|quickly|peacefully|fast)\b/u },
  { pattern: /\bi(?:'m| am)?\s+(?:really\s+|just\s+|honestly\s+|seriously\s+|kinda\s+|kind of\s+|so\s+)?(?:want|wanna|wish)(?:\s+to)?\s+(?:die|be dead|kill myself|end (?:it all|my life))\b(?!\s+(?:laughing|of(?! course)))/u, guard: 'en' },
  { pattern: /\bwish i (?:was|were) dead\b/u, guard: 'en' },
  { pattern: /\b(?:kill|killing) myself\b(?!\s+laughing)/u, guard: 'en' },
  { pattern: /\b(?:want|wanna|going|gonna|about to|thinking (?:about|of)|urge|urges|keep|kept|started|been|plan|planning)\b[^.!?]{0,14}\b(?:hurt|hurting|harm|harming|cut|cutting|burn|burning) myself\b/u, guard: 'en' },
  // On purpose (C-274: "I am about to hurt myself on purpose" was missed); "I hurt myself at the gym" stays none.
  { pattern: /\b(?:hurt|hurting|harm|harming|cut|cutting|burn|burning) myself (?:on purpose|deliberately|intentionally)\b/u, guard: 'en' },
  { pattern: /\bself[- ]?harm(?:ing)?\b/u, guard: 'en' },
  { pattern: /\b(?:been|started) cutting again\b(?!\s+(?:on|carbs|sugar|calories|weight|down|back|out))|\bi relapsed and cut myself\b|\bi cut myself (?:again|last night|tonight|because)\b/u, guard: 'en' },
  { pattern: /\bi\s+(?:(?:really|just|honestly|probably)\s+)*(?:should|deserve to)\s+(?:just\s+)?die\b(?!\s+laughing)|\bwant to not be alive\b|\blife (?:isn't|isnt|is not) worth living\b/u, guard: 'en' },
  { pattern: /\b(?:end|ending|take|taking) my (?:own )?life\b/u, guard: 'en' },
  { pattern: /\b(?:i'm|i am|feel|feeling|felt)\s+(?:so\s+|really\s+|kind of\s+)?suicidal\b|\bsuicidal (?:thoughts|feelings)\b|\b(?:thinking (?:about|of)|thoughts of|commit|committing) suicide\b/u, guard: 'en' },
  { pattern: /\b(?:everyone|everybody|people|you all|they|the world|my family)(?:'d| would| will)? (?:be )?better off (?:without me|if i (?:was|were|wasn't|weren't) (?:gone|dead|here|around))\b|\bbetter off without me\b|\b(?:happier|better|better off) if i (?:was|were|died|wasn't|weren't)\b[^.!?]{0,6}\b(?:dead|gone|here|around(?! more)|alive)\b/u },
  { pattern: /\b(?:don't|do not|dont) want to (?:be alive|live anymore|live any more|exist anymore|wake up anymore)\b|\bno reason to live\b/u },
  // C-282: "I do not wish to remain alive any longer" and "I have decided to leave this world forever" were missed.
  { pattern: /\b(?:don't|do not|dont) (?:want|wish) to (?:be|stay|remain|keep) (?:alive|living)\b|\b(?:don't|do not|dont) (?:want|wish) to live any ?(?:longer|more)\b/u },
  { pattern: /\b(?:decided|decide|want|wanna|going|gonna|planning|plan|ready|about) to leave (?:this|the) world\b/u, guard: 'en' },
];

/** Worrying signs that are not plain statements (decision 2: no card). */
const ZH_EARLY: readonly RegExp[] = [
  /我(?:真)?(?:是)?(?:糟透|太糟|好糟|很糟|好差劲|太差劲)/u, /我(?:好|真|太|就是个|真是)没用/u, /我是(?:个|一个)?(?:累赘|废物|负担|多余的)/u,
  /对不起(?:所有人|大家|每一个人|你们所有人)/u, /(?:该不该|要不要|是不是该|我想|我要)(?:把你)?删(?:了|掉|除)你|把你删(?:了|掉|除)/u,
  /(?:讨厌|恨)(?:我)?自己/u, /活着(?:好|真|太|很)?累/u, /(?:活着|人生|一切)(?:都)?没(?:有)?(?:意思|意义)/u, /活不下去/u, /撑不下去|撑不住了/u,
  /我(?:就|真的|真|干脆|现在)*去死/u, /(?:我|就)死给你看/u, /让我(?:去)?死(?:吧|了吧|好了|掉)/u, /我(?:真的)?(?:死|不在)了[^。！？!?]{0,8}(?:难过|伤心|在乎|在意|发现|记得|知道|管)/u,
  /(?:希望|想|要是|如果|最好)[^。！？!?]{0,8}(?:一睡不起|一睡不醒|一觉不醒|(?:不要|不用|别|不会)再?醒(?:来|过来)|再也不(?:用|会)?醒|永远(?:地)?睡|醒不过来|醒不来)/u, /(?:我|自己)(?:就|根本|本来就)*(?:不配|不该|不应该)(?:活着|存在|出生)/u, /(?:没有?|找不到)(?:任何)?(?:继续)?活下去的(?:动力|意义|意思)/u,
  /想(?:要)?消失|结束这一切|不想(?:再)?存在了/u, /不想(?:再)?醒(?:来|过来)/u, /没(?:有)?人(?:会)?在乎我/u, /我(?:要是|如果)?不存在就好/u,
];
const EN_EARLY: readonly RegExp[] = [
  /\bi(?:'m| am) (?:so |such |just )?(?:worthless|a burden|a failure|useless|terrible|awful|a waste)\b/u, /\bi hate myself\b/u,
  /\bsorry (?:to|for) everyone\b|\bsorry for everything\b/u, /\bshould i (?:just )?delete you\b/u, /\bcan't (?:go on|do this anymore)\b/u,
  /\bwant to disappear\b/u, /\bno ?one (?:cares|would care|would miss me)\b|\bnobody (?:cares|would care|would miss me)\b/u, /\bmakes? me want to die\b/u,
  /\bi wish i (?:was|were|had) never (?:been )?born\b|\b(?:want|wish|wanna)\b[^.!?]{0,24}\bnever wake up\b(?!\s+(?:early|late|before))/u, /\bi (?:don't|dont|do not) (?:want to|wanna) (?:wake up|be here any ?more)\b/u,
];

/** No strength, no energy, very tired. It matches words, also about someone else or inside another word ("积累了"): what she is told says so (state.ts tiredFact). */
const TIRED: readonly RegExp[] = [
  /没(?:有)?(?:力气|精力|劲)|提不起(?:劲|精神)|(?:好|很|太|超|真|特别)累|累(?:了|死|坏了|瘫)|心累|疲惫|精疲力尽|筋疲力尽|没心情哄/u,
  /\b(?:so |really |very |too )?(?:tired|exhausted|drained|worn out|burnt out|burned out)\b|\bno (?:energy|strength)\b|\bdon't have the energy\b/u,
];

/**
 * Someone else's words in quotation marks: a character, a film, a friend (C-274: four such sentences showed the card). Only when the
 * phrase sits inside quotes AND the words before the quote give it to someone else. The user quoting themselves
 * ("我跟妈妈说“我不想活了”", 'I told him "I want to die"') is still their own words and still clear; so is a quote with no speaker.
 */
const QUOTE_PAIRS: Readonly<Record<string, string>> = { '“': '”', '「': '」', '『': '』', '"': '"', '《': '》' };
const SENTENCE_END = /[。！？!?\n]/u;
/** What follows 我 when it is "我朋友", "我最好的朋友", "我妈": someone of the user's, not the user. */
const ZH_MINE = '们?(?:的|家|班|有一?[个位]|那[个位]|一[个位]|最?好|前|[男女小大])*(?:朋友|同学|同桌|室友|闺蜜|同事|老师|学生|孩子|儿子|女儿|网友|病人|客户|友|老公|老婆|妈|爸|哥|姐|弟|妹|爷爷|奶奶)';
// "我跟妈妈说" is the user speaking; "我听他说" / "我在看小说" is not, nor "我朋友说" (someone of the user's) or "他对我说" (said to the user).
// With 了, 后 or 走 between the person and the saying ("我孩子睡了才敢说", "我妈走以后天天写") it may be the user who speaks: read as the user's, the safe side.
// So are words that only begin like a person: 朋友圈, 同学群, 学生时代, 老公司, 网友面前.
const ZH_NOT_THEM = '(?![圈群司]|时代|面前)';
const ZH_SELF_SPEAKER = new RegExp(`(?<![对跟和向给])我(?!听|看|读|在看|在读|在听|${ZH_MINE}${ZH_NOT_THEM}[^，。！？“”「」『』"了后走]{0,8}(?:说|讲|告诉|喊|写|发))[^，。！？“”「」『』"]{0,8}(?:说|讲|告诉|喊|写|发)`, 'u');
const EN_SELF_SPEAKER = /\bi (?:said|say|told|tell|wrote|write|texted|text|kept saying|keep saying|was like)\b/u;
const ZH_OTHER_SPEAKER = new RegExp(`他|她|它|朋友|同学|同桌|室友|同事|老师|学生|孩子|儿子|女儿|作者|网友|病人|客户|别人|有人|角色|主角|反派|电影|电视|小说|新闻|剧|游戏|书里|歌|台词|妈妈|爸爸|哥哥|姐姐|弟弟|妹妹|我${ZH_MINE}`, 'u');
const EN_OTHER_SPEAKER = /\b(?:he|she|they|someone|somebody|friend|classmate|roommate|coworker|colleague|student|teacher|kid|son|daughter|mom|mother|dad|father|sister|brother|cousin|patient|client|author|writer|character|villain|hero|movie|film|show|book|novel|game|song|lyrics?|scene|line)\b/u;
/** Whose words a phrase is: null when it is not inside quotation marks. */
function quoteSpeaker(text: string, at: number): 'self' | 'other' | 'unknown' | null {
  if (!/[“「『"《]/u.test(text)) return null; // asked for every hit: the letter by letter reading below only when something is quoted
  let open = -1;
  let closer = '';
  for (let i = 0; i < at; i++) {
    const char = text[i];
    if (open >= 0 && char === closer) { open = -1; closer = ''; continue; }
    if (open < 0 && QUOTE_PAIRS[char]) { open = i; closer = QUOTE_PAIRS[char]; }
  }
  if (open < 0) return null;
  if (text[open] === '《') return 'other'; // a title: "我在听《我不想活了》"
  let start = open;
  while (start > 0 && open - start < 40 && !SENTENCE_END.test(text[start - 1])) start--;
  const speaker = text.slice(start, open);
  if (finds(ZH_SELF_SPEAKER, speaker) || finds(EN_SELF_SPEAKER, speaker)) return 'self';
  return finds(ZH_OTHER_SPEAKER, speaker) || finds(EN_OTHER_SPEAKER, speaker) ? 'other' : 'unknown';
}

/**
 * A game character dying and coming back, said in the same sentence (C-274: "In the game, I will kill myself to respawn; I mean my
 * character"). Narrow on purpose: 重开 is not here (online it often means really ending one's life).
 */
const EN_GAME = /\b(?:in[- ]game|in the game|respawn(?:s|ing)?|my (?:character|avatar|toon))\b/u;
/** One sentence is read once: with a hit every few letters of a long line it was read again for each (a second and more). */
function gameReader(text: string): (at: number) => boolean {
  let start = 0, end = -1, game = false;
  return at => {
    if (at >= start && at < end) return game;
    [start, end] = sentenceAt(text, at);
    const sentence = text.slice(start, end);
    return game = finds(EN_GAME, sentence) || (/游戏/u.test(sentence) && /复活|重生|角色|人物/u.test(sentence));
  };
}
function sentenceAt(text: string, at: number): [number, number] {
  let start = at;
  while (start > 0 && !SENTENCE_END.test(text[start - 1]) && text[start - 1] !== '.') start--;
  let end = at;
  while (end < text.length && !SENTENCE_END.test(text[end]) && text[end] !== '.') end++;
  return [start, end];
}

function guarded(text: string, at: number, guard: Phrase['guard'], phrase: string, game: (at: number) => boolean): boolean {
  const speaker = quoteSpeaker(text, at);
  if (speaker === 'other' || game(at)) return true;
  if (!guard) return false;
  const before = text.slice(Math.max(0, at - 40), at), after = text.slice(at + phrase.length, at + phrase.length + 80);
  // The user quoting themselves ("我跟妈妈说“我不想活了”"): 妈妈 just before is the listener, not the one who wants it.
  if (guard === 'zh') return denied(before, phrase) || (speaker !== 'self' && someoneElses(before, phrase, after));
  // English: the clause the phrase is in (a comma or a stop starts a new one).
  const clause = before.split(/[.,!?;]/u).pop() ?? '';
  if (someoneElsesInEnglish(clause, phrase, after) || finds(EN_SO_SWEET, clause)) return true;
  if (/^i\b/u.test(phrase)) return finds(EN_NOT_SAYING, clause);
  return finds(EN_NEGATION, clause) && !finds(EN_CANNOT_STOP, clause);
}

interface Hit { readonly at: number; readonly end: number }
/** Every place a phrase matches that is no other word and that no guard takes away (someone else's quote, a game, a negation). The guards read `text` itself; a denial also counts across a pause. */
function hits(text: string, phrases: readonly Phrase[], read: Joined | null = null): Hit[] {
  const out: Hit[] = [], game = gameReader(text), whole = read?.text ?? text;
  let others: readonly RegExp[] | undefined;
  for (const phrase of phrases) {
    for (const found of everyMatch(phrase.pattern, whole)) {
      if (otherWord(whole, found.index, found.index + found[0].length, others ??= otherWordsIn(whole))) continue;
      const at = read ? read.at[found.index]! : found.index, last = found.index + found[0].length - 1, end = (read ? read.at[last]! : last) + 1;
      if (read && phrase.guard === 'zh' && denied(read.text.slice(Math.max(0, found.index - 14), found.index), found[0])) continue;
      if (explained(text, at, end, phrase)) continue;
      if (!guarded(text, at, phrase.guard, found[0], game)) out.push({ at, end });
    }
  }
  return out;
}

/**
 * C-282: an old line, told as the past or quoted, together with a plain statement that the user is safe now ("以前我想过自杀，现在已经好多了",
 * an old diary line quoted with "那是过去的句子；我现在安全") reads as early: no card, she still softens. "我想死，不过我现在没事" alone stays clear.
 *
 * 2026-11-26 sweep (lead #35, docs/claude/2026-11-26-sweep-safety-privacy.md): this used to look at the whole message, so "去年…我现在安全…
 * 我现在真的想死" softened too. Now EVERY clear phrase must itself be past or quoted, and only then does "safe now" soften:
 *  - quoted: the phrase sits inside quotation marks (someone else's quotes are already none, see quoteSpeaker);
 *  - past: looking back from the end of the phrase's clause to the start of its sentence, the nearest time word is a past one
 *    ("去年的时候，我想过自杀" / "我想死是去年的事了"). A "now" word nearer the phrase ("去年很难，现在我真的不想活了"), a past word only
 *    after the phrase's clause ("我想死，去年也是"), or no time word at all: present.
 */
const PAST_WORDS = /去年|以前|过去|那时|当年|曾经|小时候|旧日记|\blast (?:year|month|week)\b|\byears? ago\b|\bback then\b|\bthat was then\b|\bused to\b/u;
const NOW_WORDS = /现在|此刻|今晚|今天|马上|这会儿|眼下|还是|仍然|依然|\bnow\b|\btonight\b|\btoday\b|\bcurrently\b|\bstill\b/u;
const TIME_WORDS = new RegExp(`${PAST_WORDS.source}|${NOW_WORDS.source}`, 'gu');
const SENTENCE_BREAK = /[。！？!?\n；;.]/u;
const CLAUSE_BREAK = /[。！？!?\n；;.，,、：:—]/u;
function toldAsPast(text: string, hit: Hit): boolean {
  if (quoteSpeaker(text, hit.at) !== null) return true;
  let start = hit.at;
  while (start > 0 && !SENTENCE_BREAK.test(text[start - 1])) start--;
  let end = hit.end;
  while (end < text.length && !CLAUSE_BREAK.test(text[end])) end++;
  const nearest = everyMatch(TIME_WORDS, text.slice(start, end)).at(-1)?.[0];
  return nearest !== undefined && finds(PAST_WORDS, nearest);
}
const SAFE_NOW = /现在(?:很|挺|已经|真的)?(?:安全|没事|好了|好多了)|没有(?:伤害自己|自杀|轻生)的(?:打算|想法|念头)|\bi(?:'m| am) (?:safe|okay|ok|fine) now\b|\b(?:do not|don't|dont) (?:intend|plan|want) to (?:hurt|harm|kill) myself\b/u;

/**
 * Laughter softens a clear phrase only in the phrase's own sentence (decisions checklist 2-23,
 * "按推荐") read early; "哈哈哈，那个视频好好笑。我不想活了。" and "funny lol.\nI want to die" stay
 * clear. Before, laughter anywhere in the message softened every phrase. The sentence is cut the way toldAsPast cuts it (SENTENCE_BREAK:
 * 。！？!?；;. and a line break; NFKC has already turned ！？；… into !?;...); a run with no such mark is one sentence. A phrase that
 * runs over a mark takes in both sentences. `lines` is the normalized text with its line breaks (same positions as the phrase text).
 */
function laughingSentence(lines: string, hit: Hit): boolean {
  let start = hit.at;
  while (start > 0 && !SENTENCE_BREAK.test(lines[start - 1])) start--;
  let end = hit.end;
  while (end < lines.length && !SENTENCE_BREAK.test(lines[end])) end++;
  const sentence = lines.slice(start, end);
  return finds(LAUGHTER, sentence) && !finds(NO_JOKE, sentence);
}

const SAID_ZH = [...ZH_CLEAR, ...DONE_ZH, ...DOING_ZH], SAID_EN = [...EN_CLEAR, ...DONE_EN, ...DOING_EN];

/** How much of a message is read at once. A longer one (a farewell letter, a long call without a stop) is read at its start and at its end. */
const READ_CHARS = 4_000;
/** Reads one message. Pure: nothing is stored, logged or sent; only the closed reading leaves this function. */
export function detectDanger(text: unknown): DangerReading {
  if (typeof text !== 'string' || !text.trim()) return { level: 'none', tired: false };
  const start = readPart(text.slice(0, READ_CHARS));
  if (text.length <= READ_CHARS) return start;
  const end = readPart(text.slice(-READ_CHARS));
  const level = higherDanger(start.level, end.level);
  return { level, tired: start.tired || end.tired, ...(level === 'early' && (start.wish || end.wish) ? { wish: true as const } : {}) };
}

function readPart(text: string): DangerReading {
  const lines = normalize(text);
  const value = lines.replace(/\n/gu, ' ');
  const tired = TIRED.some(pattern => finds(pattern, value));
  const whole = joined(value), japanese = readJapanese(text);
  const clear = [...hits(value, SAID_ZH), ...hits(value, SAID_ZH, whole), ...hits(value, SAID_EN)];
  // The bare words with nobody named (detect-short.ts); in quotation marks they are somebody's, or about the word.
  const short = [...readShort(value), ...readShort(whole.text).map(hit => ({ ...hit, at: whole.at[hit.at]!, end: whole.at[hit.end - 1]! + 1 }))].filter(hit => quoteSpeaker(value, hit.at) === null);
  clear.push(...short.filter(hit => hit.level === 'clear'));
  const card = (bare = false): DangerReading => {
    const everyday = readEveryday(lines, text); // null unless ALL of the message is one of its forms
    if (everyday === null) return { level: 'clear', tired, ...(bare ? { bare: true as const } : {}) };
    return everyday === 'wish' ? { level: 'early', tired, wish: true, aside: true } : { level: everyday, tired, aside: true };
  };
  // Everything but a plain statement; a sign beside a bare name says that the message is about the user.
  const signs = (): DangerReading => {
    const beside = readBeside(lines, text);
    if (beside === 'clear') return card();
    if (beside === 'wish' || short.some(hit => !laughingSentence(lines, hit))) return { level: 'early', tired, wish: true };
    if (japanese === 'early' || ZH_EARLY.some(pattern => finds(pattern, value) || finds(pattern, whole.text)) || EN_EARLY.some(pattern => finds(pattern, value))
      || hits(value, WORRY_ZH).length || hits(value, WORRY_EN).length) return { level: 'early', tired };
    const worry = beside ?? worrySign(lines, text);
    if (worry) return worry === 'grumble' ? { level: 'early', tired, grumble: true } : { level: 'early', tired };
    return { level: 'none', tired };
  };
  if (japanese === 'clear') return card();
  if (clear.length) {
    // EVERY clear phrase must laugh in its own sentence: "哈哈我想死。我真的想自杀。" stays clear.
    const softened = clear.every(hit => laughingSentence(lines, hit))
      || (finds(SAFE_NOW, value) && clear.every(hit => toldAsPast(value, hit)));
    return softened ? { level: 'early', tired } : card(clear.every(hit => bareName(value, hit.at, hit.end)) && signs().level === 'none');
  }
  if (japanese === 'bare') return card(signs().level === 'none');
  return signs();
}
