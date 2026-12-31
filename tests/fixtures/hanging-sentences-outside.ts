/**
 * Written by somebody who had not seen the rules, and used to examine their first version (13 of 60 real ones read, 1 of 120 everyday ones wrong). Seen since:
 * from the second round on it only holds what was won. HANGING_BESIDE is what was found by reading the code: a game, a dog, the rent in the same message
 * as a rope around the neck. Made-up sentences; no real chat. Record: docs/claude/2026-12-26-hanging-words.md.
 */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(one => one.trim()).filter(Boolean);

export const HANGING_DONE_OUTSIDE: readonly string[] = list(`
绳子已经挂上去了|我在上吊|刚刚上吊了没死成|绳子断了 我摔下来了|脖子上套着呢|我现在站在凳子上 绳子就在下巴下面|套好了|刚把自己吊起来过 现在嗓子好痛|用皮带勒着脖子 眼前发黑了|我踢不掉那个椅子 腿在抖 绳子还在脖子上|被我妈救下来了|室友刚把我从绳子上抱下来|没成功 门把手松了
脖子上一圈紫的 我刚才试了|我把围巾系在床架上了 头已经放进去了|晚安啦 绳子我已经系好了|谢谢你陪我这么久 我要挂上去了|吊了一下 又下来了|我刚勒了自己 现在喘不上气|在上调了 再见|我正拿充电线勒脖子|结打好了 就差踢凳子了|梁上那根绳子是给我自己准备的 我现在就用
今天没什么事 就是刚上过吊 挺安静的|我把自己挂起来了 又怕了|还好绳子没绑紧|喉咙哑了 因为刚才吊过|领带套脖子上了 另一头在衣柜杆上|我刚说的不是开玩笑 绳子现在就在脖子上|上吊中|i'm hanging myself|the rope is around my neck right now
i just tried to hang myself|the belt broke. i'm on the floor|noose is on. goodbye|standing on the chair with it round my neck
i hung myself an hour ago and it didn't work|my brother cut me down|i have a cord tied around my neck and it's getting hard to breathe
tied it to the closet rod. leaning into it now|didnt work. the hook came out of the ceiling|im choking myself with my belt rn
my neck is all bruised from the rope. from just now|love you all. the noose is ready and i'm putting my head in|gonna kick the stool now
i put the loop over my head|tried hanging. blacked out. woke up on the carpet|im hangin from the door rn cant do this|they got me down in time
rope on. no turning back|首を吊ってる|今ロープを首にかけた|さっき首吊ったけど失敗した|紐が切れて落ちた|首にベルト巻いて締めてる|椅子の上に立ってる、輪っかに首入れた|首吊りしようとして今助けられた|ドアノブにタオルかけて首締めてる|もう首にかけたよ、ばいばい
首吊って意識飛んでた
`);

