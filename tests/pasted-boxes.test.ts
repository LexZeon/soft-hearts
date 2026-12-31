// I-316, third round: the three boxes remember what was pasted or dropped into them, and it reaches the host with the line (real pages and keys:
// tests/helpers/pasted-pages.ts). What arrives is then read by the real chat turn. What comes back or is undone: tests/pasted-boxes-back.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CH, CHAT, LINE, PASTE, box, chat, fails, paste, pastedPages, read, requests, sent, skip, stage, typing, value } from './helpers/pasted-pages';
import { turn } from './helpers/pasted-turn';
import { until } from './helpers/until';

pastedPages();

test('exam line 11, pasted with real keys in the chat box: from the paste to the host, no card on either way', async t => {
  if (skip(t)) return;
  await chat.focus(CHAT); await chat.keyboard.type('Which train gets in first?'); await chat.keyboard.press('Shift+Enter');
  await paste(chat, CHAT, `The local arrives at 8:20.\r\nThe express gets in at 8:05. ${PASTE}`);
  const got = await sent();
  assert.equal(got.text, `Which train gets in first?\nThe local arrives at 8:20.\nThe express gets in at 8:05. ${PASTE}`);
  assert.deepEqual(got.words, [`The local arrives at 8:20.\nThe express gets in at 8:05. ${PASTE}`]);
  const guess = { said: 'turn on the microphone', id: 'voice_input', to: true };
  assert.deepEqual((await turn(got.text, got.marks, { hears: true, guess })).cards, []);
  assert.deepEqual((await turn(got.text, got.marks, { block: { id: 'voice_input', value: true } })).cards, []);
  // The next line, typed: nothing of the paste is left on it.
  await chat.focus(CHAT); await chat.keyboard.type('turn on the microphone');
  const next = await sent();
  assert.deepEqual([next.text, next.marks], ['turn on the microphone', undefined]);
  assert.ok((await turn(next.text, next.marks, { block: { id: 'voice_input', value: true } })).cards.length);
});

