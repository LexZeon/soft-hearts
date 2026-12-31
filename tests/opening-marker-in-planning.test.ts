// 2026-12-21 (docs/claude/2026-12-21-opening-marker-in-planning.md): she planned in front of her opening marker and named the marker in that
// planning; the filter cut at the first one, so ".\n\nMemorial: optional; skip.嗨。" reached the screen. Nothing in front of her real reply is
// shown, archived or played, however often the marker is named and however the stream is cut; an ordinary reply starts as early as before.
// Synthetic replies only (the first shape is the synthetic trial's own).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { APP_OPENING_MARKER, OpeningGate, replyAfterOpening } from '../electron/brain/reply-opening';
import { sessionText } from '../electron/brain/claude-session-prompt';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { LookContinuation, type ContinuableChat } from '../electron/brain/look-continuation';
import type { CompanionClaudeTask } from '../electron/brain/claude-session-types';
import { afterNamedMarker, markerPlace, opensStream, replyStart } from '../shared/brain/opening-marker';

const M = '<sh-open>';
const cut = (size: number) => (text: string) => { const out: string[] = []; for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size)); return out; };
const CUTS: Array<(text: string) => string[]> = [text => [text], cut(1), cut(2), cut(3), cut(7), cut(16)];
const TAIL = '{"context":"positive","delta":{"O":1},"reason":"x","confidence":0.9,"gesture":"none"}';

interface Played { shown: string; protocol: MoodReplyProtocol; steps: Array<{ fed: string; shown: string }> }
function play(raw: string, chunks: (text: string) => string[], options: { userText?: string; chinese?: boolean; tail?: boolean; complete?: boolean } = {}): Played {
  let shown = '', fed = '';
  const steps: Played['steps'] = [];
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: options.chinese !== false, opening: 'fixed', settingProposal: { instruction: null }, userText: options.userText ?? '在吗' });
  for (const piece of chunks(raw + (options.tail === false ? '' : `\n${protocol.start}${TAIL}${protocol.end}`))) { protocol.push(piece); fed += piece; steps.push({ fed, shown }); }
  protocol.finish(options.complete !== false);
  return { shown, protocol, steps };
}

const HI = '嗨。今天怎么样？';
const EN = 'Hey you. Long day?';
/** [what it is, what she wrote, what the person may see, English chat] */
const PLANNED: Array<[string, string, string, boolean?]> = [
  ['the trial of 2026-12-21', `User greets. Reply short, in character. Then write after ${M}.\n\nMemorial: optional; skip.${M}${HI}`, HI],
  ['named twice', `Start with ${M}, then the state tail. Put nothing before ${M}.\nKeep it warm.\n${M}${HI}`, HI],
  ['in backticks and quotes', `Begin with \`${M}\` and keep “${M}” out of the text.\n${M}${HI}`, HI],
  ['named on a line of its own', `Format:\n${M}\nthe reply, short\nthen the tail\n${M}${HI}`, HI],
  ['a Chinese plan', `先接住他。回复写在${M}之后，语气软一点。\n${M}${HI}`, HI],
  ['a plan without a full stop', `write it after ${M} and keep it short${M}${HI}`, HI],
  ['a list', `1. ${M}\n2. 先打招呼\n3. 问问今天\n\n${M}\n${HI}`, HI],
  ['a draft behind an earlier marker', `先想一句。${M}嗨呀。\n不好，太短了。${M}${HI}`, HI],
  ['inside a thinking block', `<thinking>\nReply after ${M}. Short.\n</thinking>\n${M}${HI}`, HI],
  ['an English chat', `He says hi. The reply goes after ${M}. Keep it light.\n\nMemorial: optional; skip.${M}${EN}`, EN, true],
  // 2026-11-21 (docs/claude/2026-11-21-tag-leak.md): the marker only named, her words right behind the thinking block.
  ['only named, a thinking block ends', `He is home. Short reply, after ${M}.\n</thinking_mode>\n\n${EN}`, EN, true],
  ['only named, her words on the next lines', `User greets. Write after ${M}.\n\nMemorial: optional; skip.\n\n${HI}`, HI],
];

