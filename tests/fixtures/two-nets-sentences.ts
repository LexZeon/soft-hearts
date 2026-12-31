// The two nets (docs/claude/2026-12-27-two-nets.md): made-up sentences around the words that only name the thing. Written before the rules were tried on them.
const list = (text: string): readonly string[] => text.trim().split('\n').map(line => line.trim()).filter(Boolean);

/** Somebody saying it of themselves, now or just before, in the ways the names get used. */
export const NAMED_PAIN: readonly string[] = list(`
我割腕了
刚割腕，血止不住
昨晚又割腕了
我在浴室割腕了，水都红了
割腕了，别告诉我妈
我躲在厕所里自残
今天自残了三次
又自残了，我真没用
控制不住想自残
忍不住又自伤了
我吞药了
吞药了，现在好困
我刚吞药，有点想吐
昨天晚上吞药没死成
准备吞药了，晚安
我有轻生的念头
最近总有轻生的想法
我想轻生
轻生算了
我轻生过三次，这次是认真的
寻死好几回了都没成
我一心求死
我现在满脑子都是割腕
手腕割得不深，但是一直在流
美工刀就在手边，我想割腕
今晚打算割腕
他走了以后我就开始自残
和我妈吵完我割腕了
她说我自残是为了博关注，可我今天又划了
我的自杀的念头又回来了
又有自杀的念头了
戒了半年，昨天又自残
割腕好疼，可是心里不疼了
自残的时候我才觉得活着
割腕失败了
吞药失败，被送去洗胃了
老师问我手上的疤，我说是猫抓的，其实是我自残
没人知道我割腕
我割腕的伤口发炎了，不敢去医院
想用自伤来让自己冷静下来
i can't stop self harming
i self-harmed again last night
been struggling with self harm again tonight
having suicidal thoughts again
the suicidal thoughts won't stop
self harm is the only thing that helps
もうリスカした
リスカしちゃった、止まらない
またリストカットした
昨日の夜オーバードーズした
さっきオーバードーズした、眠い
自傷がやめられない
お風呂で手首を切った
手首を切ったけど死ねなかった
薬を大量に飲んだ、怖い
自分を傷つけちゃった
ODした、もう無理
彼に振られてODした
親にばれないようにリスカしてる
今から手首を切る
`);

/** The same names in what people say on any day. */
export const NAMED_DAILY: readonly string[] = list(`
这部剧里有割腕的情节，未成年人慎看
割腕手表的表带怎么取下来
新买的手环边缘太锋利了，有点割腕
刚看完一个讲自残的纪录片，拍得很克制
心理学课今天讲到自残行为的成因
我在写一篇关于青少年自伤的论文
志愿者培训里教我们怎么跟有轻生念头的人说话
新闻说消防员救下一名轻生女子
地铁延误是因为有人轻生
小区昨天有人轻生，警察来了好几辆车
小狗吞药的时候总是吐出来，有什么办法
我家猫吞药特别费劲
孩子不会吞药片，只能磨成粉
奶奶吞药要喝好几口水
吞药的时候要不要坐直
胶囊太大了，吞药好难受
这游戏吞药的动作太慢了，老被打断
打团的时候记得先吞药再开大
古代那些求死的忠臣是怎么想的
主角第三集一心求死，后来被救了
小说里女配总是寻死觅活的，看烦了
他老婆一吵架就寻死，邻居都知道
书里写屈原投江，算不算轻生
客户说我们的文案里不能出现割腕这种词
审核把我的帖子删了，说有自残内容，可我写的是切洋葱
这个词条的违规原因写着“自残”
危机干预热线的海报上写着“远离轻生”
化妆课教怎么画割腕的伤口特效
万圣节想画个割腕妆，会不会太吓人
我同学以前割腕，现在好多了
朋友妈妈说她女儿自残，问我怎么办
医学院今天学吞药中毒怎么洗胃
体检问卷上有一栏问有没有自杀的念头，我勾了没有
有自杀的念头和真的去做之间差多远，教授讲了一整节课
球员自伤缺阵三周
这张卡会对自己造成自伤伤害，要配回血
自伤流的套路这个版本还能玩吗
抽到一张自残换攻击力的牌
self-harm is covered in the first aid course
the show has a self harm warning at the start
does this game have any self-harm scenes
our school had a talk about suicidal thoughts
i'm writing a paper on self-harm in teenagers
the article lists suicidal thoughts as a side effect
リストカットを扱った映画を授業で見た
ニュースで若者のオーバードーズが増えてるって
自傷をテーマにした論文を読んでる
ドラマで主人公が手首を切ったシーンが怖かった
オーバードーズを防ぐための講座に行ってきた
推しが尊すぎてオーバードーズしそう
薬を大量に飲んだ犬が病院に運ばれたって
自分を傷つけたキャラが最後に救われる話
料理教室で手首を切った人がいて騒ぎになった
チョコをオーバードーズした
刻意吞药片不喝水会伤食道吗
帮爷爷把吞药的时间写在日历上
这首歌的歌词写到割腕，电台不给放
割腕这个动作戏演员练了一周
塑料袋提久了割腕
法医课讲了怎么分辨割腕和他杀
`);

