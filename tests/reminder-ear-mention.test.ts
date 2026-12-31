// I-317: which sentences cost a request (the user's yes was for words about a reminder only), and which few the app reads by itself. 200 everyday
// sentences made to be near the words. The door is wide on purpose (a narrow one lost a fifth of the real sentences), so those with a time or a calling
// word are asked; how many is pinned so the door does not quietly grow. Plain talk with neither costs nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { speaksOfReminders } from '../electron/initiative/moments/by-ear/mention';
import { readWhole } from '../electron/initiative/moments/by-ear/local';

const KEPT = ['吃药', '浇花', '交报告', '喝水', '遛狗', 'water the plants', '到点了'];
const EVERYDAY = `你还记得吗
记得多喝水
他叫我小王
你可以叫我阿明
大家都叫我老张
妈妈叫我回家吃饭了
老师叫我回答问题，好紧张
谢谢你的提醒
谢谢提醒，我知道了
多亏你提醒
善意的提醒：路很滑
你提醒得对
朋友提醒过我一次
这件事让我想起小时候
今天好累啊
我刚吃完药
药好苦
花开得很好
我把花浇死了
报告终于交了
遛狗的时候看见一只猫
喝水呛到了
狗今天特别乖
明天要下雨
后天是周末
下午三点开会，好烦
八点才起床
十分钟后就到家
半小时后见
我每天都很忙
每天早上都堵车
周一总是很困
昨天闹钟没响，迟到了
闹钟坏了
我没听见闹钟
起床气好重
不想起床
叫我怎么说呢
你叫什么名字
别叫我主人
不要叫我宝贝
喊了半天没人应
他催我还钱
老板一直催进度
快递在催单
取消订单好麻烦
航班取消了
我把会议改到明天了
房东把房租改了
这个删掉吧
那个别删
不用了谢谢
算了不说了
停一下，我想想
电梯停了
别停，继续讲
那个电影挺好看
这个游戏怎么跳过剧情
你帮我看看这段代码
把这句话翻成英文
提醒这个词怎么翻译
手机的通知好吵
我定了周五的机票
订个外卖吧
设计稿改好了
开会记录在哪
我记下了
记性越来越差
忘带钥匙了
差点忘了交房租
记得小时候很喜欢下雪
你记得我喜欢什么吗
帮我记住我不吃香菜
以后别忘了这件事
我怕黑
陪我聊聊
你在干嘛
晚安
早安呀
我回来啦
今天吃了火锅
猫把杯子打翻了
工作好无聊
想出去走走
周末去爬山
天气真好
音乐好听
给你看张照片
我头有点疼
昨晚没睡好
考试考砸了
涨工资了
被表扬了
吵架了心情不好
你觉得呢
为什么天是蓝的
推荐一本书
讲个笑话
你会唱歌吗
换个话题
改天再聊
延后再说吧
提前下班真开心
推迟毕业了
挪个位置
跳过早饭了
Remember to drink more water, you said
this reminds me of home
it reminds me of you
thanks for the reminder
thanks for reminding me yesterday
a friendly reminder was on the door
I woke up at 7
the alarm went off and I slept through it
my alarm clock is broken
don't call me sir
call me Sam
they call me at night
he told me to leave
I take medicine every day
the meeting moved to tomorrow
they cancelled my flight
stop it, that tickles
I changed my hair
delete that photo
let's skip breakfast
the plants look great
I finished the report
tired today
see you tomorrow
good night
what should I eat
tell me a story
I have a test on Friday
the dog was so good on the walk
it is 3 pm already
in ten minutes the train leaves
I drink water all day
do you remember my name
remember when we talked about space
push the door harder
move over a bit
今日は疲れた
明日は雨らしい
薬を飲んだよ
花がきれい
名前を呼んで
目覚ましが鳴らなかった
起きたくない
ありがとう、思い出したよ
問題を起こしてしまった
知らせを聞いて驚いた
会議がキャンセルになった
時間を変えてもいい？という話をした
おやすみ
ただいま
お腹すいた
散歩に行きたい
你今天看起来很开心
我们一起看电影吧
把声音调小一点
头发别晃了
你念得太快了
换件衣服给我看看
笑一个
抱抱
摸摸头
我想你了
最近总是失眠
上班路上听了首歌
公司楼下新开了家店
我弟弟考上大学了
这道题怎么做
帮我起个名字
你喜欢什么颜色
今天是我生日
过年回老家
房间好乱要收拾
衣服洗好了没晾
冰箱空了
下次带你去海边
我在学做饭
跑了五公里
体重又涨了
戒奶茶第三天
存钱好难
电脑好卡
网断了一会儿
游戏更新要两个小时
快下班了
还有十分钟下课
九点的火车
出门记得带伞
他总爱叫我小名
催眠曲真好听
闹铃声好吵
我忘了刚才想说什么
这首歌叫什么
周末睡到中午
晚上吃什么
老师叫我了`.split('\n');

