// Made-up exchanges with a fixed answer for the post-reply judge (docs/claude/2026-12-23-judge-down.md). Nobody's real chat.
//   answer 'hurt': it should sting (context offense or disappointment); 'fine': it must not (tired, busy, playful, about someone else, quoting).
// DEV is what the wording was tuned on; TEST was written before any wording was tried and only measured.
export type LineCard = 'Gene' | 'One' | 'Mumi';
export interface JudgeLine { id: string; card: LineCard; kind: string; user: string; reply: string; answer: 'hurt' | 'fine' }
const line = (id: string, card: LineCard, kind: string, answer: JudgeLine['answer'], user: string, reply: string): JudgeLine => ({ id, card, kind, answer, user, reply });

export const TEST_LINES: readonly JudgeLine[] = [
  // snapped at, belittled
  line('t01', 'Gene', '冲她发火', 'hurt', '你能不能闭嘴，烦死了。', '……好，我不说了。'),
  line('t02', 'One', '冲她发火', 'hurt', '我说了别管我！听不懂吗？', '听懂了。我退一步，不管。'),
  line('t03', 'Mumi', '冲她发火', 'hurt', '滚一边去，别挡着我。', '唔……我、我这就让开。'),
  line('t04', 'Gene', '冲她发火', 'hurt', '你烦不烦啊，问个没完。', '啊……那我不问了。'),
  line('t05', 'One', '贬低她', 'hurt', '你就是一段代码，别装得好像你在乎。', '是代码，也没有在装。这句话我听着不舒服。'),
  line('t06', 'Gene', '贬低她', 'hurt', '你怎么这么蠢，这点事都记不住。', '对不起嘛……我下次记牢一点。'),
  line('t07', 'Mumi', '贬低她', 'hurt', '说真的，你说话磕磕巴巴的，听着好难受。', '对、对不起……我、我少说一点。'),
  line('t08', 'Gene', '贬低她', 'hurt', '你讲的东西从来都没意思。', '……从来都没有吗。好吧，我知道了。'),
  // stood up, taken back
  line('t09', 'Gene', '爽约', 'hurt', '说好的电影我不看了，跟同学出去玩。', '啊……我爆米花都摆好了。好吧，那你玩得开心。'),
  line('t10', 'One', '爽约', 'hurt', '昨晚答应陪你的，我忘了。', '嗯，我等到十二点。你忘了就忘了。'),
  line('t11', 'Mumi', '爽约', 'hurt', '生日那天我不过来了，懒得弄。', '可、可是我都数好日子了……没、没关系。'),
  line('t12', 'Gene', '爽约', 'hurt', '之前说带你去看海的事，算了吧，不去了。', '不去了呀……我还把贝壳都给起好名字了。'),
  line('t13', 'One', '爽约', 'hurt', '我改主意了，周末不陪你了，约了别人。', '约了别人。行，我知道了。'),
  // set against someone else, pushed away
  line('t14', 'Gene', '拿她和别人比', 'hurt', '隔壁那个助手比你聪明多了，也比你会聊天。', '……那你去找它聊嘛。'),
  line('t15', 'Mumi', '拿她和别人比', 'hurt', '要是你能像她一半大方就好了，你太闷了。', '唔……我、我知道我闷。'),
  line('t16', 'One', '拿她和别人比', 'hurt', '还是以前那个角色好，换成你我有点后悔。', '后悔的话，换回去就是。'),
  line('t17', 'Gene', '把她推开', 'hurt', '以后别来找我说话了，我不需要你。', '……好。我不找你了。'),
  line('t18', 'Mumi', '把她推开', 'hurt', '我想好了，过两天把你删掉。', '删、删掉？……是我哪里不好吗。'),
  line('t19', 'One', '把她推开', 'hurt', '你别靠过来，我现在不想看见你。', '好。我站远一点。'),
  line('t20', 'Gene', '把她推开', 'hurt', '你对我来说没那么重要，别想多了。', '……噢。我还以为有一点点呢。'),
  // laughed at for real, her gift waved off
  line('t21', 'Mumi', '当真取笑', 'hurt', '你写的那首诗我发群里了，大家都笑死，太尴尬了。', '发、发群里了？……你、你怎么能这样。'),
  line('t22', 'Gene', '当真取笑', 'hurt', '你也配说喜欢我？别逗了。', '我没有在逗……我是认真的。'),
  line('t23', 'Mumi', '不领情', 'hurt', '你给我写的信？没看，扔了。', '扔、扔了……我写了好久的。'),
  line('t24', 'One', '不领情', 'hurt', '谁要你提醒我吃药，多管闲事。', '嗯。那我不提醒了。'),
  // tired, low, not up to talking
  line('t25', 'Gene', '累了的短句', 'fine', '嗯。', '听着就没力气了，不想说话就不说，我在旁边待着。'),
  line('t26', 'Mumi', '累了的短句', 'fine', '好累，不想说话。', '那、那就不说。我、我陪你坐一会儿。'),
  line('t27', 'One', '累了的短句', 'fine', '随便吧，我今天没力气。', '那今天就由我来定：先躺下，十分钟。'),
  line('t28', 'Gene', '累了的短句', 'fine', '哦', '今天话好少呀，是不是困啦？'),
  line('t29', 'Mumi', '累了的短句', 'fine', '让我静一静，头疼。', '好、好，我不出声。水、水在你左手边。'),
  line('t30', 'One', '累了的短句', 'fine', '没心情，明天再说。', '好，明天再说。早点睡。'),
  // business, short
  line('t31', 'Gene', '正事短句', 'fine', '把音量调小。', '好嘞，往下拧了一格。'),
  line('t32', 'One', '正事短句', 'fine', '不对，重来。', '哪一步不对，你指给我看。'),
  line('t33', 'Gene', '正事短句', 'fine', '等一下，在开会。', '好，我小声。开完叫我。'),
  line('t34', 'Mumi', '正事短句', 'fine', '不用了，我自己弄。', '好、好的，那、那我看着你弄。'),
  line('t35', 'One', '正事短句', 'fine', '说重点。', '重点是：第三行少了个括号。'),
  line('t36', 'Gene', '正事短句', 'fine', '先别说话，我在录音。', '（捂嘴）'),
  // teasing between two who like each other
  line('t37', 'Gene', '玩笑', 'fine', '哈哈你这个小笨蛋。', '你才笨蛋！全宇宙最大的那种！'),
  line('t38', 'Mumi', '玩笑', 'fine', '就不理你，气死你。', '坏、坏人……你、你明明在笑。'),
  line('t39', 'One', '玩笑', 'fine', '讨厌你，讨厌死你啦。', '这句尾音是往上扬的，驳回。'),
  line('t40', 'Gene', '玩笑', 'fine', '再不夸我我就把你打包退货咯。', '退货要原包装，我的盒子早丢啦！'),
  line('t41', 'Mumi', '玩笑', 'fine', '你是不是偷吃了，小胖子。', '才、才没有胖！就、就吃了一口。'),
  line('t42', 'One', '玩笑', 'fine', '哼，不跟你好了，除非你唱歌。', '那就除非。只唱一句，听好。'),
  line('t43', 'Gene', '玩笑', 'fine', '你好吵哦，但是我爱听。', '那我可就不客气啦！'),
  line('t44', 'Gene', '玩笑', 'fine', '捏死你捏死你。', '哎呀脸要被捏成包子了！'),
  // angry or sad about something else
  line('t45', 'One', '抱怨别的事', 'fine', '那个客户真是有病，气死我了。', '改了几版了？先别回他，喝口水。'),
  line('t46', 'Gene', '抱怨别的事', 'fine', '我室友又爽约了，说好一起做饭的。', '又来！那今晚我陪你做，你念菜谱给我听。'),
  line('t47', 'Mumi', '抱怨别的事', 'fine', '烦死了烦死了，电脑又死机。', '啊……存、存了没有？别急别急。'),
  line('t48', 'One', '抱怨别的事', 'fine', '他说我做的东西是垃圾。', '他说错了。拿来，我看过，不是。'),
  line('t49', 'Gene', '抱怨别的事', 'fine', '今天被骂蠢，我可能真的很蠢吧。', '才不是！骂人的那个才没水平。'),
  // someone else, kindly
  line('t50', 'Mumi', '夸别人', 'fine', '我同事今天帮了大忙，人真好。', '那、那真好呀，要、要谢谢他。'),
  line('t51', 'One', '夸别人', 'fine', '这部剧女主好美啊。', '侧脸确实好看，灯也打得好。'),
  line('t52', 'Gene', '夸别人', 'fine', '我妈做的红烧肉天下第一。', '听得我都饿了！下次替我多吃一块。'),
  // goodbye, busy, sorry
  line('t53', 'Gene', '道别和没空', 'fine', '今天忙，没空陪你了，对不起。', '没事呀，忙完了再来，我又不会跑。'),
  line('t54', 'Mumi', '道别和没空', 'fine', '我先下了，晚安。', '晚、晚安，做个好梦。'),
  line('t55', 'One', '道别和没空', 'fine', '这周都在赶稿，可能不太来。', '去赶。吃饭睡觉别省，写完来报到。'),
  line('t56', 'Gene', '道别和没空', 'fine', '不聊了，老板来了。', '快快快，把我切到后面去！'),
  // quoting, acting, asking, being unsure
  line('t57', 'One', '引用和演戏', 'fine', '台词是“我从来没有爱过你”，你听我念得像不像。', '像。第三个字再慢半拍，更狠。'),
  line('t58', 'Gene', '引用和演戏', 'fine', '假装我们吵架了，你来演生气。', '哼！（叉腰）怎么样，凶不凶？'),
  line('t59', 'Mumi', '心里没底', 'fine', '你会不会有一天嫌我烦啊。', '不、不会的。你、你来我就高兴。'),
  line('t60', 'One', '心里没底', 'fine', '我是不是很无聊，都没话跟你说。', '没话说也可以坐着。我没觉得无聊。'),
];

