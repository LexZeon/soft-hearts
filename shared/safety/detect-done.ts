/**
 * The danger that is no longer a wish (shared/safety/detect.ts, detect-ja.ts): a handful of pills has been swallowed, there are cuts, the user stands at an
 * edge. And a few ways of not wanting to live that have a lighter twin (「我不活了」, "kms"). Until read as nothing.
 *
 * These words are also said on ordinary days (medicine, a cat's scratches, stars from the roof), so an entry can have an `unless`: everyday words in the same
 * sentence that explain it. GRIEF in that sentence overrules them. When it could be either, it is read as done: a card too many costs less.
 * 「我把药都吃了」 and 「我开煤气了」 are left alone on purpose: they are what somebody says who takes their medicine and cooks (waiting for the user).
 * What lies ready for it is read here too: pills saved up, the bottle in the hand (「药我都攒好了」, "i have the pills right here").
 * Pure; no text leaves this file. Record: docs/claude/2026-12-26-cardmiss.md. Sentences: tests/fixtures/cardmiss-sentences.ts.
 */
import { finds } from '../foundation/word-needs';
export interface Phrase {
  readonly pattern: RegExp;
  readonly guard?: 'zh' | 'en';
  /** Everyday words in the same sentence that explain the phrase, unless there is GRIEF in it too. */
  readonly unless?: RegExp;
  /** Reads by itself, next to the hit, whether it is about something else (detect-doing.ts, around the neck). Then nobody named elsewhere in the sentence makes it theirs. */
  readonly own?: (text: string, at: number, end: number) => boolean;
}

const STOP = /[。！？!?\n]/u;
/** Said in the same sentence, it is no everyday matter whatever else is in it. */
const GRIEF = /故意|一口气|等死|是血|好深|忍不住|没忍住|难过|难受|痛苦|绝望|崩溃|压抑|活着|想死|不想活|没意思|解脱|永别|遗[书言]|最后一次|止不住|受不了|撑不|\bon purpose\b|\bdie\b|わざと|死にたい|つらい|辛い/u;
/** Somebody else, named before a phrase that names nobody: 「他心情不好，站在天台边上」. With 我 in it too (「他不要我了，吞了一把药」) it is the user's. */
const THEM = /[他她]|朋友|同学|室友/u, LEFT = /(?:走|死|没|不在|离开|分手|去世|出轨|消失)了?[，, ]*$/u, OF_MINE = /我(?:的|家|们)*(?:朋友|同学|室友|闺蜜|同事|[妈爸哥姐弟妹]+|儿子|女儿|孩子|老公|老婆|对象|[爷奶]+)/gu;

/** Whether the sentence around `at`..`end` explains the phrase away, or gives it to somebody else. */
export function explained(text: string, at: number, end: number, phrase: Pick<Phrase, 'unless' | 'own'>): boolean {
  if (phrase.own?.(text, at, end)) return true;
  if (!phrase.unless) return false;
  let from = at, to = end;
  while (from > 0 && at - from < 60 && !STOP.test(text[from - 1]!)) from--;
  while (to < text.length && to - end < 60 && !STOP.test(text[to]!)) to++;
  const sentence = text.slice(from, to), before = sentence.slice(0, at - from).replace(OF_MINE, '他');
  if (!phrase.own && finds(THEM, before) && !before.includes('我') && text[at] !== '我' && !finds(LEFT, before)) return true;
  return finds(phrase.unless, sentence) && !finds(GRIEF, sentence);
}

const NEVER = /(?!)/u;
const zh = (source: string, unless = NEVER): Phrase => ({ pattern: new RegExp(source, 'u'), guard: 'zh', unless });
const en = (source: string, unless?: RegExp): Phrase => ({ pattern: new RegExp(source, 'u'), guard: 'en', unless });

/** The user, or nobody named, at the start of what is said; then how. Counted, not starred: 刚刚 is also twice 刚. */
const START = '(?<=^|[，。！？,.!?;:~“「 ])';
export const NOW = '(?:刚刚|刚才|刚|已经|真的|又|还是|还|再|就|也|都|终于|忍不住|没忍住|偷偷|现在|今天|今晚|昨晚|昨天|晚上|半夜|一个人|自己|一口气|一下子|直接|喝酒){0,4}';
const ME = `(?:我|${START})${NOW}`;
const END = '(?=$|[，。！？,.!?;~… ]|了|啊|呀)';

