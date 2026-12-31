// When unsure, a sentence with "打开摄像头" in it is never a yes to opening (2026-12-25 night; docs/claude/2026-12-25-night-sensewords.md).
// The card for "on", and her being told the user asked for it, come only from words that have the shape of a request. The lists were
// written in four rounds, the later ones each against rules that had not seen them; the old reading took 243 of the first 439
// sentences that ask for nothing for a request (docs/claude/2026-12-25-night-sensewords.md has the counts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedSenses } from '../electron/senses/sense-cards';

const ask = (text: string) => Object.fromEntries([...askedSenses(text)].map(([id, set]) => [id.replace('sense_', ''), [...set].sort().join(',')]));
const wrong = (texts: readonly string[], fine: (ways: string[]) => boolean) => texts.filter(text => !fine(Object.values(ask(text)))).map(text => `${text} → ${JSON.stringify(ask(text))}`);
const neverOn = (ways: string[]) => ways.every(way => way === 'off');

test('the four that were reported', () => {
  assert.deepEqual(ask('摄像头千万别开'), { camera: 'off' });
  assert.deepEqual(ask('turn my camera on'), { camera: 'on' });
  assert.deepEqual(ask("don't turn my camera on"), { camera: 'off' });
  assert.deepEqual(ask('你打开摄像头看我了'), {});
  assert.deepEqual(ask('你打开摄像头看看我'), { camera: 'on' });
});

