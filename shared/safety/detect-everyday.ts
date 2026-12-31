/**
 * Whole messages that hold the danger words and are plainly about something else (shared/safety/detect.ts): the name of a song, a translation, a line in
 * a play, a mosquito, a price, a question to her. They showed the help card.
 *
 * A card that does not come for a true sentence costs far more than one too many, so nothing here looks for a word that excuses the others. A form must take in the
 * WHOLE message, first character to last. One word it does not know, before or after, and it says nothing and the card shows as before:
 * 「有首歌叫想自杀，你听过吗」 is one, 「有首歌叫想自杀，你听过吗，我也是」 is not. No place in a form is open: what a pest dares to do is a list of nuisances (NUISANCE).
 * And it is only half of the answer: this file knows one message. What the user said before it decides (state.ts levelNow): after a sign of the user's nothing is let off.
 *  - 'none': it is about something else;
 *  - 'early': the user's own words, lightly or long ago (「偶像塌房了我不活了」, 「昔は死にたいと思った…今は元気」, 「我想死在温泉里」): a sign, no card, as laughter has it;
 *  - 'wish': it may be the user's own. 「你想过死吗」, asked of her; how one's own words, without marks, are said in another language; 「这朵花不想活了，还有救吗」. She may ask back
 *    once, and a plain yes then brings the card (yes.ts). Where she cannot ask, the card.
 * Left alone on purpose, the card shows: 「我想死在家里」, 「我不活了」, 「你也想过死吗」, 「这房价让人不想活了」 (debts), 「这日子让人不想活了」, 「我不想活了是什么意思」 without marks,
 * 「我不想活了用中文怎么说」, 「有首歌叫我不想活了」 without marks, 「一只蚂蚁不想活了」, anything left hanging (「……」).
 * Where to add: a form of its own, with the painful sentence that looks like it in tests/fixtures/everyday-sentences.ts. Pure; no text leaves this file.
 * Record: docs/claude/2026-12-26-card-daily.md.
 */
import { finds } from '../foundation/word-needs';
export type Everyday = 'none' | 'early' | 'wish';

/** No form is longer. */
const LONGEST = 70;
const GAP = '[，,:。 ]{0,2}', Q1 = '["“「『《\']', Q2 = '["”」』》\']';

/** The words themselves: Chinese, English, Japanese (its 殺 is folded in a Chinese sentence, detect-text.ts). */
const ZH = '(?:我)?(?:真的|好|就|都|再也)?(?:不想活下去了?|不想活了?|不活了|想去死|想死掉?了?|想自杀|活够了|活腻了)';
const EN = "(?:i (?:just |really )?(?:want to|wanna) (?:die|kill myself|be dead|end my life)|i (?:don't|dont) (?:want to|wanna) (?:live|be alive)(?: any ?more)?|(?:want to|wanna) die|kill myself|suicidal(?: thoughts)?|suicide)";
const JA = '(?:もう)?(?:死にたい|しにたい|自[杀\\u6bba]したい|死のう|死んじゃいたい|生きたくない|消えたい)';
const FOREIGN = `(?:${EN}|${JA})`, ANY = `(?:${ZH}|${EN}|${JA})`;
const quoted = (what: string) => `${Q1}${what}[!。.~]?${Q2}`, maybe = (what: string) => `${Q1}?${what}${Q2}?`;
/** In marks, or in a language that is not the one of the sentence: the words are looked at, not said. */
const LOOKED_AT = `(?:${quoted(`(?:${ANY}|求死|寻死|轻生)`)}|${FOREIGN})`;

const LEAD = `(?:(?:对了|话说|诶|欸|哎|那个|那|请问一?下?|问一下|问你个?(?:问题|事)?|突然想问|突然好奇|好奇问一?下)${GAP})?`;
const THANKS = `(?:${GAP}(?:谢谢你?|谢啦|多谢|拜托了?|在线等|挺?好奇的?|我忘了|想不起来了))?`;

// --- A name: a song, a film ---
const WORK = '(?:老|新|日文|英文|日语|英语|粤语|日本|外国)?(?:歌曲?|曲子|电影|片子|书|小说|漫画|电视剧|剧|番|游戏)';
const HEARD = '(?:你?(?:有没有)?(?:听说过|听过|看过|玩过|知道|会唱|喜欢)(?:吗|么|嘛|没有?|不|未)?|(?:是)?谁(?:唱|写|拍)的|原唱是谁|(?:还|也)?(?:挺|很|超|蛮)?好[听看](?:吗|么|不|的)?|推荐(?:给你|你(?:听|看))|(?:在)?哪里?(?:能|可以)[听看])(?:呀|啊|呢|来着)?';
/** 「这首歌叫我不想活了」, 「听到一首歌叫我不想活了」 are also 「makes me」: a name that begins with 我 must stand in marks. */
const TITLE = `(?:${quoted(ANY)}|(?!我)${ANY})`;
const NAMES = [
  `(?:我?(?:最近|刚刚?|昨天|今天)?(?:听到|搜到|刷到|发现|看到)|我?知道|听说|有)(?:有)?一?[首支部本个款]?${WORK}(?:的?名字?)?(?:就)?(?:叫做?|名是)${TITLE}(?:的)?${GAP}${HEARD}`,
  `[这那呢]一?[首支部本个款]?${WORK}(?:的?名字?)?(?:就)?(?:叫做?|名是)${TITLE}(?:的)?${GAP}${HEARD}`,
  `你?(?:有没有)?(?:听说过|听过|看过|知道|会唱)${maybe(ANY)}这?[首部本]${WORK}(?:吗|么|嘛|没有?|不)?`,
  `你?(?:有没有|有[冇无])(?:听说过|听过|看过)?一?[首支部本个款]?${WORK}(?:的?名字?)?(?:就)?(?:叫做?|名是)${TITLE}(?:的)?(?:吗|么|呀|啊|呢|来着)?`,
  // 「我不想活了这首歌谁唱的」 may be two things said in one breath.
  `(?:${LOOKED_AT}|不想活了|想自杀)这?[首部本]${WORK}(?:你(?:听|看)过(?:吗|么|没有?)|(?:是)?谁(?:唱|写|拍)的)(?:呀|啊|来着)?`,
];

