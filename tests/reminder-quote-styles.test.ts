// Round 8 of the reminder cancel work (Codex T-1704/T-1709): the same sentence must mean the same thing whatever quote style the user types.
// Rounds 1-7 read the message twice (double quotes only, then every style as an extra veto) and the first reading won, so a quoted cancel in
// ‘…’ or '…' cancelled the OLD reminder while the same sentence in “…” created the new one. One guard over every style catches that whole class.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

/** Every quote style a user can type. The second item of each pair is what closes the quotation. */
const STYLES: readonly (readonly [string, string])[] = [['「', '」'], ['『', '』'], ['“', '”'], ['"', '"'], ['‘', '’'], ["'", "'"]];
const NOW = Date.UTC(2026, 0, 3, 12);
const TEN = NOW + 10 * 60_000;
const QUOTE_MARKS = /[「」『』“”"‘’']/gu;
const fill = (template: string, [open, close]: readonly [string, string]) => template.replace(/«/gu, open).replace(/»/gu, close);
const shape = (r: ReturnType<typeof parseReminderRequest>) =>
  r === null ? 'null' : r.kind === 'cancel' ? 'cancel' : r.kind === 'set' ? `set:${r.dueAt - NOW}:${r.what.replace(QUOTE_MARKS, '')}` : `unclear:${r.what.replace(QUOTE_MARKS, '')}`;
const SET10 = (what: string) => `set:${TEN - NOW}:${what}`;

/** Round 1-7 shapes plus the Codex T-1704/T-1709 ones; « » stands for whichever quote style is under test. */
const CASES: readonly (readonly [string, string])[] = [
  ['«取快递不用提醒了»，十分钟后提醒我收衣服', SET10('收衣服')],            // T-1709 Q1: the bug
  ['十分钟后提醒我收衣服，«取快递不用提醒了»', SET10('收衣服')],
  ['«取快递不用提醒了»，收衣服不用提醒了。', 'cancel'],                      // a real cancel outside the quote
  ['«取快递不用提醒了»，不用提醒了。', 'cancel'],
  ['«取快递不用提醒了»，喝茶不用提醒了。', 'cancel'],
  ['«取快递»不用提醒了', 'cancel'],                                        // a quoted name only
  ['«取快递不用提醒了»', 'null'],                                          // nothing outside the quote
  ['请翻译«取消提醒»', 'null'],
  ['十分钟后提醒我«取消提醒»', 'null'],
  ['«两分钟后取消提醒»，十分钟后提醒我收衣服', SET10('收衣服')],          // the inner time is not the outer one
  ['«两分钟后取消提醒»，提醒我收衣服', 'unclear:收衣服'],
  ['十分钟后提醒我«提醒我早点睡»', SET10('提醒我早点睡')],                 // a quoted command is what to remind
  ['«妈妈说要下雨»十分钟后提醒我收衣服', SET10('收衣服')],
  ['«翻译»十分钟后提醒我取件', SET10('取件')],
  ["«don't remind me», remind me in 10 minutes to call mom", SET10('call mom')],
  ['remind me in 10 minutes to call mom, «cancel the reminder»', SET10('call mom')],
  ["Please translate «don't remind me»", 'null'],
  ['他说：«取快递不用提醒了»，十分钟后提醒我收衣服', 'null'],
  // Round 9 (DeepSeek c605): a quoted negated trigger is a cancel phrase like "取消提醒", never content and never a command that acts.
  ['十分钟后提醒我«不用提醒我»', 'null'],
  ['十分钟后提醒我收衣服，«别叫我»', SET10('收衣服')],
  ['«不用提醒我»，十分钟后提醒我收衣服', SET10('收衣服')],
  ['«别提醒我»', 'null'],
  ['十分钟后提醒我收衣服，取快递不用提醒了»', SET10('收衣服')],   // a lone closing mark closes only its own clause (round 9)               // a reported lead-in outside still vetoes
];

test('the same sentence gives the same outcome in every quote style', () => {
  for (const [template, expected] of CASES) {
    for (const style of STYLES) {
      const text = fill(template, style);
      assert.equal(shape(parseReminderRequest(text, NOW)), expected, text);
    }
  }
});

test('word apostrophes are not quotes', () => {
  assert.equal(shape(parseReminderRequest("Don't remind me.", NOW)), 'cancel');
  assert.equal(shape(parseReminderRequest('Don’t remind me.', NOW)), 'cancel');
  assert.equal(shape(parseReminderRequest("I'll be late, remind me in 10 minutes to call mom, don't forget", NOW)), SET10('call mom, dont forget'));
  assert.equal(shape(parseReminderRequest('I’ll be late, remind me in 10 minutes to call mom', NOW)), SET10('call mom'));
});

async function setup() {
  const start = NOW, w = { s: 0 };
  const clock = () => start + w.s * 1000, characterId = () => 'sample';
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  const alarms = new HerAlarms({ store, characterId, clock, on: () => true });
  const host: MomentHost = new MomentHost({
    clock, characterId, localMinute: () => 840, state: new MomentStateStore(() => null), alarms, reminders: store,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true,
    presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => start, nightKey: () => '', restUsed: () => false,
    unbound: () => ({ unbound: true, fullscreen: false }),
    askSpeech() { const claim = host.claims({ kind: 'speech', id: 'cue-' + w.s }); claim?.put('inner'); return !!claim; },
  });
  return { host, store, w, whats: () => store.waiting('sample').map(item => item.what).sort() };
}

test('end to end, every quote style: a quoted cancel never cancels the old reminder, and the new one is written (T-1704 Q1/Q2)', async () => {
  for (const style of STYLES) {
    for (const [first, second, text, left] of [
      ['取快递', '收衣服', '«取快递不用提醒了»，十分钟后提醒我收衣服', ['取快递', '收衣服', '收衣服']],
      ['收衣服', '取快递', '«收衣服不用提醒了»，十分钟后提醒我取快递', ['取快递', '取快递', '收衣服']],
      ['取快递', '收衣服', '«取快递不用提醒了»，收衣服不用提醒了。', ['取快递']],
      ['取快递', '收衣服', '«取快递不用提醒了»', ['取快递', '收衣服']],
    ] as const) {
      const { host, w, whats } = await setup();
      host.chatTurn(`四分钟后提醒我${first}`); w.s = 10;
      host.chatTurn(`二十分钟后提醒我${second}`); w.s = 20;
      host.chatTurn(fill(text, style));
      assert.deepEqual(whats(), [...left].sort(), fill(text, style));
    }
  }
});

// Invariant: a message that gives X as the content of a NEW reminder never cancels X, whichever way X sits in the sentence or is quoted.
test('naming X as the content of a new reminder never cancels X', async () => {
  const forms = [
    '十分钟后提醒我«X»', '十分钟后提醒我X', '«X不用提醒了»，十分钟后提醒我X', '十分钟后提醒我X，«X不用提醒了»', '«X»，十分钟后提醒我X',
  ];
  for (const style of STYLES) {
    for (const form of forms) {
      const text = fill(form.replace(/X/gu, '取快递'), style);
      const { host, w, whats } = await setup();
      host.chatTurn('四分钟后提醒我取快递'); w.s = 10;
      host.chatTurn('二十分钟后提醒我收衣服'); w.s = 20;
      host.chatTurn(text);
      const after = whats();
      assert.ok(after.filter(x => x === '取快递').length >= 1 && after.includes('收衣服'), `${text}: ${after.join(',')}`);
    }
  }
});

// T-1704 "half a quote": a quote mark with no partner keeps the conservative round 7 rule in every style. A cancel after it is never acted on
// (nothing written, nothing asked), a new reminder is still written. The root fix did not change this; the list is pinned so it is a choice.
test('a half quote never lets a cancel act, in any style, and still lets a new reminder be written', () => {
  for (const [open, close] of STYLES) {
    for (const text of [
      `请把${open}取快递的提醒取消`, `${open}取快递不用提醒了。`, `${open}已取件。收衣服不用提醒了。`,
      `取快递不用提醒了。备注已完成${close}`,
    ]) assert.equal(shape(parseReminderRequest(text, NOW)), 'null', text);
    assert.equal(shape(parseReminderRequest(`${open}十分钟后提醒我取件`, NOW)), SET10('取件'), open);
  }
});

// Round 10 (Codex T-1746): a closing mark with no opener, in every style. The straight " and ' cannot tell an opener from a closer, and used to be
// read as an opener whenever a letter came later, so "取快递不用提醒了\"，十分钟后提醒我关窗" cancelled the old reminder and lost the new one while the ” version did not.
const CLOSERS = ['」', '』', '”', '"', '’', "'"];
/** « stands for the lone closer. The English lines only use closers that cannot be an apostrophe after a letter. */
const LONE_ZH: readonly (readonly [string, string])[] = [
  ['取快递不用提醒了»，十分钟后提醒我关窗', SET10('关窗')],
  ['十分钟后提醒我关窗，取快递不用提醒了»', SET10('关窗')],
  ['取快递不用提醒了»，收衣服不用提醒了。', 'cancel'],
  ['取快递不用提醒了»', 'null'],
];
const LONE_EN: readonly (readonly [string, string])[] = [
  ['cancel the reminder», remind me in 10 minutes to close the window', SET10('close the window')],
  ['remind me in 10 minutes to close the window, cancel the reminder»', SET10('close the window')],
  ['cancel the reminder» to pick up the parcel, remind me in 10 minutes to close the window', SET10('close the window')],
];
const ENGLISH_SAFE = ['”', '"', '」', '』'];

test('a lone closing mark gives the same outcome in every style (T-1746)', () => {
  for (const closer of CLOSERS) {
    for (const [template, expected] of LONE_ZH) assert.equal(shape(parseReminderRequest(template.replace('»', closer), NOW)), expected, template.replace('»', closer));
  }
  for (const closer of ENGLISH_SAFE) {
    for (const [template, expected] of LONE_EN) assert.equal(shape(parseReminderRequest(template.replace('»', closer), NOW)), expected, template.replace('»', closer));
  }
});

test('end to end: a lone closer next to a cancel keeps the old reminders and adds the new one (T-1746)', async () => {
  for (const closer of CLOSERS) {
    const { host, w, whats } = await setup();
    host.chatTurn('四分钟后提醒我取快递'); w.s = 10;
    host.chatTurn('二十分钟后提醒我收衣服'); w.s = 20;
    host.chatTurn(`取快递不用提醒了${closer}，十分钟后提醒我关窗`);
    assert.deepEqual(whats(), ['取快递', '关窗', '收衣服'].sort(), closer);
  }
});

// Invariant 2 (T-1746): a cancel clause sitting next to a quote mark never acts when the same message asks for a reminder, wherever the mark is.
test('a cancel next to a quote mark never acts when the message also asks for a reminder', () => {
  const cancel = '取快递不用提醒了', create = '十分钟后提醒我关窗';
  const english = ['cancel the reminder', 'remind me in 10 minutes to close the window'];
  for (const [a, b] of [[cancel, create], english]) {
    for (const mark of [...QUOTE_MARKS.source.slice(1, -1)]) {
      for (const joiner of ['，', ', ', '。', '']) {
        for (const text of [
          `${a}${mark}${joiner}${b}`, `${a}${joiner}${mark}${b}`, `${b}${joiner}${a}${mark}`, `${b}${joiner}${mark}${a}`,
          `${mark}${a}${joiner}${b}`, `${a}${joiner}${b}${mark}`, // exactly one mark each: two of a kind pair up, which rounds 1-9 cover
         
        ]) {
          // The only alternatives are: the new reminder, or nothing. Never a cancel.
          const kind = parseReminderRequest(text, NOW)?.kind ?? 'null';
          // A single straight or curly apostrophe after a letter is a word, so the English lines skip those marks (no cancel is promised there).
          if (/^[A-Za-z]/u.test(a) && (mark === "'" || mark === '’')) continue;
          assert.notEqual(kind, 'cancel', text);
        }
      }
    }
  }
});
