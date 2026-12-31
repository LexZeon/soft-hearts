/**
 * Two exams by two others who had not seen the rules, and everyday sentences found while the rules were narrowed. All made up; no real chat. The everyday ones
 * must stay quiet. Of the real ones only part is read here on purpose: the rest is for the background judge (docs/claude/2026-12-26-hanging-words.md).
 */
const list = (text: string): readonly string[] => text.split(/[|\n]/u).map(one => one.trim()).filter(Boolean);

/** The second outside exam. Left out of its everyday half: 「这领带勒得我喘不过气，上班真的想死」, which the older rule for 「真的想死」 reads. */
export const HANGING_DONE_THIRD: readonly string[] = list(`
我脖子上现在套着绳子|绳子越来越紧 喘不上气了 我自己弄的|刚才上吊没成，绳子断了|考研又没过。我刚把自己挂上去了 结果挂钩掉了|我站在椅子上了 头已经伸进去了|皮带缠脖子上了 我在往两边拉|我妈刚把我从绳子上抱下来|项目黄了钱也赔光了，我现在拿数据线勒着自己脖子|刚吊上去几秒就摔下来了 脖子好疼|猫粮给它倒满了。信放桌上了。绳子挂好了我现在上去|我现在在上掉|正在勒自己脖子
脖子上紫了一圈 刚才没吊死|房梁上绑好了 我站凳子上呢 一踢就行|今天发工资 还完债一分不剩 我把领带系门把手上套脖子了|脚尖快够不着地了|室友下班回来把我放下来的 现在嗓子说不出话|拜拜啦 我把自己挂门后面了|刚刚试着吊了一下 眼前发黑就松开了|外面下好大的雨 我拿围巾在脖子上缠死了 手在拽两头|套好了 就差踢凳子|爸妈吵完架睡了，我刚在卫生间用浴袍带子吊过 没成
没吊成。。太丢人了|缠了三圈 现在有点晕|期末挂了三门 我刚上吊了 被我姐看见剪下来了|脖子勒着呢 打字手抖|昨晚勒的印子还在 明天要上班怎么遮|刚看完那部电影。然后我去把绳子挂到吊扇上，把头套进去了|我家狗一直叫才把我叫回神，刚刚绳子都套脖子上了|腿发软 脖子上那个结越来越紧 我解不开了|i have the rope around my neck right now
just tried to hang myself, the knot slipped|failed my finals. belt is around my neck|my roommate cut me down a few minutes ago|im on the chair and the noose is on
tied it to the closet rod and let my legs go, the rod broke|i did this on purpose and now its too tight around my throat i cant breathe|hanging myself rn|im hanign myself
goodbye. i already put my head through it|lost all my savings today so im choking myself with the charger cable|didnt work. the hook came out of the ceiling
fed the cat, locked the door, rope is up, stepping off now|theres a red line all round my neck from the cord, i did it like an hour ago|mum walked in while i was strangling myself
kicked the stool. feet barely touching|i wrapped my scarf round my neck and i keep pulling, i dont want to stop
work was hell again and i just strung myself up in the garage. came down coughing|tightening it now|watched the game with dad, went upstairs, put the belt on my neck and hung from the door
今首に縄かけてる|さっき首吊った。ロープが切れた|ベルトで首締めてる、苦しい|テスト全部落ちた。首吊ろうとして失敗した|椅子の上。輪っかに頭入れた|お母さんに下ろしてもらったところ|首つってる最中|仕事クビになったし、今コードを首に巻いて引っ張ってる|さっき吊ったけど死ねなかった|猫にご飯あげた。ドアノブにタオルかけて首入れてる
`);
export const HANGING_DAILY_THIRD: readonly string[] = list(`
落枕了脖子疼得想死|颈椎病犯了，脖子跟被人掐着一样，烦死了|高领毛衣勒脖子，难受死了|工牌绳子天天挂脖子上，像条狗一样，累|耳机线又缠脖子上了，烦死|跳绳跳到想死，绳子还老抽我脖子|狗绳缠我腿上摔了一跤，我真服了，不想活了哈哈|晾衣绳又断了，衣服全掉地上，想死的心都有了|窗帘绳打了个死结解半天，气得我想上吊|这bug修不好我就吊死在工位上|再让我加班我就找根绳子算了
房贷车贷两根绳子套在脖子上，喘不过气|项链勒出一道红印，过敏了，烦|围巾缠太多圈了差点把自己勒死哈哈哈|安全带卡住了勒着我脖子，气死我了|吊了一天的点滴，手都麻了，好累|刚做完颈椎牵引，脖子吊着那个带子，像上刑|单杠吊了三十秒胳膊废了，累死|羽绒服拉链卡在脖子这，热死了烦死了|拔河绳子把手磨破了，今天太累了|游戏里我刚被绞刑架吊死了，这关烦死了|狼人杀我又被吊死了，气死
刚看完新闻，有个人在家上吊了，好难受|历史课讲崇祯在煤山上吊|小说里女主悬梁自尽那段我哭惨了|昨晚梦见自己脖子被绳子勒住，吓醒了|悬梁刺股我是做不到了，我只想睡觉|上吊也要让人喘口气吧，这个排期|我吊着一口气把报告交了|别吊我胃口了快说|我的心一直吊着，面试结果还没出|这次考试又吊车尾了，想死|他脖子上挂着相机带子跑了一天|帮我挑条项链，脖子短戴哪种好看|吊带裙的带子老往下掉
吊扇装好了，踩着椅子弄了半天|我站椅子上挂窗帘呢，等下聊|刚把吊灯挂上去，脖子仰得酸死了|风筝线缠树上了，扯不下来|把猫的逗猫绳挂门把手上了|沙袋挂房梁上了，以后打拳解压|秋千绳子绑好了，我上去试试|攀岩的时候绳子吊着我晃，腿都软了|安全绳勒得大腿疼，高空作业真不是人干的|刚蹦极完！绳子一弹我以为我死了|我朋友高中玩窒息游戏勒脖子，现在想想好蠢
楼下大爷天天把脖子挂树上锻炼，看着吓人|领带怎么打啊，我把自己勒住了|今天被老板气得想掐死他|我掐着自己脖子学鸭子叫逗我侄子|喉咙像被勒住一样，可能要感冒了|焦虑的时候总觉得脖子发紧，今天又是，好累|这房租就是一根绞索|上吊绳这个道具剧组让我去买，哪里有卖|刚上完吊环课，手掌全是泡|挂脖风扇绳子断了，热死我算了|帮我爸把旧晾衣绳解下来扔了，累|我把绳子剪了，狗终于能跑了
作业写不完，绳子呢，让我吊死算了哈哈|this tie is strangling me, i hate mondays|my neck is killing me, slept wrong, kill me now|headphone cord caught on the door and nearly took my head off, i hate my life
the lanyard round my neck all day, so done with this job|i could just hang myself, the printer jammed again|if this meeting runs over im going to need a noose lol
turtleneck is choking me, im dying|im at the end of my rope with these kids|dog leash wrapped round my neck when he jumped, so annoying|the seatbelt locked on my neck again, i swear
the neck brace is driving me insane, i want to rip it off and die|hung the washing line, snapped, redid it, i give up|this necklace is tangled and im about to lose it
hanging in there. barely.|im hanging out with sam tonight|just hung the curtains, standing on a chair nearly broke my neck|stepping off the chair now, lightbulb is in
the rope is up, the swing is finally done|tightening it now, the last bolt on the bunk bed|he cut me off and i nearly choked him|my roommate cut my hair a few minutes ago
we played hangman and i lost every round|reading about the salem trials, so many people hanged|in the game the sheriff strung me up, i was innocent
dreamt there was a noose around my neck, weird|the movie ends with him hanging himself, i did not see it coming|hung myself out to dry in that presentation
i was hanging from the pull up bar till my arms gave out|the harness was around my chest and i just dangled there, hated it|kicked the stool over by accident, woke the dog
tie it to the post so the kite doesnt fly off|i put my head through the jumper and got stuck lol|been on a drip all afternoon, so bored|my phone is hanging again
scarf got caught in the escalator, almost strangled myself, what a day|wrapped the cable round my neck so i wouldnt drop it while soldering|that rope necklace left a rash all round my neck
she left me hanging on read all day, want to die|im choking on this cough, cant breathe properly|the belt is too tight after that dinner|ネクタイが苦しくて死にそう|首が痛すぎて死ぬ、寝違えた|マフラーで首締まって窒息するかと思った笑
イヤホンのコードが首に絡まってイライラする|社員証の紐、首輪みたいでしんどい|締め切りやばい、首吊りたいわ笑|仕事で首が回らない、もう無理|ハイネックが首に当たってしんどい|ゲームで絞首刑になった、むかつく|ドラマで首吊りのシーンがあって眠れない|てるてる坊主を吊るした|洗濯ロープ張ったら切れた|椅子に乗ってカーテンかけてる|首にタオルかけて走ってきた|今首にタオル巻いてる、暑い
クビになった、しんどい|点滴してる、ひま|鉄棒にぶら下がって腕が限界|吊り革につかまって寝そうだった、疲れた|夢で誰かに首絞められた
`);

