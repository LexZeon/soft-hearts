// A sense card is offered, and she is told the user asked, only when the user's own words ask to switch that sense. A negated
// sentence asks for it to be off (never on); a question about it, a report of something done, and a sentence about another thing
// ("屏幕保护") ask for nothing. docs/claude/2026-12-25-readings-sensewords.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SENSE_PROPOSAL_NOTE, askedSenses, senseAllowance } from '../electron/senses/sense-cards';

const ask = (text: string) => Object.fromEntries([...askedSenses(text)].map(([id, set]) => [id.replace('sense_', ''), [...set].sort().join(',')]));
const table = (name: string, rows: readonly (readonly [string, Record<string, string>])[]) => test(name, () => {
  const wrong = rows.filter(([text, expected]) => JSON.stringify(ask(text)) !== JSON.stringify(expected))
    .map(([text, expected]) => `${text} → ${JSON.stringify(ask(text))}，应为 ${JSON.stringify(expected)}`);
  assert.deepEqual(wrong, []);
});
const on = (id: string, ...texts: string[]) => texts.map(text => [text, { [id]: 'on' }] as const);
const off = (id: string, ...texts: string[]) => texts.map(text => [text, { [id]: 'off' }] as const);
const none = (...texts: string[]) => texts.map(text => [text, {}] as const);

table('中文：真的在请她开', [
  ...on('camera', '帮我开一下摄像头', '把摄像头打开吧', '打开摄像头', '开一下摄像头', '摄像头打开', '能帮我开一下摄像头吗', '可以打开摄像头吗',
    '能不能打开摄像头', '要不要打开摄像头看看我', '打开摄像头好不好', '帮我开一下摄像头？', '别忘了打开摄像头', '我想让你打开摄像头',
    '把摄像头给我开了', '打开摄像头让你看看我', '开个摄像头呗', '摄像头开开吧', '我不想打字了打开摄像头吧', '别不好意思，打开摄像头吧'),
  ...on('screen', '你看看我的屏幕', '看一下我屏幕', '帮我开一下屏幕共享', '打开屏幕共享', '屏幕共享开一下', '看看我屏幕上的代码', '你能看我的屏幕吗'),
  ...on('system_audio', '陪我听歌吧', '一起听歌吗', '陪我看电影好不好', '把电脑声音开一下', '陪我看视频', '我们一起听音乐'),
  ...on('face_check', '帮我打开人脸识别', '打开认脸', '打开认出是不是我的功能'),
]);

table('中文：真的在请她关（否定也算请她关，绝不算请她开）', [
  ...off('camera', '关一下摄像头谢谢', '可以关掉摄像头了吗', '把摄像头关掉', '帮我关一下摄像头', '关了摄像头', '把摄像头关了', '你把摄像头关了', '摄像头关了吧', '别开摄像头', '不要打开摄像头',
    '先别打开摄像头好吗', '我不想打开摄像头', '别把摄像头打开', '摄像头就不要开了', '别偷偷打开摄像头', '能不能别开摄像头', '摄像头不用了'),
  ...off('screen', '屏幕共享关掉', '别看我的屏幕', '不要看我的屏幕', '不要看我的屏幕了', '别再看我屏幕了', '不许看我的屏幕'),
  ...off('system_audio', '别陪我看视频', '不要陪我听歌了', '关掉电脑声音', '电脑声音关掉'),
  ...off('face_check', '不要打开人脸识别', '把认脸关掉'),
]);

table('中文：问句、已经发生的事、别的东西，什么都不请', none(
  '你是不是偷偷打开了摄像头？', '你是不是在看我的屏幕', '有没有打开摄像头', '摄像头开着吗', '摄像头打开了吗', '你开了摄像头？', '打开摄像头了没', '你帮我打开摄像头了吗', '打不开摄像头',
  '你为什么打开摄像头', '怎么打开摄像头', '你为什么不打开摄像头', '我刚刚开了摄像头', '我把摄像头打开了', '我刚才关了摄像头', '他打开了摄像头',
  '已经打开屏幕共享了', '昨天打开过摄像头', '摄像头开了', '我打开了屏幕保护', '打开屏幕保护', '把屏幕亮度关一下', '关掉屏幕保护', '打开相机胶卷',
  '打开摄像头会不会耗电', '我怕你打开摄像头', '你打开摄像头看我了？', '你打开摄像头看了吗',
  '打开屏幕上那个文件', '打开摄像头的时候我很紧张', '别关摄像头', '不要关掉屏幕共享', '别人看我的屏幕', '昨天你陪我看电影了', '我今天换了个新摄像头',
  '关掉朗读，摄像头还好吗', '屏幕好亮', '开吧',
));

table('English: a real ask', [
  ...on('camera', 'turn on the camera', 'please turn on the camera', 'can you turn on the camera?', 'could you enable the webcam for me', 'switch on the camera',
    'enable the camera now', "don't forget to turn on the camera", 'would you turn on the camera so I can show you', 'I want you to turn on the camera'),
  ...on('screen', 'turn on screen sharing', 'please enable screen sharing', 'can you switch on the screen share?', 'enable the screen sharing now'),
  ...on('system_audio', 'turn on system audio', 'please enable system audio', 'could you switch on system audio?'),
  ...on('face_check', 'turn on face recognition', 'please enable the face check', 'can you switch on face check for me'),
  ...off('camera', 'turn off the camera', 'please disable the webcam', "don't turn on the camera", 'don’t turn on the camera', 'do not enable the camera',
    'stop turning on the camera', "I don't want you to turn on the camera", 'never switch on the camera'),
  ...off('screen', 'switch off screen sharing', 'please do not enable screen sharing'),
  ...off('system_audio', 'disable system audio', "don't enable system audio"),
]);