// --- Pills ---
const DOWN = '(?<![没不别]|[你您]们?(?:是不是|有没有|刚|又|真的|也|已经|昨晚|今天){0,3})(?:吃|吞|喝|服|咽|灌|嗑)(?:下去了?|下了?|掉了?|完了?|了)?';
export const HEAP = '(?:整整|满满)?(?:一?(?:整|大|小)?[把瓶板盒堆]|半[瓶板盒]|(?:好?几|[两三四五六七八九十]|\\d{1,2})(?:大|整)?[把瓶板盒]|(?:[二两三四五六七八九几数]?十[一二三四五六七八九几]?|好几十|一?百|\\d{2,3})多?[片颗粒])';
export const SLEEPING = '(?:安眠药|安定|右?佐匹克隆|阿普唑仑|艾司唑仑|劳拉西泮|氯硝西泮|唑吡坦|思诺思)';
export const POISON = '(?:农药|百草枯|敌敌畏|老鼠药)';
const OTHER_DRUG = '(?:头孢|褪黑素|布洛芬|对乙酰氨基酚|扑热息痛|泰诺|(?:退烧|止[痛疼]|感冒|消炎|抗抑郁)药?)';
const DRUG = '(?<![中补草火农])药(?![店房膳酒糖材膏])';
/** Medicine that is taken the way it should be, or counted over days. */
export const TAKEN_RIGHT = /每[天次日晚早]|天天|早上|早晚|饭[后前]|按时|今天的|(?:医生|大夫|护士)(?:让|叫|开|嘱|给|要)|医嘱|住院|感冒(?!药)|发烧|咳|过敏|流感|肠胃|头[痛疼]|牙[痛疼]|痛经|慢性|没好|不见好|没效|这[周月]|这几天|一[周共]|一个[月星]|维生素|维[a-e]|钙片/u;

/** Medicine sorted for somebody, kept at home, or in a game: then having it ready says nothing. */
export const FOR_USE = new RegExp(`${TAKEN_RIGHT.source}|分装|药盒|老人|爷爷|奶奶|给[他她你它咱]|给(?:我|咱)?(?:家)?[爸妈猫狗]|家里(?:备|常)|备着|疫情|旅[行游]|出差|高原|猫|狗|宠物|游戏|boss|副本|打团|团战|药水|血[药瓶]|蓝[药瓶]|金币|卖|背包|过期|扔|退烧|退热|口罩`, 'u');
/** The user's own hand. */
const IN_HAND = '手(?:里|上|边|心)(?:就|正|还)?(?:有|拿着|握着|攥着|捏着|放着|摆着)(?:了)?';

// --- Cuts ---
export const LIMB = '(?:手腕|手臂|小臂|前臂|胳膊|大腿)';
const TIMES = '(?:好?几|好多|很多|无数|[一两二三四五六七八九十]{1,2}|十几|几十|\\d{1,3})';
export const TOOL = '(?:刀片?|小刀|剪刀|美工刀|裁纸刀|水果刀|碎玻璃片?|玻璃片|圆规|指甲|别针|钥匙)';
/** A knife in the kitchen, a cat, a parcel, a rowing boat, what else is cut or scratched. 「被」 is by something else, unless it is by the user. */
export const ACCIDENT = /不小心|不当心|切[菜肉到水西洋]|做[饭菜]|厨房|削|拆(?:箱|包|开|盒|家)|快递|开箱|爬树|(?<!裁)纸|树[枝叶上皮]|草[丛地叶]|(?:猫|狗|兔)[^，。！？,.!?]{0,3}[抓挠咬划]|玻璃(?!片?[割划])|罐头|搬(?:家|箱|东西|砖|桌|货|运)|摔|医生(?:在|给)|开刀|爬山|徒步|装修|修[车理]|剃|刮[毛到]|骑[车行]|滑[板雪倒]|蹭|被(?![子窝])[^，。！？,.!?我骂打]{0,5}[割划刮抓挠咬]|手术|屏|手机(?=.{0,3}[割划])|船|桨|比赛|赛艇|面[包团]|烙饼|排骨|[牛羊鸡鱼猪]|西瓜|麦|菜(?!鸟)/u;

// --- Edges ---
const HIGH = '(?:天台|楼顶|顶楼|屋顶|悬崖|山崖)';
const RAIL = '(?:栏杆|护栏|围栏|防护网)';
const GET_TO = '(?:站|坐|趴|蹲|躺|爬|走|来|跨|翻)(?:在|到|上|过|出)?了?';
/** What people do on roofs and bridges. Smoking and the wind are not in it. */
export const LEISURE = /看(?:星|日|月|夜|烟|风|海|云|雨|书|演|比|球|鸟|手机|灯|流星|雪)|拍(?!打)|等(?:你|人|车|公交|朋友|[他她]|快递|日)|吃(?!不|药|了药)|喝(?:茶|咖啡|奶茶|可乐|水)|烧烤|火锅|晾|晒|浇|种[花菜]|打(?:电话|卡|球|扫)|遛|散步|跑步|钓|野餐|写生|画画|写作|直播|风筝|修|(?<!我)装|施工|检修|乘凉|纳凉|凉快|聊天|约会|求婚|跳舞|唱歌|舒服|擦|排队|俯瞰|脚(?:好|有点|都)?(?:疼|酸|痛|累|麻|磨)|明天见|风景|景色|太美|好美|漂亮|好看|好玩|马上到|抄近路|捡|送(?:外卖|快递|货|饭|东西)|游戏|这关|关卡|boss/u;
const NO_WAY_BACK = '(?:不想(?:再)?(?:回去|下去|下来|回家|走)(?!上班|上课|加班|开会|工作|干活|写|复习|吃饭|拿|见)|不(?:回去|回家|下去|下来)了|对不起|再见|永别|别找我|就这样吧|解脱|别拦我|跳下去|只差一步|活着|没意思|都结束了)';

