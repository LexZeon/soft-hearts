// An action between single stars stays in one piece wherever she puts it (docs/claude/2026-12-26-star-actions.md). The trial of f25fe70bf showed
// "我在呢，*晃了晃脚*要不要先喝口水。*伸了个懒腰*" as "…喝口水。*" and "伸了个懒腰*": after a comma the opening star was not seen, so the closing one was taken for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitReplySegments } from '../shared/voice/reply-segments';
import { IncrementalReplySegments } from '../shared/voice/incremental-reply-segments';
import { speakableText } from '../shared/voice/speakable-text';

const cut = (text: string) => splitReplySegments(text).map(segment => segment.text.trim());
const streamed = (text: string) => {
  const parser = new IncrementalReplySegments(), out = [...text].flatMap(part => parser.push(part));
  return [...out, ...parser.finish()].map(segment => segment.text.trim());
};
const stars = (text: string) => (text.match(/\*/gu) ?? []).length;

test('an action after a comma, a wave, an emoji, a colon or kana is one piece, and so is the one after it', () => {
  const expected: [string, string[]][] = [
    ['我在呢，*晃了晃脚*要不要先喝口水。*伸了个懒腰*', ['我在呢，*晃了晃脚*要不要先喝口水。', '*伸了个懒腰*']],
    ['好呀～*眨眨眼*真的？*笑*走吧。', ['好呀～*眨眨眼*真的？', '*笑*走吧。']],
    ['好呀😊*眨眨眼*真的？*笑*走吧。', ['好呀😊*眨眨眼*真的？', '*笑*走吧。']],
    ['她小声说：*低下头。又抬起来。*嗯。好。', ['她小声说：*低下头。又抬起来。*', '嗯。', '好。']],
    ['ねえ、*にっこり。手を振る。*行こう。うん。', ['ねえ、*にっこり。手を振る。*', '行こう。', 'うん。']],
    ['そうだね*にっこり*行こう。*手を振る*', ['そうだね*にっこり*行こう。', '*手を振る*']],
    ['OK*笑了笑*好呀。再见。', ['OK*笑了笑*好呀。', '再见。']],
    ['OK*…小声*好呀。再见。', ['OK*…小声*好呀。', '再见。']],
    ['好呀*😊*真的吗？嗯。', ['好呀*😊*真的吗？', '嗯。']],
    ['好呀，*（小声）*真的吗？嗯。', ['好呀，*（小声）*真的吗？', '嗯。']],
  ];
  for (const [text, pieces] of expected) {
    assert.deepEqual(cut(text), pieces);
    assert.deepEqual(streamed(text), pieces, 'as it arrives, one character at a time');
  }
});

test('a star that opens no action holds nothing: a product, a masked word, a kiss', () => {
  for (const [text, pieces] of [
    ['2*x 和 3*y。然后呢？好。', ['2*x 和 3*y。', '然后呢？', '好。']],
    ['What the f*ck. You f*ck. Ok.', ['What the f*ck.', 'You f*ck.', 'Ok.']],
    ['亲一下:*Mua. 好的。再见。', ['亲一下:*Mua.', '好的。', '再见。']],
    ['5 * 3 等于 15。对吧？', ['5 * 3 等于 15。', '对吧？']],
  ] as [string, string[]][]) assert.deepEqual(cut(text), pieces);
});

test('whatever stands before an action, no piece holds half of one, no letter is lost and none of it is spoken', () => {
  const actions = ['晃了晃脚', '伸了个懒腰。又坐好', '…小声', '～哼', '「嗯」了一声', '😊', '（笑）', 'にっこり。手を振る', '把头埋进臂弯里。'];
  const words = ['我在呢', '要不要先喝口水', '真的吗', 'OK', 'そうだね', '好呀', '7 点了', '对吧😊', '知道啦~'];
  const marks = ['，', '。', '、', '；', '：', '！', '？', '～', '~', '—', '……', ', ', '. ', '', ' ', '😳', '」', '♪', '/', '-'];
  let checked = 0;
  for (const action of actions) for (const word of words) for (const mark of marks) for (const next of [words[(checked + 3) % words.length]!, '']) {
    const text = `${word}${mark}*${action}*${next}。${words[checked % words.length]}${marks[checked % marks.length]}*${actions[checked % actions.length]}*`;
    checked++;
    for (const pieces of [splitReplySegments(text).map(segment => segment.text), [...streamed(text)]]) {
      for (const piece of pieces) assert.equal(stars(piece) % 2, 0, `half an action in ${JSON.stringify(piece)} of ${JSON.stringify(text)}`);
      for (const piece of pieces) assert.doesNotMatch(speakableText(piece), /懒腰|晃了|臂弯|手を振る/u, `read aloud: ${JSON.stringify(text)}`);
    }
    assert.equal(splitReplySegments(text).map(segment => segment.text).join(''), text);
  }
  assert.equal(checked, actions.length * words.length * marks.length * 2);
});
