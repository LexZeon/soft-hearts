// 2026-12-01, a voice call with Mumi (docs/claude/2026-12-01-context-echo.md): the user said one line and her whole reply was
// "、Today's date: December 1, 2026." (16 output tokens). The draft guard let it through, so it was shown and read aloud in English.
// Two shapes were missing: punctuation that never begins a reply ("、", "，"), and a line of Claude Code's own context ("Today's
// date: …") as a note to itself in a Chinese chat. A reply that is nothing else now takes the emptied-reply path (her own short line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { isChineseChatNote } from '../electron/brain/reply-draft-guard';
import { CONTEXT_ECHO } from '../electron/brain/reply-self-note';

const DATE_LINE = "Today's date: December 1, 2026.";

function play(raw: string, size: number, chineseChat = true) {
  const pieces: string[] = [];
  const protocol = new MoodReplyProtocol(text => { pieces.push(text); }, { settingProposal: { instruction: null }, speakers: [], chineseChat });
  const text = `${raw}\n${protocol.start}{"context":"positive","delta":{"D":1},"reason":"测试","confidence":0.9,"gesture":"upbeat"}${protocol.end}`;
  for (let i = 0; i < text.length; i += size) protocol.push(text.slice(i, i + size));
  protocol.finish();
  return { shown: pieces.join(''), emptied: protocol.emptiedByFilter() };
}
const SIZES = [1, 3, 7, 1000];

test('the recorded reply (a stray 、 and the date line) is cut whole and counts as emptied, however it streams', () => {
  for (const size of SIZES) {
    const { shown, emptied } = play(`、${DATE_LINE}`, size);
    assert.equal(shown, '', `size ${size}`);
    assert.equal(emptied, true, `size ${size}`);
  }
});

test('the date line in front of her reply goes; the reply stays byte for byte', () => {
  const reply = '好、好呀！\n唔。。。那、那我等你。';
  for (const lead of [DATE_LINE, `、${DATE_LINE}`, 'Today’s date: December 1, 2026.', "Today's date is 2026-12-01.", 'Current date: 2026-12-01', 'The date has changed. Today is December 2, 2026.'])
    for (const size of SIZES) assert.equal(play(`${lead}\n${reply}`, size).shown, reply, `${lead} / ${size}`);
});

test('a reply never begins with 、: that character alone is dropped', () => {
  for (const size of SIZES) assert.equal(play('、在呢。', size).shown, '在呢。');
});

test('ordinary English and stuttered Chinese are untouched', () => {
  for (const raw of ['Today is a good day! 嘿嘿', 'Good night～ 明天见', '两、两个？！', '唔。。。行、行吧。', 'Today, I want to stay with you.'])
    for (const size of SIZES) assert.equal(play(raw, size).shown, raw, `${raw} / ${size}`);
});

test('an English chat: the draft guard leaves the shape alone; only the last gate cuts it, and only for today (2026-12-22, reply-envelope.ts)', () => {
  // DATE_LINE names another day than the clock's, so it is no value of Claude Code's now; tests/reply-envelope.test.ts has today's.
  assert.equal(play(DATE_LINE, 1000, false).shown, DATE_LINE);
});

test('the shape names only the context line, not a sentence about today', () => {
  assert.ok(CONTEXT_ECHO.test(DATE_LINE));
  assert.ok(isChineseChatNote(DATE_LINE, false));
  for (const line of ['Today is your day!', 'Today date night?', 'Current mood: happy', 'The date was fun.'])
    assert.equal(CONTEXT_ECHO.test(line), false, line);
});