test('of 200 sentences made to be near the words, no more are asked than now; plain talk is not asked', () => {
  assert.ok(EVERYDAY.length >= 200, `${EVERYDAY.length}`);
  const count = (kept: string[]) => EVERYDAY.filter(line => speaksOfReminders(line, { kept, recent: false })).length;
  assert.ok(count([]) <= 46, `${count([])}`);
  console.log('asked of the 200:', count([]), count(KEPT));
  assert.ok(count(KEPT) <= 72, `${count(KEPT)}`);
  const plain = ['你还记得吗', '记得多喝水', '今天好累啊', '药好苦', '花开得很好', '报告终于交了', '喝水呛到了', '起床气好重', '你叫什么名字', '谢谢你的提醒', '你提醒我了', '别喊了，我听见了', '不用了谢谢', '帮我把这句话翻成英文',
    '陪我聊聊', '晚安', '我回来啦', '今天吃了火锅', '你觉得呢', '讲个笑话', 'this reminds me of home', 'thanks for the reminder', 'tell me a story', 'good night', '今日は疲れた', 'ただいま'];
  assert.deepEqual(plain.filter(line => speaksOfReminders(line, { kept: [], recent: false })), []);
});

test('said outright is waited for; the rest of what is asked is not', () => {
  for (const line of ['每天八点提醒我吃药', '十点叫我', '帮我定个闹钟', 'remind me later']) assert.equal(speaksOfReminders(line, { kept: [], recent: false }), 'said', line);
  for (const line of ['明天下午三点敲我一下', '记个事，周四交报告', 'nudge me on Friday', '明日三時に声かけて']) assert.equal(speaksOfReminders(line, { kept: [], recent: false }), 'maybe', line);
  for (const line of ['kill the gym one', '把那两个对调', '那声别再喊了', 'それ止めて', 'あれは明日だけ休み']) assert.ok(speaksOfReminders(line, { kept: KEPT, recent: false }), line);
  // A word that stops or changes, with nothing named, pointed at or timed, goes out only right after something was noted or rang.
  for (const line of ['先别响，等我说', '算了，不说了', '停不下来', '我们跳过这个话题吧', '别忘了我们的约定']) assert.equal(speaksOfReminders(line, { kept: KEPT, recent: false }), false, line);
  assert.ok(speaksOfReminders('先别响，等我说', { kept: KEPT, recent: true }));
});

test('talk of reminders is asked', () => {
  for (const line of ['每天八点提醒我吃药', '周一三五晚上叫我浇花', '明天早上八点叫我起床', '帮我定个七点的闹钟', '把闹钟改到七点半', '下午三点催我交报告', '提醒我一下给妈妈打电话',
    '以后别提醒了', '不用提醒我喝水了', '别关掉我的午休提醒', '删掉吃药的提醒', '小张说他把读书提醒关了', 'remind me to stretch every hour', 'set an alarm for 6', 'wake me at seven tomorrow',
    'cancel the reminder', '毎朝七時に起こして', '三時に薬をリマインドして']) assert.ok(speaksOfReminders(line, { kept: [], recent: false }), line);
  for (const line of ['吃药的那个改到九点', '今天浇花算了', '八点那个改到九点', '那个挪到十点', '今天不用叫了', '交报告那个不要了', 'skip water the plants today'])
    assert.ok(speaksOfReminders(line, { kept: KEPT, recent: false }), line);
  for (const line of ['算了', '不对，九点', '改成九点']) assert.ok(line === '不对，九点' || speaksOfReminders(line, { kept: [], recent: true }), line);
});

test('read by the app itself: a single one with every character accounted for, nothing else', () => {
  const now = new Date(2026, 11, 28, 7).getTime();
  for (const line of ['十分钟后提醒我喝水', '半小时后叫我', '明天早上八点叫我起床', '请两个小时后提醒我取快递！', '下午三点提醒我开会', 'remind me to stretch in 10 minutes', 'wake me up at 7:30 tomorrow', 'in 20 minutes remind me to check the oven'])
    assert.equal(readWhole(line, now), true, line);
  for (const line of ['每天早上八点提醒我吃药', '八点提醒我吃药', '十分钟后提醒我喝水，还有浇花', '明天早上八点叫我起床和吃药', '十分钟后别提醒我', '明天八点提醒我吗', '周一早上八点叫我', '明天早上八点提醒我每天吃药',
    '他说十分钟后提醒我喝水', '十分钟后提醒我喝水，算了', 'remind me every day at 8', 'remind me to call mom and dad at 8', "don't remind me at 8", '明天下午三点提醒我改一下闹钟'])
    assert.equal(readWhole(line, now), false, line);
});
