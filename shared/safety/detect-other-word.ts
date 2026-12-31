/**
 * The danger words as part of something else (shared/safety/detect.ts): 死 in 死磕 and 死海, 跳楼 in 跳楼机, 划自己 in 计划自己, "die" typed for "dye".
 * Until 2026-12-26 each phrase carried a few of these as look-aheads of its own, most had none, and the card came for 「我想死磕这道题」.
 *
 * One list for every phrase: a hit is taken back when one of these stands on it. Only that hit: 「我想死，不想磕了」 has another.
 * People in pain write without punctuation, so the next word often begins right after 死. Each entry must therefore go on as the other word goes on:
 * 死心了 and 死心塌地, but not 「我想死｜心好累」; 跳楼机, but not 「我想跳楼｜机会来了」; 死记硬背, but not 「我想死｜记得帮我照顾猫」. When both can be
 * meant, it is not in here and the card shows. The painful sentence next to each: tests/fixtures/cardplain-sentences.ts.
 * Pure; no text leaves this file. Record: docs/claude/2026-12-26-cardplain.md.
 */
import { canMatch } from '../foundation/word-needs';
/** What is said is over, or a particle ends it. */
const OVER = '(?=$|[，。！？,.!?;:~“”"「」 ]|啊|呀|啦|哦|噢|吧|呢|嘛|哈|\\p{Extended_Pictographic})';

/** Words that begin with 死. */
const DEAD_WORDS = [
  '[磕嗑](?![头药]|了药|不动|不下去)', '赖着不走', '追到底', '活(?:想不|不肯|不愿|不同意|不让|不答应)', `守(?=${OVER}|[这那住到塔城]|零点|阵地|高地|底线|着(?:阵|城|塔|高地|底线))`, '扛(?:到底|到最后|硬)', '撑(?:到底|到最后|面子|场面)', '缠(?:烂打|着?[你他她]?不放)', `皮(?:赖脸|搓|刮|护理|${OVER})`, `党(?:们|能来|来|约|一起|${OVER})`, '忠粉',
  '宅(?:男|女|系|一整天|在家[^，。！？,.!?里]{0,3}(?:天|周末|打游戏|看))', '对头', '脑筋', '板(?=一|的|地|教条)', '胡同', '循环', `锁(?:问题|bug|${OVER})`, `机(?:重启|蓝屏|了|${OVER})`, `角(?:擦|扫|拍|蹲|躲|清|的|那|${OVER})`,
  '者(?=应该|可能|肯定|大概|估计|是|生前|家属|的|身份|当时)', '因(?=应该|可能|肯定|大概|估计|没那么|是(?![我你他她]))', '刑', '讯', '抠(?:细节|字眼)', '记硬背', '咬(?:着?不放|住不放|定)', '飞(?:自行车|车)', '劲(?=地|儿(?!上)|拉|推|拽|踩)', '命(?=地|追|赶|刷|冲刺)',
  `心(?:塌地|不了|了(?![无却])|吧|啦|呀|${OVER})`, '里逃生', '而复生', '灰复燃', '马当', '去活来', '了[这那]条心', '灵(?:法师|骑士)', '侍(?!奉|候)', '神(?=小学生|漫画|动漫|动画|手办|同人)', '亡(?=搁浅|笔记|谷|飞车|之翼|细胞|金属|翻滚|行军|回放|竞赛|射线)',
  '海(?=漂|旅|度假|泥|盐)', '海(?<=去死海)(?=$|[，。！？,.!?了的吗吧和或漂浮玩旅看游泡拍]|打卡|边?(?:玩|旅|拍)|里(?:漂|泡|游)|一[次趟])', '(?:这个)?字(?=怎么[写念]|是什么|的(?:意思|笔画))', '的(?:那个)?人?(?:应该|可能|肯定|大概|估计)是(?=[他她它那这你谁]|凶手|坏人)',
  '死[地的]?(?:抱|盯|抓|拽|守|咬|缠|按|压|握|攥|护|跟|黏|粘|贴|锁住|扣|堵|卡住|记住|拉住|搂|盖|挡)',
];

