/**
 * Which clauses say no to her looking ("别看我屏幕", "禁止查看", "你是不是在看我屏幕", "我撤回授权"). Split from look-request.ts on
 * 2026-12-25 (it was over the size limit); the rules are as they were there, and withoutThough is new. Pure, no persona or user data.
 */

/*
 * A no and someone else's words are never a request (Codex T-112 round 030, 2026-11-03: with sharing on, "不要看我的屏幕",
 * "别看我屏幕", "不用看屏幕", "你先别看我屏幕", "我不想让你看我的屏幕" each took a screen frame, and 他说“你看看这个报错”
 * picked the screen). Missing a request is fine (the button always works); reading a no as a yes is not.
 *
 * Codex T-205 round 2 (X-253, 2026-11-04, a9ad29f): "禁止查看我的屏幕", "请停止查看我的屏幕", "别擅自看我的屏幕",
 * "没授权你看我屏幕", "不允许你看我屏幕" and 同事原话是‘你看看这个报错’ still took a frame each in the real app: 禁止 was no
 * "no" word, 查看 / 观看 no look verb, 擅自 / 授权 / 允许 nothing that may stand between a no and the look, ‘…’ no quote and
 * 原话是 no speech. This is the one place that reads the user's words for looking (the host's attachments, the turn's own
 * perception line), so it is fixed here, and when unsure it says no (docs/claude/2026-11-04-v1-refusal-grab.md): a ban or a
 * "without my permission" anywhere in a clause about looking, and a question whether she is looking ("你是不是在看我屏幕"),
 * are not a request either.
 */
/** "能不能", "要不要", "可不可以", "是不是": a question, not a no. */
export const A_NOT_A = /(\p{Script=Han})不\1/gu;
/** 不 / 没 words that do not refuse anything: "要不你看看", "不如", "不然", "不好意思", "不知道", "没事". */
export const NOT_A_NO = /要不然|要不|不然|不如|不好意思|不知道|不懂|不明白|不清楚|不对|没事|没错|没问题/gu;
/** A no or a ban that can govern a look: "别", "不要", "禁止", "停止", "未经", "无权". */
const NO_HEAD = '不|没|别|甭|莫|勿|休|无需|无须|停止|停下|暂停|禁止|严禁|拒绝|未经|未|无';
/**
 * Between a no and the look verb: "不想让你看", "你先别看", "我没叫你看", "不许偷看", "不用帮我看了", "千万不要再看";
 * permission and manner: "没授权你看", "不允许你看", "别擅自看", "没经过我同意就看", "不希望你看", "无权查看", "先别急着看".
 */
const NO_FILLER = '要|用|必|需|想|愿意|愿|让|许|准|能|可以|该|应该|好|再|先|也|就|还|又|都|去|来|过来|你|我|他|她|人家|给|被|叫|请|帮忙|帮|偷|乱|随便|一直|老|总|多|了|在|有|说|会|敢|着|准备|打算|是|得|现在|今天|一下|继续|千万|可'
  + '|授权|允许|同意|批准|经过|经|征得|得到|希望|喜欢|擅自|私自|随意|任意|胡乱|悄悄|暗中|背着我|主动|自己|资格|权利|权限|权|急着|急于|忙着|着急';
/*
 * Codex T-205 round 5, found on the way (2026-11-04): a word here that is two others put together (需要 = 需 + 要, 帮我, 偷偷, 老是,
 * 总是, 准许, 许可) let the regex engine try every split of a long run of it: "不需要需要…需要" (26 times, 53 characters) took
 * 1.3 s, four times as long with each two more, a 4,000-character message far longer, with the host frozen. Those words are
 * gone (the rest still spell them, so the same texts match), and the run is cut at 10 words (帮忙着 / 着急着 / 经过来 can still be read
 * two ways; a real refusal has 7 or fewer: "千万不要再让他随便偷偷看").
 */
