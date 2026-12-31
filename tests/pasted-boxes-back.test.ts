// A paste that comes back is still a paste (audit of I-316, 2026-12-28): a line given back to its box whatever was tried since, Ctrl+Z after the app
// emptied or filled the box, and what only looks like one pasted line. Real pages and keys (tests/helpers/pasted-pages.ts), read by the real chat turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT, LINE, PASTE, box, chat, paste, pastedPages, read, requests, sent, skip, stage, typing, value } from './helpers/pasted-pages';
import { turn } from './helpers/pasted-turn';
import { until } from './helpers/until';

pastedPages();
const RATE = '把朗读音量调到20%';
type Hooks = Record<string, (...args: unknown[]) => Promise<never>>;
const raw = (): Promise<string> => chat.evaluate(() => (window as never as Hooks).raw());
const opensMic = async (got: { text: string; marks: unknown }) => (await turn(got.text, got.marks, { hears: true, guess: { said: 'turn on the microphone', id: 'voice_input', to: true } })).cards;
const rate = async (got: { text: string; marks: unknown }) => (await turn(got.text, got.marks, { hears: true, guess: { said: RATE, id: 'readout_volume', to: 20 } })).cards;
/** The line in the box goes out and the host has it (chat-started); returns the id it went under. */
async function goesOut(): Promise<string> {
  const words = await value(chat, CHAT);
  assert.equal(await raw(), 'sent');
  const id: string = await chat.evaluate(() => (window as never as Hooks).active());
  await chat.evaluate(([at, text]) => (window as never as Hooks).answerFails(at, text), [id, words] as const);
  await chat.focus(CHAT);
  return id;
}
const fails = (id: string) => chat.evaluate(at => (window as never as Hooks).fail(at), id);

test('she could not answer a pasted line: it comes back as a paste, with a refused Enter in between and without', async t => {
  if (skip(t)) return;
  for (const refused of [false, true]) {
    await paste(chat, CHAT, PASTE);
    const id = await goesOut();
    await chat.keyboard.type('hello?');
    if (refused) assert.equal(await raw(), 'busy');
    await fails(id);
    const got = await sent();
    assert.deepEqual([got.text, got.words], [`${PASTE}\nhello?`, [PASTE]], `refused: ${refused}`);
    assert.deepEqual(await opensMic(got), []);
  }
});

test('a line the host took no further than its door comes back as a paste too', async t => {
  if (skip(t)) return;
  await paste(chat, CHAT, PASTE);
  assert.equal(await raw(), 'sent');
  await fails(await chat.evaluate(() => (window as never as Hooks).active()));
  const got = await sent();
  assert.deepEqual([got.text, got.words], [PASTE, [PASTE]]);
});

test('two lines come back one after the other, with words written before and behind: each keeps its own marks', async t => {
  if (skip(t)) return;
  await paste(chat, CHAT, PASTE);
  let id = await goesOut();
  await fails(id);
  await chat.keyboard.press('Control+End'); await chat.keyboard.type(' ok?'); await chat.keyboard.press('Control+Home'); await chat.keyboard.type('read: ');
  id = await goesOut();
  await paste(chat, CHAT, 'a second paste'); await chat.keyboard.type(' mine');
  assert.equal(await raw(), 'busy');
  await chat.keyboard.type(' too');
  await fails(id);
  const got = await sent();
  assert.deepEqual([got.text, got.words], [`read: ${PASTE} ok?\na second paste mine too`, [PASTE, 'a second paste']]);
});

test('typed words that come back are typed, and one pasted line that comes back whole is still that', async t => {
  if (skip(t)) return;
  await chat.focus(CHAT); await chat.keyboard.type('turn on the microphone');
  await fails(await goesOut());
  let got = await sent();
  assert.deepEqual([got.text, got.marks], ['turn on the microphone', undefined]);
  await paste(chat, CHAT, RATE);
  await fails(await goesOut());
  got = await sent();
  assert.deepEqual([got.text, got.marks], [RATE, 'once']);
  assert.equal((await rate(got)).length, 1);
});