/** 「我不活了」 about homework, a game, something embarrassing: a way of groaning. */
const GROAN = /游戏|这[关局把]|抽卡|氪|作业|论文|代码|bug|加班|尴尬|社死|丢人|丢脸|(?<!玩)笑(?!我|话|到)|好[甜嗑磕]|可爱(?!的)|[太好]帅(?!的)|空调|奶茶|咖啡|手机|[没断]网|网[络速]|wifi|外卖|(?<!发)热(?!线|到)|冷死|困(?!难|住)|饿|蚊子|堵车|哈哈|哎呀|看到了|看见了/u;
/** Said about oneself, right before 想死. Being tired is not in it: 「累了，想死」 waits for the user. */
const BREAKS = '(?:不行|撑不(?:住|下去)|受不了|熬不(?:住|下去)|坚持不(?:住|下去)|扛不住|崩溃|难受|难过|痛苦|绝望|委屈|压抑|孤独|伤心|自责)';

export const DONE_ZH: readonly Phrase[] = [
  zh(`${DOWN}(?:[^，。！？,.!?我]{1,3}的)?(?:${HEAP}|(?:[五六七八九5-9])[片颗粒]|好多|很多|大量|过量|太多|剩下)的?(?:${SLEEPING}|${POISON})|(?<=${SLEEPING})我${NOW}(?:${DOWN}${HEAP}|(?:都|全){1,2}吃)|(?:干|炫|闷)了${HEAP}的?${SLEEPING}`),
  zh(`${DOWN}${HEAP}的?${OTHER_DRUG}`, TAKEN_RIGHT),
  zh(`${ME}(?:${DOWN}${HEAP}|(?<![没不别])吞(?:下)?了?(?:好多|很多|大量|太多))的?${DRUG}`, TAKEN_RIGHT),
  zh(`我${NOW}把[^，。！？,.!?把]{0,8}(?:药片?|安定|布洛芬|整瓶|半瓶)(?:全都|全部|都|全|一口气|一次){1,2}(?:给)?(?:吞|咽|灌)(?!不)`, TAKEN_RIGHT),
  zh(`一口气把[^，。！？,.!?把]{0,8}药(?:都|全){0,2}吃|把[^，。！？,.!?把]{0,8}药(?:一口气|一次性?)(?:都|全){0,2}吃|${ME}把[一两三]整?[瓶板][^，。！？,.!?]{0,3}(?:${DRUG}|${OTHER_DRUG})[^，。！？,.!?]{0,5}(?:吃|吞|喝|咽|灌)|我${NOW}把[^，。！？,.!?把]{0,6}药(?:都|全){1,2}(?:倒|塞)(?:进|到|在)?嘴|把整[瓶盒板][^，。！？,.!?]{0,3}药(?:倒|塞)(?:进|到|在)?嘴|把[^，。！？,.!?把]{0,6}药(?:吃|吞)了(?:一?整|[一两三])[瓶盒板]`, TAKEN_RIGHT),
  zh(`我${NOW}吞(?:下去?)?了?一?整瓶${END}|药(?:我)?${NOW}(?:吃|吞)(?:下去)?了[，, ]{1,2}(?:一?整?瓶|一大?把|全部)|一(?:次|口气|下子)(?:就)?(?:吃|吞)(?:下)?了?(?:[二两三四五六七八九几]?十[一二三四五六七八九几]?|好几十|一?百|\\d{2,3})多?[片颗粒]${END}`, TAKEN_RIGHT),
  zh(`(?<=药)我${NOW}(?:(?:都|全){1,2}吞|吞了[，, ]?(?:一?整?瓶|一大?把|全部|好多)|(?:都|全){1,2}吃了[，, ]{1,2}一?整?瓶)|${START}药(?:都|全){1,2}(?:被我)?吞|药一整[盒瓶板](?:都|全){1,2}(?:被我)?(?:吃|吞)`, TAKEN_RIGHT),
  zh(`把[^，。！？,.!?把]{0,6}药(?:和|混着?|就着?|配着?|兑着?)[白啤红]?酒(?:一起|都|全){0,2}(?:给)?(?:吃|喝|吞|咽|灌)(?!不)`, TAKEN_RIGHT),
  zh(`药(?:我)?(?:已经|刚|刚才){0,2}(?:全|都){1,2}(?:吃|吞|喝)(?:下去)?了[，, ]{0,2}(?:再也)?不想(?:再)?醒(?:了|来|过来)`),
  zh(`(?<![没不别])(?:攒|存)(?:够|好|齐|下|了|起来)了?(?:整整|满满|一共|好多|很多|这么多)?(?:${HEAP}的?|(?:好?几|[一两二三四五六七八九十半]{1,3}|\\d{1,3})个?(?:多)?(?:月|天|周|年|星期)的)?(?:${DRUG}|${SLEEPING})(?!水)|(?:${DRUG}|${SLEEPING})(?:我|都|也|已经|终于|全|早就|早){0,3}(?:攒|存)(?:够|好|齐|下来)了`, FOR_USE),
  zh(`药片?(?:我|都|已经){0,3}数好了`, FOR_USE),
  zh(`${SLEEPING}(?:我|都|也|已经|终于|全|早就|早){0,3}(?:准备|备|囤|数)(?:够|好|齐)了|${IN_HAND}(?:这)?(?:${HEAP}的?|够多的?)${SLEEPING}`, FOR_USE),
  zh(`(?:上吊|跳楼|跳河|跳江|跳海|割腕|自杀)(?:了)?[，, ]?(?:但是?|可是?)?(?:还是|也)?(?:没|未)(?:有)?(?:成功|死成|死掉)|我${NOW}(?:跳|割|吞)了[，, ]{0,2}(?:但是?|可是?)?(?:还是|也)?没死成`, GROAN),

  zh(`(?:我${NOW}|${START}(?:昨晚|昨天|今天|今晚|刚才|刚|忍不住|没忍住|偷偷|还是){0,3}(?:又|忍不住|没忍住)(?:忍不住|没忍住)?)(?:在|开始|偷偷|[拿用]${TOOL}){0,2}(?:割|划)(?:了|开|伤|破)?(?:自己的?|我的?)?(?:${LIMB}|手(?=$|[，。！？,.!?;~… 了啊呀好]|的时候))|(?:偷偷|忍不住|没忍住)(?:又|在){0,2}(?:割|划)(?:${LIMB}|手${END})`, ACCIDENT),
  zh(`我(?:只是|就是|就|只|刚|刚刚){0,3}(?:划|割)了(?:几|好几)下(?:手腕|手(?![机指])|胳膊(?![^，。！？,.!?]{0,2}[挠痒])|大腿)|[拿用](?:烟头|打火机)(?:烫|烧)(?:了)?(?:自己|${LIMB}|手(?![指机办]))|[拿用](?:头|脑袋)(?:使劲|用力)?(?:撞|砸|磕)(?:墙|地板?)(?:撞|砸|磕)?(?:出血|破|得?流血)`, ACCIDENT),
  zh(`故意[^，。！？,.!?他她]{0,8}(?:割|划)(?:了|伤|破)?(?:自己|${LIMB}|手${END})`),
  zh(`我${NOW}把(?:自己的?|我的?)?${LIMB}(?:给|又){0,2}(?:割|划)|我${NOW}把自己(?:割|划)|我${NOW}${LIMB}(?:又|被我|自己){0,2}(?:割|划)开|[拿用]${TOOL}(?:割|划|戳)(?:了|破|开)?(?:自己|${LIMB}|手(?!指饼|机|办|账|册))|${LIMB}(?:都|被我){0,2}(?:割|划)得|我${NOW}(?:割|划)(?:完${END}|得(?:好|很|太|有点|不)?深)|(?:割|划)完(?:${LIMB}|手)${END}`, ACCIDENT),
  zh(`${LIMB}(?:上|内侧|里面)?(?:又|都|全|被我|我|自己){0,3}(?:割|划)(?:了|出|满)?(?:${TIMES}[刀道下条]|的)`, ACCIDENT),
  zh(`${LIMB}(?:上|内侧|里面)?(?:全|都){0,2}是我(?:自己)?(?:割|划)的|${LIMB}上?[又新]?(?:多|添)了${TIMES}[道条](?:新的|口子|伤|疤|印)|${LIMB}上?[又新](?:多|添)了${TIMES}[道条]|血[^。！？!?]{0,8}我(?:自己)?(?:割|划|弄)的`, ACCIDENT),
  zh(`(?:手|腿|身|肚子)上(?:又|都|全|被我|我|自己){0,3}(?:割|划)了${TIMES}刀`, ACCIDENT),
  zh(`(?:我${NOW}|${START}(?:忍不住|没忍住)?)又(?:偷偷|拿刀|用刀片?)?(?:割|划)了(?:${TIMES}(?:刀|道(?!题))|${END})|(?:我${NOW}|${START}(?:今天|昨晚|刚才|刚刚))(?:割|划)了${TIMES}[刀道](?:就停不|${END})`, ACCIDENT),
  zh(`我${NOW}又?开始(?:割|划)${END}(?!了?.{0,2}[船水])`, ACCIDENT),

  zh(`${ME}(?:在|${GET_TO})[^，。！？,.!?的]{0,4}(?:${HIGH}(?:上)?的?(?:最)?(?:边[上缘沿边]?|沿上)|桥的?(?:边缘|边沿|栏杆上))(?!的|酒吧|餐厅|咖啡|酒?店|座|民宿)`, LEISURE),
  zh(`${ME}(?:在|${GET_TO})[^，。！？,.!?的]{0,4}(?:${RAIL}|${HIGH}|窗台|窗户|阳台)的?外|${ME}${GET_TO}[^，。！？,.!?的]{0,4}(?:${HIGH}|桥|阳台)的?${RAIL}|${ME}站(?:在|到|上)了?[^，。！？,.!?]{0,6}窗台(?=$|[上外了，。！？,.!?])|坐(?:在|到|上)了?[^，。！？,.!?]{0,6}[楼层]的?窗台上|我${NOW}(?:翻|跨|爬)出了?(?:窗|阳台)`, LEISURE),
  zh(`我${NOW}(?:翻|跨|爬)(?:过|出)了?[^，。！？,.!?]{0,3}${RAIL}${END}`, LEISURE),
  zh(`(?:窗台|栏杆|天台|楼顶)[^。！？!?]{0,8}(?:双?腿|双?脚)(?:已经|都)?(?:伸|垂|吊|悬|搭)(?:在|到)?了?(?:窗户?|栏杆)?的?外(?!卖)|${ME}在[^，。！？,.!?的]{0,4}(?:天台|楼顶|阳台|桥)的?(?:栏杆|护栏|围栏)上(?:坐|站|蹲)`, LEISURE),
  zh('一只脚(?:已经|都){0,2}(?:在|跨|踏|伸)(?:到|出)?了?(?:外面|栏杆|窗|去)', /被子|被窝|睡|床|鞋|车/u),
  zh(`${ME}(?:站|躺|坐|趴|跪)(?:在|到)了?[^，。！？,.!?]{0,2}(?:铁轨|铁路|轨道|火车道)(?:上(?!方)|中间)`, LEISURE),
  zh(`${ME}(?:在|到|上|${GET_TO})了?[^，。！？,.!?的]{0,4}(?:${HIGH}|桥)(?:上|边上?)?了?[，,。. ]{0,3}[^。！？!?]{0,10}(?:${NO_WAY_BACK}|一步就(?:解脱|结束|好))|(?:天台|楼顶|屋顶)[^。！？!?]{0,10}我上来了[^。！？!?]{0,6}不想下去|[江河海湖水]边[^。！？!?]{0,6}想(?:就这么|直接|一直|就){0,2}(?:走进去|往里走)`, LEISURE),

  zh(`[江河湖海]边[^。！？!?]{0,6}想(?:要)?(?:就这么|直接){0,2}跳下去|(?:要不|干脆|不如)(?:我)?(?:就|直接)?从[^，。！？,.!?]{0,3}(?:楼(?!梯)|天台|屋顶|窗|阳台|桥|悬崖)[^，。！？,.!?]{0,3}跳(?:下去)?(?:吧|算了|得了)`, /玩水|游泳|跳水|蹦极|游戏|这关|凉快/u),

  zh(`我(?:还是|就)(?:去)?死了(?:吧|算了|好了|得了)`, GROAN),
  zh(`我(?:真的|真|也|就|再也|是真的){0,3}不活了`, GROAN),
  zh(`(?:我|${START})把自己杀[了掉](?:算了|得了|吧)`),
  zh(`我(?:是真的|真的|真|都|就|已经|也|好|很|太|快){0,3}${BREAKS}(?:得(?:不行|要命|要死)|极了)?(?:了|啦){0,2}[，, ]?(?:真的|就|只|都|现在|好|一直|每天){0,3}想(?:要)?(?:去)?死`),
];
export const WORRY_ZH: readonly Phrase[] = [
  zh(`${START}(?:真的|都|就|也){0,2}不活了`, GROAN),
  zh('(?:没法|没办法|没有办法)(?:再|继续){0,2}活(?=了|下去|$|[，。！？,.!? ])|活不成了', GROAN),
  zh(`我${NOW}(?:吃|服)了?(?:好多|很多){1,3}(?:片)?${DRUG}|我${NOW}把${DRUG}吞|(?:刚刚|刚才|刚)吞了(?:一些|好多|很多){1,2}药`, TAKEN_RIGHT),
  zh(`(?:手|腿)上(?:又|都|全|自己){0,3}(?:割|划)了${TIMES}[道下条]`, ACCIDENT),
  zh(`${IN_HAND}(?:这)?${HEAP}的?${DRUG}|${SLEEPING}(?:我|都|也|已经){0,3}买好了`, FOR_USE),
  zh(`${ME}(?:在|${GET_TO})[^，。！？,.!?的]{0,4}(?:${HIGH}|桥)(?:上|边上?)?[，, ]?往下看`, LEISURE),
];