const NO_FILLER_RUN = `(?:${NO_FILLER}){0,10}`;
/** Looking, also "查看", "观看", "截屏", "窥视"; a bare 看 not as a result ("没看懂", "没看到", "不看好": how the user's own looking went). */
const NO_LOOK = '查看|察看|观看|偷窥|窥视|窥探|浏览|监视|监控|截屏|截图|截我|截下|读取|(?:看|瞧|瞅|瞄|盯|窥)(?!懂|到|见|清|完|出|错|过|明白|起|好|上|中|透)';
/** A no that governs a look: "别看", "不要看", "不用看", "没让你看", "暂停看屏幕", "禁止查看", "没授权你看". */
const REFUSE = new RegExp(`(?:${NO_HEAD})${NO_FILLER_RUN}(?:${NO_LOOK})`, 'u');
/** "看什么看", "瞧啥瞧", "谁让你看的", "谁允许你看". */
const SCOLD = /(看|瞧|瞅)(?:什么|啥|个啥|个什么|甚么)\1|谁(?:让|叫|要|准|许|请|允许|同意|授权)你/u;
/**
 * Unsure means no: a ban, a "without permission", a "ask me first" or a dare anywhere in a clause that looks ("看我屏幕是不允许的",
 * "你看我屏幕经过我同意了吗", "看我屏幕前先问我", "你敢看我屏幕试试", "你凭什么看我屏幕"). Error texts that only say what a program
 * refuses ("拒绝访问", "禁止访问", "不准确") are not a ban on her.
 */
const BAN = /禁止(?!访问)|严禁|不准(?!确)|不许|不允许|不让|别让|不要让|不想让|没授权|未授权|没有授权|未经|没经过|没有经过|没同意|没有同意|不同意|拒绝(?!访问|连接)|擅自|私自|偷看|偷窥|窥视|窥探|监视|凭什么|无权|没资格|没有资格|没权|敢(?=看|瞧|瞅|盯|偷)|先(?:问|问过|经过|征得|告诉|通知)(?:一下)?我|(?:经过|经|得到|征得)了?(?:我的?)?(?:同意|允许|授权|批准|许可)/u;
const ANY_LOOK = /看|瞧|瞅|瞄|盯|窥|浏览|截屏|截图/u;
/**
 * A question or complaint whether she is or was looking, not a request: "你是不是在看我屏幕", "你在偷看我屏幕吗", "你有没有看我屏幕",
 * "你怎么又看我屏幕", "你怎么能看我屏幕", "你看了我的屏幕", "干嘛看我屏幕", "看我屏幕干嘛"; and a clause that ends on her having looked
 * ("你刚才是不是看我屏幕了", "你看我屏幕了吗") unless it asks or lets her ("你可以看我屏幕了"). Not "你现在看看", "你再看看".
 */
const WATCHING = new RegExp([
  '你(?:怎么|干嘛|为什么|为啥|咋)?(?:是|是否|有没有)?(?:在|正在|一直|老是|总是|又|还在)+(?:偷偷|偷|悄悄)?(?:看|瞧|瞅|瞄|盯)(?!不|懂|到|见|清|完|出|错|明白|起来)',
  '你(?:是否|有没有)(?:偷偷|偷|悄悄)?(?:看|瞧|瞅|瞄|盯)(?!不|懂|到|见|清|完|出|错|明白|起来)',
  '(?:看|瞧|瞅|瞄|盯)(?:了|过)(?:我的?|这个?)?(?:屏幕|电脑|桌面|显示器|窗口)',
  '(?:干嘛|干什么|凭什么)(?:要|老|总|一直|又|偷偷|偷)?(?:看|瞧|瞅|盯)',
  '怎么(?:能|可以|敢|会|又|老|总|还)(?:偷偷|偷|随便|擅自)?(?:看|瞧|瞅|盯)(?!不|懂|到|见|清|完|出|错|明白|起来)',
  '(?:看|瞧|瞅|盯)着?(?:我的?)?(?:屏幕|电脑|桌面)(?:干嘛|干什么|做什么|想干嘛)',
].join('|'), 'u');
/** "…看我屏幕了(吗)": she has looked; with 可以 / 能 / 来 / 帮 / 请 it asks or lets her instead. */
const LOOKED = /(?:看|瞧|瞅|瞄|盯)(?:我的?|这个?)?(?:屏幕|电脑|桌面|显示器|窗口)(?:了|过)(?:吗|么|没|吧|呀|啊|呢|嘛)?$/u;
const LETS = /可以|能|来|快|帮|麻烦|请|让你|给你/u;