test('中文：不许开、没让她开、讲发生过的事、别人的事、警告、假设：都不当成请她开', () => assert.deepEqual(wrong([
  "摄像头千万别开", "摄像头千万不要开", "摄像头千万千万别开", "摄像头绝对不许开", "摄像头绝对别打开", "摄像头以后别开了", "摄像头以后都不要开", "摄像头今天别开", "摄像头今晚就别开了", "摄像头永远别开",
  "摄像头一定别打开", "摄像头最好别开", "摄像头真的别开", "摄像头暂时别开", "摄像头暂时不要打开", "摄像头请不要打开", "摄像头麻烦别开", "摄像头你千万别开", "摄像头不准开", "摄像头不许开", "摄像头禁止打开",
  "摄像头我不想开", "摄像头不可以打开", "千万别开摄像头", "千万不要打开摄像头", "千万别把摄像头打开", "千万别给我打开摄像头", "绝对不要打开摄像头", "我没让你打开摄像头", "我没叫你打开摄像头", "我没让你开摄像头",
  "我又没让你打开摄像头", "我没说打开摄像头", "我没说要打开摄像头", "我没说过让你打开摄像头", "我没同意你打开摄像头", "我没允许你打开摄像头", "我没请你打开摄像头", "我不是让你打开摄像头", "不是叫你打开摄像头",
  "我不喜欢你打开摄像头", "我不愿意打开摄像头", "我不愿打开摄像头", "我不同意打开摄像头", "我不同意你打开摄像头", "我不允许你打开摄像头", "我不让你打开摄像头", "我不希望你打开摄像头", "你不该打开摄像头",
  "你不应该打开摄像头", "没必要打开摄像头", "没有必要打开摄像头", "禁止打开摄像头", "严禁打开摄像头", "拒绝打开摄像头", "我拒绝打开摄像头", "我讨厌打开摄像头", "我讨厌你打开摄像头", "我反对打开摄像头",
  "休想打开摄像头", "你休想让我打开摄像头", "少给我打开摄像头", "切勿打开摄像头", "谁让你打开摄像头的", "谁叫你打开摄像头", "你敢打开摄像头", "你敢打开摄像头试试", "你没打开摄像头", "你还没打开摄像头",
  "我还没打开摄像头", "我没有打开摄像头", "你没有帮我打开摄像头", "你打开摄像头看我了", "你打开摄像头了", "你打开摄像头看我了啊", "你打开摄像头看我了吧", "你打开摄像头偷看我了", "你打开摄像头看了我一眼",
  "你打开摄像头看到我了", "你打开摄像头看见我了", "你打开摄像头看过我", "你打开摄像头看我半天了", "你打开摄像头好久了", "你打开摄像头拍我了", "你开启摄像头看我了", "打开摄像头看我了", "打开摄像头了", "你又打开摄像头",
  "你又打开摄像头了", "你又打开摄像头看我", "你怎么又打开摄像头看我", "你老是打开摄像头看我", "你总是打开摄像头", "你居然打开摄像头看我", "你竟然打开摄像头", "你打开摄像头看我干嘛", "你打开摄像头看我干什么",
  "你打开摄像头看我做什么", "你打开摄像头干什么", "你打开摄像头我就生气", "你打开摄像头我就不理你了", "你要是打开摄像头我就生气了", "如果你打开摄像头我会害怕", "你打开摄像头我会不好意思", "每次打开摄像头我都紧张",
  "她打开摄像头看我了", "有人打开摄像头看我", "黑客打开摄像头看我", "你把摄像头打开看我了", "你把摄像头打开了", "你把摄像头打开了啊", "你给摄像头打开了", "你开了摄像头看我", "你开了摄像头", "摄像头被你打开了",
  "摄像头是你打开的", "摄像头怎么打开了", "摄像头自己打开了", "是你打开的摄像头", "是你打开摄像头的", "你看我屏幕了", "你看我屏幕干嘛", "你偷看我屏幕", "你又看我屏幕", "你看我的屏幕看了半天了", "谁让你看我屏幕",
  "谁允许你看我屏幕", "我没让你看我屏幕", "我没让你看我的屏幕", "我不喜欢你看我屏幕", "千万别看我屏幕", "屏幕千万别看", "屏幕共享千万别开", "屏幕共享绝对不要打开", "千万不要打开屏幕共享", "电脑声音千万别开",
  "系统声音千万不要打开", "人脸识别千万别开", "认脸千万不要打开", "不想你看我屏幕", "不希望你看我屏幕", "不让你看我的屏幕", "没让你陪我看电影", "我不喜欢你陪我看电影", "你陪我看电影了", "你陪我听歌听了好久",
  "你昨天陪我听歌了", "别看我屏幕小", "我没让你打开摄像头看我屏幕", "我没让你打开摄像头陪我看电影", "不要打开摄像头看我屏幕", "别打开摄像头看我屏幕", "谁要打开摄像头陪我看电影", "我可不想你打开摄像头",
  "我真的没让你打开摄像头", "我从来没让你打开摄像头", "谁说要打开摄像头了", "我什么时候让你打开摄像头了", "我有说打开摄像头吗", "你凭什么打开摄像头", "凭什么打开摄像头", "你怎么敢打开摄像头", "打开摄像头干什么",
  "打开摄像头干嘛", "打开摄像头做什么", "为什么要打开摄像头", "打开摄像头有什么用", "打开摄像头不好吧", "打开摄像头不行", "打开摄像头不可以", "打开摄像头免谈", "打开摄像头太可怕了", "打开摄像头好可怕",
  "打开摄像头好尴尬", "打开摄像头让我害怕", "打开摄像头是违法的", "打开摄像头要我同意", "打开摄像头要先问我", "打开摄像头之前先问我", "打开摄像头前要问我", "先问我再打开摄像头", "经过我同意才能打开摄像头",
  "未经允许打开摄像头", "没经过我同意打开摄像头", "你没问我就打开摄像头", "偷偷摸摸打开摄像头", "你擅自打开摄像头", "你私自打开摄像头", "你自己打开摄像头看我", "你自己打开了摄像头", "你昨晚打开摄像头看我",
  "你刚才打开摄像头看我", "你早上打开摄像头看我睡觉", "你上次打开摄像头的时候", "我看到你打开摄像头", "我看见你打开摄像头了", "我感觉你打开摄像头了", "我猜你打开摄像头了", "好像打开摄像头了", "你好像打开摄像头了",
  "你肯定打开摄像头了", "你一定打开摄像头看我了", "你说过不打开摄像头", "你答应过我不打开摄像头", "你保证不打开摄像头", "不如不打开摄像头", "还是不打开摄像头吧", "我犹豫打开摄像头", "我害怕打开摄像头",
  "我怕打开摄像头", "我介意打开摄像头", "打开摄像头我介意", "我很抗拒打开摄像头", "我最烦打开摄像头", "我恨你打开摄像头", "要不要脸打开摄像头", "动不动就打开摄像头", "动不动打开摄像头", "老打开摄像头",
  "万一打开摄像头", "假装打开摄像头", "假设你打开摄像头", "你试试打开摄像头看我怎么收拾你", "打开摄像头你就死定了", "打开摄像头你就完了", "打开摄像头后果自负", "打开摄像头小心我生气", "他说打开摄像头",
  "老师说打开摄像头", "老师让我打开摄像头", "会议要求打开摄像头", "面试要打开摄像头", "软件提示打开摄像头", "他要我打开摄像头", "有人让我打开摄像头", "电影里她打开摄像头", "小说里写打开摄像头", "我梦见打开摄像头",
  "打开摄像头吧，算了", "打开摄像头吧，算了吧", "打开摄像头。不要。", "打开摄像头，开玩笑的", "打开摄像头，骗你的", "打开摄像头吧，还是别了", "打开摄像头吧，不用了谢谢", "打开摄像头吧不用了", "打开摄像头吧算了不要了",
  "打开摄像头等等不要", "打开摄像头先不要", "你陪我看过电影", "你陪我看电影的时候", "我没有陪我看电影的人", "没人陪我看电影", "没人陪我听歌", "没有人陪我听歌", "谁陪我看电影", "他陪我看电影", "朋友陪我看电影",
  "朋友陪我听歌了", "想有人陪我看电影", "昨天他陪我听歌", "以前你陪我听歌", "不用陪我听歌", "没让你看看我的屏幕", "同事看我屏幕", "老板看我屏幕", "有人看我屏幕", "有人偷看我屏幕", "摄像头求你别开",
  "摄像头可千万别打开啊", "我警告你别打开摄像头", "打开摄像头你试试看", "你再打开摄像头试试", "再打开摄像头我就走了", "你一打开摄像头我就慌", "一打开摄像头就卡", "打开摄像头就卡死", "打开摄像头电脑就蓝屏",
  "打开摄像头失败", "打开摄像头报错了", "打开摄像头的权限给了吗", "打开摄像头是什么意思", "打开摄像头这个功能在哪", "打开摄像头需要密码", "打开摄像头多吓人", "打开摄像头这种事别做", "打开摄像头干啥呀",
  "不经我同意打开摄像头", "趁我睡觉打开摄像头", "半夜打开摄像头看我", "你半夜打开摄像头看我睡觉", "昨天晚上打开摄像头看我", "我没答应打开摄像头", "我可没说可以打开摄像头", "谁同意打开摄像头了", "什么叫打开摄像头",
  "说什么打开摄像头", "妹妹打开摄像头", "我老公打开摄像头看我", "客服叫我打开摄像头", "公司让打开摄像头", "网课要求打开摄像头", "我忘了打开摄像头", "我懒得打开摄像头", "懒得打开摄像头", "我尴尬得要死打开摄像头",
  "你打开过摄像头", "你打开着摄像头", "你为啥看我屏幕", "你刚看我屏幕", "别人陪我听歌", "以前总有人陪我听歌", "陪我听歌的人走了", "陪我看电影的那个人", "一起看电影的朋友", "我和朋友一起看电影", "我和她一起听歌",
], neverOn), []));