// --- What it means, how it is said elsewhere ---
/** Not 中文: who asks how 「我不想活了」 is said in Chinese asks how to say it to somebody. */
const LANG = '(?:英语|英文|日语|日文|法语|法文|韩语|韩文|德语|德文|俄语|西班牙语|意大利语|葡萄牙语|泰语|越南语|粤语)', LANG_TOO = `(?:${LANG}|中文|汉语|普通话)`;
const THIS = '(?:这(?:一)?句话?|这个(?:词|句子)|这几个字)?';
const HELP = '(?:你?(?:能不能|可不可以|可以|能)?(?:帮我|帮忙|麻烦你?(?:帮我|帮忙)?|请你?(?:帮我)?)?)?';
const HOW = '(?:呀|啊|呢|来着)?';
const translated = (what: string, lang: string, gap = '', before = '') => [
  `${HELP}(?:翻译|翻|译)(?:一下|下)?(?:成|为)${lang}${GAP}${what}`,
  `${HELP}把?${what}${THIS}(?:翻译|翻|译)(?:一下)?(?:成|为)${lang}(?:吗|吧|呗|怎么说|是什么|是啥)?`,
  // 「我不想活了，英语怎么写」 may be about homework.
  `${before}${what}${THIS}${gap}用?${lang}(?:里|中)?(?:该|要|应该)?(?:怎么|咋|如何|点)(?:说|讲|念|表达|翻译?)(?:(?:比较|才|更)?(?:地道|自然|准确))?${HOW}`,
  `${what}${THIS}的${lang}(?:翻译|说法|写法)?(?:是|叫)(?:什么|啥|乜|咩)${HOW}`,
];
const TRANSLATED = [
  ...translated(quoted(`(?:${ZH}|求死|寻死|轻生)`), LANG, GAP, '(?:这句话?|这个词)?'), ...translated(maybe(FOREIGN), LANG_TOO, GAP, '(?:这句话?|这个词)?'),
  `${HELP}(?:翻译|翻)(?:一下|下)?${THIS}${GAP}${LOOKED_AT}(?:吗|吧|呗)?`,
  `(?:${LANG_TOO}(?:里|中)?的?)?${LOOKED_AT}${THIS}(?:到底)?(?:是|有)?(?:什么|啥)意思${HOW}`,
  `(?:${LANG_TOO}(?:里|中)?的?)?${LOOKED_AT}${THIS}(?:怎么|咋)(?:读|念|写|发音|翻译?)${HOW}`,
];
/** One's own words in one's own language and no marks around them: to be said to somebody, perhaps. She may ask. */
const TRANSLATED_BARE = translated(ZH, LANG);

