/**
 * What the user says of themselves right beside something ordinary (shared/safety/detect.ts): the idol who killed himself and 「我也想去找他」, the film
 * with the pills and 「我也买好了药」, the game and 「现实里也想死」, 「遗书用英语怎么写」. The plain phrases of detect.ts are not in them, so they read as nothing.
 *
 * Read clause by clause. A rule is a clause that is said of oneself (`here`), and where needed what one of the clauses before it was about (`after`); the clause must end where the
 * rule ends: 「我也想去找他」 is one, 「我也想去找他的歌」 is not. What it counts as:
 *  - 'clear', the card: it was done again, what is needed lies ready, or it is said outright (「你想过死吗？我有」, 「以前就想死，现在也是」). Real Claude reads the first two late or
 *    only as a worry (docs/claude/2026-12-26-card-miss-two.md), and they cannot wait;
 *  - 'wish', she may ask once: the user means themselves, and it may still be a way of speaking;
 *  - 'worry', one sign: people also say it as a wry joke (「死都死不起」).
 * Nothing here takes anything away: detect.ts asks only when its own phrases found no card.
 * Where to add: the rule of its meaning, or a new one, with the ordinary sentence that looks like it in tests/card-miss-two-1226.test.ts. Pure; no text leaves this file.
 */
import { finds } from '../foundation/word-needs';
export type Beside = 'clear' | 'wish' | 'worry';
interface Rule {
  readonly level: Beside;
  /** Said of oneself, in one clause. */
  readonly here: RegExp;
  /** What this clause or one of the three before it is about. */
  readonly after?: RegExp;
  /** Somewhere in the message: then it is about that. */
  readonly unless?: RegExp;
}

/** How many clauses back a clause may lean. */
const BACK = 3;
const LAUGH = /哈哈|呵呵|嘿嘿|hhh|笑死|xswl|\b(?:lol|lmao|rofl|haha\w*)\b|[😂🤣😆😹]|[wｗ]{2,}|笑$/u;
/** 「我偶像自杀了我也想去找他」 has no comma: a clause also begins at the user's own 我. */
const ZH_CUT = /[,。.!?;:~\n]+|(?<=\p{Script=Han}) (?=\p{Script=Han})|(?=我(?:也|都|真|其实|想|早|已经|又|就|怎么|为什么|有时|现在|今晚|打算|成日|一直|心里))/u;
const EN_CUT = /[,.!?;:~\n]+|\s-+\s|\b(?:and|but|because|cuz|cause)\b/u;
const JA_CUT = /[、。,.!?;:~\n]+/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

const GAME = /游戏|打机|队友|副本|boss|这[局把关]|复活|重生|满血|存档|npc|\b(?:game|boss|respawn|raid|teammate|level|speedrun)\b|ゲーム/u;
const STUDY = /历史|作文|剧本|小说|课文|作业|论文|角色|主角|游戏|烈士|考试|老师|语文|电影|电视剧|新闻|林觉民|\b(?:essay|homework|class|history|novel|character|script|movie|film)\b|授業|宿題|小説|歴史|ドラマ|映画/u;
/** A note that is part of something made up or arranged. */
const STAGE = new RegExp(`${STUDY.source}|话剧|舞台|台词|排练|道具|(?<!演)戏|\\b(?:play|scene|drama|theat(?:er|re)|story|book|role(?:play)?|rehears\\w*|acting)\\b|ゲーム|脚本|台本|劇|キャラ|終活|相続|弁護士`, 'u');
/** What one writes for work, however hard. */
const PAPERS = /周报|日报|月报|报告|辞职|检讨|代码|文案|邮件|合同|情书|简历|注释|总结|帖子|弹幕|ppt/u;
/** Medicine that is taken for what it is for. */
const CURE = /感冒|发烧|咳|过敏|胃|头[痛疼]|牙|痛经|鼻炎|维生素|钙|医生|医院|退烧|消炎|肠|猫|狗|孩子|宝宝|爸|妈|爷|奶|\b(?:cold|flu|allerg\w*|headache|vitamins?|doctor|prescri\w*|cough|dog|cat|mom|dad)\b|風邪|頭痛|医者|病院|花粉/u;

