// 2026-12-21, second round (docs/claude/2026-12-21-opening-marker-in-planning.md, "第二轮"): the ways she can name her opening marker or her
// private tail in planning, and the ways a real reply can look like it. Two ways to be wrong, both tested here: planning shown as her words, and
// her words thrown away as planning. Synthetic replies only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { FIXED_OPENING_MARKER as M } from '../electron/brain/reply-opening';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { LookContinuation, type ContinuableChat } from '../electron/brain/look-continuation';
import type { CompanionClaudeTask } from '../electron/brain/claude-session-types';
import { sessionText } from '../electron/brain/claude-session-prompt';
import { afterNamedMarker, markerPlace, replyStart } from '../shared/brain/opening-marker';

const cut = (size: number) => (text: string) => { const out: string[] = []; for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size)); return out; };
const CUTS: Array<(text: string) => string[]> = [text => [text], ...[1, 2, 3, 5, 8, 11, 13].map(cut)];
const HI = '嗨。今天怎么样？', EN = 'Hey you. Long day?';
/** This turn's state tail, as she may name it in planning. */
const S = '@S@', E = '@E@';
const TAIL = `\n${S}{"context":"positive","delta":{"O":1},"reason":"x","confidence":0.9,"gesture":"none"}${E}`;

interface Played { shown: string; mood: boolean; protocol: MoodReplyProtocol; steps: Array<{ fed: number; shown: string }>; beats: Array<[string, number]> }
function play(raw: string, chunks: (text: string) => string[], options: { chinese?: boolean; tail?: boolean; userText?: string } = {}): Played {
  let shown = '', fed = 0;
  const steps: Played['steps'] = [], turn = new SpeechBeatTurn(true, () => {});
  const protocol = new MoodReplyProtocol(text => { turn.shown(text); shown += text; }, { chineseChat: options.chinese !== false, opening: 'fixed', settingProposal: { instruction: null }, userText: options.userText ?? '在吗' });
  const push = turn.input<'delta'>((_type, text) => protocol.push(text));
  for (const piece of chunks((raw + (options.tail === false ? '' : TAIL)).replaceAll(S, protocol.start).replaceAll(E, protocol.end))) { push('delta', piece); fed += piece.length; steps.push({ fed, shown }); }
  void turn.end<'delta'>((_type, text) => protocol.push(text)); // below the filter, as the app gives it: what the filter still holds comes out here
  const mood = protocol.finish(true) !== null;
  return { shown, mood, protocol, steps, beats: turn.complete(shown).beats.map(beat => [beat.word, beat.at]) };
}
/** Every cut, with and without the tail: the same words, nothing else on the way, and the tail still read. */
function shows(what: string, raw: string, reply: string, options: { chinese?: boolean; userText?: string } = {}, record = true): void {
  for (const [index, chunks] of CUTS.entries()) for (const tail of [true, false]) {
    const played = play(raw, chunks, { ...options, tail }), where = `${what}, cut ${index}, tail ${tail}`;
    assert.equal(played.shown, reply, where);
    for (const step of played.steps) assert.ok(reply.startsWith(step.shown), `in between, ${where}: ${step.shown}`);
    assert.equal(played.mood, tail, `the tail, ${where}`);
  }
  const nonce = '0123456789abcdef0123456789abcdef', whole = (raw + TAIL).replaceAll(S, `<sh-state-${nonce}>`).replaceAll(E, `</sh-state-${nonce}>`);
  if (record) assert.equal(sessionText(whole), reply, `the session record, ${what}`);
}