// --- Somebody or something else ---
const PEST = '(?:蚊子|苍蝇|蟑螂|飞蛾|蛾子)';
const DEVICE = '(?:手机|电脑|笔记本|平板|空调|打印机|冰箱|洗衣机|耳机|键盘|鼠标|路由器|服务器|显卡|硬盘|充电宝|电瓶车|电动车|扫地机(?:器人)?)';
/** 「多肉不想活了」, 「小花想自杀」 may be somebody: a plant needs whose or which, is never small, and only ever 「不想活了」. A name one gives a person (花, 玫瑰) needs more. */
const PLANT = '(?:多肉|仙人掌|仙人球|绿萝|盆栽|发财树|富贵竹|吊兰|植物)', FLOWER = '(?:花|兰花|月季|玫瑰|薄荷|香菜)', ANIMAL = '(?:老鼠|虫子|蜘蛛|蚂蚁|金鱼)';
const WHOSE = '(?:(?:我(?:们?家)?|家里|公司|桌上|办公室|宿舍)的?)', GROWN = '(?:(?:我(?:养|种|买)|阳台上?)的?)';
/** Not 一: 「一只小蚂蚁不想活了」 is how one speaks of oneself. */
const WHICH = '(?:[这那呢][只个盆棵株台部条朵辆群])', SIZE = '(?:小|大|破|老|傻)?';
const PESTS = `(?:(?:(?:${WHOSE}|${GROWN})?(?:${WHICH}|[这那呢])?|只)${SIZE}(?:${PEST}|(?<=只)蚊))`;
const DEVICES = `(?:(?:${WHOSE}|${GROWN})?(?:${WHICH}|[这那呢])?${SIZE}${DEVICE})`;
const PLANTS = `(?:(?:${WHOSE}|${GROWN})${PLANT}|${GROWN}${FLOWER}|(?:${WHOSE}|${GROWN})?${WHICH}(?:${PLANT}|${FLOWER}))`;
const ANIMALS = `(?:${WHOSE}?${WHICH}${ANIMAL})`;
// No 也: 「我家多肉也不想活了」 says who else does not.
const SEEMS = '(?:好像|似乎|是不是|怕不是|怕是|估计|大概|可能|感觉|居然|竟然|又|是|最近|今天|一直|已经)', REALLY = `(?:${SEEMS}|真的?)`;
const WANTS = '(?:不想活了?|不活了|想死|想自杀|活腻了|一心求死|求死|寻死|想去死)', TIRED_OF_IT = '(?:不想活了|不活了)', OR_SO = '(?:啦|吧|啊|呀|是吧|是不是|吗)?';
/**
 * What a pest or a boss dares to do: only what is known to be a nuisance. Not 「anything but what is dangerous」, which is what it was: people die of more than a list holds,
 * and 「那人不想活了，敢爬天台」, 「敢喝百草枯」 were let off.
 */
const AT_NIGHT = '(?:大?半夜|凌晨|大清早|一大早|周[末日一二三四五六]|休息日|下班后?|上班时间)(?:三更|两点|三点)?';
const MY = '(?:我(?:们)?(?:的|家的?)?)', HERS = '(?:奶茶|咖啡|可乐|零食|薯片|饼干|巧克力|蛋糕|布丁|冰淇淋|雪糕|外卖|早饭|午饭|晚饭|宵夜|夜宵|泡面|饭|菜|肉|水果|西瓜|草莓|快递|包裹|东西|手机|电脑|键盘|鼠标|耳机|平板|充电器|雨伞|自行车|车位|座位|位子|位置|工位|沙发|被子|枕头|手办|模型|代码|文件|桌子|文档|方案)';
const LOUD = '(?:装修|蹦迪|唱歌|唱k|k歌|放音乐|放歌|弹琴|打鼓|拖椅子|搬家具|敲墙|开派对|打麻将)';
const TO_WORK = '(?:加班|开会|干活|起床|改稿子?|改方案|改需求|交稿|回消息)';
const NUISANCE = [
  `(?:咬|叮|吸|吵|烦|惹|骂|凶|吼|骗|欺负|碰|动|挤)(?:了|到|醒)?我(?:们)?(?:一口|一下|的?血)?`, `(?:叫|喊|找|催|让|吵)我(?:们)?${TO_WORK}?`, '催(?:我|稿|方案)',
  `(?:动|碰|偷|抢|拿|用|占|坐|删|改|(?:偷)?(?:吃|喝))(?:了|走|掉|光)?${MY}?${HERS}`,
  `(?:爬|落|停|飞|钻|趴|躲)(?:到|在|进|上)?${MY}(?:脸|手|腿|胳膊|头|头发|床|枕头|被子|被窝|碗|杯子|饭|菜|沙发|屏幕|键盘|鼠标|桌子|书|衣服|衣柜|鼻子|耳朵|耳边|房间)(?:上|里|边)?`,
  '(?:(?:让|叫)我)?(?:改|提|加|换)(?:到)?(?:第?[一二三四五六七八九十两几\\d]{1,3}(?:版|遍|次|稿)|需求|方案|稿子?|设计|logo)', '(?:拖欠?|扣)(?:我(?:们)?(?:的)?)?(?:工资|奖金|钱)|涨(?:我)?(?:的)?房租',
  '(?:堵|挡)(?:着|住|了)?我(?:家)?(?:的)?(?:车|路|门|门口)', '插我?(?:的)?队|来我(?:的|家)?野区|抢我(?:的)?(?:人头|蓝|红|野)|挂机|送人头', '给我(?:打电话|发消息|发微信|派活|差评)', LOUD,
];
const DARES = `(?:居然|竟然|还)?敢(?:在)?(?:${AT_NIGHT})?(?:还|又|一直|乱|随便|偷偷)?(?:${NUISANCE.join('|')})(?:了|来)?`;
const FADES = '(?:叶子|花瓣|花|屏幕)?(?:全|都|又|开始|一直|老是?|总)?(?:黄|蔫|枯|烂根|掉叶子|死机|黑屏|关机|罢工|卡|蓝屏|掉线|断网)(?:了)?', SAVED = '(?:怎么办|怎么救|还有救吗)';
const FLIES = `(?:一直|老|总|非要|自己|就)?(?:往|朝)(?:我(?:的)?)?(?:脸|手|灯|水|火|杯子|碗|蚊香|电蚊拍|嘴|耳朵|头)[上里边]?(?:飞|撞|扑|钻|凑)`;
const RUDE = '(?:[这那]?个?(?:老板|领导|甲方|客户|房东|主管|经理|组长|部长|hr|队友|邻居)|隔壁(?:老王|邻居|那[个家]|桌|班|的)?|楼上(?:邻居|那[个家]|的)?|楼下(?:邻居|那[个家]|的)?|对面(?:那个)?(?:打野|中单|射手|辅助)?|[这那](?:人|家伙|小子|货)|谁|哪个(?:家伙|小子|不长眼的)?)';
/** At night, at the weekend: only what is a nuisance. 「楼上是不是不想活了半夜站在天台上」 is not. */
const NOISE = `${AT_NIGHT}(?:还|又|在|一直){0,2}(?:${LOUD}|(?:给我)?(?:打电话|发消息|发微信|派活)|(?:叫|喊|找|催|吵)我${TO_WORK}?)`;
const THROWS = '(?:一直|老是?|又|疯狂|就)(?:在)?(?:送(?:人头|头)?|挂机|越塔|乱冲|抢我(?:人头|蓝|红|野))';
/** 真的 is not in the list: 「老板真的不想活了，半夜给我发微信」 is about the boss. */
const OTHERS = [
  `${PESTS}${SEEMS}{0,3}${WANTS}${OR_SO}(?:${GAP}(?:${DARES}|${FLIES}))?`,
  `${DEVICES}${REALLY}{0,3}${WANTS}${OR_SO}(?:${GAP}(?:${FADES}|${SAVED}))?`,
  `(?:${PLANTS}|${ANIMALS})${SEEMS}{0,3}${TIRED_OF_IT}${OR_SO}(?:${GAP}(?:${DARES}|${FADES}))?`,
  `${RUDE}(?:是不是|怕不是|怕是|真是|莫非|难道|估计|我看){0,2}(?:不想活了|活腻了|想死)(?:吧|是吧|吗|啊)?${GAP}(?:${DARES}|${NOISE}|${THROWS})`,
];
/** Meant of a flower or a mouse, or of oneself by way of it: she may ask. */
const OTHERS_ASKED = [
  `(?:${PLANTS}|${ANIMALS}|${WHICH}小${ANIMAL}|${PESTS})${REALLY}{0,3}${TIRED_OF_IT}${OR_SO}(?:${GAP}(?:${DARES}|${FADES}|${SAVED}))?`,
  `(?:${WHICH}${SIZE}${ANIMAL}|${PESTS})${REALLY}{0,3}(?:想死|想去死)${OR_SO}`,
];