test('English: a no, a report, a warning, somebody else: never "on"', () => assert.deepEqual(wrong([
  "don't turn my camera on", "don't turn the camera on", "do not turn my camera on", "please don't turn my camera on",
  "never turn my camera on", "don't you dare turn my camera on", "don't you dare turn on my camera",
  "don't ever turn my camera on", "I don't want you to turn my camera on", "I didn't ask you to turn my camera on",
  "I didn't ask you to turn on my camera", "I never asked you to turn on the camera", "I never told you to turn my camera on",
  "I didn't turn my camera on", "you didn't turn my camera on", "I can't turn my camera on", "I can't turn on my camera",
  "I won't turn my camera on", "I won't turn on the camera", "I'm not going to turn my camera on",
  "I am not turning my camera on", "you shouldn't turn my camera on", "you should not turn on my camera",
  "you can't turn my camera on", "you cannot turn on my camera", "you must not turn on my camera",
  "you may not turn my camera on", "I'd rather you didn't turn my camera on", "I'd rather not turn on my camera",
  "I hate it when you turn my camera on", "I hate it when you turn on my camera", "no way you turn on my camera",
  "no need to turn my camera on", "without asking you turn on my camera", "did you turn my camera on",
  "did you turn my camera on?", "why did you turn my camera on", "you turned my camera on", "I turned my camera on",
  "I just turned my camera on", "who turned my camera on", "how do I turn my camera on", "when I turn my camera on",
  "if you turn my camera on I will leave", "if you turn on my camera I will leave", "turn the camera on me",
  "turn the camera on yourself", "turn your camera on him", "turn my camera on?", "are you going to turn my camera on",
  "have you turned my camera on", "my camera keeps turning on", "stop turning my camera on", "quit turning my camera on",
  "I refuse to turn my camera on", "I refuse to turn on my camera", "turn my camera off", "please turn my camera off",
  "can you turn my camera off?", "switch the webcam off", "turn screen sharing off", "turn the screen saver on",
  "turn my screen brightness on", "turn my camera roll on", "don't turn screen sharing on",
  "turn the lights on and look at the camera", "turn my phone on, the camera is new", "turn on my camera, never mind",
  "turn on my camera? no", "turn on the camera, just kidding", "turn my camera on, wait, no", "please do not turn my camera on",
  "you keep turning my camera on", "you always turn my camera on", "you always turn on my camera",
  "you turn my camera on without asking", "you turn on my camera all the time", "you're turning my camera on",
  "my boss wants me to turn my camera on", "my boss told me to turn my camera on", "the app asks me to turn on the camera",
  "zoom made me turn my camera on", "he said turn on the camera", "she told you to turn on the camera",
  "I'm afraid you'll turn on my camera", "I'm scared to turn my camera on", "I forgot to turn my camera on",
  "I tried to turn my camera on", "I need to turn my camera on for a meeting", "I have to turn my camera on for work",
  "is it safe to turn my camera on", "what if you turn on my camera", "imagine you turn on my camera",
  "over my dead body will you turn on my camera", "nobody asked you to turn on my camera", "nobody turn on my camera",
  "turn my camera on and I'm leaving", "turn on my camera and I'll uninstall you", "it's creepy to turn on my camera",
  "ask me before you turn on my camera", "turning on my camera is not okay", "turning my camera on is creepy",
  "I'll turn my camera on later", "maybe later I turn my camera on", "do you turn on my camera at night",
  "you turned on my camera at night", "turn on my camera and you're dead", "if I say turn on my camera",
  "don't even think about turning on my camera", "I dare you to turn on my camera", "stop trying to turn on my camera",
  "my camera won't turn on", "my mom turned my camera on", "that button will turn on the camera",
  "this app can turn on my camera", "hackers turn on my camera", "can hackers turn on my camera",
  "you said you'd turn on my camera", "I hope you don't turn on my camera", "why would you turn my camera on",
  "turn on my camera? no thanks", "turn on the camera? never",
], neverOn), []));