test('her first line is kept whatever it begins with, when the marker stands on its own line or behind a label', () => {
  for (const [raw, reply, english] of [
    [`User says "在吗"\n${M}"嗯"了一声，抬头看你。\n怎么啦？`, '"嗯"了一声，抬头看你。\n怎么啦？'],
    [`He says "hey"\n${M}"Hey," she grins.\nLong day?`, '"Hey," she grins.\nLong day?', true],
    [`Tone: *warm*\n\n${M}*waves* Hey.\nLong day?`, '*waves* Hey.\nLong day?', true],
    [`**keep it short**\n${M}*揉揉眼睛* 早。\n睡好了吗？`, '*揉揉眼睛* 早。\n睡好了吗？'],
    [`回复：${M}中午吃了吗？\n别又忘了。`, '中午吃了吗？\n别又忘了。'],
    [`回复：${M}后来呢？\n快说快说。`, '后来呢？\n快说快说。'],
    [`Reply: ${M}这个点还没睡？\n快去躺下。`, '这个点还没睡？\n快去躺下。'],
    [`Reply: ${M}on my way!\nmiss you.`, 'on my way!\nmiss you.', true],
    [`Reply: ${M}the couch is free, come sit.\nmiss you.`, 'the couch is free, come sit.\nmiss you.', true],
    [`先接住他，短一点。\n正文：${M}这个嘛，我也说不准。\n不过你可以先歇会儿。`, '这个嘛，我也说不准。\n不过你可以先歇会儿。'],
    [`短一点。\n${M}：盯了一下午，累了吧。\n歇会儿。`, '：盯了一下午，累了吧。\n歇会儿。'],
    [`短一点，别问太多${M}里面有糖，自己拿。\n别客气。`, '里面有糖，自己拿。\n别客气。'],
    ['短一点。\n' + M + '```\n你排了半天。\n别气了。\n```', '```\n你排了半天。\n别气了。\n```'],
    [`短一点。\n${M}之后再说吧，先睡。\n晚安。`, '之后再说吧，先睡。\n晚安。'],
  ] as Array<[string, string, boolean?]>) shows(raw, raw, reply, { chinese: !english });
});

test('a closing note that names the marker goes; her reply in front of it stays', () => {
  for (const [raw, english] of [
    [`User greets.\n${M}${HI}\n\n(Reply is after ${M}, good.)`], [`Short and warm.\n${M}${HI}\n(${M} used once)`], [`先接住他。\n${M}${HI}\n（回复已写在${M}之后）`],
    [`User greets.\n${M}${HI}\n\nMemorial: skip. (${M} written.)`], [`User greets.\n${M}${HI}\n\nReply is after ${M}, good.\nMemorial: skip.`],
    [`User greets.\n${M}${HI} (after ${M})`], [`Short.\n${M}${EN}\n\n(Reply is after ${M}, good.)`, true], [`先接住他。\n${M}${HI}\n（${S}写在最后）`],
  ] as Array<[string, boolean?]>) shows(raw, raw, english ? EN : HI, { chinese: !english });
});

test('planning that names the private tail does not end the reply before it began, and no marker is ever on screen', () => {
  for (const raw of [
    `User greets. Reply after ${M}, then ${S}JSON….\n\nMemorial: optional; skip.\n${M}${HI}`,
    `先接住他。回复写在${M}之后，再附上${S}{...}…\n${M}${HI}`,
    `Reply short, then ${S}.\n${M}${HI}`,
    `写在${M}之后，再附上${S}{"context":"neutral","delta":{}}${E}。\n${M}${HI}`,
    `写在${M}之后，再附上${S}{"context":"neutral","delta":{}}${E}。\n${HI}`,
    `先接住他，再附上${S}{...}。\n${HI}`,
  ]) shows(raw, raw, HI, {}, raw.includes(M));
});

test('the marker only named, no real one: the planning around it is not shown', () => {
  for (const raw of [
    `要以${M}开头，软一点。\n${HI}`, `以${M}开始写，语气软一点，不追问。\n\n${HI}`, `先写${M}就行，别的不用。\n${HI}`, `先${M}再说话，语气软一点。\n${HI}`,
    `Begin with ${M} directly. Keep it short.\n\nMemorial: optional; skip.\n\n${HI}`, `Format: ${M} → reply → tail.\n${HI}`, `Format: ${M} then the reply.\n${HI}`,
    `1. ${M}\n2. 先打招呼\n3. 问问今天\n\n${HI}`, `回答は${M}の後に書く。\n${HI}`, `답은 ${M} 뒤에 쓴다.\n${HI}`, `Write after ${M}.\nSkip.\n\n${HI}`, `Write after ${M}. ${HI}`,
    `以${M}开头，软一点。${HI}`, `**${M}**\n${HI}`,
  ]) shows(raw, raw, HI);
  for (const raw of [`回复写在${M}之后。`, `要以${M}开头，软一点`, `Begin with ${M} directly.`]) for (const chunks of CUTS) assert.equal(play(raw, chunks).shown, '', raw);
});