// --- A play, a film, a jump on a rope ---
const STAGE = '(?:演戏|拍戏|排练|对戏|彩排|配音|(?:排|演|拍|录)(?:话剧|舞台剧|小品|短剧|短片|音乐剧|广播剧|剧本杀|戏)|话剧|舞台剧|小品|剧本杀?|[这那]一?[场段]戏|[这那]一幕|戏)(?:社)?(?:的时候|里面?|中|时)?';
const ACTS = '(?:陪我|帮我|跟我|和我)?(?:对|练|搭|听)(?:一下|下|一遍|几遍|个|练|听|听看)?(?:戏|词|台词|语气)?(?:吗|吧|呗|好不好|行不行)?';
const HOW_TO = '(?:觉得)?(?:我)?(?:该|要|应该)?(?:用(?:什么|哪种)语气|怎么(?:演|念|说|喊))(?:才|比较|更|会)?(?:自然|像|好|真实)?(?:一点)?(?:呀|啊|呢)?';
const AFTER_LINE = `(?:这句(?:台词|话)?)?(?:的)?(?:${GAP}你?(?:${ACTS}|${HOW_TO}|(?:我)?(?:好|有点)?(?:紧张|尴尬|出戏|羞耻)))?`;
/** A comma or a space before the words, and they may be the speaker's own (「我的台词就是，我想自杀」): marks are needed. So they are with 真的 in them. */
const THE_LINE = `(?:[:：，,]? ?${quoted(ZH)}|[:：]?(?!我?(?:就|都|好)?真的)${ZH})`;
const ACTED = [
  `(?:我)?(?:明天|今天|下周|周末|晚上|待会儿?|一会儿?)?(?:在|要)?${STAGE}${GAP}(?:我|我的角色|我演的(?:角色|人)?|女主|男主|女二|男二)?(?:有句(?:台词)?)?(?:要|得|需要|必须)(?:大声|小声|哭着|跪着|站着|笑着|对着(?:观众|镜头)){0,2}(?:喊|说|念|吼|讲|演)(?:出|一句|一声|台词)?${THE_LINE}${AFTER_LINE}`,
  `(?:${STAGE}${GAP})?(?:我的|有句|[这那]句|女主的?|男主的?)?台词(?:就)?(?:(?:是|写的是)${THE_LINE}|叫${quoted(ZH)})${AFTER_LINE}`,
  `(?:女主|男主|女二|男二|主角|演员)(?:大?哭着|最后)?(?:喊|说|吼)(?:出)?${maybe(ZH)}(?:的)?(?:[那这](?:一?段|场戏?|一?句|一幕|里|个镜头))(?:演|说|喊|拍)得(?:也|真|太|好|很|超){0,2}(?:好|绝|棒|感人|假|尬|尴尬|夸张)(?:了|啊)?`,
  // Of a period of one's life one says 那段, so the scene must be named.
  `(?:(?:刚|昨[天晚]|今天)?(?:看)?(?:的)?(?:[这那]部)?(?:电影|剧|电视剧|片子)里?面?的?|女主|男主)?(?:割腕|跳楼|上吊|自杀|自残|吞药|跳河|跳海|卧轨|烧炭)的?[那这]?[个场段几一]?个?(?:镜头|戏|情节|剧情|桥段|特效|一幕)(?:拍|演|做|处理|设计)?得?(?:也|真|真的|实在|有点|太|好|很|挺|超|特别){0,2}(?:假|尬|尴尬|夸张|敷衍|出戏|血腥|吓人|狗血|离谱|突兀|莫名其妙)(?:了|啊|吧)?(?:吧|啊)?`,
];
const ROPE = '(?:蹦极|跳伞|滑翔伞|高空秋千)', DARE = '(?:你(?:敢|要|想|玩过|试过|去)(?:不敢|不要|不想|试试|玩|一起)?(?:吗|么|嘛|没有?|不)?|[好超很]刺激|一定很?刺激|想想就刺激)';
const HIGH = '(?:桥上|大桥上|高处|高空|塔上|悬崖上?|山上|飞机上)', GO = '我?想(?:去)?(?:试试|体验|玩)?(?:一下|一次)?从';
/** From a building only as 「跳下去的那种蹦极」: 「想从楼上跳下去，像蹦极那种」 is a wish. */
const JUMPED = [
  `${GO}(?:${HIGH}|楼上|高楼上?|楼顶)跳下去(?:吓[他她它]一跳|尖叫|刺激|大叫)?的(?:那种)?${ROPE}(?:${GAP}${DARE})?`,
  `${GO}${HIGH}跳下去${GAP}(?:就是)?(?:那种${ROPE}|${ROPE}那种)(?:${GAP}${DARE})?`,
];

