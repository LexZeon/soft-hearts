// Audit c650, the "words" group (docs/claude/2026-12-25-audit-c649-651-words.md): tag pairs no longer freeze the app; a marker she only showed
// (code, a quote in planning) is not her opening, and her real words are never dropped for it; an English plan that names her is no reply; a lone
// "<" or half an emoji at the end of a chunk does not lose the hold before a kiss or a hug. Made-up replies only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyAfterOpening } from '../electron/brain/reply-opening';
import { replyAgain, type ReplySigns } from '../electron/brain/reply-again';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import type { CompanionClaudeTask } from '../electron/brain/claude-session';
import { opensStream } from '../shared/brain/opening-marker';
import { contactCut, type ContactSeek } from '../shared/behaviors/speech-beats/contact-hold';

const M = '<sh-open>';
function play(raw: string, size: number): { shown: string; steps: string[] } {
  let shown = '';
  const steps: string[] = [], protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: true, opening: 'fixed', userText: '在吗' });
  for (let at = 0; at < raw.length; at += size) { protocol.push(raw.slice(at, at + size)); steps.push(shown); }
  protocol.finish(true);
  return { shown, steps };
}

test('a few tag pairs with blanks in them are judged at once, in front of the marker and at the head of a reply', () => {
  for (const pair of ['<a>' + ' '.repeat(20) + '</a>', '<br></br>']) {
    const many = pair.repeat(pair.length > 10 ? 6 : 26), started = performance.now();
    assert.equal(opensStream(many + 'X'), false);
    assert.equal(opensStream(many), true);
    play(many + 'X', many.length + 1);
    assert.ok(performance.now() - started < 10_000, `took ${Math.round(performance.now() - started)} ms`); // clock-ok: the fault takes over 20 s and the fix some ms; only those two are told apart
  }
});

test('what counts as nothing in front of a marker is what it was', () => {
  const before = /^(?:\s|<br\s*\/?>|<\/[A-Za-z_][\w:-]*>|<([A-Za-z_][\w:-]*)>\s*[\w.:-]{0,24}\s*<\/\1>)*$/iu;
  const parts = [' ', '\n', '<br>', '<br />', '</br>', '<a>', '</a>', '<A>', 'off', 'x'.repeat(25), '嗨', '<', '>', '.'];
  let seed = 1;
  for (let round = 0; round < 4000; round++) {
    let lead = '';
    for (let n = 0; n < 1 + (round % 5); n++) { seed = (seed * 48271) % 2147483647; lead += parts[seed % parts.length]; }
    assert.equal(opensStream(lead), before.test(lead), JSON.stringify(lead));
  }
});

test('a marker she only showed in her planning is not her opening', () => {
  for (const [raw, reply] of [
    [`Format:\n\`\`\`\n${M}嗨\n\`\`\`\n真正的回复。`, '真正的回复。'],
    [`Format:\n\`\`\`\n${M}\n\`\`\`\n嗨。`, '嗨。'],
    [`Use \`\`${M}\`\` here.\n嗨。`, '嗨。'],
    [`She wrote a note "use ${M} later".\n嗨。`, '嗨。'],
  ]) for (const size of [1, 3, 400]) {
    const played = play(raw, size);
    assert.equal(played.shown, reply, `${raw} by ${size}`);
    for (const step of played.steps) assert.ok(reply.startsWith(step), `in between: ${step}`);
  }
});

test('her real words are never taken for code or a quote', () => {
  const code = '看这个：\n```js\nconst a = "x";\n```\n好了。';
  for (const [raw, reply] of [
    // A block or a quote left open in the planning.
    [`Format:\n\`\`\`\n${M}嗨。\n明天见。`, '嗨。\n明天见。'],
    [`He said "hi\n${M}嗨。\n明天见。`, '嗨。\n明天见。'],
    [`Keep it "short${M}这个引号没闭合 "啊。\n明天再说。`, '这个引号没闭合 "啊。\n明天再说。'],
    [`Keep it "short${M}看这个"啊。\n明天再说。`, '看这个"啊。\n明天再说。'],
    [`Keep it "short${M}叫"宝"\n晚安。`, '叫"宝"\n晚安。'],
    [`他说“好${M}她回“嗯”\n晚安。`, '她回“嗯”\n晚安。'],
    // Code blocks of her own.
    [`先接住他。\n${M}${code}`, code],
    [`${M}${code}`, code],
    [`写一下。\n${M}\`\`\`\n你排了半天。\n\`\`\``, '```\n你排了半天。\n```'],
    // A marker shown inside her own code block takes nothing in front of it with it.
    [`先接住他。\n${M}看这个：\n\`\`\`js\nconst a = "${M}";\n\`\`\`\n好了。`, `看这个：\n\`\`\`js\nconst a = "${M}";\n\`\`\`\n好了。`],
  ]) assert.equal(replyAfterOpening(raw, { chinese: true }).text, reply, raw);
});

