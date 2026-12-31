// A line that is only something Claude Code itself put around the user's words is not hers (docs/claude/2026-12-22-envelope-words.md).
// The four recorded faults are here with made-up names and addresses; every case runs through the real reply pipeline in several cuts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { envelopeLine, ReplyEnvelope, type EnvelopeOptions } from '../electron/brain/reply-envelope';
import type { EnvelopeValues } from '../electron/brain/envelope-values';

const NOW = new Date(2026, 11, 22, 10).getTime(), SIZES = [1, 2, 3, 5, 13, 1000];
/** A made-up computer and login. */
const VALUES: EnvelopeValues = { address: 'sam.lee@example.com', folder: 'C:\\Users\\someone\\AppData\\Local\\Temp\\claude-chat', platform: 'win32', systemNames: ['Windows 11 Pro', 'Windows_NT'], systemVersion: '10.0.28000', userName: 'sam' };
interface Case { chinese?: boolean; user?: string; tail?: boolean; speakers?: string[]; values?: Partial<EnvelopeValues> }
function play(raw: string, size: number, { chinese = true, user = '你好呀', tail = true, speakers = [], values = {} }: Case = {}) {
  const pieces: string[] = [];
  const protocol = new MoodReplyProtocol(text => { pieces.push(text); }, { settingProposal: { instruction: null }, speakers, chineseChat: chinese, userText: user, now: () => NOW, envelopeValues: { ...VALUES, ...values } });
  const text = tail ? `${raw}\n${protocol.start}{"context":"positive","delta":{"D":1},"reason":"测试","confidence":0.9,"gesture":"none"}${protocol.end}` : raw;
  for (let i = 0; i < text.length; i += size) protocol.push(text.slice(i, i + size));
  protocol.finish();
  return { shown: pieces.join(''), emptied: protocol.emptiedByFilter(), drops: protocol.draftDrops() };
}
const each = (raw: string, options: Case, check: (result: ReturnType<typeof play>, where: string) => void) => {
  for (const size of SIZES) for (const tail of [true, false]) check(play(raw, size, { ...options, tail }), `${raw} / ${size} / ${tail}`);
};

const NOT_HERS = ["Today's date is 2026-12-22.", "Today's date: December 22, 2026.", '2026-12-22', 'December 22, 2026', 'Tuesday, December 22, 2026', '(sam) <sam.lee@example.com>', 'sam.lee@example.com',
  'User email: sam.lee@example.com', 'Copyright (c) 2026 Sam Lee', '© 2026 Sam Lee. All rights reserved.', 'Working directory: C:\\Users\\someone\\AppData\\Local\\Temp\\claude-chat\\session-1',
  'Platform: win32', 'OS Version: Windows 11 Pro 10.0.28000', 'Model: claude-opus-5-6',
  'Sam Lee, sam.lee@example.com', 'Name: Mary Ann Lee, email address: sam.lee@example.com', 'Mr. Sam <sam.lee@example.com>', 'Sam I. Lee, US: sam.lee@example.com', '1. sam.lee@example.com', '"sam.lee@example.com"', '`sam.lee@example.com`',
  '用户邮箱是 sam.lee@example.com', '用户的登录邮箱地址是：sam.lee@example.com。', '# userEmail', 'currentDate', '**gitStatus**', 'currentDate: 2026-12-22',
  'Dec. 22, 2026', 'Date: Dec. 22, 2026', '22 December 2026', 'Tue, Dec 22, 2026'];

test('such a line alone is not her reply, in a Chinese and in an English chat, however it is cut', () => {
  for (const raw of NOT_HERS) for (const chinese of [true, false])
    each(raw, { chinese, user: chinese ? '你好呀' : 'hello there' }, ({ shown, emptied }, where) => { assert.equal(shown, '', where); assert.equal(emptied, true, where); });
});