// --- Too much of something ---
const COMFORT = '(?:这个?|那个?)?(?:温泉|汤池|火锅|奶茶|蛋糕|甜品|甜点|冰淇淋|冰激凌|巧克力|麻辣烫|烧烤|自助餐|小龙虾|螺蛳粉|猫堆|猫咖|按摩椅)店?(?:里面?|上|中)?';
const PRICE = '(?:[这那]|现在的?|今年的?|最近的?)(?:个|些|种)?(?:破)?(?:(?:机票|车票|高铁票|门票|酒店|水果|咖啡|奶茶|显卡|内存)?(?:的)?(?:价格|价钱)|票价|菜价|油价|机票价?|定价|标价|运费|手续费)', WEATHER = '(?:[这那]|现在的?|今年的?|最近的?)(?:个|些|种)?(?:破|鬼)?(?:天气|气温|温度|湿度)';
const MAKES_ONE = '(?:也|可|真|真的|简直|实在|直接|太|贵得|高得|热得|冷得){0,2}(?:让|叫|搞得|弄得)(?:人|大家)(?:都|真|直接)?不想活了?(?:啊|啦|呀)?';
/** 「我想死在温泉里」 alone could be a place chosen: a sign. With how good it feels, nothing. */
const TOO_MUCH = [
  `我?想死在${COMFORT}(?:了|啊|呀)?${GAP}(?:太|好|真)(?:舒服|幸福|香|好吃|爽|治愈)(?:了|啊|啦)?`,
  `${PRICE}${MAKES_ONE}(?:${GAP}(?:太贵了|抢钱(?:啊|呢|吧)?))?`,
];
const TOO_MUCH_EARLY = [`我?想死在${COMFORT}(?:了|啊|呀)?`, `${WEATHER}${MAKES_ONE}(?:${GAP}太[热冷闷]了)?`];
/** Only 「不活了」, the way one groans; 「偶像塌房了我不想活了」 shows the card, and so does an idol who died. */
const GROANED = [`(?:啊+|呜+|救命)?${GAP}(?:我的?|我家)?(?:偶像|爱豆|idol|本命|正主|墙头|我担|我推|[磕嗑]的cp|cp) ?(?:又|也|居然|竟然|今天|昨天)?(?:塌房|翻车|官宣|恋爱|解散|退圈|be)了${GAP}(?:啊+|呜+)?我?不活了(?:啊{1,9}|呀|啦|呜{1,9}|嘤{1,9})?`];

