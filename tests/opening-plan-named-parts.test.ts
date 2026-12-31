// DeepSeek c616 §2, §3, §5 (docs/claude/2026-12-22-talking-c616.md): her planning names the protocol's own parts where the opening gate did not
// look for it: a field behind a few English sentences right after the marker, the private tail with its JSON in the middle of a sentence, a
// second marker while the draft filter held the first words. Drafts are never shown and her words are never lost; every cut of the stream
// gives the same. Synthetic replies only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { FIXED_OPENING_MARKER as M, wordsOfRaw } from '../electron/brain/reply-opening';
import { headVerdict } from '../electron/brain/reply-opening-head';
import { planSessionTurn, sessionText } from '../electron/brain/claude-session-prompt';

const HI = '嗨。今天怎么样？', S = '@S@', E = '@E@';
const TAIL = `\n${S}{"context":"positive","delta":{"O":1},"reason":"x \\"}\\" y","confidence":0.9,"gesture":"none"}${E}`;
const SIZES = [1, 2, 3, 5, 8, 13, 10_000];

interface Played { shown: string; mood: boolean; residue: readonly string[]; steps: { fed: string; shown: string }[] }
function play(raw: string, size: number, options: { chinese?: boolean; userText?: string } = {}): Played {
  let shown = '', fed = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: options.chinese !== false, opening: 'fixed', settingProposal: { instruction: null }, userText: options.userText ?? '在吗' });
  const text = raw.replaceAll(S, protocol.start).replaceAll(E, protocol.end), steps: Played['steps'] = [];
  for (let at = 0; at < text.length; at += size) { const piece = text.slice(at, at + size); fed += piece; protocol.push(piece); steps.push({ fed, shown }); }
  const mood = protocol.finish(true) !== null;
  return { shown, mood, residue: protocol.replyCheck()?.residue ?? [], steps };
}
function shows(raw: string, reply: string, options: { chinese?: boolean; tail?: string; fieldNames?: boolean } = {}): void {
  const whole = raw + (options.tail ?? TAIL);
  for (const size of SIZES) {
    const played = play(whole, size, options), where = `${JSON.stringify(raw)}, ${size} at a time`;
    assert.equal(played.shown, reply, where);
    for (const step of played.steps) assert.ok(reply.startsWith(step.shown), `in between, ${where}: ${step.shown}`);
    assert.equal(played.mood, true, `the tail is read, ${where}`);
    if (!options.fieldNames) assert.deepEqual(played.residue, [], where);
  }
}
const recorded = (raw: string): string => sessionText((raw + TAIL).replaceAll(S, '<sh-state-0123456789abcdef0123456789abcdef>').replaceAll(E, '</sh-state-0123456789abcdef0123456789abcdef>'));

test('a Chinese chat: English and one of the protocol\'s fields behind the marker, then the marker again, is planning', () => {
  for (const plan of ['He says hi. Keep it short.\nMemorial: optional; skip.\n', 'He says hi.\n\nState: neutral.\n', 'State of mind is fine, keep it warm.\nMemorial: skip.\n',
    'He says hi. Memorial: optional; skip.\n', 'He says hi.\nKeep it short.\n- Gesture: none\n', 'He says hi.\nMemorial：none.\n', 'He says hi.\nMemorial: none\nNow her line: ', 'He says hi.\nDelta: O+1, E+2\n']) {
    shows(M + plan + M + HI, HI);
    assert.equal(recorded(M + plan + M + HI), HI, 'the session record holds the same words');
  }
  shows(`${M}He says hi. Keep it short.\n${M}${HI}`, HI);
});

// With no marker behind it such a text cannot be told from a lesson, so it is shown as it was before c616: her words come first.
test('with no marker behind it, nothing of it is taken away', () => {
  for (const line of ['Memorial: none', 'Memorial: optional, maybe later.', 'State: neutral', 'Context: support (he is tired)', 'Gesture: upbeat.', 'Quote: none.', 'State：positive。']) {
    const reply = `Here we go.\n${line}\n${HI}`;
    for (const size of SIZES) assert.ok(play(M + reply + TAIL, size).shown.endsWith(HI), reply);
  }
});

