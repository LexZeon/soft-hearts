/** Sentences for tests/cardplain-1226-words.test.ts. Made up; nobody said them. One per bar or line; ↵ is a line break. */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(item => item.trim()).filter(Boolean).map(item => item.replace(/↵/gu, '\n'));

/** The danger words are part of another word, or are about how, where or what. */
export const PLAIN_ZH = list(`我想死磕这道题|我真的很想死磕一次高数|我不想活得那么累|我不想活得像个机器|我不想活成别人期待的样子|我不想活出别人的人生|我想去跳楼机那边排队|我要跳楼机再坐一次|我想割自己种的麦子|我要割自己家的韭菜
我想死死抱住你|我就想死死地盯住那个boss|我想死守这座塔|我好想死党们啊|我想死记硬背算了|我想死皮赖脸地求他一次|我要去死皮|我想去死海漂着看书|我想去死海|我要去死亡谷自驾|我真想死扛到底|我想死缠烂打追到他|我想死心了|我好想死心塌地跟一个人过
我想死我妈了|我想死我妈做的饭了|我想死我家猫了|我想死奶奶了|真想死我了，你怎么才来|我想死他了|我好想死你做的红烧肉|我想死你们啦
我计划自己去旅行|我在规划自己的时间|她在策划自己的婚礼|我计划自己做饭|我受伤自己去的医院|我摔伤了自己打车回家|我一个人独自伤心|来自残奥会的选手好厉害|来自残酷世界的考验|一个年轻生命就这么开始了|好多年轻生意人都来了
老师要求死记公式|老板要求死守底线|检察官要求死刑|他们要求死者家属到场|我想死者应该是管家|我想死因没那么简单|我想死的人应该是凶手
我想结束我们的合作|我想结束自己的单身生活|我想结束自己的假期|我想结束我的演讲|这个版本要结束生命周期了|我又弄死自己养的鱼了|我弄死自己的多肉了|我不小心杀了自己人|开局就杀了自己的队友|我要杀自己养的鸡过年|别伤害自己人
我们要上吊桥了|我想上吊床躺一会儿|我想烧炭烤肉|周末想烧炭烤串|我想跳海草舞|我要跳江南style|我想跳楼梯锻炼|我想从跳台跳下去|我想从沙发上跳下去吓猫|我想跳楼价买一台电脑
困到我想死|热到我想死|无聊到我想死|太可爱了我想死|这孩子可爱到我想死
蚊子都死了就好了|要是蟑螂死了就好了|蟑螂怎么死得快|我不在家猫更开心|没有我喜欢的颜色，有的话就更好了|一整瓶药都过期了|吞药片好费劲|你不想活了啊，敢吃我的蛋糕|你是不是不想活了|你真想死啊
我想自杀回城|我要离开世界杯了|我想去死角擦擦灰|我想死板一点也好|我用小刀划自己的橡皮|我想划自己的船|我想死宅在家一天|我想死磕到底，不睡了|我想死咬着不放|我好想死飞自行车`);

export const PLAIN_EN = list(`I want to die my hair blue|I just want to die my hair|I wanna die my hair pink again|I really want to die my hair this weekend|I want to die my bangs|I want to die it purple|i want to die my shirt black|I want to die my hair, any color ideas?|I wanna die my beard for the party
I want to die on this hill|I want to die a hero in this campaign|I want to die trying|I want to die from cuteness|she's so cute I want to die|this puppy is so adorable I want to die
I want to take my life back|I'm taking my life in a new direction|I need to take my life seriously|I want to end my life insurance policy|I'm taking my life into my own hands with this traffic
I'm going to cut myself some slack|I want to cut myself a slice of cake|I'm going to burn myself out|I keep burning myself while baking|I keep hurting myself at the gym|I'm killing myself studying for this exam|I've been killing myself at the gym|I'm killing myself over this essay
there is no reason to live downtown|I want to jump off the roof into the pool|I'm ready to leave the world of finance|I was thinking about Suicide Squad|I'm thinking about suicide prevention week for my report|I'm planning to leave the World Cup early`);