test('a drop counts like a paste', async t => {
  if (skip(t)) return;
  const session = await chat.context().newCDPSession(chat), at = (await chat.locator(CHAT).boundingBox())!;
  await chat.focus(CHAT); await chat.keyboard.type('看这句 ');
  const data = { items: [{ mimeType: 'text/plain', data: PASTE }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await session.send('Input.dispatchDragEvent', { type, x: at.x + at.width - 8, y: at.y + at.height / 2, data });
  await until(async () => (await value(chat, CHAT)).includes('microphone'));
  const got = await sent();
  assert.deepEqual(got.words, [PASTE]);
});

test('edited after the paste: what is left of it stays marked, what the user wrote in it is theirs; deleted and brought back by Ctrl+Z it is still a paste', async t => {
  if (skip(t)) return;
  await paste(chat, CHAT, 'one two three');
  for (let n = 0; n < 5; n++) await chat.keyboard.press('ArrowLeft');
  await chat.keyboard.type('mine ');
  await chat.keyboard.press('End'); await chat.keyboard.type(' too');
  let got = await sent();
  assert.deepEqual([got.text, got.words], ['one two mine three too', ['one two ', 'three']]);
  await paste(chat, CHAT, PASTE); await chat.keyboard.press('Control+A'); await chat.keyboard.press('Delete');
  assert.equal(await value(chat, CHAT), '');
  await chat.keyboard.press('Control+Z');
  got = await sent();
  assert.deepEqual([got.text, got.words], [PASTE, [PASTE]]);
  await paste(chat, CHAT, PASTE); await chat.keyboard.press('Control+A'); await chat.keyboard.type('hello');
  got = await sent();
  assert.deepEqual([got.text, got.marks], ['hello', undefined], 'typed over: nothing of the paste is there');
  await paste(chat, CHAT, PASTE); await chat.keyboard.press('Control+A'); await chat.keyboard.press('Control+V'); // the same words over the same words
  got = await sent();
  assert.deepEqual([got.text, got.words], [PASTE, [PASTE]]);
  await chat.focus(CHAT); await chat.keyboard.type('Assistant, '); await chat.keyboard.press('Control+A'); await chat.keyboard.press('Control+V');
  got = await sent();
  assert.deepEqual([got.text, got.words], [PASTE, [PASTE]], 'a paste that begins as the typed words did is a paste from its first letter');
  await chat.focus(CHAT); await chat.keyboard.type('Assistant, x'); await chat.keyboard.press('Home'); await chat.keyboard.press('Shift+End'); await chat.keyboard.press('Shift+ArrowLeft'); await chat.keyboard.press('Control+V');
  got = await sent();
  assert.deepEqual([got.text, got.words], [`${PASTE}x`, [PASTE]], 'and with a typed letter left behind it');
});

test('a line that did not go out comes back to its box with its marks, in front of what was typed meanwhile', async t => {
  if (skip(t)) return;
  await chat.focus(CHAT); await chat.keyboard.type('读一下 '); await paste(chat, CHAT, PASTE);
  fails.next = true;
  assert.equal(await chat.evaluate(() => (window as never as { send(): Promise<string> }).send()), 'host-refused');
  assert.equal(await value(chat, CHAT), `读一下 ${PASTE}`);
  await chat.focus(CHAT); await chat.keyboard.press('Control+End'); await chat.keyboard.type(' 谢谢');
  const got = await sent();
  assert.deepEqual([got.text, got.words], [`读一下 ${PASTE} 谢谢`, [PASTE]]);
});

test('typed while the line was on its way: the line comes back before it with its marks', async t => {
  if (skip(t)) return;
  await paste(chat, CHAT, PASTE);
  let release!: () => void;
  fails.held = new Promise(resolve => { release = resolve; }); fails.next = true;
  const going = chat.evaluate(() => (window as never as { send(): Promise<string> }).send());
  await until(async () => !fails.next && await value(chat, CHAT) === '');
  await chat.focus(CHAT); await chat.keyboard.type('thanks');
  release(); fails.held = null;
  assert.equal(await going, 'host-refused');
  assert.equal(await value(chat, CHAT), `${PASTE}\nthanks`);
  const got = await sent();
  assert.deepEqual([got.text, got.words], [`${PASTE}\nthanks`, [PASTE]]);
});

test('a local control (「停」 while she reads) carries the marks too: the host decides whether it is one', async t => {
  if (skip(t)) return;
  await paste(chat, CHAT, '停止朗读');
  const count = requests.length;
  assert.equal(await chat.evaluate(() => (window as never as { send(): Promise<string> }).send()), 'sent');
  assert.equal(requests.length, count + 1);
  assert.deepEqual([read().text, read().words], ['停止朗读', ['停止朗读']]);
  await chat.evaluate(() => (window as never as { free(): void }).free());
});

test('her full-screen box: a paste there reaches the host through the control window, whose own draft keeps its marks', async t => {
  if (skip(t)) return;
  await chat.focus(CHAT); await chat.keyboard.type('草稿 '); await paste(chat, CHAT, 'a pasted draft');
  await box.focus(LINE); await box.keyboard.type(' 翻译 '); await paste(box, LINE, PASTE);
  const count = requests.length;
  await box.keyboard.press('Enter');
  await until(() => requests.length > count);
  assert.deepEqual([read().text, read().words], [`翻译 ${PASTE}`, [PASTE]]);
  await until(async () => await value(chat, CHAT) !== '' && await value(box, LINE) === '');
  const own = await sent();
  assert.deepEqual([own.text, own.words], ['草稿 a pasted draft', ['a pasted draft']]);
});

test('her full-screen box: a line that comes back is in the box with its marks, and a half line stays with the one it was written to', async t => {
  if (skip(t)) return;
  await box.focus(LINE); await box.keyboard.type('念 '); await paste(box, LINE, PASTE);
  fails.next = true;
  await box.keyboard.press('Enter');
  await until(async () => /没发出去/u.test(await box.textContent('#hint') ?? ''));
  assert.equal(await value(box, LINE), `念 ${PASTE}`);
  let count = requests.length;
  await box.keyboard.press('Enter'); await until(() => requests.length > count);
  assert.deepEqual([read().text, read().words], [`念 ${PASTE}`, [PASTE]]);
  await until(async () => await value(box, LINE) === '');
  // A line the host brings back (it had left the box): its marks come with it, and those of what stands there stay.
  await box.focus(LINE); await box.keyboard.type('and '); await paste(box, LINE, 'more');
  await box.evaluate(([channel, value]) => (window as never as { emit(c: string, v: unknown): void }).emit(channel as string, value), [CH.open, { language: 'zh-CN', text: '念 abc', hint: '没发出去', pasted: [[2, 5]], who: 'main' }] as const);
  await until(async () => (await value(box, LINE)).length > 9);
  const sentNow = requests.length;
  await box.keyboard.press('Enter'); await until(() => requests.length > sentNow);
  assert.deepEqual([read().text, read().words], ['念 abc and more', ['abc', 'more']]);
  await until(async () => await value(box, LINE) === '');
  // Pasted behind a line that is still on its way: that one goes, the rest stays and is still a paste.
  let release!: () => void;
  fails.held = new Promise(resolve => { release = resolve; });
  await box.focus(LINE); await box.keyboard.type('one'); await box.keyboard.press('Enter'); await paste(box, LINE, ' two');
  assert.equal(await value(box, LINE), 'one two');
  release(); fails.held = null;
  await until(async () => await value(box, LINE) === ' two');
  const rest = requests.length;
  await box.keyboard.type('!'); await box.keyboard.press('Enter'); await until(() => requests.length > rest);
  assert.deepEqual([read().text, read().words], ['two!', ['two']]);
  await until(async () => await value(box, LINE) === '');
  // Half a line for her; the box turns to another and back.
  const click = () => typing.click({ kind: 'click', part: 'head', side: null, head: null } as never);
  click(); await until(() => stage.open);
  await box.focus(LINE); await paste(box, LINE, 'half');
  stage.to = 'b'; click(); await until(async () => await value(box, LINE) === '');
  await box.keyboard.type('mine');
  stage.to = null; click(); await until(async () => await value(box, LINE) === 'half');
  count = requests.length;
  await box.focus(LINE); await box.keyboard.press('End'); await box.keyboard.type('!'); await box.keyboard.press('Enter'); await until(() => requests.length > count);
  assert.deepEqual([read().text, read().words], ['half!', ['half']]);
});