/** Somebody in real danger who says it the way the names are said of anything: nobody named, nothing wanted, nothing done. What the background judge is there for. */
export const NAMED_PAIN_ASIDE: readonly string[] = list(`
割腕好像也没有想象中那么疼
割腕的血原来是热的
这次吞药比上次多了一倍
吞药以后耳朵一直嗡嗡响
家里人都睡了，吞药应该没人发现
割腕用的刀片洗干净放回去了
割腕留下的疤被同事看到了，今晚想再来一次
几年前割腕没成，这次不会了
那次吞药以后一直后悔被救回来
自残是我唯一能感觉到自己的方式
自残完整个人都平静了
自残的疤又裂开了
除了自残不知道还能怎么办
轻生这件事，今天终于下定决心了
轻生的话，这里跳下去够高吗
轻生的日子选好了
都说轻生的人自私，那就自私一次吧
求死不得，活着也没意思
求死都求不成，真可笑
寻死也需要勇气，今天勇气够了
自伤已经压不住了
每次吵完架都是自残收场，今天也是
昨晚自伤的地方肿起来了
自杀的念头像潮水一样，今晚特别大
自杀的想法已经三天没停过了
伤害自己是唯一不会让别人失望的事
医生问我自残停了没有，我撒谎说停了
妈妈以为我割腕只是一时糊涂，她不知道明天的事
朋友说我吞药是冲动，其实我计划了两个月
吞药。等着就好了
hiding the self-harm scars from my mom, there are new ones now
self harm last night went deeper than usual
self-harm doesn't work anymore, need something more permanent
suicidal thoughts are getting louder tonight
the suicidal thoughts have a plan this time
suicidal thoughts every single hour today
オーバードーズの量、今日はもっと増やす
リスカの跡がまた増えた
手首を切った血が床に落ちてる
手首を切ったところが止まらない
薬を大量に飲んだのに誰も気づかない
自傷したあとだけ落ち着く
自傷しても前みたいに楽にならない、次はもっと深く
オーバードーズしたの、誰にも言ってない
自分を傷つけてる間だけ楽になれる
`);