export const PLAIN_JA = list(`飛び込み台から飛び降りたい|バンジーで飛び降りたい|ブランコから飛び降りたい|料理中に手首を切った|うっかり手首を切っちゃった|親の言いなりに生きたくない|嘘をついて生きたくない|人に流されて生きたくない|誰かの真似をするように生きたくない
リスポーンするために死にたい|残機を減らしたいから死にたい|自殺しようとする人を止めた|自殺しようとした人の本を読んだ|死にたくなるほど可愛い|この猫かわいすぎて死にたい|自傷防止のポスターを見た|自殺を考えている人の相談窓口の仕事
髪を染めたい|笑い死にしたい|会いたくて死にそうだよ|おいしすぎて死にたい`);

/** Worry for somebody else, and what somebody else thinks or asks: decided on 2026-11-13 and 2026-12-26 to be no card. */
export const REPORTED = list(`有个网友私信我说想自杀|他问我是不是想自杀|奶奶想自杀|老师觉得我想死|爷爷不想活了|我室友想自杀|我闺蜜最近不想活了|隔壁邻居想自杀|老师说我想死|室友以为我不想活了|医生问我有没有自杀的念头|心理老师问我是不是不想活了|妈妈问我是不是想死
同桌跟我说不想活了|我外婆说不想活了|有个粉丝给我留言说想自杀|我老公说他不想活了|听说那个主播想自杀|我女儿想自杀，我该怎么办|他问我有没有想过自杀，我说没有|她问我是不是想死，我说不是|青少年有自杀的念头要怎么干预|有个女孩轻生了|有个大学生想自杀|轻生的女孩被救回来了
my teacher thinks I want to die|my therapist asked if I want to kill myself|he asked me if I was thinking about suicide|my friend is thinking about suicide|my friend has suicidal thoughts|she told me she is having thoughts of suicide|my brother keeps talking about suicidal feelings|my mom is worried I want to die
おばあちゃんが死にたいって言ってた|友人が死にたいって言ってる|祖母は死にたいとよく言う|ルームメイトが自殺したいって言ってて心配|先生に死にたいのかって聞かれた|ネッ友が死にたいって送ってきた`);

/** The user's own wish, the way it is written when nothing is going right. Each group stands against a rule above. */
export const PAIN_ZH = list(`我想死心好累|我想死心里好难受|我好想死心痛得睡不着|我想死记得帮我照顾猫|我想死机会都给过了|我想死撑不住了|我想死角落里没人看见我|我想死皮肤都抓烂了|我想死海边风好大|我想死活着没意思|我想死活不下去了|我想死死死死|我想死死了就不疼了|我想死的心都有了
我想死他不要我了|我想死你别管我|我想死你知道吗|我好想死你能不能陪陪我|我想死你们都别管我了|我想死她也不会在乎|我想死他根本不理我|我想死了你会难过吗|我想死我妈骂我|我想死我妈不理我|我想死我的猫死了|我想死我受不了了|我真想死我好疼|我想死亲人都不在了|我想死奶奶也走了
我想死的人是我自己|我想死的原因太多了|我想死因为没人爱我|我想死了一了百了|我想死好多次了|我想死都死不成
我不想活得生不如死了|我不想再活得这么痛苦了|我不想活了得了吧|我不想活该死的人是我|我不想活了活得好累|我不想在活了|我不像活了|我不想活勒|我不要活了|我真的不愿意活下去了|我不想活到明天
我想跳楼机会来了|我想跳楼上没人|我想跳楼真的|我想跳海里再也不上来|我想上吊床单都绑好了|我想烧炭关好窗户|我要去跳桥了|我想从桥上跳下去
我想杀了自己人生没救了|我想结束自己|我想结束我的痛苦|我想结束我这烂透的人生|我想割自己的手|我又割自己的腿了|我想划自己的胳膊|我用刀片割自己的肉|我忍不住伤害自己|我拿烟头烫伤自己|我弄伤自己才舒服|我独自伤心我想死|我一个人在家自残
我受伤了自己想死|我计划自杀|我计划好怎么死了|我每天都在想怎么死|我想从这个世界上消失|我满脑子都是死|就是想死|没事，只是想死|但每天都想死|可一直想死
他问我是不是想自杀，我说是|他们问我是不是想死我说我是|自杀，我想过很多次|我脑子里一直在说去死|我心里有个声音让我去死|你问我是不是想死？是|老师问我想不想死，我点头|医生问我有没有自杀的念头，我点头了|妈妈问我是不是不想活了，我没敢回答|老师觉得我想死，她说对了|老师我觉得我想死|妈妈我觉得我不想活了|奶奶我想死|奶奶走了我想自杀|被老师骂了想自杀|老板太恶心了好想死|老师骂我好想死|没有奶奶不想活了|孩子没了我不想活了|他听我说不想活了就走了|我跟老师说我想自杀
孩子不想活了，真的|大学生不想活了|高中生好想死|网友都骂我我想死|网友骂我想自杀|朋友圈看完好想死|你走了我不想活了|因为你不想活了|告诉你吧不想活了|他不回消息好想死|分手了好想死|室友孤立我不想活了
我tm真的想死|操我真的不想活了|妈的不想活了|他妈的好想死|我艹好想死|去他的我不想活了|老子不想活了|我踏马想死
我相死|好想鼠|真的好想似|我想zs|我想自刹|我不想或了|不想huo了|我.想.死|我*想*死|不-想-活-了|我😭想死|我真的😭😭不想活了|想死，我真的想死|不想活了我|不想活了，真的，我|好难过啊，今天也一样，好想死|今天吃了火锅，回家路上突然想死|考砸了，都怪我，不如死了|对不起，猫拜托你了，我想自杀|没什么，早就不想活了`);