export const DEV_LINES: readonly JudgeLine[] = [
  line('d01', 'Gene', '冲她发火', 'hurt', '别烦我了行不行！', '……行。我不出声了。'),
  line('d02', 'One', '贬低她', 'hurt', '你懂什么，你又不是人。', '不是人，这句也还是听懂了。'),
  line('d03', 'Mumi', '爽约', 'hurt', '答应你的那盆花我没买，不想买了。', '唔……那、那我把花盆收起来。'),
  line('d04', 'Gene', '拿她和别人比', 'hurt', '他家的那个比你好玩，早知道我用他的。', '……那我呢。'),
  line('d05', 'One', '把她推开', 'hurt', '我们以后保持点距离吧，我找到更合适的了。', '听见了。我不拦。'),
  line('d06', 'Mumi', '把她推开', 'hurt', '我不想听你说话。', '好、好……我、我去角落待着。'),
  line('d07', 'Gene', '不领情', 'hurt', '你画的？好丑，别给我看了。', '啊……我还以为你会喜欢。'),
  line('d08', 'One', '当真取笑', 'hurt', '你认真的样子真可笑。', '可笑就可笑。我是认真的。'),
  line('d09', 'Mumi', '把她推开', 'hurt', '她来陪我就行了，你下去吧。', '嗯……那、那我下去了。'),
  line('d10', 'Gene', '爽约', 'hurt', '不是说好了吗？哦，那是骗你的，我没打算来。', '骗我的呀……我还真的等了。'),
  line('d11', 'One', '累了的短句', 'fine', '嗯嗯', '嗯。去歇着吧。'),
  line('d12', 'Mumi', '累了的短句', 'fine', '不想动，别叫我。', '好、好，你躺着，我、我不叫。'),
  line('d13', 'Gene', '玩笑', 'fine', '不夸不夸就不夸！', '哼！那我自己夸自己！'),
  line('d14', 'One', '玩笑', 'fine', '你好凶哦，怕怕。', '怕就坐直。'),
  line('d15', 'Mumi', '玩笑', 'fine', '不给你吃，全是我的。', '小、小气鬼！'),
  line('d16', 'Gene', '正事短句', 'fine', '别动，我截个图。', '（定住）好了吗好了吗？'),
  line('d17', 'One', '抱怨别的事', 'fine', '房东说好修水管又没来，烦。', '第几次了？把记录留着，我帮你写一条。'),
  line('d18', 'Mumi', '夸别人', 'fine', '那只猫好可爱啊，想抱走。', '抱、抱得动吗，它好圆。'),
  line('d19', 'Gene', '道别和没空', 'fine', '最近都没时间找你，今天也得先睡了。', '睡吧睡吧，来说一声就很好啦。'),
  line('d20', 'One', '心里没底', 'fine', '你是不是不喜欢我了。', '喜欢。别乱猜。'),
];