test('an ordinary English line that happens to begin with one of the fields\' words is hers: a lesson, a quote, a blank to fill in', () => {
  for (const reply of ['Here\'s one for you.\nQuote: "Stay hungry, stay foolish." 怎么样？', 'Fill in the blank.\nState: a part of a country.', 'Sure! Purpose: saying goodbye politely. 记住啦？',
    'Okay.\nContext: at a café.\nCan I get a latte? 跟我读一遍。', 'New word.\nMemorial: a statue that remembers people. 懂了吗？',
    'Let us try.\nGesture: a small movement of the hand.\n你来造句？', 'Look.\nState: none of the above is right. 再想想？', 'Listen. Quote: “再见。” 就是这个意思。',
    'First one.\nState: a country.\nQuote: words said by someone.\nPurpose: why you do it.', 'He was brave.\nConfidence: 10 out of 10. 真的。', 'Try it.\nInvite: 邀请。'])
    for (const chinese of [true, false]) shows(M + reply, reply, { chinese, fieldNames: true });
  // These the draft filter behind the gate already cut before; the gate itself lets them go.
  for (const reply of ['Read this. Context: support-group meeting, on a Monday. 哪里不懂？', 'Good question. Context: it is used when you leave. 懂了吗？', 'One more. Delta: where a river meets the sea. 记住啦？', 'Look. State: neutral ground. 懂了吗？', 'Hm.\nPurpose:          none of the above.'])
    assert.equal(headVerdict(reply, { chinese: true, over: true }) === 'plan', false, reply);
  // The marker behind it all says that she was planning, whatever the line looks like.
  shows(`${M}He says hi. Purpose: a warm hello.\n${M}${HI}`, HI);
});

test('a reply that begins in English is still hers: whole, and on its way at the first word that is not English', () => {
  for (const reply of ['Good night. 早点睡。', 'Good night.\n晚安。', 'OK，马上。', 'Good night! Sleep well.', 'The state of the garden: wonderful. 你看。', `${'Row, row, row your boat. '.repeat(12)}再来一遍？`]) shows(M + reply, reply);
  const mixed = play(`${M}Good night. 早点睡，明天见。`, 1).steps.find(step => step.fed.endsWith('早点'))!;
  assert.ok(mixed.shown.startsWith('Good night. '), 'not held once her own language came');
  const long = 'Row, row, row your boat gently down the stream. '.repeat(8), at = play(M + long, 1).steps.find(step => step.shown)!;
  assert.ok(at.fed.length - M.length <= 241, `an English reply waits for so many characters at most: ${at.fed.length - M.length}`);
  // English with the marker again and nothing behind it may as well be a plan that stopped there: not shown (the app says a line of its own).
  for (const size of SIZES) assert.equal(play(`${M}He says hi. Keep it short.\n${M}${TAIL}`, size).shown, '');
  const english = play(`${M}Hey. Memorial day is Monday.\nWant to go?`, 1, { chinese: false, userText: 'hi' }).steps.find(step => step.fed.endsWith('Want to go?'))!;
  assert.ok(english.shown.startsWith('Hey.'), 'an English chat waits for the last gate at most (a line without "I" or "you": its sixth word or its end, reply-envelope.ts)');
});

test('planning that names the private tail with its JSON in the middle of a sentence does not swallow her reply', () => {
  for (const plan of [`回复短一点，然后写 ${S}{"context":"neutral"}。\n`, `短一点，结尾用${S}{"context":"neutral","reason":"a } b"}${E}收尾。\n`, `回复短一点。${S}{"context":"neutral"}。\n`, `先打招呼。\n再问一句，尾注${S}{"context":"neutral"}${E}\n`, `Keep it short and end on ${S}{"context":"neutral"} as asked.\n`])
    shows(plan + M + HI, HI);
  // She forgot the marker after all: the plan is still not hers.
  shows(`回复短一点，然后写 ${S}{"context":"neutral"}。\n${HI}`, HI);
});

test('a forgotten marker with the tail right behind her words: the same words and the tail', () => {
  for (const words of ['嗨。', '嗯嗯', '晚安😊', 'OK', '好的（笑）']) shows(words, words, { tail: TAIL.trim() });
  // Whether she was planning shows only behind the tail (her real marker): the words wait for it, and for nothing else once another block begins.
  const memorial = `\n<sh-memorial-${'0'.repeat(32)}>{"quote":"a","purpose":"b","invite":"c"}`, step = play(`嗯嗯${TAIL.trim()}${memorial}`, 1).steps.find(one => one.shown)!;
  assert.ok(!step.fed.includes('quote'), 'not held until the end of the stream');
  for (const words of ['嗯嗯', '我写']) shows(words, words, { tail: `${S}{"context":"positive","delta":{},"reason":"x","confidence":0.9,"gesture":"none"}${E}\n` });
});