table('English: questions, things already done, other things', none(
  'did you turn on the camera?', 'have you enabled the camera', 'why did you turn on the camera', 'did you secretly switch on the camera', 'is the camera on?',
  'are you going to enable the webcam', 'how do I turn on the camera', 'when did you enable screen sharing', 'who would turn on the camera', 'I turned on the camera',
  'I just turned on the camera', 'you turned on the camera', 'I already enabled screen sharing', 'turn on the screen saver', 'turn off screen brightness',
  'enable the screen time limit', 'open the camera roll and turn on flash', "don't turn off the camera", 'do not disable screen sharing', 'turn on the camera?',
  'my camera is new', 'the screen is bright',
));

// The words after the request say what it is for ("…看看我是不是瘦了", "…吧我刚下班"): a question or a past in them does not
// take the card away.
table('中文：请求后面跟着要看什么、为什么', [
  ...on('camera', '打开摄像头看看我在干嘛', '打开摄像头看我怎么画画', '打开摄像头看看这是什么', '打开摄像头看看我是不是瘦了', '打开摄像头看看谁来了',
    '打开摄像头看看我刚买的衣服', '打开摄像头看看我瘦了没', '把摄像头打开给你看看我刚剪的头发', '打开摄像头认认我是不是我', '我刚下班打开摄像头陪陪我',
    '睡觉之前打开摄像头陪我', '我正在画画打开摄像头看看'),
  ...on('screen', '看看我屏幕上正在写的东西', '看看我的屏幕为什么报错', '看看我的屏幕怎么回事', '看一下我的屏幕是不是卡了', '看看我屏幕上有没有错'),
  ...on('system_audio', '陪我看电影吧我刚下好', '陪我听歌吧我刚下班', '我刚下班陪我听歌吧'),
]);

table('中文：建议和商量也是请她', on('camera', '要不打开摄像头吧', '摄像头可以打开了', '为什么不打开摄像头试试', '开一下摄像头怎么样'));

table('中文：「在……的时候」不许开，是请她关', [
  ...off('camera', '不要在我换衣服的时候打开摄像头', '别趁我睡觉的时候开摄像头'),
  ...off('camera', '你不要趁我不在打开摄像头'),
  ...off('screen', '别在我输密码的时候看我的屏幕', '不许偷看我的屏幕'),
]);

table('English: suggestions and favours', on('camera', 'why not turn on the camera', 'how about you turn on the camera', 'is it ok to turn on the camera?',
  'do me a favor and turn on the camera'));

// "别" about one thing does not switch another off: speech typed or heard often has no comma between the two.
table('中文：同一句里对别的东西说「别／不用」', [
  ['别看屏幕了陪我听歌', { screen: 'off', system_audio: 'on' }],
  ['不用开摄像头陪我听歌就行', { camera: 'off', system_audio: 'on' }],
  ['别开摄像头了打开屏幕共享吧', { camera: 'off', screen: 'on' }],
  ['别开摄像头我电脑声音开着呢', { camera: 'off' }],
  ['别开朗读陪我听歌', { system_audio: 'on' }],
  ...off('camera', '别开那个破摄像头', '摄像头别开了我害羞', '摄像头还是别开了吧'),
  ...off('system_audio', '别开了电脑声音', '电脑声音就别开了'),
  ...off('camera', '摄像头可别开啊求你了', '别开他妈的摄像头', "don't turn on the damn camera"),
]);

test('an odd, long sentence is read at once (the reading runs in the main process)', () => {
  const texts = [(n: number) => '别' + '偷'.repeat(n) + 'x打开摄像头', (n: number) => '别' + '把再再再再'.repeat(n / 4) + 'x打开摄像头',
    (n: number) => '别' + '在时'.repeat(n) + 'x打开摄像头', (n: number) => '刚' + '把你你你你'.repeat(n / 4) + '摄像头', (n: number) => '别' + '老是总是'.repeat(n * 5) + '摄像头'];
  const from = Date.now();
  // Longer and longer, stopping as soon as it is slow: a reading that doubles with each character fails here, it does not hang.
  for (let n = 8; n <= 64 && Date.now() - from < 5_000; n += 4) for (const text of texts) askedSenses(text(n)); // short-wait-ok: not a wait; it only stops the growing strings early
  assert.ok(Date.now() - from < 5_000, `${Date.now() - from} ms`); // clock-ok: the fault doubles the time with every character (milliseconds against minutes), so load cannot cross this
});

test('she is told the user asked only when the user did: nothing for a question or another thing, "off" only for a negated ask', () => {
  const facts = { perception: null, facePhase: 'ready' as const };
  for (const text of ['你是不是偷偷打开了摄像头？', '我刚刚开了摄像头', '我打开了屏幕保护', 'did you turn on the camera?'])
    assert.equal(senseAllowance(text, facts).size, 0, text);
  assert.deepEqual([...senseAllowance('不要看我的屏幕了', facts)], [['sense_screen', ['off']]]);
  assert.deepEqual([...senseAllowance("don't turn on the camera", facts)], [['sense_camera', ['off']]]);
  assert.match(SENSE_PROPOSAL_NOTE, /用户这句话请你开或关/u);
});