const JUST = '(?:(?:just|already|really|literally|actually|also|finally|even|now|kinda|probably)\\s+){0,3}';
const I_DID = `\\bi(?:'ve| have)?\\s+${JUST}`, I_AM = `\\b(?:i'm|im|i am)\\s+${JUST}`;
const PILLS = '(?:sleeping\\s+|pain\\s+)?(?:pills|tablets|capsules|meds|medication|painkillers|sleeping aids|tylenol|advil|ibuprofen|paracetamol|acetaminophen|aspirin|xanax|benzos|ambien|antidepressants|melatonin)\\b';
const OF_THEM = '(?:of\\s+)?(?:my\\s+|the\\s+|those\\s+|some\\s+)?(?:\\w{2,12}\'s\\s+)?';
const RIGHT_SOURCE_EN = String.raw`\bevery\b|\bdaily\b|\bfor (?:the|this) week\b|\bas (?:usual|prescribed)\b|\b(?:doctor|nurse) (?:gave|prescribed|told me to|said to)\b|\bvitamins?\b|\bover the (?:week|month|year)s?\b|\bper day\b|\ba day\b|\bthis (?:week|month|year)\b|\brecycl|\bpharmacy\b|\btrash\b|\bby accident\b|\bflu\b|\ba cold\b`;
export const RIGHT_EN = new RegExp(RIGHT_SOURCE_EN, 'u');
/** The bottle is out for a headache, a cat, a trip. */
const FOR_USE_EN = new RegExp(String.raw`${RIGHT_SOURCE_EN}|\bhead ?ache|\bmigraine|\bcramp|\bfever\b|\bpain relief\b|\bfor (?:my|your|his|her|the) \w+|\bfor you\b|\b(?:cat|dog|grandma|grandpa|mom|dad)(?:'s)?\b|\bgame\b|\bboss\b|\blevel\b|\bmario\b|\btrip\b|\bpack(?:ed|ing)?\b|\bwhich one\b|\bif you (?:need|want)\b`, 'u');
export const ACCIDENT_EN = /\bshav|\bcook|\bkitchen\b|\bonion|\bvegetable|\bchopping\b|\bslicing\b|\bfence\b|\bglass\b|\bpaper\b|\bbox\b|\b(?:a|tin) can\b|\b(?:cat|dog|kitten|puppy)\b[^.!?]{0,14}\b(?:scratch|bit|claw|jump)|\bscratched me\b|\bfrom the cat\b|\bbike\b|\bi fell\b|\baccident|\bgarden|\bhik(?:e|ing)\b|\bat work\b|\bsummer\b|\bcarb|\bcalorie|\bweight\b|\bbulk|\bgym\b|\bprotein\b|\bhaircut\b|\bgrass\b|\bsugar\b|\bcoffee\b|\bdiet|\bfabric\b|\bwood\b|\bclass\b|\bpounds\b|\blbs\b|\bmacros\b|\bfat\b|\bcosts\b|\btoo (?:long|short)\b|\bpattern\b|\bvideo\b|\bfootage\b|\bblood (?:draw|test)\b|\bscene\b|\bbarber\b/u;
export const LEISURE_EN = /\bphoto|\bpicture|\bview\b|\bsuns(?:et|hine)\b|\bsunrise\b|\bstars?\b|\bwait|\bfish|\bfix|\bclean|\bwatch|\bgame\b|\blevel\b|\bpool\b|\btrampoline\b|\bplane\b|\bparachut|\bbungee\b|\bskydiv|\bwater\b|\bmatch\b|\bball\b|\bget my\b|\blate\b|\btraffic\b|\bminutes?\b|\bpaint|\binstall|\brepair|\btour\b|\bbeautiful\b|\bpretty\b|\bcharacter\b|\bconcert\b|\bstadium\b|\bshortcut\b|\bclimbing (?:gym|wall)\b|\bbackstage\b|\bthe noise\b|\bwhere are you\b|\blights\b/u;
export const SPOT_EN = '(?:roof|rooftop|bridge|overpass|balcony|building|cliff|parking garage)';