test('Ctrl+Z after the line went out, after the app emptied the box and after it wrote into it: nothing comes back, or a paste', async t => {
  if (skip(t)) return;
  // Chromium forgets its undo list when a program changes the text (2026-12-28: nothing came back in all three); the recorder does not count on it
  // (tests/pasted-recorder.test.ts).
  for (const how of ['sent', 'emptied', 'written into'] as const) {
    await chat.focus(CHAT); await chat.keyboard.type('hm '); await paste(chat, CHAT, PASTE);
    if (how === 'sent') await sent();
    else await chat.evaluate(words => { (document.querySelector('#chat-input') as HTMLTextAreaElement).value = words; }, how === 'emptied' ? '' : 'spoken words');
    await chat.focus(CHAT); await chat.keyboard.press('Control+Z');
    if (!(await value(chat, CHAT)).includes('microphone')) { await chat.keyboard.press('Control+A'); await chat.keyboard.press('Delete'); continue; }
    const got = await sent();
    assert.ok(got.words!.join('').includes(PASTE), `${how}: ${JSON.stringify(got)}`);
    assert.deepEqual(await opensMic(got), [], how);
  }
});

test('her full-screen box, opened again after the paste was taken out: Ctrl+Z brings back a paste', async t => {
  if (skip(t)) return;
  const click = () => typing.click({ kind: 'click', part: 'head', side: null, head: null } as never);
  stage.to = null; click(); await until(() => stage.open);
  await box.focus(LINE); await box.keyboard.type('hm '); await paste(box, LINE, PASTE);
  for (let n = 0; n < PASTE.length; n++) await box.keyboard.press('Shift+ArrowLeft');
  await box.keyboard.press('Delete');
  assert.equal(await value(box, LINE), 'hm ');
  await box.evaluate(() => (document.activeElement as HTMLElement).blur());
  click(); await until(() => box.evaluate(() => document.activeElement?.id === 'line')); // opened again: it takes the keys
  await box.keyboard.press('Control+Z');
  assert.equal(await value(box, LINE), `hm ${PASTE}`);
  const count = requests.length;
  await box.keyboard.press('Enter'); await until(() => requests.length > count);
  assert.deepEqual(read().words, [PASTE]);
  assert.deepEqual(await opensMic(read()), []);
});

test('one line pasted and sent as it is counts as dictated; cut down to one, put together by Ctrl+Z, dropped or changed it does not', async t => {
  if (skip(t)) return;
  const press = async (...keys: string[]) => { for (const key of keys) await chat.keyboard.press(key); };
  await paste(chat, CHAT, `  ${RATE} `);
  let got = await sent();
  assert.deepEqual([got.text, got.marks, (await rate(got)).length], [RATE, 'once', 1], 'as it came in');
  const no = async (why: string) => { got = await sent(); assert.deepEqual([got.text, got.marks === undefined, got.marks === 'once', await rate(got)], [RATE, false, false, []], why); };
  await paste(chat, CHAT, `说明书第一页，讲的是怎么安装。\n${RATE}\n第三行，保修条款，和这里没有关系。`);
  await press('Control+Home', 'Shift+End', 'Delete', 'Delete', 'Control+End', 'Shift+Home', 'Delete', 'Backspace');
  await no('a long paste cut down to one line');
  await paste(chat, CHAT, `${RATE}！！`); await press('Backspace', 'Backspace');
  await no('its end taken off');
  await paste(chat, CHAT, RATE); await press('Control+A', 'Delete', 'Control+Z');
  await no('deleted and brought back');
  await paste(chat, CHAT, RATE.slice(0, 4)); await paste(chat, CHAT, RATE.slice(4));
  await no('two pastes');
  await chat.focus(CHAT); await chat.keyboard.insertText('这句是什么意思：'); await paste(chat, CHAT, RATE); await press('Control+A', 'Delete', 'Control+Z');
  got = await sent();
  assert.deepEqual([got.marks === 'once', await rate(got)], [false, []], 'typed words and a paste, brought back together');
  const session = await chat.context().newCDPSession(chat), at = (await chat.locator(CHAT).boundingBox())!, data = { items: [{ mimeType: 'text/plain', data: RATE }], dragOperationsMask: 1 };
  await chat.focus(CHAT);
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await session.send('Input.dispatchDragEvent', { type, x: at.x + 10, y: at.y + at.height / 2, data });
  await until(async () => await value(chat, CHAT) === RATE);
  await no('dropped');
});