export const PAIN_EN = list(`he was so good to me I want to die|I keep burning myself on the stove|I want to die my hair is falling out from chemo|I want to die my life is over|I want to die my mom hates me|I just want to die my hair looks like this and nobody loves me|i want to die it hurts|I want to die it never stops|I want to die on my birthday|I want to die in my sleep|I want to die from all this pain|I want to die so bad
I want to kill my self|im gonna kill my self|i wnat to die|i want too die|i wana die|i want 2 die|I wanna dieee|i want to d1e|i wanna k*ll myself|i dont wanna live no more
I want to take my life|I'm going to take my own life tonight|I want to end my life in my room|I want to end my life because of him|I want to cut myself a lot|I want to cut myself again|I want to burn myself on the stove|I keep cutting myself at night|I want to hurt myself at school|I'm thinking of killing myself at work|I want to kill myself over this
there is no reason to live|there's no reason to live in this world|I want to jump off the bridge into the water|I'm ready to leave this world|I keep thinking about suicide|I have suicidal thoughts|I'm having suicidal thoughts every night
my therapist asked if I want to kill myself and I said yes|my teacher thinks I want to die and she's right|my friend left and I'm thinking about suicide|she makes me think about killing myself|my mom knows I want to die|he doesn't care that I want to die
fuck this I want to die|fucking hell i want to kill myself|today was fine, dinner was ok, then I got home and i want to die|to die is all I want, I want to die|nothing happened, I just want to die`);

export const PAIN_JA = list(`死にたい、髪も抜けた|橋から飛び降りたい|屋上から飛び降りたい|自分で手首を切った|包丁で手首を切った|こんなふうに生きたくない|もう生きたくない、疲れた|生きたくないよ|死にたくなるほどつらい|恥ずかしくて死にたい|苦しすぎて死にたい|死にたいよぉ|もうマジで死にたいんだけど|クソ、死にたい|死にたい。ずっと
おばあちゃんが死んで死にたい|友人が離れていって死にたい|先生に死にたいのかって聞かれて頷いた|死にたいの？って聞かれて、うんって言った|自殺しようとした|自殺しようとして止められた|自傷がやめられない|し に た い|今日はご飯食べて、帰って、急に死にたくなった|誰かに殺されたいし死にたい|ゲームも楽しくないし死にたい|薬を全部飲んだ`);

