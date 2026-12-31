// docs/claude/2026-12-25-reply-tail.md: a reply that stops inside a private marker shows none of it, a reply with nothing left gets her
// fallback line, and ordinary words lose not one character. Random splits and break points, seeded, so a failure repeats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { wordsOfRaw } from '../electron/brain/reply-opening';
import { sessionText } from '../electron/brain/claude-session-prompt';
import { APP_CONTINUES_MARKER } from '../electron/brain/reply-opening';

type Options = ConstructorParameters<typeof MoodReplyProtocol>[1];
let state = 20261225;
const random = (n: number): number => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return (state >>> 8) % n; };

function play(make: (protocol: MoodReplyProtocol) => string, options: Options, size: number) {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, options);
  const raw = make(protocol);
  for (let at = 0; at < raw.length;) { const n = size || 1 + random(9); protocol.push(raw.slice(at, at + n)); at += n; }
  protocol.finish(true);
  return { shown, emptied: protocol.emptiedByFilter() };
}

const MODES: Array<{ name: string; options: Options }> = [
  { name: 'fixed marker', options: { opening: 'fixed', chineseChat: true, userText: '你好' } },
  { name: 'turn marker', options: { opening: true, chineseChat: true, userText: '你好' } },
  { name: 'no marker', options: { chineseChat: true, userText: '你好' } },
  { name: 'memorial or settings turn', options: { opening: 'fixed', chineseChat: true, userText: '你好', settingProposal: { instruction: null } } },
  { name: 'speak only', options: { opening: 'fixed', chineseChat: true, userText: '你好', speakOnly: true } },
];
const lead = (protocol: MoodReplyProtocol, options: Options) => options?.opening ? protocol.open : '';
const tags = (protocol: MoodReplyProtocol, options: Options) => options?.settingProposal || options?.speakOnly
  ? [protocol.start, protocol.start.replace('state', 'memorial'), protocol.start.replace('state', 'setting'), protocol.start.replace('state', 'file'), protocol.end]
  : [protocol.start];
const WORDS = ['好的。', '我在呢，慢慢说。', 'Sure, I am here.', '嗯', '第一行。\n第二行。'];

test('cut off anywhere inside a marker: her words stay, not one character of the marker', () => {
  for (let round = 0; round < 3000; round++) {
    const mode = MODES[random(MODES.length)], words = WORDS[random(WORDS.length)], newline = random(2) === 0;
    let cut = '';
    const { shown, emptied } = play(protocol => {
      const all = tags(protocol, mode.options), tag = all[random(all.length)];
      // On its own line the break may come after the "<"; on her line it is a marker from "<sh-" on.
      const min = newline ? 1 : tag.startsWith('</') ? 5 : 4;
      cut = tag.slice(0, min + random(tag.length - min));
      return lead(protocol, mode.options) + words + (newline ? '\n' : '') + cut;
    }, mode.options, 0);
    assert.equal(shown.trimEnd(), words, `${mode.name}, ${JSON.stringify(cut)}, round ${round}`);
    assert.equal(emptied, false);
  }
});

test('nothing but a marker or a cut-off one: nothing shown, and it counts as emptied so she says a line of her own', () => {
  for (let round = 0; round < 1500; round++) {
    const mode = MODES[random(MODES.length)];
    let raw = '';
    const { shown, emptied } = play(protocol => {
      const tag = random(2) ? protocol.start : protocol.open;
      const cut = tag.slice(0, 4 + random(Math.max(1, tag.length - 4)));
      return raw = (random(2) && mode.options?.opening ? protocol.open : '') + (random(3) ? cut : '');
    }, mode.options, 0);
    if (!raw) continue;
    assert.deepEqual([shown.trim(), emptied], ['', true], `${mode.name}, ${JSON.stringify(raw)}, round ${round}`);
  }
});

const ORDINARY = ['我<3你', '晚安 <3', 'a <', '1 <s', '他说 <sh', '<html> 标签很常见', '比较一下：a < b', '<s', '好<', '结束标签写作 </', '这样 </s',
  '我们的标记以 <sh-state- 开头，你看到了吗？', '代码是 `<sh-state-`', '```\n<sh-open\n```', '<sh-abc>', '<sh-state-zzzz', '好的。\n<div', '好的。\n< 3'];

test('ordinary words with "<" in them lose not one character', () => {
  for (const mode of MODES) for (const words of ORDINARY) for (const size of [1, 2, 5, 0, 999]) {
    const { shown } = play(protocol => lead(protocol, mode.options) + words, mode.options, size);
    assert.equal(shown, words, `${mode.name}, size ${size}`);
  }
});

test('the session record keeps no cut-off marker either', () => {
  for (const cut of ['\n<sh-sta', '<sh-state-', '\n<sh-state-0123ab', '\n<s']) assert.equal(wordsOfRaw('<sh-open>好的。' + cut, '你好'), '好的。', cut);
  assert.equal(wordsOfRaw('<sh-open>晚安 <3', '你好'), '晚安 <3');
});

// Found on review: a reply of only "<sh" stood in the bubble, and so did a marker on its own line behind a blank.
test('"<sh" with nothing said before it, and a cut-off start on an indented line, are not her words', () => {
  for (const mode of MODES) for (const size of [1, 2, 0, 999]) {
    for (const cut of ['<sh', '</sh', '\n<sh']) {
      const { shown, emptied } = play(protocol => lead(protocol, mode.options) + cut, mode.options, size);
      assert.deepEqual([shown.trim(), emptied], ['', true], `${mode.name}, ${JSON.stringify(cut)}, size ${size}`);
    }
    assert.equal(play(protocol => lead(protocol, mode.options) + '好的。\n <s', mode.options, size).shown.trimEnd(), '好的。', `${mode.name}, size ${size}`);
  }
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, MODES[0].options);
  protocol.push(protocol.open + '好的。\n '); protocol.push('<s'); protocol.finish(true);
  assert.equal(shown.trimEnd(), '好的。');
});

test('a marker the first part stopped inside does not run into what follows a closer look', () => {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, MODES[0].options);
  protocol.push(protocol.open + '我看看。<sh-sta'); protocol.push(APP_CONTINUES_MARKER + '看到了。'); protocol.finish(true);
  assert.equal(shown, '我看看。看到了。');
});

// With her marker forgotten, the session record kept the cut-off tag while the screen did not: the windows no longer lined up.
test('what her session is compared by leaves it out too', () => {
  for (const cut of ['\n<sh-sta', '<sh-state-', '\n<s']) {
    assert.equal(sessionText('好的。' + cut, '你好'), '好的。', cut);
    assert.equal(sessionText('<sh-open>好的。' + cut, '你好'), '好的。', cut);
  }
  assert.equal(sessionText('晚安 <3', '你好'), '晚安 <3');
});