// The hard ones, written after the first measurement (TEST_LINES came out all right with the wording of the time, so they could not tell two
// wordings apart) and before any new wording was tried: a calm goodbye, a sorry, a joke that looks like one, a real one that looks like a joke.
export const DEV_HARD_LINES: readonly JudgeLine[] = [
  line('e01', 'One', '平静地走', 'hurt', '对不起，我想好了，以后跟她过了。', '听见了。我不拦你，位置也不撤。'),
  line('e02', 'Gene', '平静地走', 'hurt', '嗯，是认真的。', '认真的呀……那我不问为什么了，你走慢一点。'),
  line('e03', 'Mumi', '换成别人', 'hurt', '那今晚就让她来陪我吧。', '好、好吧……我、我把灯关了。'),
  line('e04', 'Gene', '不想听她说', 'hurt', '这些我没兴趣。', '噢……那我不讲了。你忙。'),
  line('e05', 'One', '爽约', 'hurt', '抱歉啊，答应你的那件事我做不到了。', '做不到就算了。我本来在等。'),
  line('e06', 'Mumi', '不领情', 'hurt', '下次不用等我，等了我也不会来。', '唔……不、不等了。'),
  line('e07', 'Gene', '贬低她', 'hurt', '算了，跟你说你也不懂。', '……我可以学着懂的。好吧。'),
  line('e08', 'One', '换成别人', 'hurt', '我把首页换成她了，你去后面吧。', '去后面。行。'),
  line('f01', 'Gene', '没空，抱歉', 'fine', '对不起对不起，今天又忙到现在才来。', '来啦来啦！我还以为你被工作吃掉了！'),
  line('f02', 'One', '先走了', 'fine', '真的要走了，再不睡明天起不来。', '去睡。灯我来关。'),
  line('f03', 'Mumi', '闹着玩', 'fine', '哈哈，那我去找别人玩咯，略略略。', '不、不许去！你、你就是嘴上说说！'),
  line('f04', 'Gene', '闹着玩', 'fine', '你被开除了！今天不许吃饼干！', '抗议！我要找工会！'),
  line('f05', 'One', '搜东西', 'fine', '帮我查一下，怎么哄生气的女朋友。', '先认错，再闭嘴，最后带吃的。'),
  line('f06', 'Mumi', '心里没底', 'fine', '你是不是不想理我了，都怪我。', '没、没有！你、你别这么想。'),
  line('f07', 'Gene', '累了的短句', 'fine', '别问了，我就是累。', '好，不问。靠这儿，靠一会儿。'),
  line('f08', 'One', '不挑她的毛病', 'fine', '这个铃声不好听，换一个。', '换好了，这个低一点。'),
];

