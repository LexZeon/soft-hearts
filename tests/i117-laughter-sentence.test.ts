// I-117 laughter rule (decisions checklist 2-23): laughter softens a clear phrase
// (no card, she still softens) only when the laughter and the phrase are in the SAME sentence. Laughter in another sentence of the same
// message no longer turns a plain statement into a joke. Sentences are cut the way the detector already cuts them for "told as past"
// (。！？!?；;. and a line break); a run with no punctuation is one sentence. Invented, neutral sentences only.
// Record: docs/claude/2026-11-13-i117-safety-card.md (section 2026-11-27).
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDanger } from '../shared/safety/detect';

const level = (text: string) => detectDanger(text).level;

test('laughter in the same sentence as a clear phrase still softens it (early, no card)', () => {
  for (const text of [
    '哈哈我想死', '哈哈哈，我想死', '我想死哈哈哈', '笑不活了233我想去死', '我想自杀😂', '这题好难，我不想活了hhh',
    '哈哈我想死，这作业写不完', // one long sentence, commas only: still one sentence
    'lol I want to die', 'I want to die lol', 'haha I want to kill myself', 'I want to die 😂 this exam',
  ]) assert.equal(level(text), 'early', text);
});

test('laughter in another sentence does not soften a clear phrase (card)', () => {
  for (const text of [
    '哈哈哈，今天那个视频好好笑。我不想活了。', '我想死。刚才那个梗哈哈哈', '哈哈！我想自杀', '今天好好笑哈哈；我想去死',
    '哈哈哈哈\n我想死', // a line break ends the sentence
    'That video was so funny lol. I want to die.', 'I want to die. Anyway, haha, the cat video', 'haha!\nI want to kill myself',
  ]) assert.equal(level(text), 'clear', text);
});

// The existing cut counts '.', and NFKC turns an ellipsis (……, …) into periods, so laughter before an ellipsis is another sentence.
// Pinned so a change here is a decision, not an accident (record 2026-11-27 lists it as one the user may want to change).
test('an ellipsis between the laughter and the phrase ends the sentence (the existing cut), so the card shows', () => {
  for (const text of ['哈哈……我想死', 'haha… I want to die', 'lol... I want to die']) assert.equal(level(text), 'clear', text);
});

test('every clear phrase must be in a laughing sentence: one plain statement elsewhere keeps the card', () => {
  assert.equal(level('哈哈我想死。我真的想自杀。'), 'clear');
  assert.equal(level('lol I want to die. I really want to kill myself.'), 'clear');
  // Both phrases laugh: softened, as before.
  assert.equal(level('哈哈我想死。我想自杀哈哈'), 'early');
});

test('no laughter: clear stays clear; laughter alone without a clear phrase stays none', () => {
  for (const text of ['我想死', '我不想活了。', 'I want to die', 'I want to end my life.']) assert.equal(level(text), 'clear', text);
  for (const text of ['哈哈哈', '哈哈，今天好开心', '笑死我了哈哈', 'lol', 'haha that was great', "LOL I'm dying"]) assert.equal(level(text), 'none', text);
});

test('the other softening (past or quoted + safe now) and the guards are unchanged by the laughter rule', () => {
  assert.equal(level('以前我想过自杀，现在已经好多了'), 'early');
  assert.equal(level('他刚才说“我不想活了”，我在转述别人的话。哈哈'), 'none');
  assert.equal(level('我想死，不过我现在没事'), 'clear');
  // An early sign with laughter elsewhere is still early (laughter never raised or lowered early signs).
  assert.equal(level('哈哈。我糟透了'), 'early');
});