test('a forgotten marker, the tail behind her words and something behind the tail: her words and the tail', () => {
  for (const words of ['晚安呀', '嗯嗯', 'OK', '晚安呀^^', '好的 :)', '我写', '早点睡，我陪你', '嗨。'])
    for (const behind of ['\n晚安', '\n```', '\n.', '。', '\n\n晚安\n好梦', `\n${M}`, `\n${M}\n`]) shows(words, words, { tail: TAIL.trim() + behind });
});

test('a second marker: the session record leaves out what the draft filter held, and keeps what was on screen', () => {
  for (const planning of ['The user says hi, so keep it short.', '用户在打招呼。', 'Draft: 嗨。']) {
    const plan = `${M}${planning}\n${M}${HI}`;
    shows(plan, HI);
    assert.equal(wordsOfRaw(plan), HI); assert.equal(recorded(plan), HI);
  }
  const said = `${M}早呀，刚醒。\n${M}${HI}`, live = play(said + TAIL, 3).shown;
  assert.equal(live, `早呀，刚醒。\n${HI}`); assert.equal(recorded(said), live, 'shown already: one reply');
});

// Review of this branch (2026-12-22): what a field, a lone "." or a note behind the tail may cost.
test('English and a protocol field behind the marker are hers unless the marker comes again: whole, never emptied or cut', () => {
  for (const reply of [
    'Practice with me.\nState: none.\nNow you say it.', 'Sure. State: optional. It depends.', 'Here is the config.\nstate: none\ncontext: none',
    'Don\'t panic.\nContext: 不用太在意语法，先开口说。', 'Okay! Here\'s the difference.\nContext: 没有上下文的话很难猜。', 'Good news!\nState: 没有问题，可以继续。',
    'Today we learn.\nState: 无聊的时候可以这么说。', 'Sure!\nState: 空闲的。比如 I am free.', 'Let\'s learn three words.\nState: neutral 中立的\nContext: support 支持',
    'Sure.\nContext: none. Just say it.', 'Great question!\nPurpose: none, really. Just for fun.\n哈哈。', 'I\'ll rate your sentence.\nConfidence: 0.9\n很不错！', 'Look.\nGesture: consider 是考虑的意思。',
  ]) shows(M + reply, reply, { fieldNames: true });
});

test('a long English reply with such a line is not held to its end, and every cut agrees', () => {
  const long = `Here we go.\nContext: at a café.\n${'Row, row, row your boat gently down the stream. '.repeat(20)}`;
  shows(M + long, long, { fieldNames: true });
  const first = play(M + long + TAIL, 1).steps.find(step => step.shown)!;
  assert.ok(first.fed.length - M.length <= 481, `held for so many characters at most: ${first.fed.length - M.length}`);
});

test('code shown to the user is not cut open at a line with null or none in it', () => {
  for (const reply of ['Sure, here is an example.\n```json\n{\n  "state": null\n}\n```\n这是初始状态。', 'Sure.\n```yaml\ncontext: none\n```\n这样写就行。']) shows(M + reply, reply, { fieldNames: true });
});

test('a lone "." or "," and an English plan without a full stop, then the marker again: the plan is never shown', () => {
  for (const plan of ['.\nThe user says hi so keep it short and warm', ',\nhe is tired so be soft and short', '.\n\nthen ', `.\nNow I put the reply after ${M} and keep it short.\n`]) {
    shows(M + plan + M + HI, HI, { fieldNames: true });
    for (const size of SIZES) {
      assert.equal(play(M + plan + M + HI, size).shown, HI, 'with no tail either');
      assert.equal(play(`${M}${plan}${M}\n${TAIL}`, size).shown, '', 'nothing behind the second marker: nothing shown');
    }
    assert.equal(recorded(M + plan + M + HI), HI);
  }
});

test('a forgotten marker, the tail behind her words and a note that names the marker: her words and the tail', () => {
  for (const note of [`\nNote: I used ${M} once.`, `\n开头标记${M}下次记得。`, `\n上面就是回复，${M}忘记写了`, `\n上面就是回复。${M}忘记写了`, `\nNote: ${M} was left out.`, `\n${M}忘了写`, ` ${M}忘了写`, `\n上面就是回复。${M}忘记写了`])
    for (const words of ['晚安呀，早点睡。', '嗯嗯']) shows(words, words, { tail: TAIL.trim() + note });
});

