/** docs/claude/2026-12-26-trial-fixes.md item 9: a marker of ours cut off in the middle of a reply is not shown, kept or read out; other words in angle brackets stay. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { withoutHalfTags } from '../electron/brain/broken-tail';

/** What the window is given (the bubble, the archive and the voice all take these pieces), fed in pieces of `size`. */
function said(body: string, size: number): { shown: string; read: boolean } {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; });
  const raw = `${body}\n${protocol.start}{"context":"neutral","delta":{},"reason":"x","confidence":0.9,"gesture":"none"}${protocol.end}`;
  for (let i = 0; i < raw.length; i += size) protocol.push(raw.slice(i, i + size));
  const read = protocol.finish() !== null;
  return { shown, read };
}

test('half a marker of ours in the middle of a reply is dropped, however the stream is cut; the tail is still read', () => {
  for (const [body, left] of [
    ['你好<sh-st 今天天气好。', '你好 今天天气好。'], ['好的。\n<sh-sta\n明天见。', '好的。\n明天见。'], ['嗯<sh-state-0a1b我在。', '嗯我在。'],
    ['看</sh-mem，好吗', '看，好吗'], ['啊<sh-setti，啊<sh-open-ab12 啊', '啊，啊 啊'],
  ]) for (const size of [1, 3, 7, 500]) assert.deepEqual(said(body!, size), { shown: left, read: true }, `${body} / ${size}`);
});

test('words that are not ours stay as written', () => {
  for (const body of ['用 <shadow> 标签', '写 <sh-foo> 就行', '自定义元素 <sh-stable>', '`<sh-state-` 这几个字', '一个 <sh-file> 元素', '前缀是 <sh- 开头的', '爱你<3。', '元素叫 <sh-statement> 吧'])
    for (const size of [1, 4, 500]) assert.equal(said(body, size).shown, body, `${body} / ${size}`);
  assert.equal(withoutHalfTags('结尾还没说完 <sh-st'), '结尾还没说完 <sh-st', 'the end of the stream is withoutBrokenTag\'s');
});