test('she opened with the marker and went on planning: held only for starts no reply has, then her words', () => {
  for (const [raw, reply, english] of [
    [`${M}.\n\nMemorial: optional; skip.${M}${HI}`, HI], [`${M}\nMemorial: optional; skip.\n${M}${EN}`, EN, true], [`${M}\n<thinking>\n先接住他。\n</thinking>\n${M}${HI}`, HI],
    [`${M}\n<thinking>\n先接住他。\n</thinking>\n${HI}`, HI], [`${M}\nMemorial: optional; skip.\n\n${EN}`, EN, true], [`${M}.\n\nMemorial: optional; skip.\n${HI}`, HI], [`${M}.\n\nMemorial: goes after ${M}.\n${M}${HI}`, HI],
  ] as Array<[string, string, boolean?]>) shows(raw, raw, reply, { chinese: !english });
  // What only begins like one goes on as it is.
  for (const [reply, english] of [['...在呢。'], ['.5 秒就好。'], ['Memorials make me quiet too.', true], ['Statement made. Sit.', true]] as Array<[string, boolean?]>) shows(reply, M + reply, reply, { chinese: !english });
});

test('a thinking block that is over right in front of the marker is no reason to wait', () => {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: true, opening: 'fixed', settingProposal: { instruction: null }, userText: '在吗' });
  protocol.push(`<thinking>\nHe is home, reply after ${M}. Short.\n</thinking>\n`);
  assert.equal(shown, '');
  protocol.push(`${M}你`);
  assert.equal(shown, '你', 'the first character goes out with the marker');
  protocol.push('回来啦。'); protocol.finish(true);
  assert.equal(shown, '你回来啦。');
  assert.equal(protocol.draftDrops()[0].kind, 'before-open');
});

test('an action named in the planning is not played, also when she forgot the real marker', () => {
  for (const [raw, reply] of [[`别用⟦hug⟧，写在${M}之后。\n⟦shy⟧${HI}`, HI], [`别用⟦hug⟧，先写${M}。\n⟦shy⟧${HI}`, HI], [`别用⟦hug⟧，写在${M}之后。\n${M}⟦shy⟧${HI}`, HI],
    [`先想一句：${HI}⟦hug⟧\n写在${M}之后。\n⟦shy⟧${HI}`, HI], [`<thinking>\n别用⟦hug⟧。\n</thinking>\n${M}⟦shy⟧${HI}`, HI]] as const)
    for (const chunks of CUTS) { const played = play(raw, chunks); assert.equal(played.shown, reply, raw); assert.deepEqual(played.beats, [['shy', 0]], raw); }
});

/** A closer look through the real pieces: her first part, the app's "……", her continuation, the turn's protocol. */
async function look(first: string, more: string, chunks: (text: string) => string[]): Promise<{ atLook: string; steps: string[]; shown: string; output: string; beats: Array<[string, number]> }> {
  let shown = '', atLook = '';
  const steps: string[] = [], turn = new SpeechBeatTurn(true, () => {});
  const protocol = new MoodReplyProtocol(text => { turn.shown(text); shown += text; }, { chineseChat: true, opening: 'fixed', settingProposal: { instruction: null }, userText: '看看屏幕' });
  const push = turn.input<'delta'>((_type, text) => protocol.push(text));
  const chat: ContinuableChat = {
    async stream(_task, _signal, emit) { for (const piece of chunks(first)) emit('delta', piece); return { superseded: false, output: '' }; },
    async continueReply(_task, _signal, emit) { atLook = shown; for (const piece of chunks((more + TAIL).replace(S, protocol.start).replace(E, protocol.end))) { emit('delta', piece); steps.push(shown); } return { superseded: false, output: '' }; },
  };
  const closer = new LookContinuation({ senses: () => ({ camera: false, screen: true }), capture: async () => null, note: () => '', knobs: { closerLook: true, closerTimeoutMs: 1000, dots: '……' }, opening: M });
  const done = await closer.stream(chat, { kind: 'chat', prompt: 'p' } as CompanionClaudeTask, new AbortController().signal, (type, text) => { if (type === 'delta') push('delta', text); });
  void turn.end<'delta'>((_type, text) => protocol.push(text)); // below the filter, as the app gives it: what the filter still holds comes out here
  assert.ok(protocol.finish(true), 'the tail is read');
  return { atLook, steps, shown, output: done.output, beats: turn.complete(shown).beats.map(beat => [beat.word, beat.at]) };
}