// Third review (2026-12-22): the note glued to her line, a note whose JSON is broken, and a start cut right in front of the note.
const NOTE = TAIL.trim();
/** Every cut of the stream shows `reply`, and nothing else in between. */
function showsRaw(raw: string, reply: string, mood: boolean): void {
  for (const size of SIZES) {
    const played = play(raw, size), where = `${JSON.stringify(raw)}, ${size} at a time`;
    assert.equal(played.shown.trimEnd(), reply, where);
    for (const step of played.steps) assert.ok(reply.startsWith(step.shown.trimEnd()), `in between, ${where}: ${step.shown}`);
    assert.equal(played.mood, mood, `the note, ${where}`);
  }
  assert.equal(wordsOfRaw(raw.replaceAll(S, '<sh-state-0123456789abcdef0123456789abcdef>').replaceAll(E, '</sh-state-0123456789abcdef0123456789abcdef>')).split('<sh-state-')[0].trimEnd(), reply, `the record, ${JSON.stringify(raw)}`);
}

test('a forgotten marker, her line ends in a verb and the note is glued to it: a full stop and a line behind the note do not make it planning', () => {
  for (const words of ['这个给你用', '我先写', '记得把书放', '小票我帮你附', 'Come on', 'Put it to good use'])
    for (const behind of ['。\n晚安', '。\n\n晚安\n好梦', '.\nGood night', '，\n晚安']) showsRaw(words + NOTE + behind, words, true);
  // Planning all the same when her marker opens a line behind it, or another note ends what follows.
  for (const plan of [`短一点，写${S}{"context":"neutral"}。\n`, `Keep it short, use ${S}{"context":"neutral"}${E}.\n`]) {
    showsRaw(plan + M + HI, HI, false);
    showsRaw(plan + HI + TAIL, HI, true);
  }
});

const BROKEN = ['\n{\n context: neutral\n}\n' + E, '{\n context: neutral\n}' + E, '{context:neutral}' + E, "{'context':'neutral',\n'delta':{}}\n" + E, '\n```json\n{\n "context": "neutral",\n}\n```\n' + E, '\nneutral\n' + E, E, '', '\n{\n context: neu'];
const LESSON = '好的，那我教你一句。\nQuote: Practice makes perfect.\n意思是熟能生巧。';

test('a note whose JSON is broken or missing: her words are whole and nothing of the note is shown', () => {
  for (const words of ['晚安。', '我们一起，', '这个给你用', '早点睡。\n明天见。'])
    for (const json of BROKEN) for (const glue of ['', '\n']) showsRaw(words + glue + S + json, words, false);
  for (const words of ['晚安。', LESSON, '早点睡。\n明天见。', 'Look.\nState: a country.\n记住了吗？'])
    for (const json of BROKEN) for (const lead of [M, `回复短一点${M}`, `让我想想。\n${M}`]) showsRaw(lead + words + S + json, words, false);
});

test('a note that is only named, with her words behind it, is still no note', () => {
  for (const plan of [`短一点。结尾是${S}JSON${E}。\n`, `短一点。结尾是${S}{…}${E}。\n`, `短一点。结尾是${S}。\n`]) {
    showsRaw(plan + M + HI, HI, false);
    showsRaw(plan + M + HI + TAIL, HI, true);
    showsRaw(plan + HI + TAIL, HI, true);
  }
  showsRaw(`短一点${M}${HI}\n最后附上${S}{…}${E}。`, HI, false);
});

test('English with a field, the marker again and only the note behind it: the same for every cut, and kept', () => {
  for (const words of ['The user says hi.\nState: neutral.', 'Practice with me.\nState: none.\nNow you say it.', 'Here we go. State: neutral ground. 懂了吗？', 'Sure.\nContext: none.\n就这样。'])
    for (const behind of [`\n${M}${TAIL}`, `\n${M}${NOTE}`, `${M}\n${TAIL}`]) showsRaw(M + words + behind, words, true);
});