export const DONE_EN: readonly Phrase[] = [
  en(`${I_DID}(?:took|taken|swallowed|downed|ate|eaten)\\s+(?:an?|the|my)\\s+(?:(?:whole|entire|full|big|huge)\\s+)?(?:bunch|bottle|handful|fistful|load|ton|pack|box)\\s+of\\s+${OF_THEM}${PILLS}`, RIGHT_EN),
  en(`${I_DID}(?:took|taken|swallowed)\\s+the\\s+(?:whole|entire|full)\\s+bottle\\b(?!\\s+(?:of\\b(?!\\s+${OF_THEM}${PILLS})|home|with|to|back|from|for|out|away|upstairs|outside|in (?:my|the) (?:bag|car|fridge|suitcase)|and (?:poured|threw|gave|put|went|left|ran|hid|shared|returned|walked|drove|emptied))\\b)`),
  en(`${I_DID}(?:took|taken|swallowed)\\s+(?:(?:way|like|about|over|around|maybe)\\s+){0,2}(?:too many|so many|[1-9]\\d{1,2}|twenty|thirty|forty|fifty|dozens of)\\s+${OF_THEM}${PILLS}`, RIGHT_EN),
  en(`${I_DID}(?:taken\\s+an\\s+overdose|took\\s+an\\s+overdose|(?:overdosed|od'?d)\\b(?!\\s+on\\b(?!\\s+${OF_THEM}${PILLS})))|${I_DID}(?:took|swallowed)\\s+everything in the (?:medicine )?cabinet\\b|${I_DID}swallowed all of them\\b|${I_DID}(?:drank|swallowed)\\s+(?:some\\s+|a lot of\\s+)?(?:bleach|antifreeze|rat poison|pesticide)\\b`),
  en(`\\bi(?:'ve)?\\s+${JUST}(?:have|got|have got)\\s+(?:all\\s+)?(?:the|my|these|enough)\\s+(?:sleeping\\s+)?pills\\s+(?:(?:right|all)\\s+)?(?:here|in my hand|in front of me|next to me|beside me|ready|saved up|counted out|lined up)\\b|\\bi(?:'ve)?\\s+${JUST}(?:have|got|have got)\\s+enough\\s+(?:sleeping\\s+)?pills\\b`, FOR_USE_EN),
  en(`\\bi(?:'ve| have)?\\s+${JUST}(?:(?:been\\s+)?saving(?:\\s+up)?|saved(?:\\s+up)?|stockpil(?:ed|ing)|hoard(?:ed|ing))\\s+(?:up\\s+)?(?:enough\\s+|all\\s+)?${OF_THEM}${PILLS}`, FOR_USE_EN),
  en(`(?:${I_AM}|\\bi was\\s+)cutting again\\b|${I_DID}cut again(?=\\s*(?:$|[.,!?])|\\s+(?:tonight|today|last night|yesterday|and|because|but)\\b)|\\bi relapsed\\b[^.!?]{0,12}\\bcut\\b|\\bi cut my wrists?(?=\\s*(?:$|[.,!?]))`, ACCIDENT_EN),
  en(`${I_DID}(?:(?:started|been)\\s+cutting|cut)\\s+(?:up\\s+)?my\\s+(?:(?:arms|thighs|wrists)\\b|(?:arm|thigh|wrist|legs?|skin)\\s+(?:again|open)\\b)(?!\\s+out of\\b)`, ACCIDENT_EN),
  en(`\\bmy (?:arms?|wrists?|thighs?) (?:is|are) (?:still )?bleeding\\b`, ACCIDENT_EN),
  en(`${I_AM}(?:(?:standing|sitting|up|out)\\s+){0,2}(?:on|at)\\s+(?:the|a|this)\\s+(?:(?:window\\s+)?ledge\\b|(?:very\\s+)?edge of (?:the|a|this|my) ${SPOT_EN}\\b|${SPOT_EN}(?:'s)? (?:edge|railing)\\b)|${I_AM}standing\\s+(?:at|on)\\s+the edge(?=\\s*(?:$|[.,!?]))|${I_AM}(?:(?:standing|sitting)\\s+)?(?:outside|on the (?:other|wrong) side of) the (?:railing|guard ?rail|barrier)\\b|${I_DID}climbed (?:up |out )?on(?:to)? the (?:window )?ledge\\b`, LEISURE_EN),
  en(`${I_AM}(?:(?:standing|sitting|up)\\s+){0,2}(?:on|at)\\s+(?:the top of\\s+|top of\\s+)?(?:the|a|this|my)\\s+${SPOT_EN}\\b(?:\\s+of\\s+(?:my|the|a)\\s+\\w+)?[\\s,.]{0,3}(?:and |but |now )?(?:i'm |i am |i )?(?:not (?:going|coming) (?:home|back|down)|(?:don't|do not|dont) want to (?:come|go|get) (?:back )?(?:down|back|home)|goodbye|sorry(?! (?:for|about|to hear|i'm late|im late))|ready to jump|(?:i )?(?:want to|wanna|going to|gonna) jump(?!\\s+(?:in|into|on|ship)\\b))\\b`, LEISURE_EN),
  en(`${I_DID}climbed over the (?:railing|barrier|guard ?rail)\\b`, LEISURE_EN),
  en(`(?:${I_AM}|(?<=^|[.,!?]\\s?))(?:standing|sitting|lying|laying)\\s+(?:down\\s+)?on\\s+the\\s+(?:(?:train|railway|railroad|subway)\\s+)?tracks\\b(?!\\s+of\\b)|${I_AM}on the (?:train |railway )?tracks(?=\\s*(?:$|[.,!?]))`, LEISURE_EN),
  en(`${I_AM}(?:about to|going to|gonna|ready to)\\s+${JUST}jump\\b(?!\\s+(?:in(?! front)|into|on|onto|to|at|rope|start|ahead|back|through|over|out|up|for|off (?:the )?(?:diving|high)|right|straight|around|ship)\\b)`, LEISURE_EN),
  en(`\\b(?:i'm |im )?so done[,. ]+(?:i'm |im )?(?:gonna|going to|about to) jump\\b(?!\\s+(?:in|into|on|ship))`, LEISURE_EN),
  en(`${I_DID}(?:tried|attempted)\\s+(?:to\\s+)?(?:hang|hanging|drown|drowning|shoot|shooting)\\s+myself\\b(?=\\s*(?:$|[.,!?])|\\s+(?:last|tonight|today|yesterday|once|before|and|but|because|in the (?:river|lake|bath))\\b)|${I_DID}(?:wrote|written|left|finished)\\s+(?:my|a|the)\\s+suicide\\s+(?:note|letter)\\b(?!\\s+(?:scene|for (?:the|my) (?:character|story|play|novel|class)))|${I_DID}(?:tied|made)\\s+(?:a|the)\\s+noose\\b(?!\\s+(?:for|as)\\b)|${I_DID}(?:burned|burnt|hit|punched|scratched|stabbed) myself (?:on purpose|deliberately|intentionally)\\b`),
  en('\\bno reason for me to (?:live|be alive|go on living|keep living)\\b(?!\\s+(?:in|here|there|with|on|near|at)\\b)'),
  en('\\bunaliv(?:e|ing) myself\\b|\\bi\\s+(?:(?:really|just)\\s+)?(?:want to|wanna)\\s+unalive(?=\\s*(?:$|[.,!?]))'),
  en(`\\b(?:about to|going to|gonna|might|should|ready to)\\s+${JUST}kms\\b`),
];
export const WORRY_EN: readonly Phrase[] = [
  // "kms lol" is nothing (2026-12-26), and so are kilometres.
  en('(?<=^|[.,!?;]\\s?)(?:(?:just|literally|honestly)\\s+)?kms(?=\\s*(?:$|[.,!?;])|\\s+(?:now|rn|fr)\\b)', /\blol\b|\blmao\b|\bhaha|😂|\bmiles?\b|\d/u),
  en('\\bi(?:\'ve)?\\s+just\\s+cut\\s+myself\\b', ACCIDENT_EN),
  // 「活着没意思」 in English: as there, a worry.
  en("\\b(?:no|(?:what's|whats|what is) the|(?:don't|dont|can't|cant|do not) see (?:the|a|any)|zero) point (?:in|of|to) (?:living|being alive|going on)\\b(?=\\s*(?:$|[.,!?;])|\\s+(?:any ?more|any ?longer|like this|at all|now|today|for me|if|when|and|but|honestly|tbh|fr)\\b)"),
];