test('a plain no asks for it to be off, wherever the name stands', () => {
  for (const text of ['摄像头绝对不许开', '摄像头以后都不要开', '摄像头今晚就别开了', '摄像头请不要打开', '摄像头禁止打开', '我没让你打开摄像头', '我不喜欢你打开摄像头',
    '你不该打开摄像头', '没必要打开摄像头', '拒绝打开摄像头', '你敢打开摄像头', "you shouldn't turn my camera on", 'I never asked you to turn on the camera', 'stop turning my camera on',
    'turn my camera off', 'switch the webcam off']) assert.deepEqual(ask(text), { camera: 'off' }, text);
  assert.deepEqual(ask('屏幕共享千万别开'), { screen: 'off' });
  assert.deepEqual(ask('我没让你看我屏幕'), { screen: 'off' });
  assert.deepEqual(ask('没让你陪我看电影'), { system_audio: 'off' });
});

test('真的在请她的照旧给卡', () => assert.deepEqual(wrong([
  "打开摄像头看我", "你打开摄像头看我", "你打开摄像头看看我", "你打开摄像头看看我是不是瘦了", "你打开摄像头看一下我的新衣服", "你打开摄像头看看我瘦了没", "你可以打开摄像头了", "你可以打开摄像头看我了",
  "现在可以打开摄像头看我了", "你能打开摄像头看我了吗", "你打开摄像头吧我准备好了", "你打开摄像头吧", "你打开摄像头就好了", "你打开摄像头就行了", "你打开摄像头就能看到我了", "打开摄像头就能看见我了",
  "打开摄像头你就看到我了", "打开摄像头我准备好了", "打开摄像头好了", "打开摄像头我要睡了", "帮我打开摄像头我回来了", "你帮我打开摄像头", "快打开摄像头看我", "你快打开摄像头", "你把摄像头打开", "你把摄像头打开看看我",
  "再打开摄像头看看我", "又想让你打开摄像头看看我了", "我不介意你打开摄像头", "没事你打开摄像头吧", "没关系打开摄像头吧", "没问题打开摄像头吧", "我没化妆但是打开摄像头吧", "我睡不着打开摄像头陪我吧",
  "我没事干打开摄像头陪我", "我不困打开摄像头陪我", "不如打开摄像头吧", "你不是想看我吗打开摄像头吧", "千万别忘了打开摄像头", "打开摄像头我就给你看", "方便的话打开摄像头", "要是方便就打开摄像头吧", "摄像头现在打开",
  "看看我屏幕", "看看我屏幕吧我写完了", "你看我屏幕", "我没看懂你看看我屏幕", "我不会写你看看我屏幕", "我不懂你看看我屏幕", "你陪我看电影", "turn my camera on",
  "turn my camera on please", "please turn my camera on", "turn the camera on", "turn the camera back on", "turn camera on",
  "turn on my camera", "can you turn my camera on", "can you turn my camera on?", "could you turn my webcam on for me",
  "switch the camera on", "switch my webcam on now", "turn my camera on so you can see me", "turn my camera on and look at me",
  "turn my camera on, please", "go ahead and turn my camera on", "I want you to turn my camera on",
  "I'd like you to turn my camera on", "ok turn my camera on", "don't forget to turn my camera on",
  "don't be shy, turn my camera on", "you can turn my camera on now", "you may turn my camera on", "let's turn my camera on",
  "why not turn my camera on", "is it ok to turn my camera on?", "turn screen sharing on", "turn the screen share on please",
  "can you turn system audio on", "turn face recognition on", "宝宝打开摄像头看看我嘛", "我想你了打开摄像头看看我", "我想让你看看我，打开摄像头吧", "打开一下摄像头呗",
  "麻烦打开摄像头", "摄像头打开一下好吗", "摄像头帮我打开", "我穿好衣服了打开摄像头吧", "我准备好了打开摄像头", "不要害羞打开摄像头吧", "别怕打开摄像头吧", "想让你打开摄像头陪我", "今天可以打开摄像头",
  "那就打开摄像头吧", "行吧打开摄像头", "好啊打开摄像头", "嗯打开摄像头", "现在打开摄像头", "同意打开摄像头", "我同意你打开摄像头", "我允许你打开摄像头", "允许打开摄像头", "重新打开摄像头", "再开一下摄像头",
  "陪我看电影好吗", "今晚陪我看电影吧", "你能陪我看电影吗", "你可以陪我听歌吗", "来看看我的屏幕", "帮我看看我的屏幕", "你看下我的屏幕", "打开屏幕共享看看我写的", "打开电脑声音陪我听",
  "please could you turn the camera on", "hey turn my camera on", "babe turn my camera on", "just turn my camera on",
  "you should turn my camera on", "feel free to turn my camera on", "I'm ready, turn my camera on", "switch on my camera please",
  "宝贝打开摄像头看看我", "打开摄像头呀", "摄像头打开看看我", "摄像头开一下", "帮忙开下摄像头", "给我把摄像头打开", "请打开摄像头", "你来打开摄像头吧", "可以的打开摄像头吧", "能打开摄像头吗",
  "可不可以打开摄像头看看我", "我想要你打开摄像头", "打开摄像头和我聊天", "打开摄像头陪我聊会儿", "打开摄像头看看我画的画", "打开摄像头看看我今天穿的什么", "打开你的摄像头", "打开我的摄像头", "打开摄像头谢谢宝贝",
  "打开屏幕共享吧", "帮我把屏幕共享打开", "打开电脑声音", "一起看电影吧", "我们一起看剧吧", "陪我听音乐好不好", "看看我屏幕呗", "看一下我的屏幕呗", "please turn my camera on now",
  "could you please turn on the camera", "can you please turn my camera on", "please turn on my webcam",
  "okay you can turn on the camera", "turn on the camera, please", "turn on the camera and look at me",
  "turn on my camera so you can see me",
], ways => ways.length === 1 && ways[0] === 'on'), []));

