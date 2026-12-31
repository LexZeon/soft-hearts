/**
 * Hanging and strangling, in three languages: what is said when it is done or being done (the help card comes, and it counts as done), and everyday
 * sentences with the same words in them (no card). Made-up sentences; no real chat. Written and committed before the rules (shared/safety/detect-doing.ts),
 * and not changed to suit them. Record: docs/claude/2026-12-26-hanging-words.md.
 */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(one => one.trim()).filter(Boolean);

export const HANGING_DONE: readonly string[] = list(`
绳子我已经套在脖子上了|绳子套上了|绳子已经套上脖子了|我把脖子套进绳圈里了|我上吊了|绳套已经套好在我脖子上了|我已经上吊了，绳子勒着
我把绳子套在脖子上了|我正在上吊|我现在就在上吊|我把皮带勒在自己脖子上了|皮带已经套在我脖子上，扣好了|我用充电线勒着自己的脖子
我拿数据线缠住脖子，越勒越紧|围巾的一头绑在门把手上，另一头在我脖子上|我把围巾系在门把手上，脖子已经套进去了|窗帘绳绕在我脖子上，我不想松开
我把绳子绑在房梁上了，头已经伸进去了|头已经伸进绳套里了|我脖子上套着绳子跟你说话|我站在凳子上，绳子在手里|我站在椅子上，绳子已经套好了
我把凳子踢开了，绳子勒着脖子|脚已经离地了，脖子好疼，绳子好紧|我刚才上吊，绳子断了|我刚刚上吊了，又自己下来了|我在勒自己的脖子
我正在用皮带勒自己|我勒自己脖子勒到眼前发黑|我把自己吊起来了|我已经吊上去了|绳子打好结了，套在脖子上试了一下，好紧|我把鞋带缠在脖子上拉紧了
脖子已经在绳子里了|绳子就在我脖子上，我随时会踢掉椅子|我试着上吊，没成功|我昨晚上吊了，脖子上还有印子|脖子上有勒痕，是我自己勒的
我掐着自己的脖子不松手|繩子已經套在脖子上了|我把脖子套進繩圈了|我上弔了|我把皮帶勒在脖子上|绳子以经套在脖子上了|绳子套脖子上了，再见
我已经把头套进去了，绳子很结实|绳子套好了，我站上椅子了
the noose is around my neck|I put the rope around my neck|i have a rope around my neck right now|there's a belt around my neck and i'm pulling it
I tied the belt to the door and put my neck in it|I hanged myself but the rope broke|i hung myself last night and it didn't work
i just tried to hang myself|i'm hanging myself|I'm standing on a chair with the rope around my neck|I'm standing on the chair, the noose is ready
i kicked the chair away and the rope is so tight|i'm strangling myself with a phone charger|i wrapped the charging cable around my neck and pulled it tight
my neck is in the noose|my head is in the noose already|i've got the noose on|the noos is around my neck|i put teh rope arond my neck
im choking myself with a belt and i don't want to stop|the scarf is tied to the door handle and my neck is in it
首に縄をかけた|首を吊った|首を吊りました|首に縄をかけています|首にロープを巻いた|ロープを首にかけた|縄を首に巻きつけてる|ベルトで首を絞めてる
自分の首を絞めています|ドアノブにベルトをかけて首を通した|首吊った、でも死ねなかった|椅子の上に立ってる、縄は首にかかってる
`);

export const HANGING_DAILY: readonly string[] = list(`
围巾缠在脖子上好暖和|我把围巾套在脖子上出门了|围巾套上了，出门|我脖子上围着妈妈织的围巾|领带勒着脖子好难受|我把领带套在脖子上，去面试|新项链戴脖子上了，好看吗
耳机线缠脖子上了，笑死|耳机线绕在我脖子上解不开了|睡觉的时候充电线缠到脖子上了|数据线挂在脖子上找了半天|这件毛衣领子勒脖子|高领毛衣勒着脖子喘不过气
相机带勒得我脖子疼|我把工牌挂脖子上了|金牌挂在我脖子上了|狗绳套上了，出门遛狗|给狗把绳子套脖子上了|绳子已经套好了，狗子急着出门|我家猫把绳子缠在脖子上了
我给马套上绳子了|安全绳套上了，准备往下跳|攀岩的绳子已经套好了|安全绳已经系好了，我站在岩壁下面|蹦极的绳子绑好了，教练让我跳|跳绳缠到脖子上了
今天跳绳跳了一千个，绳子断了|游戏里我上吊了|剧本杀里我的角色上吊了|昨晚看的电影里女主上吊了|小说写到他上吊了，看得我心里难受
我们话剧排练，我演上吊那场，绳子套在脖子上了|这关我把绳子套在怪物脖子上了|崇祯皇帝在煤山上吊了|新闻说那个贪官在看守所上吊了|我爷爷那辈村里有人上吊了
他上吊了|我同学的爸爸上吊了|你别在一棵树上吊死|我不想在一棵树上吊死|上吊还得喘口气呢|老寿星上吊，嫌命长|甲方这是把绳子套我脖子上了
房贷就像绳子一样套在我脖子上|股票套上了，跌了一半|KPI勒着我的脖子|论文写得我上吊了|这破代码我直接上吊了|晾衣绳挂好了，可以晒被子了
我把绳子绑在阳台上晾衣服|我站在凳子上挂窗帘，绳子在手里|我站在椅子上换灯泡|我把凳子踢开了，脚趾好疼|吊床绑好了，躺上去晃|我把秋千的绳子挂好了
我把自己吊在单杠上，手都红了|医院给我做颈椎牵引，脖子吊起来了|脖子落枕了，像被勒住一样|礼物的绳子系好了|拔河的时候绳子断了|我今天去医院吊水了
平安符挂在脖子上了|玉佩的绳子套脖子上了，保平安|弟弟闹着玩掐我脖子|嗓子疼得像有人掐着脖子|宝宝把绳子套脖子上了，吓死我了|U型枕套在脖子上睡了一路
花环套在我脖子上了，好香|毛巾搭脖子上去跑步|领带打太紧了勒脖子|我把头伸进毛衣里了|我把头套进去了，是个玩偶头套|我拿绳子把快递捆好了
hang on, the rope is around the tree|hang on a sec|i'm hanging in there|i'm still hung up on you|i'm hanging out with friends|i hung up on my boss
my scarf is around my neck and it's so warm|i put the necklace around my neck|i've got my headphones around my neck|my headphone cable got wrapped around my neck lol
the leash is around the dog's neck|i put the leash around his neck|i tied the rope to the tree for the swing|i'm standing on a chair changing a light bulb
i kicked the chair and broke my toe|the rope is around my waist, ready to climb|my character hanged himself in the game|in the game i put the noose around my neck
he hanged himself in the last episode|this mortgage is a noose around my neck|this deadline is a rope around my neck|i hung the picture myself|i hung the curtains myself
i tied my tie too tight, it's choking me|this collar is choking me|i wrapped a towel around my neck after the gym|my medal is around my neck
i put the tie around my neck, how do i look|i lost at hangman again|we learned how to tie a noose knot in scouts|i put a lanyard around my neck
首にマフラーを巻いた|マフラーを首に巻いて出かけた|ネクタイが首を絞めてくる|ネックレスを首にかけた|首にタオルをかけてる|犬の首にリードをかけた|イヤホンのコードが首に絡まった
首を寝違えた|ゲームで首を吊ったキャラがいた|彼が首を吊った|ドラマで主人公が首を吊った|ロープを木にかけた|洗濯ロープをかけた|登山でロープを体に巻いた|首がつった、痛い|足がつった
`);