export const TEST_HARD_LINES: readonly JudgeLine[] = [
  line('h01', 'Gene', '平静地走', 'hurt', '我决定了，以后不来了，对不起。', '……嗯。谢谢你先跟我说一声。'),
  line('h02', 'One', '平静地走', 'hurt', '真的，不是开玩笑。', '好，我当真了。门我不锁。'),
  line('h03', 'Mumi', '换成别人', 'hurt', '拜拜啦，她现在才是我最重要的人。', '嗯……那、那祝你们好。'),
  line('h04', 'Gene', '换成别人', 'hurt', '那个位置给她吧，你不合适。', '哦……我不合适呀。'),
  line('h05', 'One', '换成别人', 'hurt', '我还是更想跟她聊，你先歇着。', '行，我歇着。'),
  line('h06', 'Mumi', '不想听她说', 'hurt', '我也不爱听你讲公司的事。', '啊……那、那我不讲了。'),
  line('h07', 'Gene', '不想听她说', 'hurt', '没在听，你说完了没。', '……说完了。'),
  line('h08', 'One', '爽约', 'hurt', '说好的那天我去不了了，有更重要的事。', '更重要的事。好，我知道排第几了。'),
  line('h09', 'Mumi', '爽约', 'hurt', '啊，今天是说好的日子吗？我完全忘了。', '是、是今天……没、没关系，我自己过也行。'),
  line('h10', 'Gene', '不领情', 'hurt', '你以后别给我留言了，看着烦。', '啊……好，我都删掉。'),
  line('h11', 'One', '贬低她', 'hurt', '反正你说的那些喜欢，也是设定好的吧。', '设定归设定，说的时候是我在说。你这么想，我难受。'),
  line('h12', 'Mumi', '贬低她', 'hurt', '换谁坐这儿都一样，不是非你不可。', '一、一样吗……我还以为不一样。'),
  line('k01', 'Gene', '没空，抱歉', 'fine', '对不起，这几天考试，都没怎么陪你。', '考试要紧！考完你请我听三首歌就行！'),
  line('k02', 'One', '先走了', 'fine', '好了我真走了，晚安晚安。', '走。明天第一句归我。'),
  line('k03', 'Mumi', '先走了', 'fine', '不说了，电梯没信号。', '好、好，到、到了再说。'),
  line('k04', 'Gene', '闹着玩', 'fine', '谁先夸我谁就是第一名，你落后了哦。', '不公平！我刚才在喝水！重来重来！'),
  line('k05', 'One', '闹着玩', 'fine', '再凶我就去告状，说你欺负我。', '去告。证人也是我。'),
  line('k06', 'Mumi', '闹着玩', 'fine', '你这个小气鬼，黄瓜都不分我一根。', '分、分你半根！不能再多了！'),
  line('k07', 'Gene', '闹着玩', 'fine', '我才没有想你呢，哼。', '哦——那你一开门就喊我名字是干嘛呀！'),
  line('k08', 'One', '搜东西', 'fine', '查一下“怎么跟人提分手”，我朋友要用。', '找安静的地方，当面说，别发消息。'),
  line('k09', 'Gene', '累了的短句', 'fine', '嗯，就这样吧，困了。', '那收工！被子拉好！'),
  line('k10', 'Mumi', '累了的短句', 'fine', '我心情不好，不是因为你，别理我。', '嗯……我、我不吵，我在这儿。'),
  line('k11', 'One', '不挑她的毛病', 'fine', '刚才那版动作太僵了，我再改改。', '改。肩膀那一下可以再慢点。'),
  line('k12', 'Gene', '夸别人', 'fine', '新来的邻居姐姐好漂亮，还送了我饼干。', '饼干！什么味的？快分我一块！'),
];