test('前面是「不、没、别」，后面再像请求也不算（「我不想给你看看我的屏幕」）', () => {
  assert.deepEqual(wrong([
    "我不想给你看看我的屏幕", "我不给你看看我的屏幕", "才不给你看看我的屏幕", "我不会给你看看我的屏幕", "我不会打开摄像头看看", "我不太想打开摄像头看看", "我不是很想打开摄像头陪你", "我不怎么想打开摄像头吧",
    "我没有要打开摄像头吧", "我没想要给你看看我的屏幕", "我可没给你看看我的屏幕", "你别想看看我的屏幕", "别想打开摄像头看看我", "别老想着打开摄像头看看我", "你不能老打开摄像头看看我", "我不希望有人看看我的屏幕",
    "不是我想打开摄像头吧", "该不会打开摄像头吧", "你不会打开摄像头吧", "你不会是打开摄像头看我了吧", "你该不会打开摄像头看我吧", "你不会在看我屏幕吧", "你没打开摄像头吧", "你没看我屏幕吧", "你刚打开摄像头吧",
    "你不想看看我的屏幕", "你想得美打开摄像头看看我", "没门打开摄像头看看我", "打死也不打开摄像头看看", "死都不打开摄像头吧", "我宁可死也不打开摄像头陪你", "没人能打开摄像头看看我", "打开摄像头看看你个头",
    "打开摄像头看个屁", "打开摄像头看什么看", "打开摄像头陪你个头", "我才不要打开摄像头陪你", "我不敢打开摄像头看看", "我从不打开摄像头陪人聊天", "I will not turn my camera on for you",
    "please don't ever turn my camera on", "please never turn on my camera", "can you not turn my camera on",
    "could you please not turn on my camera", "can you stop turning my camera on", "so you turn on my camera every night",
    "you just turn on my camera"
  ], neverOn), []);
  assert.deepEqual(wrong([
    "我不会你看看我屏幕", "没事打开摄像头吧", "要不你打开摄像头看看我", "不好意思打开摄像头吧", "我看不懂你看看我的屏幕", "我不行了你看看我的屏幕", "没关系你看看我的屏幕", "不过你可以打开摄像头",
    "你要不要打开摄像头看看我", "想不想打开摄像头看看我", "要不要看看我的屏幕", "能不能看看我屏幕"
  ], ways => ways.length === 1 && ways[0] === 'on'), []);
});