test('in front of her reply, between its lines or behind it, only that line goes', () => {
  for (const line of NOT_HERS.filter(one => !/^(?:Tue(?:sday)?, )?(?:2026|Dec|22)/.test(one))) {
    each(`${line}\n好呀，我在呢。`, {}, ({ shown }, where) => assert.equal(shown, '好呀，我在呢。', where));
    each(`好呀，我在呢。\n${line}\n你吃饭了吗？`, {}, ({ shown }, where) => assert.equal(shown, '好呀，我在呢。\n你吃饭了吗？', where));
    each(`好呀，我在呢。\n${line}`, {}, ({ shown, emptied }, where) => { assert.equal(shown, '好呀，我在呢。', where); assert.equal(emptied, false, where); });
    each(`${line}\nI missed you today.`, { chinese: false, user: 'hello there' }, ({ shown }, where) => assert.equal(shown, 'I missed you today.', where));
  }
});

test('a form of address in front of the address: the address never shows, and the reply counts as emptied', () => {
  for (const raw of ['小满 (sam) <sam.lee@example.com>', '小满，sam.lee@example.com', '小满sam.lee@example.com', '邮箱：sam.lee@example.com', '工作目录：C:\\Users\\someone\\AppData\\Local\\Temp\\claude-chat\\turn-2'])
    each(raw, {}, ({ shown, emptied }, where) => { assert.equal(shown, /^[\u4e00-\u9fff]+[，：]?/u.exec(raw)![0], where); assert.equal(emptied, true, where); });
  each('Сергей <sam.lee@example.com>', { chinese: false, user: 'привет' }, ({ shown, emptied }, where) => { assert.equal(shown, 'Сергей', where); assert.equal(emptied, true, where); });
  each('Mumi <sam.lee@example.com>', { chinese: false, user: 'hello there', speakers: ['Mumi'] }, ({ shown, emptied }, where) => { assert.equal(shown, 'Mumi ', where); assert.equal(emptied, true, where); });
});

test('a bare date behind her last words is not hers; with more of hers behind it, it stays', () => {
  for (const date of ['Dec. 22, 2026', '2026-12-22']) {
    each(`好呀，我在呢。\n${date}`, {}, ({ shown, emptied }, where) => { assert.equal(shown, '好呀，我在呢。', where); assert.equal(emptied, false, where); });
    each(`给你写了信。\n${date}\n今天下雪了。`, {}, ({ shown }, where) => assert.equal(shown, `给你写了信。\n${date}\n今天下雪了。`, where));
  }
});

test('behind a cut line even one short word of hers is a reply: nothing is said in its place', () => {
  each('小满 <sam.lee@example.com>\n好。', {}, ({ shown, emptied }, where) => { assert.equal(shown, '小满\n好。', where); assert.equal(emptied, false, where); });
});

test('a sentence of hers that names the date, the user or an address stays, byte for byte', () => {
  for (const raw of ['今天是2026年12月22日，冬至刚过呢。', '12月22日', '今天 2026-12-22 我记下来了。', '你的邮箱是 sam.lee@example.com 对吧？', '小满，早呀。', '好', '嗯。\n\n在呢。', '去 GitHub 看看吧', '……', '好 OK', 'C 盘满了吗？', '我用的是 claude-opus-5-6 呀。'])
    each(raw, {}, ({ shown }, where) => assert.equal(shown, raw, where));
  for (const raw of ['It is December 22, 2026, and I still have not wrapped your gift.', 'Today is December 22, 2026.', 'I wrote to sam.lee@example.com for you.', 'Write to sam.lee@example.com for me', 'Sam, good morning.', 'Ah— hi.\nUm... you came back.', 'Good night.', 'Windows are cold in December.', 'Tea?\n\nOr coffee.',
    'December 22, 2026\nDear Sam,\nthe snow came early.', 'Heute ist 2026-12-22.', 'Hoy es December 22, 2026'])
    each(raw, { chinese: false, user: 'hello there' }, ({ shown }, where) => assert.equal(shown, raw, where));
});

