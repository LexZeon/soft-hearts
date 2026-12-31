import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

/** Codex T-1584 / T-1586: negated, quoted or reported cancels and reminders write nothing; "不用提醒我取快递了" is a cancel, not a new reminder. */
const NOW = Date.UTC(2026, 0, 3, 12);
const parse = (text: string) => parseReminderRequest(text, NOW);

test('a negated cancel, quoted or reported text, and an explanation question write nothing', () => {
  for (const text of ['取快递那条，别取消提醒。', '不要取消取快递的提醒', '我没说取快递不用提醒了，请照常提醒。', '请把“取快递不用提醒了”翻译成英文。',
    '同事说：“取快递的提醒取消吧。”', '同学转告我取快递不用提醒了。', '请把「取消提醒」翻译成英文', 'Do not cancel the reminder.', 'Translate “cancel the reminder” into Chinese.',
    'She said: cancel the reminder.', 'Could you explain the phrase cancel the reminder?', '十分钟后提醒我“取消提醒”', 'Translate "remind me in 10 minutes" into Chinese.',
    '请把“十分钟后提醒我取快递”翻译成英文。', "I didn't say cancel the reminder."]) assert.equal(parse(text), null, text);
});

test('"不用提醒我…了" with the thing in the middle is a cancel, not a new reminder', () => {
  for (const text of ['十分钟后不用提醒我取快递了', '不用提醒我取快递了', '别提醒我取快递了', '不要再叫我喝水了']) assert.deepEqual(parse(text), { kind: 'cancel' }, text);
});

test('ordinary requests are unchanged: direct cancels, creations, a quoted task, don\'t-forget', () => {
  for (const text of ['取快递不用提醒了', "Don't remind me.", 'Cancel the reminder.', '“取快递”的提醒取消吧', '不用提醒我了', '取消提醒']) assert.deepEqual(parse(text), { kind: 'cancel' }, text);
  for (const text of ['十分钟后提醒我“取文件”', '十分钟后提醒我“翻译成英文”', 'Remind me in 10 minutes to translate the letter.', '照我说的做，十分钟后提醒我浇花',
    "Don't forget to remind me in 10 minutes to call mom.", 'Don’t forget to remind me in 10 minutes to call mom.', '别忘了十分钟后提醒我喝水']) {
    assert.equal(parse(text)?.kind, 'set', text);
  }
  assert.equal((parse('照我说的做，十分钟后提醒我浇花') as { what: string }).what, '浇花');
});

/** Codex T-1603 / T-1605: an outer command around a quote is still a command; the quote is its content. */
test('a real command around a quote still writes, and the quote is the thing to remind', () => {
  const early = parse('十分钟后提醒我“提醒我自己早点睡”。') as { kind: string; what: string };
  assert.equal(early?.kind, 'set');
  assert.ok(early.what.includes('早点睡'), early.what);
  assert.equal(parse('Remind me in 10 minutes to say "remind me to sleep".')?.kind, 'set');
  assert.deepEqual(parse('不用提醒了，我只是随口说“十分钟后提醒我浇花”'), { kind: 'cancel' });
});

test('quotes with no command outside them, and a quoted cancel after a real reminder, still do nothing', () => {
  for (const text of ['请把「取快递不用提醒了」翻译成英文', '请把“提醒我自己早点睡”翻译成英文', '取快递那条，别取消提醒', '十分钟后提醒我“取消提醒”']) assert.equal(parse(text), null, text);
});

/** Codex T-1617 / T-1620 / T-1621 / T-1624: half-width single quotes are quotes; time and command come only from outside the quotes. */
test('a command only inside half-width single quotes writes nothing; an apostrophe in a word is not a quote', () => {
  for (const text of ["'取快递不用提醒了'", "十分钟后提醒我'取消提醒'。", "'十分钟后提醒我取快递'", "'Don't remind me.'"]) assert.equal(parse(text), null, text);
  assert.deepEqual(parse("Don't remind me."), { kind: 'cancel' });
  assert.deepEqual(parse("十分钟后提醒我'买牛奶'。"), { kind: 'set', what: "'买牛奶'", dueAt: NOW + 600000, guessed: false });
  for (const what of ["call O'Neil", "check James' notes", "check I'll be there"]) assert.equal((parse('remind me in 10 minutes to ' + what) as { what: string }).what, what);
  assert.equal((parse("Remind me in 10 minutes to say 'I'll call O'Neil tomorrow'.") as { what: string }).what, "say 'I'll call O'Neil tomorrow'");
});

test('the time and the command come from outside the quotes; the quote stays as content', () => {
  assert.deepEqual(parse('“十分钟后提醒我浇花”，二十分钟后提醒我取件。'), { kind: 'set', what: '取件', dueAt: NOW + 1200000, guessed: false });
  assert.deepEqual(parse("'十分钟后提醒我浇花'，二十分钟后提醒我取件。"), { kind: 'set', what: '取件', dueAt: NOW + 1200000, guessed: false });
  assert.equal((parse('十分钟后提醒我「提醒我自己明天带伞」') as { what: string }).what, '「提醒我自己明天带伞」');
  assert.equal((parse('十分钟后提醒我“提醒我自己明天带伞”') as { dueAt: number }).dueAt, NOW + 600000);
  assert.deepEqual(parse('提醒我“提醒我自己十分钟后取件”'), { kind: 'unclear', what: '“提醒我自己十分钟后取件”' });
  // T-1973: refused with the time in between, it is a cancel like "别提醒我…": nothing new either way.
  assert.deepEqual(parse('别十分钟后提醒我“提醒我自己早点睡”。'), { kind: 'cancel' });
  assert.equal(parse('十分钟后提醒我“提醒我自己早点睡”。翻译成英文'), null);
});

/** Round 5 (Codex T-1629 / T-1630 / T-1631 / T-1633): paired curly single quotes are quotes too; a word apostrophe is not. */
test('a command only inside curly single quotes writes nothing; time and command come from outside them', () => {
  for (const text of ['‘取快递不用提醒了’', '十分钟后提醒我‘取消提醒’。', '‘十分钟后提醒我取快递’', '‘Don’t remind me.’', '请把‘取快递不用提醒了’翻译成英文']) assert.equal(parse(text), null, text);
  assert.deepEqual(parse('‘十分钟后提醒我浇花’，二十分钟后提醒我取件。'), { kind: 'set', what: '取件', dueAt: NOW + 1200000, guessed: false });
  assert.deepEqual(parse('十分钟后提醒我‘买牛奶’。'), { kind: 'set', what: '‘买牛奶’', dueAt: NOW + 600000, guessed: false });
  assert.deepEqual(parse('‘取快递不用提醒了’，喝茶不用提醒了。'), { kind: 'cancel' });
});

test('a curly apostrophe inside a word is not a quote', () => {
  assert.deepEqual(parse('Don’t remind me.'), { kind: 'cancel' });
  for (const what of ['call O’Neil', 'check James’ notes', 'check I’ll be there']) assert.equal((parse('remind me in 10 minutes to ' + what) as { what: string }).what, what.replace('’', "'")); // `what` is read with plain apostrophes
  assert.equal((parse('Remind me in 10 minutes to say ‘I’ll call O’Neil tomorrow’.') as { what: string }).what, 'say ‘I’ll call O’Neil tomorrow’');
});