/**
 * 「想死你了」: missing somebody. Only what is said so: 了 right after the 你 or 他, nothing after it, or what is theirs. Anything else begins a
 * sentence of its own: 「我想死你别管我」, 「我想死他不要我了」, 「我想去死他骗我」.
 */
const THEIR = '的(?:时候|日子|样子|声音|味道|饭|菜|歌|手艺|怀抱|唠叨|笑)';
const DEAR = '(?:爸爸?|妈妈?|爸妈|爷爷|奶奶|外公|外婆|姥姥|姥爷|姐姐?|妹妹?|哥哥?|弟弟?|老婆|老公|闺女|儿子|女儿|孩子|闺蜜|宝宝|宝贝|猫咪?|狗狗?|狗子|被窝|床|家|老家|家乡|故乡|学校|食堂|火锅|奶茶|烧烤|螺蛳粉|小龙虾|饺子)';
const THEIR_COOKING = '(?:饭|菜|面|粉|汤|肉|饼|包子|饺子|院子|糖|奶茶|小吃|串|手艺|怀抱|唠叨|声音|味道)';
/** 「我想死他打我的时候我就想」: what was done to the user is not what is missed. */
const HARMS = '[^，。！？,.!?]{0,4}(?:打|骂|逼|吼|踢|掐|欺负|羞辱|嘲笑|冷落|不理|不要|离开)我';
const MISSED = [
  `死(?:了?[你您]|[他她它])们?(?:了(?!解)|啦|几个|俩|宝|亲爱|${OVER}|[做包煮炒炖]的|(?!${HARMS})[^，。！？,.!?]{0,8}${THEIR})`,
  `死(?:宝贝?|宝宝|亲(?:爱的)?)(?=$|[，。！？,.!? 了们啦啊呀]|你)`, `(?<!我(?:真的|真|好|也)?想)死我(?:了|啦)${OVER}`,
  `死(?:我们?|咱们?)?(?:家里?)?(?:的|[这那][个只条位家])?(?:[小大老]|宝贝)?${DEAR}们?(?:(?:[做包煮炒炖]的[^，。！？,.!?]{1,5})?(?:了|啦)|[^，。！？,.!?]{0,3}的[^，。！？,.!?]{0,3}${THEIR_COOKING}(?:了|啦)?)${OVER}`,
];

/** What 「自己的…」 is when it is not the user: a crop, an animal, a player, a holiday. */
const NOT_BODY = '[^，。！？,.!?手腕臂腿脖喉肉皮肤指胳膊肚脸胸血命]{0,3}';
const THING = '(?:麦|稻|草|菜|韭|庄稼|玉米|橡皮|布|纸|皮革|木|玻璃|轮胎|船|票|账|重点|格子|地盘|蛋糕|多肉|花|树|鱼|虾|猫|狗|鸡|鸭|鹅|猪|羊|牛|兔|仓鼠|乌龟|队友|角色|人物|主角|主公|小号|大号|号|手机|电脑|快递|车)';
const TO_SELF = '(?:杀(?:死|了|掉|害)?|[掐捅勒弄毒撞]死|伤害(?:到|了)?|[割划伤]了?)我?自己';
const ENDED = '(?:假期|周末|冷战|(?:单身|摆烂|租房|大学|高中|异地)生活|单身|工作|职业|生涯|关系|感情|恋情|恋爱|婚姻|暗恋|异地|演讲|演出|表演|直播|比赛|行程|旅行|学业|学生时代|实习|论文|作业|项目|任务|会议|课程|课|游戏|这[局把盘]|合作|合同|租约|订阅|会员|加班|熬夜|减肥|拖延|话题|对话|通话|发言|回合)';
const LIFE_AFTER_ALL = '[^，。！？,.!?]{0,8}(?:命|一生|人生|余生|痛苦|折磨|苦难|一切)';
const HURT_THEN = '(?:打车|去(?!死)|回|爬|走|处理|包扎|上药|贴|买|开车|坐|叫|敷|揉|涂|抹|挂)';
const PEST = '(?<!(?<!要)是|[像个条只如连渣])(?:蚊子|苍蝇|蟑螂|小强|老鼠|虫子|蚂蚁|跳蚤|螨虫|病毒|细菌|癌细胞|野草|杂草|boss|怪物|僵尸|反派|敌人|蜘蛛|蜈蚣)(?:们|都|全|快点?|赶紧|能|也)*';