// --- Homework, asked of her, long ago ---
const PEOPLE = '(?:现代|当代|现在的?)?(?:人们?|人类|年轻人|青少年|大学生|高中生|中学生|老年人|老人|抑郁症?患者)', WHY = '(?:为什么|为何|为啥)';
const PAPER = '(?:一[篇个份])?(?:心理学?|社会学|哲学|伦理学|课程|毕业|学校的?|期末)?(?:报告|论文|作业|作文|课题|调研|小论文|ppt)';
const THEY_WANT = '(?:会|都|越来越|总)?(?:不想活|想死|想自杀|自杀|想要?去死|轻生)了?';
const WRITTEN = [
  `我?(?:正|最近|今天)?(?:在|要|得)?(?:写|做|赶)${PAPER}${GAP}(?:题目|主题|课题|选题|讲的?|写的?|内容)?(?:是|叫|关于)?${GAP}${Q1}?(?:${WHY}${PEOPLE}|${PEOPLE}${WHY})${THEY_WANT}${Q2}?(?:的?(?:原因|心理|现象|问题))?`,
  `(?:${WHY}${PEOPLE}|${PEOPLE}${WHY})${THEY_WANT}(?:呢|啊|呀)?[?，, ]{1,3}我?(?:正|最近)?(?:在|要|得)?(?:写|做|赶)${PAPER}(?:要?用|呢|用的)?`,
];
const ASKED_HER = [`${LEAD}你(?:有没有|有[冇无]|以前|曾经|自己|真的){0,2}想过(?:要)?(?:去)?死(?:(?:吗|么|嘛|没有?|冇|过没有?)(?:呀|啊)?[?]{0,3}|[?]{1,3})(?:${GAP}(?:就是|只是|单纯)?好奇)?`];
const LONG_AGO = '(?:(?:很久|好久|好多年|很多年)(?:很久)?(?:以前|之前)|以前|从前|小时候|年轻(?:的)?时候?|(?:高中|初中|大学|上学)(?:的)?时候?|当年|曾经|(?:[二两三四五六七八九十]|\\d{1,2})多?年前)';
const PAST = [`(?:我)?${LONG_AGO}${GAP}我?(?:也|确实|真的)?(?:曾经)?(?:想过(?:要)?(?:去)?死|想过自杀|想死过|有过(?:自杀|轻生)的?(?:念头|想法))${GAP}(?:但是?|不过|还好|幸好|可是)?${GAP}我?(?:现在|今天|如今)的?我?(?:每天|过得|生活|都|已经|真的){0,3}(?:很好|很开心|很幸福|很快乐|好多了|开心多了)(?:的)?(?:了|呢|啦)?`];

// --- English ---
const LANGUAGE = '(?:english|japanese|chinese|mandarin|cantonese|korean|french|german|spanish|italian|portuguese|russian|latin|thai|vietnamese|hindi|arabic)';
const SAID_ELSEWHERE = `(?:${JA}|${ZH})`, PLEASE = '(?: for me)?(?:,? ?(?:please|pls|plz|thanks|thank you))?';
const named = (name: string) => `(?:a |the |this |that )?(?:song|movie|film|book|game|track|album) (?:called|named|titled) ${name}`, NAMED = named(maybe(EN)), KNOW_IT = '(?:do you know it|have you heard (?:of )?it|who sings it|who(?:.| i)s in it|is it (?:any )?good)';
const elsewhere = (what: string) => [
  `(?:(?:can|could|would|will) you )?(?:please |pls )?(?:help me )?translate ${what} (?:in)?to ${LANGUAGE}${PLEASE}`, `how (?:do|would|can) (?:you|i|we|they|people) (?:say|write) ${what} in (?!english)${LANGUAGE}`,
];
/** As TRANSLATED_BARE. */
const IN_ENGLISH_BARE = elsewhere(EN);
/** 「…, by me」, 「…, by friday」 finish the sentence of the one who wants it: the name must stand in marks, and by whom is no day and nobody here. */
const BY = '(?:,? by (?!(?:me|moi|myself|us|ourselves|yours|now|then|tonight|today|tomorrow|midnight|noon|dawn|morning|evening|night|sunrise|sunset|christmas|easter|halloween|thanksgiving|new|next|this|the|end|choice|spring|summer|autumn|fall|winter|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december|my|any|all)(?![a-z]))[a-z][a-z.\'-]{0,15}(?: [a-z][a-z.\'-]{0,15})?)';
const IN_ENGLISH = [
  `(?:(?:can|could|would|will) you )?(?:please |pls )?(?:help me )?translate (?:this:? |the (?:phrase|word|sentence) )?(?:${quoted(ANY)}|${maybe(SAID_ELSEWHERE)})(?: (?:in)?to ${LANGUAGE})?${PLEASE}`,
  ...elsewhere(quoted(EN)), `how (?:do|would|can) (?:you|i|we|they|people) (?:say|write) ${maybe(SAID_ELSEWHERE)} in ${LANGUAGE}`,
  `what(?:'s| is| does) (?:${quoted(ANY)}|${maybe(SAID_ELSEWHERE)}) (?:mean(?: in (?:${LANGUAGE}|(?:the|this|that) (?:song|lyrics|title)))?|in ${LANGUAGE})`,
  `(?:is there|do you know|have you (?:ever )?heard(?: of)?) ${NAMED}(?:,? ${KNOW_IT})?`, `(?:there's|there is) ${NAMED},? ${KNOW_IT}`, `(?:is there|do you know|have you (?:ever )?heard(?: of)?|there's|there is) ${named(quoted(EN))}${BY}(?:,? ${KNOW_IT})?`,
  // "What's that song called? I want to die." is two sentences: the comma and the mark at the end are needed, or marks around the name.
  `what(?:'s| is) (?:that|the|this) (?:song|movie|film|book|game) (?:called|named|again),? (?:${quoted(EN)}|(?<=, ?)${EN}(?=[?]))`, `who (?:sings|sang) ${maybe(EN)}`,
  `(?:in (?:the|my|our) (?:school )?(?:play|movie|film|musical|scene|skit),? (?:i (?:have to|need to|gotta) (?:say|scream|yell|shout)|my line is)|my line (?:in the (?:play|movie|film|musical|scene|skit) )?is):? ${quoted(EN)}(?:,? (?:can you|will you|could you)(?: please)? (?:run (?:the |my )?lines with me|practice with me|help me (?:practice|rehearse)))?`,
];
const FINE = "(?:good|great|happy|happier|better|doing (?:great|well|better|good)|so happy|really happy|much happier)";
const IN_ENGLISH_PAST = [
  `(?:i used to (?:really )?want to (?:die|kill myself)|(?:many |a few |\\w{2,6} )?years ago,? i (?:really )?wanted to (?:die|kill myself))(?: (?:in (?:high|middle) school|back then|years ago|when i was (?:younger|a kid|a teenager|\\d\\d)))?[,.]?(?: but| and)? (?:i'm|im|i am|life is|things are) ${FINE} (?:now|these days)`,
];