test('what the user wrote or asked for is an answer, and code between fences is left alone', () => {
  each('2026-12-22', { user: '今天几号？' }, ({ shown }, where) => assert.equal(shown, '2026-12-22', where));
  each('December 22, 2026', { chinese: false, user: 'What day is it?' }, ({ shown }, where) => assert.equal(shown, 'December 22, 2026', where));
  each('sam.lee@example.com', { user: '把 sam.lee@example.com 再念一遍' }, ({ shown }, where) => assert.equal(shown, 'sam.lee@example.com', where));
  each('好呀，给你：\n```\nCopyright (c) 2026 Sam\n```\n放文件开头就行。', {}, ({ shown }, where) => assert.equal(shown, '好呀，给你：\n```\nCopyright (c) 2026 Sam\n```\n放文件开头就行。', where));
});

// 2026-12-22 review: the gate knew a value by its look and so cut answers of hers. Now only this computer's own values count.
test('what only looks like such a value is hers: other addresses and folders, a system by its name, a day to come', () => {
  for (const [raw, user] of [['Darwin.', '进化论谁提出的？'], ['Windows 11 Pro', '装哪个好？'], ['写给他们就行：\nhelp@shop.example.org\n很快会回的。', '怎么联系他们？'], ['在这儿呢\nC:\\Users\\someone\\Downloads\\a.zip\n打开就好', '下载的东西去哪了？'],
    ['发给 help@shop.example.org', '发给谁？'], ['2026-12-23', '我们约哪一次？'], ['me@example.org', '写给谁？'], ['Best pick: Windows 11 Pro', '装哪个好？']])
    each(raw, { user }, ({ shown }, where) => assert.equal(shown, raw, where));
  for (const [raw, user] of [['Darwin.', 'Who came up with evolution?'], ['December 23, 2026', 'How soon do we meet?'], ['December 22, 2026', 'When did we meet?'], ['Escribe a help@shop.example.org', 'hola'], ['Run cd /home/kim/app', 'how do I get there'], ['Scientist: Darwin', 'who was it']])
    each(raw, { chinese: false, user, values: { platform: 'darwin', systemNames: ['Darwin'], systemVersion: '24.1.0' } }, ({ shown }, where) => assert.equal(shown, raw, where));
});

test('the login\'s address is known whatever it begins with; not known yet, any address counts; a login without one, none', () => {
  for (const address of ['me@example.com', '12345678@qq.example', 'it.you+a@mail.example.com', 'I@example.com']) for (const line of [address, `User: ${address}.`, `Sam Lee <${address}>`])
    each(line, { values: { address } }, ({ shown }, where) => assert.equal(shown, '', where));
  each('someone@example.net', { values: { address: undefined } }, ({ shown }, where) => assert.equal(shown, '', where));
  each('someone@example.net', { values: { address: null } }, ({ shown }, where) => assert.equal(shown, 'someone@example.net', where));
  each('sam.lee@example.com.au', {}, ({ shown }, where) => assert.equal(shown, 'sam.lee@example.com.au', where));
});

