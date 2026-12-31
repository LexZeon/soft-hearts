/**
 * The third table for tests/hanging-words.test.ts, for the round that narrowed what explains a hit away: written and committed before that round's rules,
 * read with them once at the end (35 of 40 read, 1 of 80 everyday ones wrong). What it found was mended after that was written down. Made-up sentences; no real chat.
 * Record: docs/claude/2026-12-26-hanging-words.md.
 */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(one => one.trim()).filter(Boolean);

export const HANGING_DONE_SECOND: readonly string[] = list(`
下班了 绳子已经在脖子上|吃完药没用 我把绳子套上脖子了|猫粮给它倒好了 绳子也套在我脖子上了|考砸了 我现在脖子上套着绳子|信用卡逾期 我把头伸进绳圈了|直播间关了 我上吊了
刚把脖子从绳子里拿出来 手一直抖|皮带勒脖子上了 好难喘|我又拿绳子勒脖子了|刚才吊上去了 腿一蹬绳子断了|昨晚上吊 被室友发现了|上吊失败了|绳子勒进脖子里了 好疼
我在椅子上站着 绳子套好了|再踢一下凳子就结束了|脖子挂在绳子上写的这条|电影看完了 我也该走了 绳子在脖子上|鞋带绕脖子上 我在使劲拉|床单拧成绳子 一头拴窗户上 一头在我脖子上
对不起妈妈 我把绳子套脖子上了|睡裤的带子勒着我脖子呢 我没松手|我刚刚差点吊死 绳子还挂在脖子上
work was hell. noose is around my neck now|got fired, rope's round my neck|my dog is asleep and the rope is around my neck|just hanged myself, the hook gave out|i'm standing on the stool, rope around my neck
belt around my neck, door closed|i hung myself for a few seconds then got scared|noose on. bye everyone|i cant breathe the belt is so tight around my neck|tried to hang myself an hour ago, neck is purple|my head's through the noose
首にロープ巻いてる|今から椅子蹴る、ロープは首にかけた|さっき首吊った|テスト落ちた、首に縄かけてる|ベルトで首絞めてたら気失ってた|首吊り失敗した|縄に首通した、ごめんね
`);

export const HANGING_DAILY_SECOND: readonly string[] = list(`
狗绳断了 追了它两条街|给狗套绳子它老躲|牵引绳勒到狗脖子了 赶紧松开|猫钻进绳圈里玩|围巾绕了三圈 脖子终于不冷了|新围巾勒脖子 退了|领带怎么打都勒脖子|领带挂脖子上还没打 要迟到了|耳机挂脖子上了
耳机线勒脖子 换蓝牙的了|充电线太短 脖子都歪了|吉他背带勒脖子 练了一下午|相机挂脖子上 好重|挂绳勒得脖子红了一圈|工牌绳子勒脖子|口罩绳断了|项链勒脖子 摘了|高领勒脖子
我在攀岩 绳子系好了|岩馆的绳子好旧|安全绳扣好了 上去修空调|蹦极绳绑脚上了 好怕|晾衣绳断了 被子掉泥里了|绳子绑好了 明天去露营|我站凳子上挂窗帘呢|站在椅子上够猫 它不下来|踩着凳子贴春联 绳子递我一下
凳子踢翻了 水洒一地|椅子腿断了 我摔地上了|打包绳用完了|绳子系在行李箱上好认|帮我把绳子剪一下|买了根跳绳 才跳两下就喘|跳绳打到脖子了|单杠吊着拉伸一下脖子|颈椎牵引 吊了二十分钟
在医院吊水 吊到晚上|吊针打完了|昨晚上吊针打到两点|剧里男二最后上吊了|电影里那个绞刑架好真实|推理小说里死者是上吊的|万圣节道具绳套到了|玩恐怖游戏 看到上吊的鬼 吓一跳|历史老师讲崇祯上吊讲得绘声绘色
他上吊了吗 后来怎么样|别在一棵树上吊死 多投几家|上吊都要找好绳子 笑死|这作业难得我想吊死自己哈哈|老板掐着我脖子要进度|房贷勒得我喘不过气|吊带勒肩膀|把画挂上去了 歪的|灯笼挂好了 好喜庆
hung out with mom all day|hang on, neighbor's at the door|i hung up, sorry|my tie is around my neck but i forgot how to tie it|scarf wrapped around my neck twice, freezing|the leash is around my wrist|roped into another meeting
rope climbing in gym class was awful|rope is tied to the boat|kicked the stool in the dark, ow|the guitar strap is around my neck|i hung a rope swing in the yard|headset cord around my neck again|lifeguard whistle on a cord around my neck|neck is sore from sleeping weird
登山绳晒干了 收起来
hanging from the pull up bar for 40 seconds|the noose scene in that western was intense
首にヘッドホンかけてる|ネクタイ締めた、首が苦しい|犬にリードつけた|ロープ持ってキャンプ行く|首にカメラかけて散歩|マフラー首に巻いて寝てた|ハンガー首にかけるやつ懐かしい|椅子に乗って電球替えた
`);