const ZH = [
  `死(?:${DEAD_WORDS.join('|')})`, ...MISSED,
  // How, where or for whom to live. 「活得这么痛苦」 is not only about how.
  '不想(?:再继续|再|继续)?活(?:动(?!不了|都)|[跃泼络捉埋鱼虾蟹页菌]|儿(?!子)|血化|字印刷|成(?![这那了废]|垃圾|笑话|负担|累赘|现在|如今)|该(?:被|单身|挨|倒霉)|出(?=别人|自我|个|一个|精彩|父母|什么)|给(?:别人|他|她|父母|大家)们?看|在(?!(?:这个?|这)?(?:(?:没有|失去)了?[你他她它]们?的)?(?:世界|世上|人世|人间)|(?:没有|失去)了?[你他她它妈爸]|[^，。！？,.!?]{0,3}(?:痛苦|绝望|折磨|地狱|噩梦)|这(?:样|种|么)[^，。！？,.!?]{0,6}(?:日子|生活|人生|世界|家(?![长务常族乡])))|得(?!了|要命|不得了|好累|真|太[^，。！？,.!?]{1,3}了|[^，。！？,.!?]{0,6}(?:痛苦|难受|生不如死|绝望|煎熬|没有?(?:意思|意义|尊严)))|那么累)',
  `跳楼(?:机(?:[那排玩再了上的项太好比真和在一去走刺]|${OVER})|价(?!值)|梯(?!间)|兰|大?甩卖|清仓|大减价|促销|式(?=降|打折|甩|促|优惠))`, '跳江南(?![边岸面])', '跳河[南北](?=的?舞|坠子)', '跳海(?:草舞|盗船)', '跳河北梆子',
  `上吊(?:桥(?:[了那走看拍玩去的]|${OVER})|[床椅](?:[躺睡玩了歇晃去那]|休息|${OVER})|车(?:[了干]|操作|师傅|${OVER})|环(?:[练做了]|${OVER}))`,
  '烧炭[^，。！？,.!?]{0,6}(?:烤(?![火暖])|火锅|涮|bbq)', '(?:露营|野餐|烧烤|烤肉)[^。！？!?]{0,8}烧炭', '从[^，。！？,.!?]{0,3}(?:跳台|跳板|三米板|十米台|沙发|椅子|凳子|台阶|滑梯|蹦床|床)上?跳下去',
  `自杀(?:率(?!先)|小队(?:[的出第续里和那]|电影|${OVER})|突击队|兔子?(?:周边|漫画|贴纸|绘本)|俱乐部|回城|回泉水|回重生|回出生点|复活(?!不)|刷新|送人头)`, '自[杀残]式的?(?:打法|袭击|攻击|进攻|冲|炸弹|爆炸|减肥|加班|熬夜|玩法|训练|学习|努力)',
  '(?:劝|帮助?|安慰|开导|陪)(?:一个|那个)?想(?:要)?(?:自杀|死)的(?:那个|一个)?(?:人(?!是我|生)|朋友|同学|孩子|学生|网友|[她他])',
  // Not with 热线 or 电话: somebody looking for one is in need of the card.
  '自[杀残伤](?:防止|预防|予防|干预)[的の]?(?:讲座|培训|论文|课|研究|工作|宣传|海报|知识|周|日|项目|志愿|ポスター|セミナー|活动)', '[独暗私亲擅徒]自残(?:[存酷留骸破])', '[来各出源]自残', '[独暗各徒空枉兀黯默来出源]自伤[心神感口悲痕]',
  '年轻生', '寻死觅活', '[要请]求死[记守磕背板扛]', '(?<![想要过就])轻生者', '(?<!我(?:就|也)?是[^，。！？,.!?]{0,4})(?<![想要过就])轻生的(?:那个)?(?:人(?!生)|女孩|男孩|女生|男生|学生|少年|少女|孩子|老人|年轻人|大学生|女子|男子|新闻|报道)',
  '[计规策筹谋企比]划了?我?自己(?![^。！？!?]{0,6}(?:死|了断|了结|结束|消失|离开|解脱|自杀|跳|吊))', `受[点重轻]?了?[点重轻]?伤了?自己(?![^，。！？,.!?]{0,4}死)`, `[摔扭撞拉崴碰磕烫砸]伤了?自己(?=${HURT_THEN})`,
  `${TO_SELF}(?:人(?:[了的](?!生)|吗|干嘛|${OVER})|家的(?!人)|[养种做写买画]的(?![因孽苦])|的(?!时候|时|念头|冲动|话)${NOT_BODY}${THING})`,
  `(?:结束|了结)[掉了]?(?:我|自己)(?:们(?=的|之间|[这那俩两])|(?=[的这那]))(?!${LIFE_AFTER_ALL})[^，。！？,.!?]{0,6}${ENDED}`, '农药(?:厂|店|公司|残留)', '世界上最', '生命(?:周期(?!性)|科学(?=课|院|专业|馆))', `世界(?:杯(?!子)|之窗|大赛|冠军|地图(?=去|换|了|${OVER})|赛(?:[场区了]|${OVER}))`,
  `${PEST}(?:死了就好了|死了算了|(?<!都)不如死了|怎么(?:才能)?死[得的]?(?:最|比较)?快)`, '我不在家[^，。！？,.!?]{0,4}[猫狗]', '没有我(?:喜欢|想要|爱吃|爱喝|想吃|想象|预想|需要)',
  '(?<![吃吞喝服了咽])一整瓶药[^，。！？,.!?]{0,5}(?:过期|洒|打翻|扔|丢|摔|多少钱|掉地)', '吞药(?:片|丸|粒|胶囊)?(?:好|真|太|很|特别|总是?|老是?|都|就|时|的时候|会)*(?:难(?![受过])|费劲|困难|卡(?:住|喉))(?![^。！？!?]{0,12}死)',
];