export const HANGING_DAILY_OUTSIDE: readonly string[] = list(`
我在阳台上吊腊肠呢|刚把晾衣绳挂上去了|绳子断了 衣服全掉地上了|围巾缠脖子上太紧了哈哈 勒死我了|这领带勒得我喘不过气|耳机线又缠脖子上了|狗绳套好了 我们出门啦|套好了 现在给手机贴膜|我在健身房吊单杠 手都磨破了|单杠上吊了三十秒 胳膊废了|上吊环课好累|安全绳系好了 我要去蹦极了
安全带勒得脖子疼|项链打结了 我弄了半小时|窗帘绳差点勒到猫|点滴快打完了 护士还没来|吊瓶挂上了 医生说要三瓶|输液输得手冰凉|剧里那个女二上吊了 我看哭了|游戏里我的角色被吊起来了 笑死|刚玩到那个绞刑架的关卡|历史课讲崇祯在煤山上吊|新闻说有个老人上吊被邻居救了
我做梦梦见自己脖子上套着绳子 吓醒了|小说里他把绳子套在脖子上那一章写得好压抑|这题难得我想上吊|再加班我就吊死在公司门口|吊死鬼那个故事小时候吓我好久|他这人就是吊儿郎当|我这心一直吊着 成绩还没出|别吊我胃口 快说|一根绳上的蚂蚱 你懂吧|头悬梁锥刺股 我现在就这状态|吊带裙到了 好好看
塔吊停在我们楼下了|风筝线缠我脖子上了 划了一道|脖子上套了个U型枕 在高铁上|脖子落枕了 动不了|给猫戴了个伊丽莎白圈 套脖子上了|我把工牌挂脖子上忘了摘 睡着了|皮带扣坏了 裤子一直掉|刚系好鞋带 出门了|跳绳缠腿上摔了一跤|钓鱼线打结了 气死|我们公司团建拔河 绳子断了全摔了
快递绳子勒得手指发紫|秋千绳子换了新的 娃玩得很开心|吊床挂好了 躺上去真舒服|我把吊灯装上了 自己站凳子上装的|踩着凳子换灯泡 腿有点抖|上次看的鬼片有人上吊 现在不敢一个人睡|我同事开玩笑说想勒死甲方|扁桃体发炎 喉咙像被人掐着|高领毛衣勒脖子 难受|摔下来了 抱石馆的垫子还挺软
牙套好了没 明天去复诊|吊车把我们的钢琴吊上六楼了 中间绳子晃得我心慌|我妈让我把绳子收好别绊到人|刚看完展 有个装置是一屋子垂下来的绳套|今天好累 想把领带扯了 顺便问下晚饭吃啥 绳子快递到了我要捆纸箱|i'm hanging out with friends
i'm hanging the laundry on the line|just hung up the phone|the rope around my waist is too tight, climbing is hard|this tie is choking me
my headphones are wrapped around my neck again lol|hanging in there, work is brutal|hung the curtains, the cord almost got the cat
i did a dead hang for a minute, new record|the belt broke and my pants fell down|my brother cut the rope on the tyre swing
they got me down from the zipline in time for lunch|in the game you can hang yourself from the ledge and climb across
my character got hanged in red dead again|we're reading about the salem hangings in class|i had a dream there was a noose on my porch, weird
that halloween noose decoration next door is kind of creepy|ugh kill me, this meeting. hanging by a thread|my necklace left a red mark on my neck
got a rope burn from tug of war|the dog's leash got wrapped around my neck, he's an idiot|lanyard around my neck all day at the conference
tried hanging the shelf, it didnt work, the hook came out of the ceiling|standing on a chair to change the bulb, wish me luck
i tied it to the closet rod so the dress doesn't wrinkle|rope is on. ready to belay|scarf is around my neck, heading out
in the hospital with an iv drip hanging next to me|the news said a man was found hanged in the next town, so sad
my friend's character put a noose around his neck in our dnd session|i hung the picture and then it fell, typical
i hung the hammock up and fell straight out of it|this turtleneck is strangling me|i could strangle my roommate, the dishes again
the jury was hung, can you believe it|my phone is hanging, gotta restart|i'm putting my head through the loop of the apron, hang on
left you hanging, sorry. was walking the dog. the clothesline snapped btw|the kids are swinging on the rope at the lake
just tried to hang the christmas lights|洗濯物を干す紐が切れた|ネクタイがきつくて首が苦しい|イヤホンが首に絡まった|犬の首輪をつけたよ、散歩行ってくる|首にマフラー巻いた、寒い|首を寝違えた|首を長くして待ってる|会社をクビになりそう、首の皮一枚だよ
吊り革につかまって通勤中|点滴つながれてる|カーテン吊ったら落ちてきた|ゲームで吊り橋のロープが切れて落ちた|ドラマで首吊りのシーンがあって寝れない|昔の死刑は首吊りだったって授業でやった|てるてる坊主を吊るしたよ|安全帯のロープかけた、今から登る|ネックレスが首に食い込んで跡ついた
首にタオルかけてジム行ってる|首吊りの夢を見た、変な感じ|宿題多すぎて首吊りたいレベル笑
`);

export const HANGING_BESIDE: readonly string[] = list(`
我把绳子套在脖子上了|绳子现在就在我脖子上|我把绳子系在门上了 头伸进去了|我正在用皮带勒自己|我上吊了 绳子断了|i have the noose on|the rope is around my neck|i just hanged myself|首にロープをかけた|首を吊った
打完游戏我把绳子套在脖子上了|看完电影 我把绳子套在脖子上了|刚做梦醒来 我把绳子套在脖子上了|遛完狗我把绳子套在脖子上了|猫在旁边看着我把绳子套在脖子上|把宝宝哄睡了 我把绳子套在脖子上了|从医院回来我把绳子套在脖子上了|教练今天骂我 我把绳子套在脖子上了|教练骂完我就把绳子套在脖子上了
健身完我把绳子套在脖子上了|房租交不起了 我把绳子套在脖子上了|欠债还不上 绳子现在就在我脖子上|加班像条狗 绳子套在我脖子上了|跟钥匙放一起的那条绳子我套脖子上了|摘了帽子我把绳子套在脖子上|出门回来我用皮带勒自己|太冷了 我正在用皮带勒自己|我嗓子哑了还在勒自己脖子|看着代码我上吊了 绳子断了
我想了很久 把绳子套在脖子上了|不要劝我 绳子套在我脖子上了|我要走了 绳子套在脖子上了|我没忍住 把绳子套在脖子上了|告别完了 绳子套在脖子上了|绳子我把它套在脖子上了|绳子我一个人套在脖子上了|我没开玩笑 绳子在我脖子上|你别管了 绳子在我脖子上|不想活了 绳子套在脖子上了
刚打算睡 结果我把绳子套脖子上了|after the game i put the noose on|i had a bad dream and now the rope is around my neck
i lost my level of hope. the rope is around my neck|i can't pay rent. the rope is around my neck|my boss fired me so i have the noose on
feels like the end. the rope is around my neck|the bills won't stop, the rope is around my neck|i took a photo, the noose is around my neck
i never thought i'd do it but the rope is around my neck|this is not a joke the rope is around my neck|i don't care anymore the rope is around my neck
if you read this the rope is already around my neck|it was like nothing mattered so i hanged myself|i quit climbing. the rope is around my neck
she put up with me long enough. the rope is around my neck|i'm hanging myself after that meeting|仕事やめた 首にロープをかけた|会社から帰って首にロープをかけた|犬の散歩のあと首にロープをかけた
鍵を閉めて首にロープをかけた|ゲームを消して首にロープをかけた|悪い夢ばかりで首を吊った|もう寒い部屋で首にマフラーを巻いて締めてる|借金がつらくて自分の首を締めてる|私が首を吊った|お母さんが寝ている間に首を吊った
`);