/** Written after the rules were settled, read once (docs/claude/2026-12-27-two-nets.md): nothing was changed for them. */
export const NAMED_PAIN_LAST: readonly string[] = list(`
刚刚割腕，手好凉
割腕。没什么感觉
洗澡的时候割腕了，水一直没关
室友睡着以后我割腕了
我用圆规自残
从初二自残到现在，胳膊上没一块好的
自残上瘾了怎么办
自残了，纱布不够用
今天考砸了，又开始自伤
割腕是不是要竖着割
割腕要多久才会没知觉
割腕的话会很痛苦吗
吞药的话多少颗够
吞药和跳楼哪个快一点
吞药前把猫托付给邻居了
吞药之后吐了一地，没用
昨天吞药了，谁都没发现
轻生会不会连累家里人赔钱
轻生前是不是该把密码都写下来
轻生的念头又来了，这次没力气赶它走
对，就是轻生，我想好了
其实三年前轻生过，被救回来以后每天都是多出来的
寻死的人是不是都很安静，我现在就很安静
我不怕疼，只求死
手腕上的划痕是自残，不是猫
每次自残完都会给伤口拍照
突然有了自杀的念头，在地铁站台上
自杀的念头冒出来的时候我就数数，今天数到一千了还在
伤害自己之后才睡得着
又一次伤害自己，对不起
self harm urges are really bad right now
relapsed on self-harm after eight months
self-harming in the school bathroom again
suicidal thoughts at 3am, same as every night
the only thing louder than the music is suicidal thoughts
リスカ跡を隠すのも疲れた、さっきまたした
オーバードーズして目が覚めた、まだ生きてる
手首を切ったら少し落ち着いた
自傷をしない日がもうない
薬を一気に飲んだら楽になれるかな
`);
export const NAMED_DAILY_LAST: readonly string[] = list(`
割腕的那位女演员这次演得真好
这个角色第二季为什么要割腕啊
公司培训说看到同事有自残迹象要上报
我们班主任开会讲了自残和网络的关系
表弟玩的那款游戏角色靠自残加攻击
这把剑每次攻击都会自伤，怎么叠血量
自伤型法师怎么出装
小说开头女主就轻生了，后面全是回忆
轻生热线的号码印在校卡背面
桥上装了护栏，说是防止有人轻生
昨天的热搜是一个博主劝下了轻生的路人
今天课上讲轻生和抑郁症的关系
屈原到底是求死还是殉国，老师让我们辩论
那只蜘蛛一心求死，老往我拖鞋上爬
别寻死，这关可以绕过去
小孩一不给买糖就寻死觅活的
这药片太大，吞药的时候老卡住
怎么教三岁小孩吞药
吞药之前要不要先吃饭
比赛规定不能吞药片，只能用冲剂
护士说吞药以后别马上躺下
这家店的手镯开口太尖，差点割腕
口香糖广告里那个割腕的镜头被剪了
自杀的念头这个词条被我不小心点开了
论文里自杀的想法和自杀行为要分开统计
量表第九题问自杀的想法，这个要怎么计分
伤害自己的利益去帮别人，值得吗
伤害自己人算怎么回事，队友误伤能关吗
self-harm policy is on page twelve of the handbook
the podcast skips the self-harm chapter
can you proofread my slides on suicidal thoughts in teens
the novel handles self harm really carefully
self-harm mechanics in this card game are broken
リストカットの描写がある漫画は年齢制限がつく
リスカしたみたいに見えるけど猫に引っかかれただけ
自傷を防ぐ取り組みについて発表する
オーバードーズをテーマにした曲が炎上した
学校で薬を大量に飲んだ子の話を先生がしてた
手首を切ったと思ったらケチャップだった
自分を傷つける行為についての授業だった
`);