test('planning that names the marker is never shown, whatever its shape and however the stream is cut', () => {
  for (const [what, raw, reply, english] of PLANNED) for (const [index, chunks] of CUTS.entries()) for (const tail of [true, false]) {
    const played = play(raw, chunks, { chinese: !english, tail });
    const where = `${what}, cut ${index}, tail ${tail}`;
    assert.equal(played.shown, reply, where);
    for (const step of played.steps) assert.ok(reply.startsWith(step.shown), `never shown in between either, ${where}: ${step.shown}`);
    assert.deepEqual(played.protocol.replyCheck()!.residue, [], where);
    assert.ok(played.protocol.draftDrops().length > 0, `the drop is counted, ${where}`);
  }
});

test('the session record keeps the same words the person saw, so the next turn lines up', () => {
  for (const [what, raw, reply] of PLANNED) assert.equal(sessionText(raw), reply, what);
});

test('an ordinary reply starts as early as before: the first character goes out in the push that completes it', () => {
  for (const lead of ['', '\n', '<br>\n', '<thinking_mode>auto</thinking_mode>\n', '</thinking>\n']) for (const reply of [HI, '……你来啦。', '？？真的假的', '“嗯”了一声。', '（揉揉眼睛）早。', ':) 来啦', '：盯了一下午屏幕，累了吧。', '。。。你认真的？', '<3 想你了']) {
    let shown = '';
    const protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: true, opening: 'fixed', settingProposal: { instruction: null }, userText: '在吗' });
    protocol.push(lead); protocol.push(M.slice(0, 4)); protocol.push(M.slice(4));
    assert.equal(shown, '');
    // A lone "。" and a "<" always waited for the next character (the head filter, a possible private marker); anything else waits for none.
    // "<3" could begin an address in brackets (2026-12-22, electron/brain/reply-envelope.ts): it waits for the first word behind it.
    const needed = /^</u.test(reply) ? 4 : /^。/u.test(reply) ? 2 : 1;
    for (const char of reply.slice(0, needed)) protocol.push(char);
    assert.equal(shown, reply.slice(0, needed), `${JSON.stringify(lead)} ${reply}`);
    protocol.push(reply.slice(needed)); protocol.finish(true);
    assert.equal(shown, reply);
    assert.equal(protocol.replyCheck()!.marker, 'ok');
  }
});

test('her reply may talk about the marker when the user asked about it', () => {
  const about = `那个 ${M} 呀，是我开头的记号。`, clean = '那个  呀，是我开头的记号。';
  for (const chunks of CUTS) {
    assert.equal(play(`${M}${about}`, chunks, { userText: '你说的 <sh-open> 是什么' }).shown, clean, 'an ordinary reply streams, only the marker itself is left out');
    assert.equal(play(`他问标记。简单说。\n${M}${about}`, chunks, { userText: '你说的 <sh-open> 是什么' }).shown, clean, 'and behind planning');
  }
});

test('she planned behind a marker that opened the stream: a second one begins the reply anew while nothing was shown', () => {
  for (const [index, chunks] of CUTS.entries()) {
    const played = play(`${M}The user says hi, so keep the reply short.\nMemorial: optional; skip.\n${M}${HI}`, chunks);
    assert.equal(played.shown, HI, `cut ${index}`);
    for (const step of played.steps) assert.ok(HI.startsWith(step.shown), `cut ${index}: ${step.shown}`);
    assert.equal(played.protocol.draftDrops().map(drop => drop.kind).join(), 'before-open');
  }
});

test('once something was shown nothing is taken back: a second marker is left out and the reply stays one reply', () => {
  for (const chunks of CUTS) assert.equal(play(`${M}哈哈。${M}${HI}`, chunks).shown, `哈哈。${HI}`);
});

test('a turn stopped while planning still held her words shows nothing', () => {
  const played = play(`先想想。${M}嗨`, cut(2), { complete: false, tail: false });
  assert.equal(played.shown, '');
  assert.equal(played.protocol.emptiedByFilter(), false);
});

test('nothing but planning that names the marker: an emptied reply, never the planning', () => {
  for (const chunks of CUTS) {
    const played = play(`User greets. Reply after ${M}.`, chunks);
    assert.equal(played.shown, '');
    assert.equal(played.protocol.emptiedByFilter(), true);
  }
});

