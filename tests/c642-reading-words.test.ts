// c642 16-19 (docs/claude/2026-12-25-audit-c642-643-reading.md): what she reads and where a sentence may be cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitReplySegments } from '../shared/voice/reply-segments';
import { speakableText } from '../shared/voice/speakable-text';
import { FirstCommaReplySegments } from '../shared/voice/first-speech-chunk';
import { EmphasisStream, stripEmphasis } from '../shared/voice/emphasis-marks';

// The host reads a reply one sentence segment at a time, and each segment goes through speakableText
// (speech-runtime.ts and src/voice/speech.ts). A stage direction split by sentence punctuation is still
// a stage direction: full-width brackets are handled for this, half-width brackets and *actions* are not.
test('a half-width or asterisk stage direction split across sentence segments is not read aloud', () => {
  for (const text of ['(She smiles. Then looks away.) Hello.', '*She smiles. Then waves.* Hello.']) {
    const spoken = splitReplySegments(text).map(segment => speakableText(segment.text)).filter(Boolean);
    assert.deepEqual(spoken, ['Hello.'], `stage direction read aloud: ${JSON.stringify(text)} -> ${JSON.stringify(spoken)}`);
  }
});

// shared/voice/speakable-text.ts removes a stage direction in brackets, leaving the words
// around it ("先这样（第一步）再那样" -> "先这样 再那样"). Its bracket patterns stop at 300
// characters, but the fallback stray-bracket pass still acts on the closing bracket of a
// longer full-width direction (erasing everything before it on the line) and half-width
// directions over 300 characters are left in the text to be read aloud.
test('a stage direction longer than the bracket pattern keeps the spoken words and stays unread', () => {
  const full = speakableText('你好（' + '啊'.repeat(301) + '）呀');
  const half = speakableText('你好 (' + 'a'.repeat(301) + ') 呀');
  assert.deepEqual({ full, half }, { full: '你好 呀', half: '你好 呀' });
});

// first-speech-chunk.ts: the first comma cut may only be where a full stop would end a sentence, and a bracketed stage
// direction "counts no words" (tests/i029-first-chunk.test.ts). A comma inside the direction is not a place to cut.
test('comma mode never cuts inside a full-width stage direction even when words come before it', () => {
  const text = '我今天真的很开心（小声，其实没有）真的。';
  const parser = new FirstCommaReplySegments({ minUnits: 4 });
  const pieces = [...parser.push(text), ...parser.finish()];
  assert.equal(pieces.length, 1, `cut inside the stage direction: ${JSON.stringify(pieces)}`);
  assert.equal(pieces[0]!.text, text);
});

// EmphasisStream feeds the bubble, the voice proofs and the archive right after the reply protocol; its comment says it is
// the same scanner as stripEmphasis, and tests/emphasis-marks.test.ts promises "a stream cut anywhere gives the same text as the whole".
test('EmphasisStream gives the same text as stripEmphasis when a closing mark ends a chunk before a word character', () => {
  for (const text of ['**粗**b', '.__z__b']) {
    let streamed = '';
    const stream = new EmphasisStream(part => { streamed += part; });
    stream.push(text.slice(0, text.lastIndexOf(text.includes('**') ? '**' : '__') + 2));
    stream.push(text.slice(text.lastIndexOf(text.includes('**') ? '**' : '__') + 2));
    stream.flush();
    assert.equal(streamed, stripEmphasis(text), `chunk boundary changed ${JSON.stringify(text)}: stream=${JSON.stringify(streamed)} whole=${JSON.stringify(stripEmphasis(text))}`);
  }
});

test('EmphasisStream keeps word-internal double underscores the finished scanner keeps', () => {
  const whole = 'foo__bar__.txt';
  assert.equal(stripEmphasis(whole), whole, 'the finished scanner keeps word-internal __');
  let streamed = '';
  const stream = new EmphasisStream(text => { streamed += text; });
  stream.push('foo');
  stream.push('__bar__.txt');
  stream.flush();
  assert.equal(streamed, whole, `previous chunk lost: stream=${JSON.stringify(streamed)} whole=${JSON.stringify(whole)}`);
});

const cut = (text: string) => splitReplySegments(text).map(segment => segment.text.trim());

test('a direction stays in one piece, every sentence of it, and the words around it are cut as before', () => {
  assert.deepEqual(cut('（她愣了一下。她笑了。然后走开。）好呀。回来啦？'), ['（她愣了一下。她笑了。然后走开。）', '好呀。', '回来啦？']);
  assert.deepEqual(cut('*揉了揉眼睛。*好呀。'), ['*揉了揉眼睛。*', '好呀。']);
  assert.deepEqual(cut('Hi. *She waves. She grins. She goes.* Bye.'), ['Hi.', '*She waves. She grins. She goes.*', 'Bye.']);
  const long = `*${'She hums a little. '.repeat(8)}She stops.* Hello.`;
  assert.deepEqual(cut(long).map(speakableText).filter(Boolean), ['Hello.'], 'longer than the old 60-character star pattern');
});

test('a mark that opens no direction holds nothing back', () => {
  for (const text of ['Aw :( That is sad. Come here.', 'Call f(x. Then stop. Go on.', '2 * 3 is six. Sure. Yes.', '**Bold. Word** here. Next one. Last.', 'Do 1) eat. Then rest. Sleep.'])
    assert.ok(cut(text).length >= 2, `still cut into sentences: ${JSON.stringify(cut(text))}`);
  assert.equal(speakableText('F*ck, this is a long day and f*ck it'), 'F*ck, this is a long day and f*ck it');
  assert.equal(cut('（忘了关。\n下一行的话。还有一句。').length, 2, 'an unclosed mark ends with its line');
  const runaway = cut(`（${'没有关上的话。'.repeat(200)}`);
  assert.ok(runaway.length > 50, 'an unclosed mark stops holding after a bounded run');
});

test('an action that begins with a mark (～, ……, 「) stays in one piece and is not read', () => {
  for (const action of ['*~轻轻抱住你。*', '*～歪头。看着你。*', '*……看着你。*', '*「好」她点头。*', '*“嗯。”她点头。*', '(……She waits. Then nods.)', '(~ She hums. Then stops.)'.replace('~ ', '~')])
    assert.deepEqual(cut(`${action}晚安。`).map(speakableText).filter(Boolean), ['晚安。'], action);
});

test('stars inside one Latin word are not an action; an action right after a word still is', () => {
  assert.equal(speakableText('F*ck, this is a long day and f*ck it'), 'F*ck, this is a long day and f*ck it');
  assert.equal(speakableText('5*3*2 is thirty.'), '5*3*2 is thirty.');
  assert.equal(speakableText('Okay*smiles* sure.'), 'Okay sure.');
  assert.equal(speakableText('f*ck that *grins* yes'), 'f*ck that yes');
});