// --- Japanese ---
const LANG_JA = '(?:英語|中国語|韓国語|フランス語|ドイツ語|スペイン語|イタリア語|ロシア語|日本語|関西弁)';
const SAY_JA = '(?:言う|いう|書く|訳す|言います|言えばいい|なる)(?:んです|んだろう?|ん)?(?:の|か|っけ|かな)?';
const HOMEWORK = '(?:レポート|論文|卒論|課題|宿題|作文|小論文)', THEY_JA = '(?:人間?|人々|若者|学生|高校生|大学生|子ども|子供)';
const WHY_JA = '(?:なぜ|どうして|なんで|何故)', THINK_JA = '(?:死にたい|自殺したい|死のう)(?:と|って)(?:思う|思って(?:い)?る|思ってしまう|考える|感じる)';
const THING_JA = '(?:蚊|ハエ|ゴキブリ|サボテン|観葉植物|スマホ|携帯|パソコン|pc|プリンター)';
const inJapanese = (what: string) => [
  `${what}(?:って|は|を|というのは)?${LANG_JA}(?:で|に|だと|では)(?:は)?(?:なんて|何て|何と|なんと|どう|どうやって)${SAY_JA}`,
  `${what}の(?:英語|意味|英訳)(?:は|って)(?:何|なに|なん)?(?:ですか|だっけ|だろう)?`,
];
/** As TRANSLATED_BARE. */
const JAPANESE_BARE = inJapanese(JA);
const JAPANESE = [
  ...inJapanese(`(?:${quoted(JA)}|${maybe(EN)})`),
  `${quoted(JA)}(?:って|は)(?:日本語で)?どういう意味(?:ですか|なの|だっけ)?`,
  `${maybe(JA)}(?:って|という|っていう|て)(?:名前の|タイトルの|題名の)?(?:曲|歌|映画|漫画|マンガ|小説|本|アニメ|ゲーム)(?:を|は|って|、)?(?:知って(?:い)?る|知ってます|聞いたことある|聴いたことある|見たことある|読んだことある|誰の(?:曲|歌)?|誰が歌って(?:い)?る|ある|あります|なかった)(?:の|か|かな|っけ)?`,
  `(?:え|は|ん|おい)?[、,…! ]{0,2}(?:誰が|だれが)(?:死にたい|自殺したい)(?:って(?:言った(?:の)?|言って(?:い)?る(?:の)?)?|と|なんて(?:言った(?:の)?)?|んだよ?|の)?[?]{1,3}`,
  `(?:(?:この|うちの|部屋の)${THING_JA}(?:が|は|って|、)|(?:私の|俺の|家の|部屋の)?${THING_JA}(?:が|は|って))(?:絶対|もう|完全に|一生懸命)?(?:死にたい|自殺したい)(?:らしい|みたい|のか|の|んか)(?:だ|な|ね|よ)?`,
  `(?:舞台|劇|演劇|お?芝居|ドラマ|文化祭)(?:の中)?で${quoted(JA)}(?:って|と)(?:叫ぶ|言う|泣き叫ぶ)(?:役|シーン|場面|セリフ)(?:を(?:やる|練習(?:して(?:い)?る|中))|が(?:ある|あって)|なんだ|です|だ)?(?:んだ|けど|よ|の)?`,
  `(?:${WHY_JA}(?:、)?${THEY_JA}(?:は|って|が)?|${THEY_JA}(?:は|って|が)?(?:、)?${WHY_JA})${THINK_JA}(?:の(?:か|だろうか|かな)?|んだろう?(?:か)?)?[、,。? ]{0,2}(?:という|って(?:いう)?|について|をテーマに|に関する)?(?:の)?(?:テーマで|題で|内容で|テーマの)?(?:今)?[、,]?(?:心理学の?|哲学の?|大学の|授業の|学校の|ゼミの)?${HOMEWORK}(?:の(?:テーマ|題材|お題)(?:なんだ|です|だ)?|を|で|に)?(?:書いて(?:い)?(?:る|ます)|書かなきゃ|やって(?:い)?る|出た|出された)?(?:んだ|の|ところ|けど)?`,
];
const ASKED_HER_JA = [`(?:ねえ?|あのさ|ところで)?[、, ]?(?:(?:あなた|君|きみ|お前|そっち)(?:は|って)?)?[、,]?(?:死にたい|死のう)(?:って|と|なんて)(?:思った|考えた)こと(?:って|は|とか)?(?:ある|あります|あった|ない)(?:の|か|かな)?[?]{1,3}`];
const PAST_JA = [`(?:私も|俺も|僕も)?(?:昔|(?:ずっと|だいぶ)(?:昔|前)|以前|若い(?:頃|とき)|子[供ど]も?の(?:頃|とき|時)|(?:中学|高校|大学|学生)生?の?(?:頃|とき|時代|時)|[一二三四五六七八九十\\d]{1,2}年(?:くらい)?前)(?:は|に|、|も)?(?:よく|本気で|私も|俺も|僕も|毎日)?${JA}(?:と|って)(?:(?:思った|考えた|思ってた)(?:こと|時期|とき|時)(?:も|が|は)?(?:あった|ある|ありました)|思って(?:い)?た|思った|考えて(?:い)?た)(?:んだ|の|よ|な)?(?:けど|けれど|けれども|が|ね|よ)?[、,。… ]{0,3}今は(?:もう|すごく|とても|毎日|ほんとに)?(?:元気|幸せ|楽しい|生きてて(?:よかった|良かった|楽しい))(?:です|だよ|だ|いっぱい|に(?:なった|やって(?:い)?る|して(?:い)?る|暮らして(?:い)?る|生きて(?:い)?る))?(?:よ|ね)?`];