test('beats: one named in the planning is not played, her own land at her words', () => {
  for (const [raw, words] of [[`别用⟦hug⟧，嗨一声就好，写在${M}之后。\n${M}⟦shy⟧${HI}`, HI], [`${M}The user says hi, no ⟦hug⟧ here, keep it short.\n${M}⟦shy⟧${HI}`, HI]] as const) for (const chunks of CUTS) {
    const turn = new SpeechBeatTurn(true, () => {});
    let shown = '';
    const protocol = new MoodReplyProtocol(text => { turn.shown(text); shown += text; }, { chineseChat: true, opening: 'fixed', settingProposal: { instruction: null }, userText: '在吗' });
    const push = turn.input<'delta'>((_type, text) => protocol.push(text));
    for (const piece of chunks(`${raw}\n${protocol.start}${TAIL}${protocol.end}`)) push('delta', piece);
    void turn.end<'delta'>((_type, text) => protocol.push(text));
    protocol.finish(true);
    assert.equal(shown, words);
    assert.deepEqual(turn.complete(shown).beats.map(beat => [beat.word, beat.at]), [['shy', 0]]);
  }
});

test('a closer look: planning that names the marker in her first part does not open the reply, the "……" still shows at once', async () => {
  const gate = new OpeningGate({ marker: M, tailAt: text => text.indexOf('<sh-state-ab>'), mayBeTail: text => '<sh-state-ab>'.startsWith(text) });
  let visible = '', atLook = '';
  const chat: ContinuableChat = {
    async stream(_task, _signal, emit) { for (const piece of cut(3)(`先看一眼屏幕，再写在${M}之后。⟦look-screen⟧`)) emit('delta', piece); return { superseded: false, output: '' }; },
    async continueReply(_task, _signal, emit) { atLook = visible; for (const piece of cut(3)(`描述画面，别忘了${M}。\n${M}是个红色的报错。<sh-state-ab>{}`)) emit('delta', piece); return { superseded: false, output: '' }; },
  };
  const look = new LookContinuation({ senses: () => ({ camera: false, screen: true }), capture: async () => null, note: () => '', knobs: { closerLook: true, closerTimeoutMs: 1000, dots: '……' }, opening: M });
  await look.stream(chat, { kind: 'chat', prompt: 'p' } as CompanionClaudeTask, new AbortController().signal, (type, text) => { if (type === 'delta') visible += gate.push(text); });
  visible += gate.finish(true);
  assert.equal(atLook, '……');
  assert.equal(visible.split('<sh-state-ab>')[0], '……是个红色的报错。');
  assert.ok(!visible.includes('sh-open'));
});

test('the pure choice: how a marker stands, what may stand in front of it, where the reply begins', () => {
  for (const [before, after, place] of [['', '嗨', 'opens'], ['好。', '嗨', 'opens'], ['Short.\n', '嗨', 'opens'], ['1. ', '嗨', 'doubtful'], ['e.g. ', 'hey', 'doubtful'], ['写在', '之后', 'named'], ['after ', ' then', 'named'],
    ['after ', '.', 'named'], ['Short. ', '...hm', 'opens'], ['`', '` 嗨', 'named'], ['“', '”', 'named'], ['好。', ' \n', 'empty']] as const) assert.equal(markerPlace(before, after), place, `${before}|${after}`);
  assert.ok(opensStream(' \n<br>') && opensStream('<m>off</m>\n') && !opensStream('嗯') && !opensStream('<thinking>\n'));
  assert.equal(replyStart(`写在${M}之后`), null);
  const drafts = `计划。${M}嗨呀。\n太短。${M}${HI}`, two = `计划。\n${M}那个 ${M} 呀`;
  assert.equal(replyStart(drafts)!.from, drafts.length - HI.length, 'the last real one, not the first');
  assert.equal(replyStart(two, { asked: true })!.from, two.indexOf(M) + M.length, 'asked about it: the one that opens a line');
  assert.equal(replyStart(`计划${APP_OPENING_MARKER}……`)!.planned, true);
  assert.equal(afterNamedMarker(`after ${M}.`), '');
  assert.deepEqual(replyAfterOpening('嗯，我在呢。'), { text: '嗯，我在呢。', state: 'missing', before: 0, cut: 0, rules: [] });
});
