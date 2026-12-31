// Three leftovers of c642's reading group (docs/claude/2026-12-25-night-reading.md): a bracket she never closed, and her
// words all coming at once when a reply opens with a stage direction and the next sentence is slow to sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { speakableText } from '../shared/voice/speakable-text';
import { splitReplySegments } from '../shared/voice/reply-segments';
import { IncrementalReplySegments } from '../shared/voice/incremental-reply-segments';
import { firstCommaCut } from '../shared/voice/first-speech-chunk';
import { BubbleFollow, BUBBLE_FOLLOW_KNOBS } from '../shared/voice/bubble-follow';

const read = (parts: { text: string }[]) => parts.map(part => speakableText(part.text)).filter(Boolean);
const complete = (text: string) => splitReplySegments(text, { complete: true }).map(part => part.text);
const streamed = (chunks: string[]) => {
  const parser = new IncrementalReplySegments();
  const during = chunks.flatMap(chunk => parser.push(chunk).map(part => part.text));
  return { during, after: parser.finish().map(part => part.text) };
};

test('a bracket she never closed hides to the end of its sentence, not of the line', () => {
  assert.equal(speakableText('嗯（小声。其实我挺想你的。今天也是！'), '嗯 其实我挺想你的。今天也是！');
  assert.equal(speakableText('（揉揉眼睛！你回来啦？'), '你回来啦？');
  assert.equal(speakableText('好（点头。嗯（眨眼？走吧。'), '好 嗯 走吧。');
  // Unchanged: the opening half of a direction, and one with no sentence end at all.
  assert.equal(speakableText('（她愣了一下。'), '');
  assert.equal(speakableText('嗯（没有收尾的括号，到行尾都是动作\n这一行照读。'), '嗯\n这一行照读。');
});

test('a mark that can no longer close does not keep the line in one piece', () => {
  assert.deepEqual(complete('（小声。其实我挺想你的。今天也是。'), ['（小声。', '其实我挺想你的。', '今天也是。']);
  assert.deepEqual(complete('*揉眼睛。你回来啦。好呀。'), ['*揉眼睛。', '你回来啦。', '好呀。']);
  assert.deepEqual(read(splitReplySegments('（小声。其实我挺想你的。今天也是。', { complete: true })), ['其实我挺想你的。', '今天也是。']);
  // The paragraph is over (a blank line follows): that is known while the reply still streams.
  assert.deepEqual(splitReplySegments('（小声。其实我挺想你的。\n\n晚安').map(part => part.text), ['（小声。', '其实我挺想你的。', '\n\n晚安']);
  // A star closes on its own line only.
  assert.equal(splitReplySegments('*揉眼睛。你回来啦。\n好呀*').length, 3);
  // A closer further off than any direction she writes is not this mark's.
  assert.ok(splitReplySegments(`（开头。${'很长的话。'.repeat(130)}）`).length > 100);
});

test('a direction that is closed, or may still be, stays whole', () => {
  for (const text of ['（她愣了一下。然后笑了）好呀。', '*揉了揉眼睛。打了个哈欠*好呀。', '（她低下头。看着你。\n笑了）好呀。', '(She smiles. She waits) Fine.'])
    assert.equal(complete(text)[0].includes(text.startsWith('*') ? '哈欠*' : /[)）]/u.exec(text)![0]), true, text);
  // While it streams the closer may still come: nothing is handed out early, and at the end the whole direction is one piece.
  const open = streamed(['（她愣了一下。', '然后看了看你。', '笑了）好呀。', '走吧。']);
  assert.ok(open.during.concat(open.after)[0].startsWith('（她愣了一下。然后看了看你。笑了）'), JSON.stringify(open));
  // Never closed: held while it streams, cut into sentences when the reply is over.
  const lost = streamed(['（小声。', '其实我挺想你的。', '今天也是。']);
  assert.deepEqual(lost.during, []);
  assert.deepEqual(lost.after, ['（小声。', '其实我挺想你的。', '今天也是。']);
  // The comma-first chunk still does not cut inside an open direction.
  assert.equal(firstCommaCut('（她抬起头看着你，').end, null);
});

test('a reply that opens with a direction waits for her first sentence like any first sentence', () => {
  const follow = new BubbleFollow(), k = BUBBLE_FOLLOW_KNOBS;
  follow.begin('a', 0, 'sentence');
  follow.segment('a', 0, 6, 0);
  follow.heard('a', 0, 'skip', 0);
  follow.segment('a', 1, 12, 100);
  follow.segment('a', 2, 20, 100);
  assert.equal(follow.cap('a', 100 + k.nextStallMs), 6, 'not everything at once');
  assert.equal(follow.released, null);
  assert.equal(follow.nextChange(100 + k.nextStallMs), 100 + k.firstStallMs);
  assert.equal(follow.cap('a', 100 + k.firstStallMs), 12, 'then sentence by sentence at the reading rhythm');
  assert.equal(follow.pacedBy('a'), 'synth');
  follow.heard('a', 1, 'start', 100 + k.firstStallMs + 100);
  assert.equal(follow.released, null);
  assert.equal(follow.cap('a', 100 + k.firstStallMs + 200), 12);
});

test('two directions first, the sentence after them written late, and her voice in time: it follows the voice', () => {
  const follow = new BubbleFollow(), k = BUBBLE_FOLLOW_KNOBS;
  follow.begin('a', 0, 'sentence');
  for (const [index, end] of [[0, 4], [1, 8]]) { follow.segment('a', index, end, 0); follow.heard('a', index, 'skip', 0); }
  assert.equal(follow.cap('a', 10_000), 8);
  assert.equal(follow.released, null);
  follow.segment('a', 2, 15, 10_000);
  assert.equal(follow.cap('a', 10_000 + k.nextStallMs + 1), 8);
  follow.heard('a', 2, 'start', 10_000 + k.nextStallMs + 2);
  assert.equal(follow.cap('a', 10_000 + k.nextStallMs + 3), 15);
  assert.equal(follow.pacedBy('a'), null);
});