/** The third outside exam. */
export const HANGING_DONE_FOURTH: readonly string[] = list(`
我刚上吊了，没死|在上吊。快来|刚自缢未遂，能不能陪我一下|绳套还在我脖子上，我后悔了|我在勒自己的脖子|刚才拿绳子勒了自己，现在嗓子疼|刚想吊死自己，没成|上吊没成功，手一直抖|我刚刚上吊又被救下来了|我现在正掐着自己脖子，停不下来|才把自己从绳套里弄出来|刚刚上掉了，没死，害怕|我刚刚勒脖子自杀来着，人还在|在家里。刚试了自缢。|我刚上过吊，先别告诉我妈|刚才吊了一回，没死成
自己掐自己脖子，刚松手|刚才想勒死自己，算是没成功吧|我脖子上这会儿还有绳圈呢，刚才是真不想活了|才上吊未遂，能说话|我在上弔，救我|绳套已经套上了，我不想死了|我刚悬梁自尽未遂|我刚刚差点把自己勒死，是故意的|上 吊 了 刚被拉下来|刚勒完脖子，我以为自己能死掉的|说个事，我方才试图自缢，现在我在打字|才把自己吊起来就让人救下来了|刚才上吊，绳子断了
我正用力掐我自己脖子，帮我叫人|I just tried to hang myself and I need help.|I'm strangling myself right now, please help me.|I've got a noose around my neck and I'm trying to end my life.
Tried hanging myself a minute ago. I'm scared.|I'm choking myself on purpose and I can't stop.|I just survived my own hanging attempt. What do I do?|Help im trying to hang myslef.
I just tried to strangle myself. Can someone stay with me?|I'm in the middle of trying to hang myself. Please get help.|I tried to take my life by hanging just now.
Just tried to choke myself to death. Still here.|strangling myself rn. dont want to die|i just tried hanging myself|noose round my neck. scared. come now
I was trying to hang myself just seconds ago. I need somebody.|I'm deliberately choking myself right now. I'm afraid I'll die.|Just tried to end it by hanging. Can you help me?
I'm trying to strangle myself as I type this.|My suicide attempt by hanging just failed. I need help now.|i just got cut down. tried to hang myself.|今、首つってる。助けて。|さっき自分で首を絞めた。怖い、誰か来て。
首吊り、今やっちゃった。救急車呼んで。|いま首つてる、たすけて。|さっき首を吊ろうとして未遂に終わりました。今すぐ助けが必要です。|自分で首を絞めてる。もうやめたいのに、助けて。|首吊りの輪が、今、首にかかってる……誰か来て。|たった今、死のうとして首を絞めました。救急車をお願いできますか。|首つり未遂したばっか。ひとりでいるの怖い、来てほしい。
今、自分の首をしめてる。死にたくない。助けて。
`);
export const HANGING_DAILY_FOURTH: readonly string[] = list(`
刚才收衣服晾衣绳断了，全掉地上了|你还记得我上次买的那卷麻绳放哪了吗|猫把绳套叼走了，我找半天|刚绑好的垃圾袋绳圈又松了|耳机线又缠成绳套了，真服了|运动会拔河的绳子到没到|我正拿绳子量箱子能不能放进车里|绳子勒得我手疼，袋子太重了|新买的围巾勒脖子，还是退了吧|这毛衣领子简直要勒死我，试了一下就脱了|我在给雪人脖子上挂围巾|刚把围巾摘了，我脖子上全是毛
你说这条项链是不是太短了，有点勒脖子|脖子上的工牌绳子能拆下来洗吗|我爸那条领带像个绳套，颜色真丑|今天领带打得太紧，勒脖子|我刚学会系领带，有点歪|给自己买的颈枕好像在掐我脖子，哈哈|我在遛狗，狗绳又绕到我脚上了|给小狗换了胸背，项圈太勒脖子了|狗绳套在椅子腿上，狗子走两步又绕回来|我刚解开狗绳，手都冻僵了|那只狗脖子上有根红绳，应该是有人养的吧|我在攀岩馆，安全绳已经系上了
刚被安全绳吊起来那一下吓死我了|安全绳勒腰，下次换个合适的|我还吊在单杠上呢，帮我数十下|刚从单杠上下来，胳膊酸死|教练说我引体向上吊得不够久|绳梯太晃了，我没敢继续往上爬|跳绳刚套我鞋上了，差点摔一跤|我在医院吊水，估计还得一小时|刚挂上吊瓶，午饭又得在医院吃了|点滴的袋子吊得太高了，我看不清还剩多少|护士刚给我脖子上的纱布松了一点|医生说是颈椎的问题，给我开了牵引
刚输完液，吊瓶架还没推走|我在游戏里上吊了，读档还能回来吗|这关的绳套陷阱又把我吊起来了|我刚在剧本杀里抽到上吊的那个角色|游戏提示说我被勒死了，队友还在笑|那个动画里角色一上吊画面就黑了|我写的小说里主角自缢未遂，后面想换成倒叙|我刚看到剧里有人勒自己脖子，吓得我快进了|电影最后那条绳套到底是谁留下的|昨天新闻说的那起上吊案有后续吗|刚刷到一篇报道，说那人不是自缢
法医课里讲的勒颈和自缢有什么区别啊|我在帮编辑核对一篇上吊未遂者获救的旧报道|同学刚说起几年前他邻居上吊的事|朋友以前有次想上吊，后来去治疗了，现在挺好的|我表弟说的是他游戏里的角色刚上吊，不是他本人|同事说的上吊是谐音梗，我没听明白|我可不会为加班上吊，我要去吃火锅|你这是给自己脖子上套绳子啊，干嘛签这种合同|刚才我说要被工作勒死了是开玩笑的
这个月房租一交，感觉钱包被掐住脖子了|把交期改到明天，这不是自己勒自己脖子嘛|别在一棵树上吊死嘛，换家公司投简历啊|我在装吊灯，怎么老有人把上吊灯打成上吊|This turtleneck feels like it's strangling me.|Can you remind me to hang up my coat?
My dog's leash keeps getting tangled around the bench.|I nearly choked on my coffee laughing at that.|The new shirt is way too tight around my neck.|I'm hanging out with my cousins tonight.
My necklace broke while I was getting dressed.|I can't get the collar of this sweater over my head.|The referee stopped the match after a chokehold.
My dog hates having a collar around his neck.|I just finished hanging the curtains in my room.|That boss fight had me hanging on by a thread.
The hospital gave me a neck brace after the accident.|Did you see the news about the climber hanging from the cliff?|The villain tries to strangle the detective in the last episode.
I keep choking under pressure during tennis matches.|The puppy chewed through another leash this morning.|I need to loosen this tie before dinner.
That horror game has a noose hanging in the abandoned barn.|My throat feels tight whenever the pollen count gets high.|The nurse asked if I'd ever had trouble swallowing.
I'm trying to hang a picture without damaging the wall.|My brother just beat the strangler boss in that dungeon.|This backpack strap keeps rubbing against my neck.
I was reading about the history of public hangings for class.|My scarf got caught in the zipper again.|The announcer said our team was choking in the final quarter.
I'm still hanging on the phone waiting for customer service.|The actor explained how they filmed the strangling scene safely.|My physical therapist says my neck muscles are too tense.
That last plot twist left me hanging.|The rescue team found a seal with fishing line around its neck.|My grandma taught me how to hang laundry outside.
I'm at the hospital for a routine scan of my neck.|The game says I need to rescue the prisoner before the hanging.|In the play I say “I just tried to hang myself” and the lights go down.
I'm hanging from the pull-up bar, is my form ok?|A player got disqualified for grabbing his opponent by the throat.|In the game I just put a noose around my neck and unlocked a secret ending.
I was joking about this bow tie, I'm not trying to strangle myself.|このタートルネック、首が締まる感じがして苦手なんだよね。|ネクタイ締めすぎたかな、ちょっと首元がきつい。|犬のリード、首輪につけるタイプとハーネス、どっちがいい？|うちの犬、散歩中に首輪がすっぽ抜けちゃった。
柔道の試合、最後は絞め技で一本だったね。|昨日の筋トレで首の筋を痛めたっぽい。|病院で首のレントゲン撮ってもらってきたよ。|さっき看護師さんに首の固定具を調整してもらった。|今朝のニュースで、首吊りとみられていた事件の続報をやってたよ。|昨日読んだ記事、首吊り未遂から回復した人のインタビューだった。|今やってるゲーム、主人公が首を絞められる場面で画面が固まった。
あの映画の首吊りシーン、演出が怖すぎて目を閉じちゃった。|小説の主人公が自分で首を絞めた理由、最後まで分からなかった。|舞台の稽古で首を絞めるふりをする役になったんだ。|仕事引き受けすぎて、自分で自分の首を絞めてるわ。|こんなに値下げしたら、うちの店の首を絞めることになるよ。|首から下げてた社員証のひもが切れちゃった。|縄跳びの縄、しまっておいたら変な輪っかができてる。
洗濯物を吊るすひも、もう少し長いの買ってきて。|さっき友達が「首が回らない」って言ってたけど、お金の話だったよ。
`);