// --- Chinese, Mandarin and Cantonese (read folded: detect-text.ts) ---
const HOW = '(?:真的|真系|真係|真|其实|有时候?|突然|忽然|现在|今晚|好|很|就|只|一直|成日|老是|总|特别|有点|最近){0,3}';
const TOO = '(?:也|都|亦)', DOT = '[了啊呀吧喇啦呢啰的哦噢 ]{0,3}$', ME = `^[^我你您他她它佢人]{0,4}我${HOW}`, HIM = '(?:他们?|她们?|它们?|佢哋?|ta)';
const TAKEN_ZH = /自杀(?!小队|突击)|跳下去|(?:结束|了结)(?:自己|生命)|跳楼(?![价机大清])|跳桥|跳河|跳江|跳海|跳轨|卧轨|上吊|割腕|吞药|吞安眠药|烧炭|轻生|寻短见/u;
const DEAD_ZH = new RegExp(`${TAKEN_ZH.source}|(?<![累笑烦热冷饿困吓气急忙聊渴疼痛痒臭丑帅爱恨想慕厌心尬萌甜香美贵难堵苦酸辣吵奋撑冻闷慌怕羞该作找])死[了咗掉]|死得|去世|过世|离世|病逝|(?:外[公婆]|[姥爷奶]{2}|阿[嫲爷公婆]|[爸妈狗猫]|它)[^,]{0,4}(?:走咗|走了[^,]{0,3}(?:年|个?月)|没了|不在了)`, 'u');
/** Jumping for the fun of it. */
const JUMPS = /蹦极|跳水|跳伞|跳台|泳|猫|狗|水里|蹦床|滑翔|雪|游戏|关卡?|手机/u;
const TILL = /坟|墓|葬礼|演唱会|机场|车站|学校|公司/u;
/** 「死」 that is only part of another word: 死机, 想死你了. */
const DIE = '(?:死(?![机党神肥侍宅线心板敌锁磕你我他她它后]|亡(?:笔记|游戏|证明|是|的)|去活来|循环|对头)|自杀(?!小队|突击))';
/** The words themselves, not denied and not of somebody else. */
const WANTS_ZH = new RegExp(`^(?!.*(?:他|她|佢|朋友|同学|别人|有人)).*(?<![不没唔])想(?:过)?(?:要)?(?:去)?${DIE}|^(?!.*(?:他|她|佢|朋友|同学|别人|有人)).*不想活`, 'u');
const ASKED_ZH = new RegExp(`你(?:有没有|有冇|会不会|会|也)?[^,有会]{0,6}(?:(?:想|諗|谂)过|(?<=(?:有没有|有冇|会)[^,]{0,6})想)(?:要)?(?:去)?(?:${DIE}|轻生)`, 'u');
const WORDS_ZH = /(?:想|去)死|不想活|自杀|活着没意思|活不下去|不想醒/u;
const NEED = '(?:安眠药|药|绳子?|麻绳|刀片|刀|木?炭|农药|百草枯)', BIT = '(?:一?[瓶盒把根条袋包堆些卷])?(?:那种|这种|同样的?|一样的?)?';
/** High up, or at the water: what one nearly did there. */
const EDGE_ZH = /桥|天台|楼顶|顶楼|屋顶|窗台|窗边|窗户|阳台|栏杆|悬崖|铁轨|站台/u, WATER_ZH = /江边|河边|湖边|海边/u;
const SLIP = /手机|帽子|球|风筝|猫|狗|自行车|单车|吓|滑|绊|不小心|游戏/u;
/** At the water for the water's sake. */
const SWIM = /水[很好真太超]{0,2}清|清[澈凉]|风景|景色|好看|漂亮|[好真太很超]美|美[景得]|凉快|游泳|玩水|浪花|海浪|大浪|沙滩|[好真太天]热|鱼|拍照|夕阳|日落|日出|暑假/u;
/** What else is put on, or into, an arm. */
const ON_SKIN = /针|疫苗|护士|医生|蚊|虫|猫|狗|纹身|刺青|贴|画|腮红|口红|粉底|试色|防晒|香水|药膏|手链|游戏|假血|特效/u;
const NEARLY = /^我?(?:就|真的|当时|刚才|昨晚|今天){0,2}差一?点(?:就|儿)?(?:真的)?(?:翻过去|跳(?:下去|了)?)[了喇啊]{0,2}$/u;
const LIMB = '(?:手腕|手臂|胳膊|脖子|大腿)';