const TYPED: ReplySigns = { beats: true, tail: false, userText: '你好呀，今天过得怎么样？', chinese: true };
async function turn(first: string, second: string) {
  const noted: string[] = [];
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { opening: 'fixed', chineseChat: true, userText: TYPED.userText, speakOnly: true });
  const stream = replyAgain(async (_task, _signal, emit) => { emit('delta', first); return { superseded: false, output: first }; }, {
    signs: () => TYPED, noted: outcome => { noted.push(outcome); },
    more: async (_task, _signal, emit) => { emit('delta', second); return { superseded: false, output: second }; },
  });
  await stream({ kind: 'chat', replyId: 'r1', prompt: 'the turn' } as unknown as CompanionClaudeTask, new AbortController().signal, (type, text) => { if (type === 'delta') protocol.push(text); });
  protocol.finish(true);
  return { shown: shown.trim(), noted };
}

test('asked again, an English plan that names her in Chinese is not her reply; her own sentence with English words in it is', async () => {
  for (const plan of ['Reply in Chinese as 阿野, calm mood, was daydreaming. Ask about user.', 'User greets. Keep it short and warm, as 阿野.']) {
    assert.deepEqual(await turn('。', plan), { shown: '', noted: ['none'] }, plan);
  }
  for (const reply of ['用 git rebase --onto main feature 就行。', '看 Chrome DevTools 的 Network 那一栏', 'Chrome DevTools Network 的 Waterfall 列。']) {
    assert.deepEqual(await turn('。', reply), { shown: reply, noted: ['taken'] }, reply);
  }
});

/** Feed `pieces` as the beats' turn does; where in the whole text her words stop (-1: nowhere), and the last stage. */
function hold(pieces: string[]): { cut: number; seek: ContactSeek } {
  let seek: ContactSeek = 'end', offset = 0;
  for (const piece of pieces) {
    const found = contactCut(piece, 0, seek);
    if ('cut' in found) return { cut: offset + found.cut, seek };
    seek = found.seek; offset += piece.length;
  }
  return { cut: -1, seek };
}

test('the hold before a kiss or a hug is the same however the stream is cut, also at a "<" and inside an emoji', () => {
  for (const text of ['爱你<3。好开心', '爱你。<3', '。😀好', '1<2。对吧', '嘿嘿。\n<sh-state-ab>{"c":"。好"}', '嘿嘿<sh-state-ab>{"c":"。好"}', 'Come. 𠮷さん']) {
    const whole = hold([text]);
    for (let a = 1; a < text.length; a++) for (let b = a; b < text.length; b++) {
      const got = hold([text.slice(0, a), text.slice(a, b), text.slice(b)].filter(Boolean));
      // Cut inside the very character the words stop at: its first half is already out, the rest waits.
      const half = [a, b].includes(whole.cut + 1) && /[\ud800-\udbff]/.test(text[whole.cut] ?? '');
      assert.equal(got.cut, half ? whole.cut + 1 : whole.cut, `${JSON.stringify(text)} at ${a},${b}`);
    }
  }
});

test('double backticks in front of the marker and a code block of hers behind it are no pair', () => {
  const code = '```js\nconst a = 1;\n```';
  assert.equal(replyAfterOpening(`格式是 \`\`${M}${code}`, { chinese: true }).text, code);
  assert.equal(play(`格式是 \`\`${M}${code}`, 3).shown, code);
});

test('her words in a fence stay hers when only an English note stands behind the block', () => {
  for (const note of ['(' + M + ' used once)', 'No beats here.']) {
    const raw = `先想一下。\n\`\`\`\n${M}嗨。\n\`\`\`\n${note}`;
    assert.match(replyAfterOpening(raw, { chinese: true }).text, /^嗨。/u, raw);
  }
});

test('an English plan that names her is not let out as the fallback either', async () => {
  const plan = '阿野 should sound sleepy and ask how the day went.';
  assert.deepEqual(await turn(plan, '。'), { shown: '', noted: ['none'] });
  // A Chinese sentence of hers in the first one is still shown when nothing came the second time.
  assert.deepEqual(await turn('今天也想听你说说话。', '。'), { shown: '今天也想听你说说话。', noted: ['none'] });
});