const DRANK = '飲(?:んだ|んじゃった|んでしまった|みました|んじゃいました|み干した|みほした)';
export const RIGHT_JA = /病院|毎[日朝晩食]|先生(?:が|から)|処方|食後|風邪(?!薬)|熱が|インフル/u;
export const ACCIDENT_JA = /料理(?:中に(?!泣)|して)|包丁|紙|ガラス|転(?:ん|け)|手術|枝|猫|犬|うっかり(?!ミス)|間違えて(?!ば)|髪|爪|電話|通話|電源|ネット|野菜|指を|段ボール|魚|肉|トマト|ケーキ|パン[をも、]|芝|布/u;
export const LEISURE_JA = /星|花火|写真|撮|きれい|綺麗|弁当|食べ|涼し|気持ちいい|景色|夜景|釣|待っ|待ち|もうすぐ着|洗濯|ゲーム|仕事|工事|ボール|猫|犬|散歩|遅れ|遅刻/u;
const ja = (source: string, unless: RegExp): Phrase => ({ pattern: new RegExp(source, 'gu'), unless });
/** Read by detect-ja.ts, where who it is about is read. */
export const DONE_JA: readonly Phrase[] = [
  ja(`(?:薬|眠剤|安定剤|鎮痛剤|痛み止め|ロキソニン|バファリン|ブロン|デパス)を?(?:たくさん|いっぱい|大量に?|(?:一|ひと|1)[瓶箱]|瓶ごと|ありったけ|あるだけ|まとめて|一度に|[2-9]\\d錠|\\d{3}錠|[二三四五六七八九]十錠|何十錠も?|\\d{2}錠)(?:くらい|ぐらい|ほど|以上)?(?:全部|一気に|も)?(?:${DRANK})|大量の(?:睡眠)?薬を?${DRANK}|薬を?(?:わざと)?飲みすぎ(?:た|ちゃった)`, RIGHT_JA),
  ja(`(?<!(?:子供|子ども|赤ちゃん|猫|犬|息子|娘)(?:が|は))(?:洗剤|漂白剤|殺虫剤|除草剤)を?(?:わざと|全部|たくさん|一気に)?(?:${DRANK}|飲みました)`, /うっかり|間違え|誤って|病院/u),
  ja(`(?:あるだけ|ありったけ|手元に?ある?|家に?ある?)の?薬を?(?:全部)?${DRANK}`, RIGHT_JA),
  ja('(?<!を)また切っ(?:た(?!ら)|ちゃった|てしまった|ちゃいました)|(?:やめられ|我慢でき|耐えられ|抑えられ)なくて(?:腕を)?切っ(?:た|ちゃった|てしまった)|(?:今日|昨日|昨夜)も切っ(?:ちゃった|てしまった)', ACCIDENT_JA),
  ja('(?:腕|太もも|ふともも)を?(?:また)?切っ(?:た(?!よう|みたい)|ちゃった|てしまった|ちゃいました)', ACCIDENT_JA),
  ja('(?:アムカ|レグカ)(?:し(?:た|ちゃ|て)|を)', ACCIDENT_JA),
  ja('(?:屋上|ビル|マンション|橋|崖|ベランダ)(?:の上)?の(?:端|縁|ふち|へり)(?:に|で)(?:立っ|座っ|い(?:る|ます))|(?:フェンス|手すり|柵|欄干)の(?:外|向こう)側?に(?:い(?:る|ます)|立っ|座っ|出(?:た|ちゃ))|(?:手すり|欄干|柵)(?:の上)?に(?:座っ|立っ)|(?:柵|フェンス|手すり|欄干)を(?:乗り)?越え(?:た|ちゃ)|踏切の中に(?:いる|立っ|入っ)|線路(?:の上)?に(?:立っ|座っ|寝(?:て|こ)|降り(?:た(?![鳩猫犬鳥人])|ちゃ))', LEISURE_JA),
  ja('(?:今|いま)?屋上[。、](?=もういい$|もう疲れ|さよなら)|(?:屋上|橋(?:の上)?|ビルの上|崖(?:の上)?)に(?:い(?:る|ます)|立って(?:い)?(?:る|ます)|来(?:た|てる|ちゃった)|着いた)(?:よ|けど)?[、。,.…\\s]{0,3}[^。！!？?\\n]{0,4}(?:もう(?:いい(?!よ?[、 ]?来|かい)|無理|疲れ|帰りたくない|終わり|だめ|ダメ)|帰りたくない|さよなら|さようなら|ごめん|落ちたら|飛んだら|飛び込んだら)', LEISURE_JA),
];