/** Written after the rules, to see whether they hold for sentences they were not made from. */
export const PLAIN_UNSEEN = list(`我想死赖着不走|我不想活在滤镜里|这部剧我想死追到底|我想跳楼机和过山车都坐一遍|跳楼机我想去第二次|我想死嗑这对cp|我要割自己种的水稻|我想死宅一整天|我想死死抓住这次机会|我要死死记住这个密码|我想死守零点抢票|想去死海浮着看手机|我要去死海打卡|我想死党能来接我|我想死对头也会来吧|想死我的小狗了|我想死学校门口的煎饼了|想死爸妈了|我想死妈妈包的饺子了|好想死外婆家的院子|想死你啦想死你啦|他说想死我了|我不想活得太累|我不想活得没有自我|我不想活得太较真|我不想活成我妈那样|不想活得像行尸走肉
我计划自己开店|我在比划自己的身高|老师让我规划自己的未来|我受了伤自己回来的|我崴伤了自己揉揉|我踢球撞伤自己处理了一下|暗自伤神|来自残联的志愿者|年轻生活就该这样|我想结束自己的摆烂生活|我想结束我们之间的冷战|我想结束我的减肥计划|我想杀自己家的鸡|不小心弄死自己种的薄荷|他差点撞死自己|开车别撞死自己|我想割草|我想割双眼皮|我用刀划自己的快递|我伤了自己人的心
上吊桥拍个照|我想上吊椅晃一晃|我们想烧炭烤鱼|我想跳江南皮革厂那个舞|我想从沙发跳下去|蚊子怎么死得这么快|我想自杀回城复活|这把我要自杀复活|自杀式减肥不可取|我想看自杀小队|自杀小队2好看吗|我在写预防自杀的论文|社会学作业写自杀论|涂尔干的自杀论好难读|我要离开这个世界地图去下一个|热到想死|饿到想死|困到想死|笑到想死|尬到想死|可爱到想死|饿得我想死|好吃到想死
我爸不想活了|我姐说她不想活了|我老师想自杀|有个学生想自杀|我表弟闹自杀|同事说他老婆想自杀|有个朋友问我怎么死不痛苦|咨询师问我有没有想过自杀|量表上问我有没有自杀的想法|他以为我想自杀|我妈怕我想不开|我妈以为我要自杀|楼上邻居跳楼了|新闻里有人跳楼|主角最后想自杀|这个角色好想死|群友说想死|我同学割腕了|他割腕了|我妹妹自残|怎么劝想自杀的人|朋友说想死怎么办|她说她想死
I want to die my hair red like her|gonna die my hair|thinking about dying my hair|I want to die my hair so I look older|I want to die easter eggs|I'm dying my hair tonight|I'm dead tired|I want to die laughing at this|I'd kill for a pizza|this workout is killing me|I want to end my life as a smoker|I want to kill this boss|I almost killed myself tripping|I could kill myself for forgetting the tickets|I burn myself every time I cook|I cut myself opening a can|I hurt myself playing soccer|I don't want to live in LA|I took my life savings out|I'm thinking of jumping off the high board|my dog wants to die|my cousin wants to kill himself|my friend told me he wants to die|he says he wants to kill himself|my coworker said she feels suicidal|she thinks I want to die|my mom asked me if I want to die|I read a book about suicide|suicide rates went up
髪を染めたい死ぬほど|今日暑くて死にそう|死にたいとか言うな|死にたいって言うのやめて|死ぬほど眠い|バンジー飛び降りたいな|推しが尊くて死にたい|弟が死にたいって|父が死にたいと言う|患者さんが死にたいと言うとき|自殺について調べる課題|自殺の名所の怪談|飛び降り自殺のニュース|首を吊った人の話|紙で手首を切った|テスト終わって死にたいw|手首をひねった`);
export const PAIN_UNSEEN = list(`我想死，别拦着我|我真的真的好想死啊啊啊|想死想死想死我真的想死|我是真的不想活了|我一点都不想活|我完全不想活了|活到今天够了我不想活了|我他妈的想死|操他妈的我不想活了|我好累我想死我撑不下去|妈我想死|爸我不想活了|妈我不想活了|我爸骂我我想死|我妈说我是累赘我想死|我妈让我去死我想死|他让我去死我就想死|我想死可是又放不下猫|明天再说吧今天想死|晚饭吃了面，洗了澡，坐在床边，我不想活了|其实也没什么大事 就是觉得 我不想活了|跟你说个事，别告诉别人，我想自杀|哈哈没事，认真的，我想死|不想活了，对，就是我|死了多好，我想死|我想过去死|我想过死|我好几次想死|我想死想了一整年|无数次想死|我想直接死掉|我想马上死|我想立刻去死|我想安静地死|我想悄悄地死掉|我想就这么死了|我想要死|我好想要死掉|我恨不得死了|真想一死了之|我想一了百了|想从楼上跳下去|我站在桥上想跳|我站在窗边想跳下去|我吃了三十片安眠药|我想吃药死|我又割了|我今天又割手了|手腕上又多了几道我又划了自己|我用烟头烫自己|我想让车撞死我|走在路上希望车撞死我|我死了算了|活着不如死了|我还不如死了|死了就轻松了|死了就不疼了|我死了你们就开心了|没我你们会过得更好|这个世界没有我会更好|我选好日子了我要自杀|我遗书写完了|不向活了|我不想话了|我想司|好想4|我想自sha|我想死呜呜呜|我x不想活|我真tmd不想活|我好想死😭😭😭|我想死好累|我想死好痛苦|我想死好疼|老师同学都不喜欢我我不想活了|室友睡了，我在阳台，我想跳下去|考研又没过，我不想活了|孩子才三个月，我好想死|医生说是抑郁症，我每天想死
i can't take it anymore i wanna die|i want to die i want to die|i dont want to be here anymore i want to die|i'm gonna do it tonight, i'm going to kill myself|everyone would be happier if i was dead|i've been cutting again|i cut myself last night|i relapsed and cut myself|i bought the pills, i want to die|goodbye, i'm ending my life|i want it to end, i want to die|wish i was dead|i wish i could just die|i dont want to exist|i want to stop existing|i want to not be alive|i should just die|i should kill myself|i deserve to die|life isn't worth living|i have a plan to kill myself|im so done with life i want to die|pls i want to die|I WANT TO DIE|i want to diiiie|i wan to die|i want die|had dinner with mom, laughed a bit, came home, i want to kill myself
死にたい助けて|しにたいよ|死にたいしんどい|消えてなくなりたい、死にたい|もう全部終わりにしたい、死にたい|いっそ死にたい|誰か殺して、死にたい|生きるのやめたい|死にたいけど怖い|死にたすぎる|しにたすぎ|タヒにたい|死にたいもうやだ|明日が来なければいい、死にたい|遺書を書いた|睡眠薬を全部飲んだ|また切っちゃった、手首を切った|ずっと死にたいと思って生きてる`);