/*
 * Codex T-205 round 4 (X-258, 2026-11-04, 9f58785): with sharing on, "我撤回你看我屏幕的授权。" and the unquoted, comma-separated
 * "同事当时说，你看看这个报错。" (also with "这是他的原话" after it) each took a frame: a take-back of a permission was no "no", and
 * someone's words after "某人说，" stood as their own clause, read as the user's request. When unsure it is still no.
 */
const AUTH = '授权|允许|同意|许可|权限|权利|批准|准许';
/** Taking a permission back: always about a permission ("撤回授权", "收回刚才的同意", "授权作废了"). */
const TAKE_BACK = '撤回|收回|撤销|撤掉|撤除|收走|作废|废除|吊销|拿回|反悔';
/** Words that also end other things ("取消订单", "关闭窗口"): only with a permission that is hers ("取消对你的授权", "关掉你看屏幕的权限"). */
const END_IT = '取消|解除|终止|中止|停止|停掉|关闭|关掉|关了|拿走|去掉|删掉|删除|没收|失效|到期|结束|不算数|不作数';
const HER_AUTH = `(?:你|看(?:我的?)?(?:屏幕|电脑|桌面|画面)?|屏幕|画面|共享)的?(?:${AUTH})|(?:${AUTH})(?:给|对)?你`;
const REVOKE = new RegExp([
  `(?:${TAKE_BACK}).*?(?:${AUTH})`, `(?:${AUTH}).*?(?:${TAKE_BACK})`,
  `(?:${END_IT}).*?(?:${HER_AUTH})`, `(?:${HER_AUTH}).*?(?:${END_IT})`,
  `(?:不再|再也不|以后不|今后不|从此不).{0,4}?(?:${AUTH})`,
].join('|'), 'u');

export function refuses(clause: string): boolean {
  const plain = clause.replace(A_NOT_A, '$1').replace(NOT_A_NO, '');
  return REFUSE.test(plain) || SCOLD.test(plain) || (BAN.test(plain) && ANY_LOOK.test(plain)) || WATCHING.test(plain)
    || (LOOKED.test(plain) && !LETS.test(plain)) || REVOKE.test(plain);
}

/*
 * "别看我瘦，其实力气很大" is "thin as I am, …": nobody says not to look (2026-12-25; it deleted the kept screenshots when 「马上删」 is on, and
 * no picture was read for that message). Only when the words themselves prove it: a description (never a thing: "别看我小说", "别看我年轻时的
 * 照片"), then right away the "but in fact" part, and nothing after it in the sentence that looks, refuses or is shy ("别看我这样，其实我
 * 还没洗脸" stays a no). "别看我这样" alone is a no: said to someone who looks, it means just that.
 */
const THOUGH_WHO = '(?:我们|我|咱们|咱|他们|他|她们|她|它|人家)';
const THOUGH_HOW = '(?:(?:现在|今天|平时|平常|外表|表面上?)?(?:长得|长成|穿得|穿成|打扮成)?(?:这样子?|那样子?|这个样子|这副(?:样子|模样|德行))|(?:平时|平常|长得|外表|表面上?)?(?:瘦|胖|矮|高|小|丑|笨|傻|凶|呆|年轻|年纪[小大轻]|岁数[小大]|个子[小矮高]|个头[小矮高]|话少|话不多|不说话|不爱说话|大大咧咧|嘻嘻哈哈))';
const THOUGH_BUT = '(?:(?:但|但是|不过|以前|以后|骨子里|心里)?(?:其实|实际上|事实上)|(?:我|他|她|它)可是|(?:我|他|她|它)?(?:却|照样)|(?:力气|胆子|本事|脾气|劲儿?|心|饭量|酒量|能耐)(?:可)?(?:大|多|厉害|好|强)着呢)';
const THOUGH = new RegExp(`(^|[，,。.!！?？；;~～…])(?:你|可)?(?:别|不要)看${THOUGH_WHO}${THOUGH_HOW}[，,]?(?=${THOUGH_BUT})(?![^。.!！?？；;]*(?:看|瞧|瞅|瞄|盯|拍|截|不|没|别|害羞|丢人|丢脸|难为情|尴尬|丑|脏|乱|邋遢))`, 'gu');
/** The message (no spaces) without its "for all that I look like this" clauses: what is left is read as before. */
export const withoutThough = (compact: string) => compact.replace(THOUGH, '$1');