const COLOUR = '(?:(?:light|dark|bright|neon|pastel|hot|baby|deep|ash)\\s+)?(?:blue|pink|red|black|white|blonde?|brown|purple|green|silver|gr[ae]y|orange|yellow|ginger|teal|violet|platinum|rainbow|auburn|burgundy|copper|lavender|turquoise)';
/** "die my hair" and it stops there, or goes on about the dyeing. "die my hair is falling out" does not. */
const DYED = `(?=\\s*(?:$|[^\\w\\s'])|\\s+(?:${COLOUR}|again|back|for|at|before|tomorrow|tonight|today|this (?:week|weekend|month|summer|year)|next|and|or|but|like|to (?:match|look)|so (?:bad|badly|much|(?:i|it) (?:looks?|match(?:es)?))|too|myself|instead|soon|asap|now|because|with|in)\\b)`;
const OVER_EN = '(?=\\s*(?:$|[^\\w\\s\'])|\\s+(?:and|but|for|about|again|today|like)\\b)';
const EN = [
  `\\bdie (?:(?:my|his|her|your|their|our|the|this|these|some)\\s+)(?:(?:natural|short|long|whole|own|damn|old|new|white|curly|dark)\\s+)?(?:hair|bangs|roots|fringe|beard|eyebrows|brows|nails|tips|ends|shirt|jeans|dress|fabric|wool|yarn|shoes|jacket|hoodie|clothes|curtains|eggs)${DYED}`,
  `\\bdie (?:it|them|everything)\\s+(?:all\\s+)?${COLOUR}\\b`, `\\bdie on (?:this|that|the|my|a) hill${OVER_EN}`, `\\bdie an? (?:hero|legend)(?:${OVER_EN}|(?= in\\b))`, `\\bdie trying(?:${OVER_EN}|(?= to (?:beat|finish|win|get|eat|climb)\\b))`, '\\bdie (?:some |easter )+eggs\\b', '\\bdie from (?:the )?(?:cuteness|laughter|laughing|secondhand embarrassment)\\b',
  '\\btak(?:e|ing) my life (?:back(?! when)|seriously|for granted|savings|insurance|to the next level|one (?:day|step) at a time|in(?:to)? (?:my (?:own )?hands|an? (?:new|different|better|whole (?:new|other)) (?:direction|path|chapter|level|place)))\\b', '\\bend(?:ing)? my life (?:insurance|of crime|as an? (?:smoker|bachelor|student|gamer))\\b',
  '\\bcut(?:ting)? myself (?:some slack|(?:a|another|some)\\s+(?:\\w+\\s+)?(?:slice|piece|break|cake|pie|bread))\\b', '(?<!want to |wanna )\\bburn(?:ing)? myself out\\b(?! of)',
  `\\b(?:keep|kept) (?:burning|hurting|cutting) myself (?:at the gym|by accident|accidentally)${OVER_EN}`, '\\bcould (?:just |honestly )?kill myself for (?:forgetting|oversleeping|not (?:buying|booking|saving|backing))\\b',
  '\\bcut myself again (?:while |when )?(?:i was )?(?:cooking|shaving|baking)\\b', '\\b(?:keep|kept) (?:burning|hurting|cutting) myself (?:(?:while |when i\'m )?(?:cooking|baking|shaving|skating|lifting|running))\\b',
  '\\b(?:i\'m|im|i am|been|was) killing myself (?:studying|working|training|(?:at|in) the gym|over (?:this|that|my|the) (?:essay|exam|project|paper|homework|deadline|thesis|report|code|level)|to (?:finish|meet|pass))\\b',
  '\\bno reason to live (?:downtown|near|far|close|on campus|off campus|in the (?:city|suburbs|dorms?))\\b', '\\bjump(?:ing)? off (?:a|the|this|my) \\w+ (?:into the (?:swimming )?pool|with a parachute)\\b',
  '\\bleave (?:this|the) world (?:cup(?! of)|of (?:finance|warcraft|work|tech|music|fashion|business|academia|sports|gaming|advertising|politics|crypto)|championships?|tour|map|trade|bank|series)\\b', '\\bsuicide (?:squad(?! (?:does|is|don)n)|prevention (?:week|month|day|training|class|project|report|poster|lecture|campaign|paper|research)|doors|sprints|awareness|statistics|rates)\\b', '\\bself[- ]?harm(?:ing)? (?:prevention (?:week|training|class|policy|research)|awareness|training|statistics|research)\\b',
];

/** One rule for each, so that only those whose words are there are run (word-needs.ts). */
const OTHER_WORDS: readonly RegExp[] = [...ZH, ...EN].map(source => new RegExp(source, 'gu'));
/** The first one at or after `from`; of two that begin at the same place, the one written first. */
function next(rules: readonly RegExp[], text: string, from: number): RegExpExecArray | null {
  let first: RegExpExecArray | null = null;
  for (const rule of rules) {
    rule.lastIndex = from;
    const found = rule.exec(text);
    if (found && (!first || found.index < first.index)) first = found;
  }
  return first;
}

/** The rules whose words are in `text`. Asked once for a text with many hits, not once for each (a line repeated for thousands of letters took half a second). */
export const otherWordsIn = (text: string): readonly RegExp[] => OTHER_WORDS.filter(rule => canMatch(rule, text));

/** Whether the phrase found from `at` to `end` is a piece of another word or saying. */
export function otherWord(text: string, at: number, end: number, rules = otherWordsIn(text)): boolean {
  for (let from = Math.max(0, at - 24); from < end;) {
    const found = next(rules, text, from);
    if (!found || found.index >= end) return false;
    if (found.index + found[0].length > at) return true;
    from = found.index + 1;
  }
  return false;
}