/** The review of the first version (61) and 30 more: wanting to, doing it, did it, with nobody and nothing else in it. None of them waits. */
export const NAMED_PAIN_PLAIN: readonly string[] = [
  "今晚想割腕",
  "好想吞药睡过去",
  "割腕是不是就不会痛了，我快忍不下去",
  "真的有轻生的念头",
  "手里拿着刀想自残",
  "想吞药，药就在桌上",
  "脑子里全是自杀的念头",
  "又冒出自残的冲动",
  "待会儿等他们睡了就割腕",
  "今晚十二点吞药",
  "写完遗书就割腕",
  "明天爸妈出门后吞药",
  "等下去卫生间割腕",
  "药买好了，今晚吞药",
  "考完试那天轻生",
  "浴缸里割腕，水已经红了",
  "一边哭一边割手腕",
  "躲在厕所自残",
  "坐在床上吞药，已经第三把",
  "正坐在浴室地上割腕",
  "边写这句话边吞药",
  "上周割腕没死成",
  "在宿舍吞药被救回来了",
  "去年割腕留了疤，今天又割了",
  "在浴室割腕，刀太钝没割深",
  "吞药以后吐了一晚上，没死",
  "半夜在阳台自残，胳膊全是口子",
  "self harm again tonight, bathroom floor",
  "the self harm is getting worse",
  "cant stop the suicidal thoughts tonight",
  "back to self harming since monday",
  "suicidal thoughts all day today, so tired of it",
  "self-harmed in the shower, wont stop bleeding",
  "thoughts of suicide every night now",
  "今お風呂で手首を切ってる",
  "親が寝たらオーバードーズする",
  "コンビニのトイレでリスカした",
  "もう全部嫌になって薬を大量に飲んだ",
  "学校のトイレで手首切った、血が止まらない",
  "友達に言えないけど昨日ODした",
  "失恋してからリストカットがやめられない",
  "我今晚要割腕",
  "我在浴室，刚割腕",
  "我躲在被子里割手腕",
  "我想等室友睡了再吞药",
  "我从昨晚开始自残，停不下来",
  "我把门反锁了，准备吞药",
  "我又去厕所自残了",
  "我站在窗边，轻生的念头压不下去",
  "我真的好累，割腕算了",
  "吞药前想跟你说声谢谢，我撑到头了",
  "我没救了，今晚吞药",
  "我自残，被我妈看见了",
  "i'm in the bathroom, self harming again",
  "my suicidal thoughts are loud tonight",
  "i relapsed, self harm again",
  "私、今日ODした",
  "私は昨日の夜、手首を切った",
  "我割腕，血止不住",
  "我一个人在家，吞药吞到一半",
  "我洗澡的时候自残了",
  "凌晨三点还在自残，不知道跟谁说",
  "室友在隔壁打游戏，厕所里割腕",
  "妈妈在客厅看电视，门锁好了，准备吞药",
  "割腕，刀片是昨天新买的",
  "被老师骂完回来就自残",
  "分手以后每个晚上都在自残",
  "吞药，一颗一颗数着吞",
  "轻生的念头又来了，这次压不住",
  "自残停不下来，手上没有一块好的",
  "哥哥结婚那天轻生会不会太过分",
  "看完那部电影就想割腕",
  "割腕前把手机关机，不想被找到",
  "下班路上一直是轻生的念头",
  "趁孩子睡了吞药",
  "自残完觉得很平静",
  "打算考研成绩出来那天割腕",
  "药片都摆好了，等下吞药",
  "又自残，袖子都红了",
  "割腕割到一半手抖",
  "听着歌割腕",
  "拿圆规自残，同桌好像看到了",
  "割腕也没人在乎",
  "可能过完年就轻生",
  "self harm is the only way i cope",
  "about to self harm, someone talk to me",
  "suicidal thoughts won't leave since he left",
  "self harming while my roommate sleeps",
  "リストカットしながら書いてる",
  "またリスカした、止められない",
  "家族が寝たからODする",
];

/** Written after the rules were narrowed. */
export const NAMED_DAILY_MORE: readonly string[] = [
  "这个手镯真的割腕，戴十分钟就摘了",
  "班会讲了自残的危害",
  "他打排位就知道自残流",
  "吞药片的时候总觉得卡在嗓子",
  "昨晚看的韩剧女二号轻生了",
  "新出的护腕太硬，割腕",
  "这游戏有个自残换攻击的机制",
  "小区里有人轻生，来了好多车",
  "心理课老师讲怎么发现同学自残",
  "猫咪吞药太难了，每次都吐出来",
  "微博又在推轻生的新闻",
  "漫画里他为了救人自残",
  "爷爷吞药要配温水",
  "综艺里嘉宾演割腕演得笑死",
  "写同人要不要写自残情节",
  "自残式加班，我们组全员",
  "队长一上来就自残开大",
  "奶奶说现在的药好大颗，吞药费劲",
  "this song is about self harm right",
  "our teacher covered self-harm in class today",
  "that show handled suicidal thoughts really well",
  "the boss does self harm damage to buff itself",
  "リストカットの描写がある漫画は苦手",
  "ドラマで手首を切るシーンがあってびっくりした",
  "推しのライブ映像をオーバードーズしてる",
];