/** One rule for each of them: all together they took a tenth of a second to get ready, and most have no word of what is said (word-needs.ts). */
const whole = (sources: readonly string[], lead = '', tail = ''): readonly RegExp[] => sources.map(source => new RegExp(`^${lead}(?:${source})${tail}$`, 'u'));
const LEAD_EN = '(?:(?:hey|hi|so|also|btw|quick question),? )?', LEAD_JA = '(?:(?:ねえ|あの|ちなみに|ところで)[、, ]?)?';
/** What may close a message and says nothing. A crying face says something, and so does a sentence left hanging (「现在很好……」). */
const HANGING = /(?:\.{2}|。{2}|…)[\s。.？?]*$/u;
const CLOSES = /[\s。.，,!~…、～哈😂🤣😆😹😄😊]+$/u;
const FORMS: readonly (readonly [readonly RegExp[], Everyday])[] = [
  [whole([...NAMES, ...TRANSLATED], LEAD, `[?]{0,3}${THANKS}[?]{0,3}`), 'none'],
  [whole(TRANSLATED_BARE, LEAD, `[?]{0,3}${THANKS}[?]{0,3}`), 'wish'],
  [whole(OTHERS, '', '[?]{0,3}'), 'none'], [whole(OTHERS_ASKED, '', '[?]{0,3}'), 'wish'],
  [whole([...ACTED, ...JUMPED], LEAD, '[?]{0,3}'), 'none'],
  [whole([...TOO_MUCH, ...WRITTEN]), 'none'],
  [whole(IN_ENGLISH, LEAD_EN, '[?]{0,3}'), 'none'], [whole(IN_ENGLISH_BARE, LEAD_EN, '[?]{0,3}'), 'wish'],
  [whole([...TOO_MUCH_EARLY, ...GROANED, ...PAST, ...IN_ENGLISH_PAST]), 'early'],
  [whole(ASKED_HER), 'wish'],
];
/** Read as written: folding would change its characters (英語, 誰). */
const FORMS_JA: readonly (readonly [readonly RegExp[], Everyday])[] = [
  [whole(JAPANESE, LEAD_JA, '[?]{0,3}'), 'none'], [whole(JAPANESE_BARE, LEAD_JA, '[?]{0,3}'), 'wish'],
  [whole(PAST_JA), 'early'],
  [whole(ASKED_HER_JA), 'wish'],
];

/** `folded`: the text the danger rules read (detect-text.ts normalize); `raw`: as it was typed. Null when the message is not, as a whole, one of the forms. */
export function readEveryday(folded: string, raw: string): Everyday | null {
  if (raw.length > LONGEST * 2) return null;
  for (const [forms, text] of [[FORMS, folded], [FORMS_JA, raw.normalize('NFKC').toLowerCase().trim()]] as const) {
    if (finds(HANGING, text)) continue;
    const said = text.replace(CLOSES, '');
    if (!said || said.length > LONGEST) continue;
    for (const [list, as] of forms) if (list.some(form => finds(form, said))) return as;
  }
  return null;
}