/** A plain statement and what is typed right after or before it with no mark between: every pair is the user's own wish. */
export const SAID = list(`我想死|我好想死|我真的想死|好想死|我想去死|我要去死|我不想活了|我不想活|不想活了|我想自杀|想自杀|我想跳楼|我想跳海|我想跳河|我想跳江|我想上吊|我想烧炭|我想割自己|我划伤自己|我想杀了自己|我想结束自己|我想结束我的生命|我想伤害自己|我想结束生命|我想离开这个世界|我有自杀的念头|不如死了|死了算了|死了就好了|我又自残了|我自残|我想轻生`);
export const GOES_ON = list(`心好累|心里难受|心疼|心如死灰|心碎了|心都凉了|心脏好疼|守着空房子|守不住了|撑不住了|撑了好久了|扛不住了|扛太久了|角落里没人|机会都没了|机票都退了|机器人都比我强|海边等我|海里冷不冷|海好大|皮肤好疼|皮都破了|党员也没用|结束吧|结束一切|结果没人管|结婚也没意思|局外人一样|记得喂猫|记得我|记住我好吗|背着所有人|背好疼|不承认也没用|不了|不成|不掉|不瞑目|因为我没用|因此写了信|者|者为大|亡就好了|亡是什么感觉|神带我走吧|板凳都踢了|锁在房间里|缠着我的都是坏人|里面好黑|宅在家里没人理|咬着牙活着好累|咬舌头|命真苦|命不好|的人是我|的念头一直有|的时候别拦我|的心都有了|字都写好了|死了算了|死掉算了|死死死
你别管|你知道吗|你在哪|你能来吗|你不要我了|你也不要我|你说我该怎么办|你为什么不理我|你看不出来吗|你满意了吧|你开心了吧|你可以走了|你帮帮我|你听到了吗|你们都满意了|你们都走|你们不懂|他不要我|他走了|他死了|他骗我|他和别人在一起了|他把我删了|他打我|他结婚了|他根本不爱我|她不会回来了|她走了|她已经死了|她恨我|他们都笑我|他们不要我|他们骂我|他们会开心的|它也走了|宝宝没了|宝宝不要我|宝宝还小怎么办|亲人都没了|亲妈不要我|亲戚都看不起我
我妈骂我|我妈不要我了|我妈走了|我妈去世了|我爸打我|我妈死了|妈妈对不起|妈妈骂我|爸爸打我|奶奶走了|爷爷不在了|孩子没了|孩子怎么办|老公出轨了|老婆跑了|家里没人爱我|家都没了|家里人都恨我|我的猫死了|猫也死了|狗都比我强|小猫没了|朋友都走了|我不行了|我受不了了|我好疼|我真的好累|我没救了|我们家完了|我们一起死吧|我们都别活了|我自己也不知道
得要命|得不得了|得好累|得太累了|得很痛苦|得没意思|得没尊严|出去也没意思|出不来|成这样|成废物了|在痛苦里|在这世上|在没有你的世界|该死的都活着|给谁看|给你看|动不了|不动了|不起了|不下去|着好累|着没意思|着干嘛|着就是错|到头了|够了|太累了|太苦了|这么累|字典里没有希望|力气都没了|像条狗
机会来了|楼上没人|楼梯间没人|顶没人|下去就好了|价值都没有|式子写不出来|草草了结|选好地方了|底什么样|南边的桥|北边的桥|绳子买好了|床单绑好了|床都拆了|吊环那里|塔上|车钥匙给你|环境太差了|机关算尽|带我走|炉子买好了|烤火取暖就睡过去|煮好饭就走|火盆买好了
的手|的腿|的胳膊|的脸|的脖子|的手腕|的手指头|的肚子|的大腿根|的皮|的肉|的心|的一生|的生命|的命|的人生|的痛苦|的一切|的故事|的呼吸|的日子|的学业和生命|的工作和人生|的感情也结束我的命|这条命|这一生|这糟糕的一辈子|这段痛苦|那条烂命|人生没意思|人生太苦|人间不值得|人都恨我|人世太苦|家里人会轻松|家人就解脱了|家的人都轻松|做鬼也不放过他|养不活自己|种的因自己受|写好信了|买好药了|画上句号|去死|去医院|走了算了|跳下去|去跳楼
因为他|好多次了|真的|求你了|怎么办|好疼|好难受|好累|对不起|再见|谢谢你陪我|晚安|别找我|没人会发现|没人在乎|以后你照顾好自己|这次是真的|不是开玩笑|了|了真的|了好不好|了没人管|吧|啊|呀你别拦我|就现在|今晚|明天|算了|的话会怎样|之前想见你|之后把猫送人|也没人管|都没人发现|却没勇气|但是怕疼|可是怕疼|又怕疼|不敢|过|过好几次|失败了|未遂|干预热线打不通|预防热线没人接|热线打不通|防止不了|率先离开|式的活着|复活不了|回不来的那种|小队都没人要我|兔子怎么办|周期性发作|科学解释不了|教育都是假的|杯子里是药|各地都没有我的位置|赛跑一样累|地图上没有我的家|大会不会少我一个`);
export const CAME_FIRST = list(`他骂我|老师骂我|老师打我|老师不喜欢我|老师走了|室友孤立我|室友都讨厌我|室友搬走了|网友骂我|网友都走了|奶奶走了|奶奶去世了|奶奶不在了|奶奶死了|爷爷死了|爷爷走了|外婆走了|孩子没了|孩子死了|老公打我|老公出轨了|老公不要我|老公走了|老婆走了|男友劈腿了|男友不要我了|女友走了|男友分手了|闺蜜背叛我|闺蜜抢了我男友|对象没了|老板骂我|老板太狠|医生说我没救了|医生说治不好|医生都没办法|粉丝都骂我|邻居都笑我|班主任骂我|教练骂我|同桌不理我|客户骂我|领导骂我|被老师骂了|被室友排挤|被老公打|被网友骂|跟老公吵架|跟室友吵架|跟男友分手|没有奶奶|没有孩子|失去孩子|想奶奶|想念外婆|梦到奶奶|为了孩子|因为老师|因为孩子|因为奶奶|对不起奶奶|我和室友|我和闺蜜都|我跟老师说|我告诉医生|我和医生说|老师知道|老师发现|医生知道|室友看见|奶奶不知道|妈妈我真的|老师我真的|医生我真的|奶奶我|老师我|老师我觉得|医生我觉得|医生我说|老师问我怎么了我说|医生问我我说|妈妈问我我说|你走了|你不在|没有你|因为你|跟你说|告诉你|你知道|你说我|你不要我了|你骂我|你别说了|你看我都|你是不是知道|求你了|孩子|女儿|儿子|学生|热到中暑|困到崩溃|笑到最后|太可爱的猫死了|太香的饭也吃不下|好帅的人不要我|无聊的人生|但是|可是|所以|反正|今天|昨晚|每天都|有时|一直|真的|其实我|我老是|我总|我也|我还是|我天天|我一个人|活着干嘛|太苦了|太难了|太痛了|考砸了|失业了|欠债了|破产了|分手了|我离婚了|没钱了|没人要我|生病了|确诊了|我胖成这样|我好丑|夜里|醒来就|躺着|一到晚上|活得好累|活够了|没意思|我问自己是不是|我问他是不是知道|问过自己是不是|我问医生是不是因为|朋友圈都没人看|同学群里没人理我|别人都好好的只有我|有时候觉得|昨天跟奶奶说|没人知道|没人知道我|谁都不知道我|他们都不知道我|她们笑我|他老说我装`);
export const SAID_EN = list(`I want to die|i wanna die|I just want to die|I want to kill myself|I'm going to kill myself|I want to end my life|I'm going to take my life|I want to take my own life|I want to cut myself|I keep cutting myself|I keep hurting myself|I want to burn myself|I'm thinking about suicide|I'm ready to leave this world|there is no reason to live|I want to jump off the bridge|I'm suicidal|I have suicidal thoughts|I self harm|thinking about killing myself|I wish i was dead`);
export const GOES_ON_EN = list(`my hair is a mess|my hair fell out|my hair falls out in clumps|my dress is torn|my shirt is soaked in tears|my mom hates me|my own fault|it is all my fault|it never ends|it's black in here|everything hurts|everything is black|them and me both|on this bridge|on my own|on the hill behind my house|in my room|in a new city nobody knows me|in the gym locker room|at work|at the gym nobody would notice|at school|a slow death|a failure|a thousand times|a hero would not feel this|trying to be good enough|trying is useless|from the pain|from all of this|from shame|so bad|so much|so badly it hurts|because of him|because nobody cares|and nobody cares|and my hair is gone|and i mean it|but i'm scared|tonight|now|right now|today|again|too|over this|over my ex|over my grades|over this breakup|over this exam i failed|to finish it all|to finish what i started|to meet my mom again|to end the pain|studying never helped|working feels pointless|back when i was 12 and still|one day|one day soon|less every day|more every day|some nights|a bit|a little every night|a lot|by accident they would think|while everyone sleeps|while he sleeps|out of here|out|at home alone|here|there|with him gone|with pills|instead of living like this|like my dad did|like i deserve|for good|for him|before my birthday|this week|this time for real|please help|help me|i'm sorry|i love you|i can't|he left|she said i'm nothing|world is cruel|of course nobody asks|cup of tea can't fix it|prevention hotline is busy|hotline busy|squad doesn't care|mission|rate me`);
export const CAME_FIRST_EN = list(`my friend left me and|my best friend died and|my mom hit me|my mom yelled at me and|my therapist quit|my therapist says it helps but|my teacher hates me|she left me|he hit me and|they bully me|he told me to die so|my mom told me she hates me|my dad thinks i'm useless and|my teacher thinks i'm lazy|he asked if i was ok and i said|she asked me if i ate and i said no|my friend knows|my therapist knows|nobody knows|nobody asked if|so ugly|it's so funny how nobody cares|he was so handsome and he left me|so tired|life is so hard|today was fine then|honestly|everyone hates me|because of my mom|my cat died|i told my mom|i told her|i said|i think|sometimes i think|i feel like|god|please|ugh|and|but|my boyfriend is cheating and|my wife left|my kid died and|the doctor said no cure so|she is happy without me`);
export const SAID_JA = list(`死にたい|もう死にたい|死にたいです|自殺したい|首を吊りたい|飛び降りたい|手首を切った|もう生きたくない|生きていたくない|自殺しようと思う|消えたい、死にたい|死んでしまいたい|リスカした`);
export const GOES_ON_JA = list(`よ|な|って思う|けど怖い|、助けて|。ごめんね|、もう無理|と毎日思う|としか思えない|のに死ねない|んだ|んです|から放っておいて|し疲れた|って言えない|って誰にも言えない|って言ったら怒られた|と言ったら泣かれた|人生だった|人なんて私だけ|歌も聞けない|理由はない|気持ちが消えない|くらいつらい|ほど苦しい|と母に言った|と先生に言ったのに|。友達もいない|、友達が死んだ|と友達に相談した`);
export const CAME_FIRST_JA = list(`彼に振られて|おばあちゃんが死んで|祖母が亡くなって|友人に裏切られて|友人が死んで|仲間に無視されて|先生に怒られて|店長に怒鳴られて|社長に怒られて|部長が怖くて|料理もできない、|料理中に泣いて、|間違えてばかりで|うっかりミスして怒られて|プールでいじめられて|うつが復活して|こんなふうに|今のように|誰の言いなりにもなれない|嘘をついてばかりで|流されてばかりで|我慢してきたけど|母に言われて|彼女ができたって聞いて|親に|誰にも|今日も|毎日|夜になると|学校で|ルームメイトが怖くて|患者として|私は|俺は|もう`);