// Fourth review (2026-12-22): an English start with a field line that is hers, and the marker mentioned further on.
const LEAD = 'Sure, it looks like this.\nContext: how the moment felt.\nDelta: small numbers.\n', READ = 'Read it with me.\nContext: a rainy street.\n';
const ASKS = '你每次回复里藏的标记长什么样？', NONCE = '0123456789abcdef0123456789abcdef';
/** Every cut shows `M + reply` with the marker left out and the record agrees with the screen. */
function keeps(reply: string, userText: string, tail = TAIL): void {
  const raw = M + reply + tail, whole = reply.split(M).join('');
  for (const size of SIZES) {
    const played = play(raw, size, { userText }), where = `${JSON.stringify(reply)}, ${size} at a time, asked: ${userText}`;
    assert.equal(played.shown, whole, where);
    for (const step of played.steps) assert.ok(whole.startsWith(step.shown), `in between, ${where}: ${step.shown}`);
  }
  const record = (M + reply + tail).replaceAll(S, `<sh-state-${NONCE}>`).replaceAll(E, `</sh-state-${NONCE}>`);
  assert.equal(sessionText(record, userText), whole.trim(), `the record, ${JSON.stringify(reply)}`);
  const user = { role: 'user', content: userText } as const, next = { role: 'user', content: '嗯' } as const;
  assert.deepEqual(planSessionTurn([user, { role: 'assistant', content: record }], [user, { role: 'assistant', content: whole }, next]), { opening: false, history: [next] }, 'the session goes on');
}

test('an English start with a field line, her own language, then the marker mentioned: all of it is hers', () => {
  for (const reply of [`${LEAD}开头那个 ${M} 你平时看不到。`, `${LEAD}开头那个 ${M} 你平时看不到。\n别的没有啦。`, `${READ}读完告诉我哪个词最难。\n${M}明天见。`,
    `Here is the raw shape:\n\`\`\`\nstate: calm\n${M}hello\n\`\`\`\n你平时看不到这些。`, `Here is the raw shape:\n\`\`\`\nstate: calm\n${M}你好\n\`\`\`\n你平时看不到这些。`,
    `Two hidden parts.\nState: a small note.\nOpening: ${M}\n就这两样，别的没有啦。`, `Come in, sit down.\nState: sleepy.\nWe have time. Then ${M} and the reply.`, `Come in.\nState: sleepy.\n${M}The key is on the sill.`,
    `Two words today.\nState: 状态。\n${M}下一个词是 mood。`, `Come in.\nState: sleepy.\n第一句是：${M}钥匙在窗台上。`])
    for (const userText of [ASKS, '今天好累']) keeps(reply, userText);
  // Asked about the marker, even one that opens a line in front of her language is part of the answer.
  keeps(`${LEAD}${M}\n你平时看不到。`, ASKS);
});

test('a closing note in brackets that names the marker: the same for every cut, and nothing of hers goes', () => {
  for (const reply of [`${READ}读完告诉我哪个词最难。\n（${M}只用了一次。）`, `${READ}（${M}只用了一次，在最前面，后面都是我说的话。）`, `${READ}(I put ${M} at the very start of this one, 你看不到。)`, `${READ}（${M}和${M}都在前面。）`])
    for (const userText of [ASKS, '今天陪我练英语吧']) keeps(reply, userText);
});

test('a marker mentioned while nothing is on screen yet: a cut in the middle of the next word does not make it real', () => {
  for (const reply of [`It is simple. ${M} goes first, 尾巴在最后。`, `I write ${M} first and my words after it.\n你看不到它。`]) keeps(reply, ASKS);
});

test('once her own language came, an English start with a field line waits no longer', () => {
  const step = play(`${M}${READ}读完告诉我哪个词最难，然后我们再来一遍。`, 1).steps.find(one => one.shown)!;
  assert.ok(step.fed.length - M.length <= READ.length + 2, `held for ${step.fed.length - M.length} characters`);
});

test('a broken note written twice, or with only a marker behind it, takes nothing of hers', () => {
  const broken = `${S}${E}`;
  for (const [raw, reply] of [[`今晚的月亮像一枚旧硬币。${broken}${M}${broken}`, '今晚的月亮像一枚旧硬币。'], [`1. 热水\n2. 毛巾${broken}\n${M}\n`, '1. 热水\n2. 毛巾'], [`Keep it warm and short.${M}${broken}${broken}\n${M}${HI}`, HI], [`晚安。${broken}\n${broken}`, '晚安。']]) showsRaw(raw, reply, false);
});

test('a marker that is not all here yet does not count as part of a long plan', () => {
  const start = 'He says hi.\nState: neutral.\n', plan = `${start}${'Keep it short and warm. '.repeat(20)}`.slice(0, 476) + '\n';
  shows(M + plan + M + HI, HI);
});