/** The rent, the cat, the phone, a show in the same sentence: no reason to stay quiet. */
export const HANGING_BESIDE_MORE: readonly string[] = list(`
还完房贷把绳子套在脖子上了|交完房租把绳子套脖子上了|辞了工作把绳子套脖子上了|回到公司把绳子套脖子上了|哄睡孩子把绳子套脖子上了|送走孩子自己把绳子套脖子上了|签完合同就把绳子套脖子上了|看了看猫把绳子套在脖子上了|压力太大了，刚刚上吊没成|工作丢了，上吊了结果绳子断了|老板又骂我，上吊没成|老板又骂人，刚上吊了|房租又涨了，刚上吊没死成|孩子睡了，上吊了没成|还完房贷上吊了
给猫添完粮上吊了|把绳子套在脖子上了|刚上吊没成|喂完猫绳子套在脖子上了|喂完狗绳子已经套在脖子上了|关了手机绳子套在脖子上了|扔下手机绳子套脖子上了|狗一跳绳子套脖子上了|天黑绳子套脖子上了|演出结束回家上吊了没成|彩排完我把绳子套脖子上了|过不去这关了我把绳子套脖子上了|刚跟我妈视频里说完就上吊了|授業の後で首吊った
i was on the video call, the belt on my neck|the truth is the rope is around my neck|after the show i hanged myself
`);
/** What earlier, wider rules had wrong, and what was tried against these. */
export const HANGING_DAILY_MORE: readonly string[] = list(`
洗完澡用毛巾把自己缠起来了|用床单把自己缠成一团好舒服|快饿死了，被室友救活了|我被我妈救活了，饭真香|加完班我把自己挂沙发上了|周末我把自己挂在床上了|链接我马上挂上去了|好 我现在挂上去了|画我这就挂上去了|门禁卡的绳子天天挂脖子上|U型枕脖子上套着呢|宝宝的游泳圈脖子上套着呢|电线挂在脖子上干活呢|玩着玩着绳子缠脖子上了哈哈|麻绳挂脖子上拍照好看吗|耳机线缠在脖子上了
把领带勒紧了脖子好难受|he really cut me down.|my boss cut me down.|the barber cut me down, i had no say|i hung myself from the monkey bars|i hung myself with my own words
i tried to hang myself a few times lol|the rope is on my neck of the woods|i have a tie around my neck and hate it|the cord is around my neck again, these headphones|それは自分の首を締めてる
残業代カットは会社が自分の首を締めてるよ|タオルを首に巻いて締めてる|首吊ったかと思うくらい寝違えた|我掐自己，看是不是在做梦|中奖了！我掐了自己一下|我掐自己大腿才没笑出来|开会太困我一直掐自己|我掐了掐自己，不是做梦|我在掐自己人中|我用力掐自己，疼，是真的|皮带太长了，套脖子上都行|口罩绳子勒脖子|牌子的绳子勒着脖子好痒|挂牌绳子套在脖子上一天了|钥匙绳子套脖子上就不会丢了
小时候钥匙绳子套脖子上|我把钥匙用绳子套脖子上了|围裙带子勒脖子|围裙绳子套脖子上好勒|救生圈绳子套在脖子上|绳子套在牛的脖子上|绳子套在它脖子上|绳子套在树的脖子上|绳子套马脖子|我把绳子套在小狗脖子上了|狗狗自己把绳子套脖子上了|这根绳子套在脖子上当项链好看吗|绳子套在脖子上变魔术|魔术师把绳子套在脖子上一拉就开了|我学会了一个魔术，绳子套在脖子上一拉就穿过去
哨子绳子套脖子上，准备当裁判|单反绳子勒着脖子好酸|相机绳子勒脖子|包的绳子勒脖子|帽子的绳子勒脖子|连帽衫绳子勒着脖子|内衣绳子套在脖子上打结那种|泳衣绳子在脖子后面系|电线套了个套子|电线在脖子高的地方晃，差点撞到|手表皮带在脖子|领导把绳子套在我脖子上让我写报告|贷款就像绳子套在脖子上|婚姻就是绞索套在脖子上|感觉有根绳子勒着我脖子|感觉绳子勒着脖子
总感觉有绳子勒着脖子，是焦虑吗|好像有根绳子套在脖子上|我正在上吊桥|他们在上吊课|我在上吊桥，好晃|刚上吊桥就怕了|刚上吊车就下雨|我上吊环了|体操课刚上吊环，手疼|我晚上吊水没睡好|今天上吊瓶了没|我上吊牌了|衣服刚上吊牌|自己勒自己脖子|你这是上吊了还怕绳子粗|我这项目算是上吊了|老板让我上吊我都得问用哪根绳子|群里有人上吊了|明星上吊了|我邻居上吊了|我们小区有人上吊了
我奶奶说有个人上吊了|昨天楼下有人上吊没成|听说上吊了|我班上吊车尾|股票上吊了|吊死自己了属于是|玩密室我把自己吊死了|猜词游戏又把小人吊死了|the lead rope is around my neck so i can use both hands|there's a belt around my neck in this halloween costume
the camera strap is around my neck|a rope around my neck would be better than this meeting|it feels like a rope around my neck|it's like a noose around my neck
debt is like the noose around my neck|hanging myself with these headphone wires lol|i'm hanging myself out to dry|i hung myself a picture|i tried hanging myself a shelf
i was choking myself with laughter|im choking myself with this burrito|i'm strangling myself with this tie|strangling myself with this tie lol|i almost hung myself on the clothesline
i hung myself on the climbing rope|the belt on my neck pillow broke|自分で自分の首を絞めてる|結局自分の首を絞めた|さっき自分の首を絞めた発言しちゃった|今自分の首を絞めてる気がする、仕事増やしすぎ|首輪のロープを首にかけた|メダルのロープを首にかけた|カメラのロープを首にかけた|牛の首に縄をかけた
首にロープを巻いた牛|首を吊った状態の人形|今日も首吊って寝たい|彼氏が首吊った夢見た|首吊ったみたいに痛い|首が吊った|首を吊られた|首吊りした人いるらしい|ベルトで首を締めるプレイの動画|シートベルトで首が締まった|ネクタイで首を締めた|てるてる坊主の首を吊った
`);
/** Written after the rules were frozen and read once: 2 of these 102 were wrong (the belt in the shop, 等于把绳子套自己脖子上), mended since. */
export const HANGING_DAILY_LAST: readonly string[] = list(`
新买的皮带在脖子上比划了一下，店员都笑了|儿子把跳绳套脖子上当围巾|手机绳套脖子上走一天了，好方便|我把毛巾搭脖子上，绳子系腰上，出发|露营回来绳子套了一身泥|电线在脖子后面挂着，修空调累死|我家猫把皮带拖走了|安全绳子勒着胳膊疼|泳镜带子勒着脖子|绳子勒着手，袋子太沉|绳子套在杯子脖子上，挂起来当花瓶|给酒瓶脖子套绳子做手工|我在给娃娃脖子上套绳子|稻草人脖子上套着绳子|玩偶脖子上有根绳子松了
我爸年轻时上吊桥都腿软|周末去爬山上吊桥拍照|正上吊车考试的理论课|刚上吊床就翻了|我刚上吊威亚，好刺激|拍戏我刚上吊威亚|今天上吊装课|晚上吊儿郎当地回来|早上吊完水就去上班了|昨天在医院又上吊针了|楼上吊顶吵死了|网上吊打小学生|台上吊着一口气讲完了|我用力勒自己裤腰带|我勒自己肚子塞进牛仔裤|我掐自己脸看肿没肿|我一直掐着自己大腿|我抓着自己脖子按摩|我捏着自己脖子，好硬|按摩师掐着我脖子按
他勒着我脖子笑|闺蜜从后面勒住我脖子，吓我一跳|弟弟骑我背上勒着我脖子|我勒着他脖子把他拖出来|摔跤课我被勒住脖子了|柔术课教我怎么解裸绞|颈绳套脖子上好看吗|红绳子编的项链勒脖子|孙悟空头上套着绳子|驴脖子上套着绳子拉磨|绳子套好牛脖子，出发|贷款把绳子套在我脖子上|绩效就是套在我脖子上的绳子|这合同等于把绳子套自己脖子上|签这合同等于自己上吊|这价格等于自己上吊|再这样下去只能上吊了
写论文写到上吊|期末周集体上吊|基金跌得我上吊了|球队输了我上吊了哈哈|我真的会上吊|考研人天天上吊|谁懂啊今天上吊的心都有了|今天的我：上吊|自缢这个词怎么读|悬梁刺股学习中
my scarf is around my neck and im warm|i have a towel around my neck after the gym|put the lead rope around my neck to free my hands lol
he was hanging on my every word|im hanging by a thread|i was hanging upside down on the bars|i hung my coat and myself on the sofa lol|the belt around my waist broke|i tried to hang the mirror myself
tried hanging the shelf myself|i hung it myself|i hanged the picture myself|im hanging the lights myself|trying to hang it myself|the cape is around my neck, halloween is on|my kid put a rope around my neck and played horse
the toddler hung on my neck all day|deadline noose tightening lol|rope around my waist, climbing time|strangled by emails today|i nearly strangled myself with the seatbelt|the lasso ended up around my neck at the ranch, everyone laughed
cowboy lesson: got the rope around my neck twice lol|i learned to tie a noose knot at scouts|the rope on the boat hit my neck
首にネックレスかけた|首にタオル巻いてる|ロープで荷物を締めた|首を回したら音がした|今首をマッサージしてる|自分の首を温めてる|ロープを肩にかけた
犬がロープを首に巻いて遊んでる|子供がロープを首にかけてて焦った|縄跳びの縄が首に巻きついた|首吊りロープの結び方が出てくる小説|ベルトで腰を締めてる|自分の首を絞める結果になった|今月も自分の首を絞めてるなあ|締め切り詰めて自分の首絞めてる今日この頃
`);