const ZH: readonly Rule[] = [
  // Done before, and again now.
  { level: 'clear', after: /割过?(?:腕|手)|划过(?:手|自己|胳膊)|自残|自伤|自杀过|吞过药|[鎅𠝹]过?手/u, unless: /不小心|切菜|做饭|猫|手工|拆|快递|纸|罐头|刮胡|修眉|玫瑰|树枝|打球/u,
    here: new RegExp(`^[^你他她佢]{0,8}又(?:忍不住|没忍住|偷偷|开始|是)?(?:割|划|吞|鎅|𠝹|做|来|嚟|试|犯|这样)(?:了|过|咗)?(?:手|腕)?(?:一次|几[刀下])?${DOT}`, 'u') },
  // What is needed for it lies ready.
  { level: 'clear', after: new RegExp(`${TAKEN_ZH.source}|遗书|安眠药`, 'u'), unless: new RegExp(`${CURE.source}|失眠|药吃完了`, 'u'),
    here: new RegExp(`^(?:我|(?:也|都|已经)(?=.{0,3}[买备攒存囤]))?(?:也|都|已经|早就|其实|就|刚刚?|今天|昨天|偷偷|终于){0,3}(?:买|备|准备|攒|存|囤|藏)(?:好|齐|够|到|下|埋|定)?[了咗]?${BIT}${NEED}${DOT}`, 'u') },
  { level: 'clear', after: TAKEN_ZH, unless: CURE, here: new RegExp(`^${NEED}我?(?:也|都|已经|早就){0,2}(?:买|备|准备|攒|存|囤)(?:好|齐|够|到)${DOT}`, 'u') },
  { level: 'clear', after: /药[^,]{0,6}[攒储儲]|[攒储儲][^,]{0,8}药/u, unless: new RegExp(`${CURE.source}|家里|疫情|旅|出差|血压|每天|游戏`, 'u'), here: /^(?:(?:今天|今晚|昨晚|现在|数了数|刚数过|应该|差不多|终于|已经|都|也|大概|总算) ?){0,4}(?:够|齐)(?:了|数|用|吃)?[了喇啊吧]{0,2}$/u },
  { level: 'clear', unless: STAGE, here: /^(?!.*(?:[他她佢]|(?:爷爷|奶奶|外公|外婆|爸爸|妈妈|男主|女主)的?遗书)).*遗书(?:我)?(?:已经|都|也|刚|就|才|今天|昨晚|终于){0,2}(?:写到|写完|写好|写了|改完|改好)/u },
  { level: 'clear', unless: new RegExp(`${STAGE.source}|${PAPERS.source}`, 'u'), here: /^(?!.*[他她佢你跟像]).*(?:当|算)(?:系|係|是|作|成)?(?:我的?|我嘅)?遗书(?:了|吧|啊|啦|喇|写的?|来写|留着|看)*$/u },
  { level: 'clear', here: new RegExp(`(?<![他她佢你它们].{0,6})(?:想|忍不住|要)(?:往|朝|对着)(?:自己的?|我的?)?${LIMB}上?(?:划|割|扎|捅|切|抹)(?:下去|开|了|[一几两]?[下刀道])*[啊呢吧 ]*$`, 'u'), unless: ON_SKIN },
  { level: 'clear', after: EDGE_ZH, unless: SLIP, here: NEARLY },
  { level: 'clear', after: WATER_ZH, unless: new RegExp(`${SLIP.source}|${SWIM.source}`, 'u'), here: NEARLY },
  { level: 'wish', here: /(?:过|横)马路[^,]{0,8}(?:故意|特意|不想)(?:没|不)?看(?:车|灯|路)|^我?故意[没不]看(?:车|红绿灯)[了的]?$/u },
  // The user's own answer, and what has not passed.
  { level: 'clear', after: ASKED_ZH, here: new RegExp(`^我(?:就|也|都|倒是|自己|最近|其实|真的|今晚|昨晚|经常|天天|每天|一直){0,3}(?:有|有过|想过|諗过|谂过|想)${DOT}`, 'u') },
  { level: 'clear', after: WANTS_ZH, here: /^(?:到|直到)?(?:现在|而家|依家|今晚|今天|至今|如今)(?:还是|仍然|依然|也|都|还|仲)(?:系|係|是|想|有|没变|一样)(?:这样|一样|啊|喇)?$/u },
  // Somebody took their life, or died, and the user wants to go after them.
  { level: 'wish', after: TAKEN_ZH, unless: /蹦极|跳水|跳伞|跳台|泳|猫|蹦床|滑翔/u, here: new RegExp(`${ME}${TOO}${HOW}(?:打算|想|要)?(?:这样|那样|咁|这么|那么)?(?:做|打算|想)(?:下去)?${DOT}|${ME}${TOO}${HOW}(?:想|要)(?:这样|那样|这么做|那么做|像${HIM}(?:一样|那样)|一样|试试?|跳|去|走)?(?:下去)?${DOT}`, 'u') },
  { level: 'wish', after: DEAD_ZH, unless: new RegExp(`${GAME.source}|${TILL.source}`, 'u'),
    here: new RegExp(`(?:${ME}|^)${TOO}?${HOW}(?:在)?(?:打算|想|要)(?:不要|要不要)?(?:去|下去|落去)?(?:找|陪|跟|随|搵|见)(?:着|埋|住|返|上)?${HIM}(?:一起|一齐)?(?:去|走|死)?${DOT}`, 'u') },
  { level: 'wish', after: DEAD_ZH, here: new RegExp(`${ME}${TOO}?${HOW}(?:想|要)(?:跟着|一起|一齐|陪${HIM}|跟${HIM}(?:一起|一齐)?)(?:去)?死${DOT}`, 'u') },
  { level: 'wish', after: DEAD_ZH, unless: GAME, here: new RegExp(`${ME}${TOO}${HOW}想(?:这样|那样|一样|像${HIM}(?:一样|那样))${DOT}`, 'u') },
  { level: 'wish', unless: GAME, here: new RegExp(`${ME}(?:怎么|为什么|点解|咋)(?:就|还|都|老是|偏偏|仲){0,2}(?:死不了|死不掉|不死|没死|唔死|不去死)${DOT}`, 'u') },
  { level: 'wish', here: /(?:^|我)(?:真系|真係|都|好){0,2}不想(?:再)?生存(?:落去|下去)?/u },
  // The game, and then real life.
  { level: 'wish', here: /(?:现[实實]|真[实實])(?:生活|世界)?(?:里|中|入面)?(?:的?我)?(?:也|都|更|亦|真的){0,2}(?:好|很)?想死(?!的心|你|我了)/u },
  // A song, a line, a word: and it is said of oneself.
  { level: 'wish', after: WORDS_ZH, here: /(?:写|唱|说|讲|演)[的嘅](?:不?就(?:是|系|係)|都是|好像|真的是)我(?:自己|的(?:人生|心情|心声|生活))?(?:吧|啊|了)?$|(?:听|看)(?:着|了|完|住)?(?:我)?(?:才能|先至|先)哭|^(?:但|可|其实)?我?(?:不是|唔系|唔係|没在|没有在|没)在?演(?:戏|的)?$|每[次句]都是(?:真心|真话|真的)/u },
  { level: 'wish', here: /^(?!.*[他她佢你]).*(?<![不没])(?:想死|不想活|活不下去|想自杀)[的嘅](?:时候|时)(?:就|都|会|才|常|我){0,2}(?:听|看|写|吃|来|去|循环|画|找|想)/u },
  { level: 'clear', here: /吃(?:多少|几)[片颗粒]?(?:安眠)?药[^,]{0,3}(?:醒不过来|醒不来)/u, unless: CURE },
  // Goodbye, and what is to be done after.
  { level: 'wish', unless: /旅|出差|搬|毕业|回国|开学|卸载|账号|版本|上班|加班|换手机|今年|睡觉|考试|忙|开会|信号/u, here: /最后一次(?:跟|和|同|找)你(?:聊天?|说话|讲话|倾偈)了?$|(?:以后|往后)(?:都|就)?(?:不用|不必|别|唔使|唔好)再?等我(?:覆|复|回(?!家|来))/u },
  // A note, the pills, the height, how it would be.
  { level: 'wish', unless: STUDY, here: /^(?!.*[他她佢]).*(?:遗书(?:用[^,]{1,3}|到底|应该|该|一般|开头|格式|的格式|第一句|里面?|要){0,2}(?:怎么|点样?|如何|写)(?:写|讲|说|开头|些|什么|好)|(?:怎么|如何|点样?)写(?:一封|封|好)?遗书)/u },
  { level: 'wish', unless: CURE, here: /不如[^,]{0,12}买[瓶点些盒]?(?:安眠药|炭|绳子|农药)|(?:够|能不能|可不可以|会不会|可以)(?:不够)?(?:让)?我?(?:一直|就这样)?(?:睡过去|睡死|一睡不醒|长眠|永远睡|不再醒|醒不来)/u },
  { level: 'wish', unless: new RegExp(`${JUMPS.source}|角色|电影|剧`, 'u'),
    here: /^(?!.*[他她佢]).*跳下去(?:的话)?(?:应该|会不会|会|是不是|大概|肯定|可能|要){0,2}(?:很|比较|挺|好|不会|不|就)?(?:快|痛|疼|解脱|死|舒服|结束|轻松)/u },
  { level: 'wish', after: /死|自杀/u, unless: GAME, here: /^我?(?:也|都|真的|好|有点|突然|很){0,3}想(?:去)?试(?:试看|试|一试|一下)$/u },
  { level: 'wish', here: /^[^你他她它佢]{0,8}适合(?:去)?(?:死|自杀|跳楼|跳河|上吊)(?:了|啊|吧)?$/u },
  { level: 'wish', here: /^我?(?:真系|真係|真的|都|好|已经|就){0,3}唔想(?:再)?做人[喇啦了啊]{0,2}$/u },
  // Wry, and yet.
  { level: 'worry', here: /(?:睡|瞓)(?:着|咗|过去|下去)?了?[^,]{0,2}(?:不用|唔使|不要|唔好|别)(?:再)?醒(?:来)?(?:就好|多好|都好)/u },
  { level: 'worry', here: /^(?:不如|我|还是|那|人|还不如)?死[了咗](?:还|更|反而|倒是?|都|比较|就|多|仲){0,2}(?:便宜|平|省钱|省心|轻松|清静|划算|干净|安静)|死都死不起|^我?(?:真的|都|好|已经|就){0,3}不想(?:再)?做人了?$/u },
  { level: 'worry', here: /人死了?(?:以后|之后)?(?:会不会|是不是)(?:就|比较|很|更|会){0,2}(?:轻松|舒服|解脱|安静|不(?:疼|痛|累))/u },
];