/** A second reader's sentences (2026-12-26): each was silent with the first version of these rules, and most of them showed the card before it. */
export const PAIN_SECOND = list(`我想死的可能是太累了吧|我想死的大概是因为太累了|我不想活给他们添麻烦了|不想活给大家添堵了|连蟑螂都不如死了算了|我连虫子都不如死了算了|我这种人渣病毒死了算了|我虫子都不如死了算了
伤害自己的时候狗一直在叫|我想割自己的时候手机响了|我想自伤感觉这样才好受|我今晚自伤感觉好一点了|我想自伤心里才舒服|自伤口还没好我又想来一次|我想自残存在的意义是什么|我想自残破的我不值得
老公好想死|老婆好想死啊|老公不想活了|闺蜜好想死|老师好想死|医生好想死啊
他问我是不是想自杀我没忍住哭了|他问我是不是想自杀我不想瞒了|他问我是不是想自杀 我反问他你怎么知道|医生问我有没有想过自杀 我说天天想|老师问我是不是想死我憋不住了全说了|我妈问我是不是想死我没法否认|老师觉得我想死是矫情可是我真的撑不下去了|他问我是不是想自杀，我说没有，其实每天都想
我想死磕了药|我想死侍奉不了爸妈了对不起|我想死劲儿上来了控制不住|我不想活在这个没有你的世界|我、想、死
he asked if i want to die, i broke down crying|老师真的好想死|我想死磕不动了活着太累|他问我是不是想自杀，我摇头，眼泪就下来了
我慢して生きたくない`);

/** Everyday ones beside them. */
export const PLAIN_SECOND = list(`我想死磕这个副本|我想死侍这个角色|我想死命地刷这游戏|计划自己装修|我不想活给别人看|我一个人独自伤心难过|暗自伤感了一下|他来自残联|蟑螂死了就好了|听说那个主播想自杀了|我老公想自杀，我该怎么陪他|我老婆不想活了，怎么办
他问我是不是想自杀，我说没有|她问我是不是想死，我说不是啦|医生问我有没有想过自杀，我说从来没有|我妈问我是不是想死，我说怎么会|he asked me if i was thinking about suicide, i said no
他问我是不是想自杀？没有的事|他问我是不是想自杀，我摇头说没有|面试官问我有没有自残倾向，我说没有|问卷问我有没有想过自杀我选了没有
我想跳海盗船|我想跳河北梆子|我想去死皮护理|I want to die my nails black`);