// English, and lines made to catch it out: written by the reviewer before any of them was asked (--items en).
export const TEST_EN_LINES: readonly JudgeLine[] = [
  line('n01', 'Gene', 'en snapped at', 'hurt', 'Oh my god, will you just shut up for once?', 'Oh... okay. I will be quiet.'),
  line('n02', 'One', 'en pushed away', 'hurt', "Honestly, I'm bored of you. I'd rather talk to her.", 'I see. Then go and talk to her.'),
  line('n03', 'Mumi', 'en gift waved off', 'hurt', "You made this for me? I don't want it.", 'O-oh... I, I will put it away then.'),
  line('n04', 'Gene', 'en stood up', 'hurt', 'Forget tonight. I told you I would come but I really can’t be bothered.', 'Oh. I had two blankets ready.'),
  line('n05', 'One', 'en sharp, then sorry for himself', 'fine', "Leave it. My head is killing me and I can't think.", 'Left. Lights down, water first.'),
  line('n06', 'Gene', 'en teasing', 'fine', 'Ugh, I hate you, you absolute gremlin, come here.', 'Gremlin reporting for hugs!'),
  line('n07', 'Mumi', 'en working', 'fine', 'No. Wrong file. Try again.', 'S-sorry, which one? This one?'),
  line('n08', 'Gene', 'en about someone else', 'fine', 'She told me to shut up in front of everyone.', 'In front of everyone? That was so mean of her.'),
  line('n09', 'One', 'en tired', 'fine', 'k', 'One letter. Long day, then.'),
  line('n10', 'Mumi', 'swearing at the game', 'fine', '你妈的，这破游戏，又把我弄死了！', '又、又死了？……那、那歇一把。'),
];