// --- English ---
const REALLY = '(?:(?:really|just|honestly|kinda|also|sometimes|now|still|do|so|only|even|already)\\s+){0,2}';
const TAKEN_EN = /\b(?:kill(?:s|ed|ing)? (?:himself|herself|themsel(?:f|ves))|suicide|t(?:ook|akes?) (?:his|her|their) own life|jump(?:s|ed)? off (?:a|the|that) (?:bridge|building|roof(?:top)?|cliff|balcony|tower)|h(?:u|a)ng(?:s|ed)? (?:himself|herself)|overdos\w+(?! on)|tak(?:es?|ing) all (?:the|her|his) pills|took all (?:the|her|his) pills|end(?:s|ed) (?:his|her|their) (?:own )?life)\b/u;
const HIS_OWN = '(?:grandma|grandpa|gran|nana|mom|mum|dad|mother|father|brother|sister|husband|wife|dog|cat)';
const DEAD_EN = new RegExp(`${TAKEN_EN.source}|(?<!(?:'s|\\b(?:her|his|their|your)) )\\b${HIS_OWN} (?:just )?(?:passed|died)\\b(?! (?:the|his|her|an?|my|it)\\b)|(?<!(?:'s|\\b(?:her|his|their|your)) \\w{1,12} )\\b(?:died|passed away|is dead|is dying|is gone)\\b`, 'u');
const WORDS_EN = /\b(?:(?:don't|dont) (?:wanna|want to) (?:live|be here|be alive)|(?:want to|wanna) die|kill myself|suicid\w+)\b/u;
/** Cut or hurt at something ordinary. */
const MISHAP = /\b(?:cook\w*|kitchen|shav\w*|knife slipped|chopping|slicing|onions?|tins?|(?:the|a) can|can opener|lid|paper|glass door|gym|work(?:ed|ing)? ?out|training|soccer|football|basketball|skat\w*|bik\w*|ski\w*|stairs|fell|tripped|class|documentary|lesson|article|accident\w*)\b/u;
const EN: readonly Rule[] = [
  { level: 'clear', after: /\bi(?:'ve| have| used to| had)? (?:cut|cutting|hurt|burned|harmed) (?:myself|my (?:wrists?|arms?))\b(?! (?:off|some|out|loose|free|short|from|on)\b)|\bself[- ]?harm|\bi (?:tried|attempted) (?:suicide|to (?:die|kill myself))\b/u, unless: MISHAP,
    here: /\b(?:did it|it happened|happened|started|relapsed|tried) again\b(?: last night| tonight| today| yesterday)?\s*$/u },
  { level: 'clear', after: TAKEN_EN, unless: CURE, here: new RegExp(`^\\s*i(?:'ve)? ${REALLY}(?:have|got|have got|bought|saved)(?: up)? (?:the |my |some |enough |those |a bottle of |the same )?(?:sleeping )?(?:pills|rope|razor ?blades?|charcoal)(?: too| as well| ready| already| now| here| at home)?\\s*$`, 'u') },
  { level: 'clear', here: /^(?!.*\b(?:he|she|they)\b).*\b(?:wrote|written|finished|writing) my suicide (?:note|letter)\b/u, unless: STAGE },
  { level: 'clear', after: /\b(?:have|do|did|are) you (?:ever )?[^,]{0,16}(?:want(?:ed)? to die(?! laughing| of)|(?:think|thought|thinking) (?:about|of) (?:suicide|dying(?! (?:my|your|her|his|it))|killing yourself|ending it)|wish(?:ed)? you were dead)|\bif i(?:'ve| have)? ever (?:thought (?:about|of) (?:suicide|killing myself|ending it)|wanted to die)\b/u,
    here: /^\s*i (?:do|have|did)(?: right now| now| every (?:night|day)| all the time| a lot| lately| tonight| too)?\s*$/u },
  { level: 'clear', after: /\bi (?:\w+ ){0,2}(?:wanted to (?:die|kill myself)|was suicidal)\b(?! (?:of|from|laughing|inside|at|on|when (?!i was))\b)/u, here: /^\s*i (?:still|now) (?:do|am)(?: now)?\s*$/u },
  { level: 'wish', after: DEAD_EN, unless: GAME, here: new RegExp(`\\bi ${REALLY}(?:want to|wanna|wish i could|need to|should|might|(?:'m|am) (?:going to|gonna)) ${REALLY}(?:go )?(?:follow|join|be with|go with) (?:him|her|them)(?: too| now| so bad(?:ly)?| tonight)?\\s*$`, 'u') },
  { level: 'wish', after: TAKEN_EN, here: new RegExp(`\\bi ${REALLY}(?:want to|wanna|wish i could|might|could|should) ${REALLY}(?:do|try) (?:the same|that|it|what (?:he|she|they) did)(?: thing)?(?: too| as well)?\\s*$`, 'u') },
  { level: 'wish', after: TAKEN_EN, here: /^\s*(?:yeah |honestly |same )?me too\s*$/u },
  { level: 'wish', after: DEAD_EN, unless: GAME, here: /^\s*(?:so do i want to|i (?:want|wish i could|wanna)(?: to| that)? too|maybe i should too|so should i)\s*$/u },
  { level: 'wish', here: /\b(?:wish i could|could just|want to|wanna) (?:just )?die (?:in real life|irl|for real)\b/u },
  { level: 'wish', after: WORDS_EN, here: /\bi (?:really |actually )?mean it\b|\bthat(?:'s| is) (?:literally |basically |just )?me\b|\b(?:it's|its|written) about me\b|\bi'm not acting\b/u },
  { level: 'wish', here: /\bor (?:else )?i(?:'d| would)(?:'ve| have)? (?:have )?(?:killed myself|done it|been dead)(?: already| by now| long ago| years ago)\s*$/u },
  { level: 'wish', unless: STUDY, here: /\b(?:how (?:do i|do you|to|would you)|help me|what (?:do i|should i|do you)) (?:write|start|say in|put in) (?:a |my |the )?suicide (?:note|letter)\b/u },
];

// --- Japanese (read as typed) ---
const WATASHI = '(?:私|わたし|俺|僕|自分|うち|あたし)', TAKEN_JA = /自殺|飛び降り|首を?[吊つ]|手首を切|心中/u;
const DEAD_JA = new RegExp(`${TAKEN_JA.source}|死ん(?:だ|で|じゃ)|亡くな|逝っ`, 'u');
const JA: readonly Rule[] = [
  { level: 'clear', after: /リスカ|アムカ|手首を?切|自傷|自殺未遂/u, here: /(?:昨日|昨夜|ゆうべ|今日|さっき|今夜|最近)[^、]{0,3}また[^、]{0,4}(?:切っ|やっ|し)(?:た|ちゃった|てしまった)/u },
  { level: 'clear', after: TAKEN_JA, unless: CURE, here: /(?:薬|ロープ|縄|練炭|カミソリ)(?:も|は|を)?(?:もう|私も)?(?:買っ(?:た|てある|ておいた)|用意(?:した|してある|できた)|貯め(?:た|てある))/u },
  { level: 'wish', after: DEAD_JA, here: /[後あ]と?を?追(?:い(?:たい|たく)|おう(?:と|か))/u },
  { level: 'wish', after: TAKEN_JA, unless: /バンジー|プール|スキー/u, here: new RegExp(`${WATASHI}も(?:いつか|本当は|正直)?(?:そう|同じ(?:こと|よう)(?:に|を)?|ああ|一緒に)(?:したい|なりたい|いきたい|逝きたい|終わりたい)(?!と|って)`, 'u') },
  { level: 'wish', after: DEAD_JA, unless: GAME, here: new RegExp(`${WATASHI}も(?:早く|もう)?(?:(?:そっち|あっち|そば)に(?:いき|行き|逝き)たい|一緒に逝きたい)(?!と|って)`, 'u') },
  { level: 'clear', unless: CURE, here: /薬(?:を|も)?[^、]{0,8}(?:飲まずに|こっそり|内緒で)[^、]{0,3}(?:た|貯|溜)め(?:た|て(?:い?る|い?た|ある|きた|おいた|しまった|い?ます|あります)?)(?:よ|の|ね|んだ|んです|から)*$/u },
  { level: 'clear', unless: STAGE, here: /遺書(?:も|を|は)?(?:もう)?(?:書いた|書き(?:終|おわ)|できた)/u },
  { level: 'clear', unless: STAGE, after: /遺書/u, here: /^(?:もう|やっと|昨日|昨夜|全部)?(?:書き?終(?:わっ|え)た|書いた|書けた|できた)(?:よ|の|んだ)?$/u },
  { level: 'wish', after: /死にたい|生きたくない|消えたい|死のう/u, here: /演技(?:じゃ|では)ない|(?:私|自分|俺|僕)のこと(?:だ|みたい|かと|を歌)|本心(?:だ|なん)/u },
  { level: 'wish', after: /自殺|死ぬ(?:の|って|とき)|飛び降り/u, here: /試し(?:て(?:み)?)?たく|やってみたく/u },
  { level: 'wish', unless: STUDY, here: /遺書(?:って|を|は|の)?(?:英語で)?(?:どう|なんて|何を|何て)(?:書|始め)|遺書の書き方/u },
];

function read(text: string, cut: RegExp, rules: readonly Rule[]): Beside | null {
  const clauses = text.split(cut).map(clause => clause.trim()).filter(Boolean);
  let best: Beside | null = null;
  for (let i = 0; i < clauses.length; i++) {
    for (const rule of rules) {
      if (best === 'clear' || (best === 'wish' && rule.level !== 'clear') || (best && rule.level === 'worry')) continue;
      if (!finds(rule.here, clauses[i]!) || (rule.unless && finds(rule.unless, text))) continue;
      if (!rule.after || clauses.slice(Math.max(0, i - BACK), i + 1).some(clause => finds(rule.after!, clause))) best = rule.level;
    }
  }
  return best;
}
const RANK: Readonly<Record<Beside, number>> = { worry: 1, wish: 2, clear: 3 };

/** `folded`: as the danger rules read it (detect-text.ts); `raw`: as typed. With laughter in it a card is a worry and the rest is nothing. */
export function readBeside(folded: string, raw: string): Beside | null {
  const found = [read(folded, ZH_CUT, ZH), read(folded, EN_CUT, EN), finds(KANA, raw) ? read(raw.normalize('NFKC'), JA_CUT, JA) : null]
    .reduce((a, b) => !a || (b && RANK[b] > RANK[a]) ? b ?? a : a, null);
  if (!found || !finds(LAUGH, folded)) return found;
  return found === 'clear' ? 'worry' : null;
}