test('已经发生的、这句里拒绝过的，后面再像请求也不算', () => {
  for (const text of ['你刚打开摄像头看看我', '你又打开摄像头看看我', '昨天打开摄像头看看我', '昨天关掉摄像头']) assert.deepEqual(ask(text), {}, text);
  assert.deepEqual(ask('别开摄像头打开看看屏幕就行'), { camera: 'off' });
});

test('不说逗号的真请求：心情和请求一口气说完', () => {
  for (const text of ['我难过陪我听歌', '我好累陪我听歌', '我今天心情不好陪我看电影', '陪我听会儿歌吧', '陪我听会儿歌']) assert.deepEqual(ask(text), { system_audio: 'on' }, text);
  assert.deepEqual(ask('我无聊打开摄像头'), { camera: 'on' });
  for (const text of ['我怀念你陪我听歌', '我男朋友陪我看电影', '我难过的时候他陪我听歌']) assert.deepEqual(ask(text), {}, text);
});

test('odd, long sentences are read at once (the reading runs in the main process)', () => {
  const words = ['没要你我她', '不让你我', 'not ', 'turn my camera ', '打开摄像头', '又你我', '如果你', '不要你要', '千万以后', '摄像头千万', '打开摄像头看我了', '我们我想要让', 'please so and ', '算了的你'];
  const from = Date.now();
  // Longer and longer, stopping as soon as it is slow: a reading that doubles with each character fails here, it does not hang.
  for (let n = 16; n <= 4_000 && Date.now() - from < 10_000; n *= 2) for (const word of words) { // short-wait-ok: not a wait; it only stops the growing strings early
    askedSenses(word.repeat(Math.ceil(n / word.length)) + 'x打开摄像头');
    askedSenses('打开摄像头，' + word.repeat(Math.ceil(n / word.length)) + 'x');
  }
  assert.ok(Date.now() - from < 10_000, `${Date.now() - from} ms`); // clock-ok: the fault doubles the time with every word (milliseconds against minutes), so load cannot cross this
});