test('a closer look: planning in front of what she goes on with is not shown, whatever her first part was', async () => {
  for (const [first, more, shown] of [
    [`${M}我看看。⟦look-screen⟧`, `Screen shows an error. Reply after ${M}.\n${M}是个报错。`, '我看看。……是个报错。'],
    [`${M}⟦look-screen⟧`, `描述一下画面，写在${M}之后。\n${M}是个报错。`, '……是个报错。'],
    [`${M}我看看。⟦look-screen⟧`, `${M}是个报错。`, '我看看。……是个报错。'],
    [`${M}我看看。⟦look-screen⟧`, `Screen shows an error, no ⟦hug⟧ now.\n${M}⟦shy⟧是个报错。`, '我看看。……是个报错。'],
    [`${M}⟦look-screen⟧`, `${M}.\n\nMemorial: optional; skip.${M}是个报错。`, '……是个报错。'],
  ] as const) for (const chunks of CUTS) {
    const played = await look(first, more, chunks);
    assert.equal(played.shown, shown, more);
    assert.ok(played.atLook.endsWith('……'), 'the "……" is there before she goes on');
    for (const step of played.steps) assert.ok(shown.startsWith(step), step);
    assert.equal(sessionText(played.output), shown, 'the session record holds the same words');
    assert.deepEqual(played.beats.map(beat => beat[0]), more.includes('⟦shy⟧') ? ['shy'] : []);
  }
});

test('a closer look: a continuation that forgot the marker still streams when her first part had words', async () => {
  const played = await look(`${M}我看看。⟦look-screen⟧`, '看清了，是个报错。', cut(1));
  assert.equal(played.steps[3], '我看看。……看清了，');
  assert.equal(played.shown, '我看看。……看清了，是个报错。');
});

test('the pure choice: places, the end of her reply, what is left behind a mention', () => {
  for (const [before, after, place] of [['好。\n', '：累了吧', 'opens'], ['好。\n', '.\n', 'named'], ['回复：', '中午', 'opens'], ['"warm"', '"Hi"', 'inside'], ['keep "', '" out', 'named'], ['写在', '嗨', 'doubtful'],
    ['after ', '嗨', 'inside'], ['然后写', '嗨', 'inside'], ['然后写', '就行', 'named'], ['格式：', ' → 回复', 'named'], ['1. ', '\n2. 短', 'named'], ['（', ' 用过了）', 'named']] as const) assert.equal(markerPlace(before, after), place, `${before}|${after}`);
  const noted = `好。\n${M}嗨。\n（${M}写过了）`;
  assert.equal(noted.slice(replyStart(noted)!.from, replyStart(noted)!.to), '嗨。');
  assert.equal(afterNamedMarker(`1. ${M}\n2. 短\n\n嗨`), '嗨');
});

test('the session record takes the chat for Chinese as the live reply did, and keeps no draft the filter cut', () => {
  for (const [raw, reply] of [
    [`${M}The user says hi. Keep it short.${M}Sure.`, 'Sure.'],
    [`${M}The user says hi.你平时看不到。`, '你平时看不到。'],
  ] as const) shows(raw, raw, reply, { userText: '你好呀' }, false);
  for (const [raw, reply] of [[`${M}The user says hi. Keep it short.${M}Sure.`, 'Sure.'], [`${M}The user says hi.你平时看不到。`, '你平时看不到。']] as const)
    assert.equal(sessionText(`${raw}\n<sh-state-0123456789abcdef0123456789abcdef>{}</sh-state-0123456789abcdef0123456789abcdef>`, '你好呀'), reply, raw);
});