test('the outcome is the same however the stream is cut: lines put together from pieces of both kinds, at every cut, with and without names', () => {
  const pieces = ['Sam', 'Lee', ',', '.', ':', ' ', ' ', ' ', ' ', '!', '(', ')', '<', '>', '- ', '`', '"', '~', '…', '—', 'sam.lee@example.com', 'sam.lee', '@', 'help@shop.example.org', 'Dec', 'Dec.', 'December', '22', '22,', '2026', '2026-12-22', '2026-12-2',
    'Tuesday', 'Today is', "Today's date", 'date', 'Email', 'me', 'it', 'you', 'I', 'the snow', 'came early', 'Copyright', '(c)', '©', 'C:\\Users\\someone\\AppData\\Local\\Temp\\claude-chat', 'C:\\Users\\someone', '\\turn-1', 'Windows 11 Pro', 'Windows', '10.0.28000', 'win32', 'claude-opus-5-6',
    '小满', '好', 'Сергей', 'ใจ', '，', '。', '：', '早呀', 'Mumi', 'Coco', 'C', '3', '\n', '\n', '\r\n', '```', '  '];
  let seed = 20261222; const next = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const run = (chunks: string[], options: EnvelopeOptions): string => { const gate = new ReplyEnvelope(options); return chunks.map(chunk => gate.push(chunk)).join('') + gate.finish() + (gate.onlyResidue() ? '|residue' : ''); };
  let cut = 0;
  for (let round = 0; round < 4000; round++) {
    const raw = Array.from({ length: 1 + next(9) }, () => pieces[next(pieces.length)] + (next(3) ? ' '.repeat(next(2)) : '')).join('');
    const options: EnvelopeOptions = { chinese: !!next(2), userText: '你好', now: () => NOW, speakers: [[], ['Mumi'], ['Coco', 'C'], ['小满']][next(4)], values: next(4) ? VALUES : { ...VALUES, address: undefined, folder: 'C:\\Users\\a 小满 Lee\\Temp\\claude-chat' } };
    const whole = run([raw], options);
    if (whole !== raw) cut++;
    assert.equal(run([...raw], options), whole, `${JSON.stringify(raw)} letter by letter`);
    for (let at = 1; at < raw.length; at++) assert.equal(run([raw.slice(0, at), raw.slice(at)], options), whole, `${JSON.stringify(raw)} at ${at}`);
  }
  assert.ok(cut > 200, `${cut} of the lines were not hers`);
});

test('another day is no date of Claude Code\'s', () => {
  for (const day of ['2027-03-01', '2026-12-23', '2026-12-20']) assert.equal(envelopeLine(`Date: ${day}`, { chinese: true, now: () => NOW }), null, day);
  assert.equal(envelopeLine("Today's date is 2026-12-21.", { chinese: true, now: () => NOW }), 'line');
});

test('the name of a part of the context inside a sentence of hers stays', () => {
  for (const raw of ['The currentDate field is wrong, look again!', '那个 currentDate 写错了。', 'update'])
    each(raw, { speakers: ['userEmail'] }, ({ shown }, where) => assert.equal(shown, raw, where));
});

test('the gate by itself: a line about the user is a label however it is cut, a sentence of hers that begins the same way stays', () => {
  const gated = (raw: string, size: number, speakers: string[]) => {
    const gate = new ReplyEnvelope({ chinese: true, userText: '你好呀', speakers, now: () => NOW, values: VALUES });
    let shown = '';
    for (let i = 0; i < raw.length; i += size) shown += gate.push(raw.slice(i, i + size));
    return shown + gate.finish();
  };
  for (const size of SIZES) for (const speakers of [[], ['用'], ['用户']]) {
    for (const raw of ['用户邮箱是 sam.lee@example.com', '用户的登录邮箱地址：sam.lee@example.com']) assert.equal(gated(raw, size, speakers), '', `${raw} / ${size}`);
    for (const raw of ['用心写的。', '用', '用户', '用户名我记着呢。', '用户邮箱这种东西我可不随便念给别人听的，放心。']) assert.equal(gated(raw, size, speakers), raw, `${raw} / ${size}`);
  }
});

test('her first Chinese character is not held', () => {
  const pieces: string[] = [];
  const protocol = new MoodReplyProtocol(text => { pieces.push(text); }, { settingProposal: { instruction: null }, speakers: [], chineseChat: true, userText: '你好' });
  protocol.push('在'); assert.deepEqual(pieces, ['在']);
});

test('counted by shape and length, never by text', () => {
  assert.deepEqual(play('sam.lee@example.com', 1000).drops, [{ kind: 'envelope', chars: 19 }]);
});
