import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import type { ClaudeTimingInfo } from '../electron/brain/claude-session';
import { adoptToldCut, cutMarkedOnly } from '../electron/brain/claude-session-cut';
import { cutMarkerText, isCutMarkerText, withCutMarker, type CutRecord } from '../shared/foundation/reply-cut';
import type { ChatMessage } from '../shared/foundation/chat';
import { teeCallTiming } from '../electron/voice/voice-call/timing';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';

/**
 * 2026-12-01 (docs/claude/2026-12-01-call-cold-turns.md): in the user's call of 12-01 20:09–20:40 every turn after a barge-in started a
 * new Claude process. The world below is the real voice host, session, archive (her I-134 window, read through the cut-marked archive as
 * the app wires it) and the real persistent chat on the fake CLI. A barge-in files the cut record the app's way; the call's next utterance
 * carries the I-204 note (`turnNote`), as VoiceCallHost.turnNote gives it once.
 */
const NOTE = '\n\n（私有：你上一条回复念到一半被用户打断了。）';
const CUT: CutRecord = { cause: 'user-spoke', known: true, saidEnd: 3, sentenceEnd: 3 }; // right after her "好哒，": the marker sits inside the reply

function probe(note: () => string) {
  const lines: string[] = [], turns: ClaudeTimingInfo[] = [];
  return { lines, turns, options: { longChat: true, chatLog: (line: string) => { lines.push(line); }, turnNote: note,
    timing: { dispatched: (_replyId: string, info: ClaudeTimingInfo) => { turns.push(info); }, firstDelta() {} } } };
}
const settledCount = (w: CallWorld) => w.events.filter(event => event.type === 'continuation' && event.state === 'settled').length;

/** One line said with her quiet; its reply is written, her voice starts, the utterance settles. */
async function plainTurn(w: CallWorld, text: string): Promise<string> {
  const before = w.starts().length, settled = settledCount(w);
  w.quiet();
  await w.say(text);
  await until(() => w.starts().length === before + 1 && w.completed.includes(w.starts()[before]), 'reply to ' + text);
  const replyId = w.starts()[before];
  w.voiced(replyId);
  await until(() => settledCount(w) === settled + 1, 'settled ' + text);
  await w.host.drain(); await w.service.flush();
  return replyId;
}

test('a cold call opens with the confirmed form of address, like text chat', CALL_TEST, async t => {
  await callWorld(async w => {
    await w.service.relationship.setNickname('fixture-character', '小满');
    await plainTurn(w, '你怎么称呼我？');
    const first = (await w.claude.inputs()).find(row => row.user !== undefined)?.prompt ?? '';
    t.diagnostic(JSON.stringify(first.split('\n').filter(line => line.includes('小满'))));
    assert.ok(first.includes('用户同意你这样称呼用户：“小满”。自然地用，不必每句都叫。'));
    await plainTurn(w, '再聊一句');
    const prompts = (await w.claude.inputs()).filter(row => row.user !== undefined);
    assert.equal((await w.claude.spawns()).length, 1);
    assert.ok(prompts[1]?.prompt && !prompts[1].prompt.includes('用户同意你这样称呼用户'));
  });
});

/** The 12-01 shape: a line, an add-on before her voice (I-197), her reply, a barge-in over it, then plain turns. */
async function theCall(w: CallWorld, cut: () => void): Promise<void> {
  await w.say('#hold:g 讲个故事吧');
  await until(() => w.starts().length === 1 && w.text(w.starts()[0]).length > 0, 'first text');
  w.advance(1700);
  await w.say('要短一点', { seconds: 0.3 });
  await until(() => w.starts().length === 2 && w.completed.includes(w.starts()[1]), 'the reply that answers both');
  w.voiced(w.starts()[1]);
  await until(() => settledCount(w) === 1, 'settled');
  await w.host.drain(); await w.service.flush();
  // She is reading it; the user talks over her (the app: VoiceCallHost.heardOverHer -> bargeIn -> onCut -> VoiceChatHost.fileCut).
  w.host.fileCut(w.starts()[1], CUT);
  cut();
  await plainTurn(w, '等一下我想问别的');
  await plainTurn(w, '第三句');
  await plainTurn(w, '第四句');
}

test('the 12-01 call: after a barge-in the next call turns stay on the one warm process (the cut she is told about lines up)', CALL_TEST, async () => {
  let pending = '';
  const p = probe(() => { const note = pending; pending = ''; return note; });
  await callWorld(async w => {
    await theCall(w, () => { pending = NOTE; });
    assert.deepEqual(p.turns.map(info => info.process), ['cold', 'warm', 'warm', 'warm', 'warm'], JSON.stringify(p.lines));
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'warm', 'warm', 'warm', 'warm']);
    assert.equal((await w.claude.spawns()).length, 1, 'one Claude process for the whole call');
    assert.deepEqual(p.lines, [], 'nothing was closed');
    const prompts = (await w.claude.inputs()).filter(row => row.user !== undefined).map(row => row.prompt ?? '');
    const told = prompts[2];
    assert.ok(told.includes('念到一半被用户打断'), 'the turn after the barge-in tells her the cut');
    assert.ok(!told.includes('讲个故事吧'), 'and resends nothing she already knows');
    assert.ok(!prompts.some(prompt => prompt.includes(cutMarkerText(CUT, 'zh-CN'))), 'the marker is never written to her warm process: the note told it');
  }, p.options);
});

test('without the note a cut reply still opens a fresh process with her whole window, marker and all (the old guarantee)', CALL_TEST, async () => {
  const p = probe(() => '');
  await callWorld(async w => {
    await theCall(w, () => {});
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'warm', 'diverged-reply', 'warm', 'warm']);
    assert.deepEqual(p.turns.map(info => info.process), ['cold', 'warm', 'cold', 'warm', 'warm']);
    assert.equal((await w.claude.spawns()).length, 2);
    const prompts = (await w.claude.inputs()).filter(row => row.user !== undefined).map(row => row.prompt ?? '');
    assert.ok(prompts[2].includes(cutMarkerText(CUT, 'zh-CN')), 'the new process reads the reply as her history shows it');
  }, p.options);
});

test('cutMarkedOnly: exactly one app marker at one place, only blanks around it; anything else is a real difference', () => {
  const reply = '好哒，讲个故事。从前有座山。山里有座庙。';
  const marker = cutMarkerText(CUT, 'zh-CN');
  const marked = withCutMarker(reply, { ...CUT, saidEnd: 8, sentenceEnd: 8 }, 'zh-CN');
  assert.equal(marked, `好哒，讲个故事。\n${marker}\n从前有座山。山里有座庙。`);
  assert.equal(cutMarkedOnly(marked, reply), true);
  assert.equal(cutMarkedOnly(withCutMarker(reply, { ...CUT, known: false }, 'zh-CN'), reply), true, 'the marker at the end');
  assert.equal(cutMarkedOnly(withCutMarker(reply, { cause: 'pulled-away', known: true, saidEnd: 8, sentenceEnd: 14 }, 'en'), reply), true, 'any cause and language');
  assert.equal(cutMarkedOnly(reply, reply), false, 'no marker: not this case');
  assert.equal(cutMarkedOnly(`好哒，讲个故事。\n${marker}\n从前有座山。\n${marker}\n山里有座庙。`, reply), false, 'two markers');
  assert.equal(cutMarkedOnly(`${marker}\n好哒，讲个故事。\n${marker}\n从前有座山。`, `好哒，讲个故事。\n${marker}\n从前有座山。`), false,
    'one reply is cut once: a second marker is never taken as the same reply');
  assert.equal(cutMarkedOnly(`好哒，讲个故事。\n${marker}\n从前有座水。山里有座庙。`, reply), false, 'a word differs');
  assert.equal(cutMarkedOnly(`好哒，讲个故事。\n${marker}\n山里有座庙。`, reply), false, 'a sentence missing');
  assert.equal(cutMarkedOnly(`好哒，讲个故事。${marker}从前有座山。山里有座庙。`, reply), false, 'not a line of its own');
  assert.equal(cutMarkedOnly(`好哒，讲个故事。\n（念到这里被打断了吧）\n从前有座山。山里有座庙。`, reply), false, 'only the app\'s own words');
  assert.equal(cutMarkedOnly(marker, ''), false);
  assert.equal(isCutMarkerText(` ${marker} `), true);
  assert.equal(isCutMarkerText('念到这里被打断'), false, 'the brackets belong to it');
});

test('adoptToldCut: only her newest reply takes the window\'s cut form, and only when the window then lines up', () => {
  const reply = '好哒，讲个故事。从前有座山。';
  const marked = withCutMarker(reply, { ...CUT, saidEnd: 8, sentenceEnd: 8 }, 'zh-CN');
  const known = (): ChatMessage[] => [{ role: 'user', content: '早' }, { role: 'assistant', content: '早呀' }, { role: 'user', content: '讲个故事' }, { role: 'assistant', content: reply }];
  const lined = known();
  assert.equal(adoptToldCut(lined, [{ role: 'user', content: '早' }, { role: 'assistant', content: '早呀' }, { role: 'user', content: '讲个故事' }, { role: 'assistant', content: marked }]), true);
  assert.equal(lined[3].content, marked, 'the record now reads as her history');
  assert.deepEqual(lined.slice(0, 3), known().slice(0, 3), 'nothing else changed');
  const older = [{ role: 'user', content: '早' }, { role: 'assistant', content: withCutMarker('早呀，今天好冷。要穿厚点。', CUT, 'zh-CN') }] as ChatMessage[];
  const olderKnown: ChatMessage[] = [{ role: 'user', content: '早' }, { role: 'assistant', content: '早呀，今天好冷。要穿厚点。' }, { role: 'user', content: '嗯' }, { role: 'assistant', content: '好' }];
  assert.equal(adoptToldCut(olderKnown, [...older, { role: 'user', content: '嗯' }, { role: 'assistant', content: '好' }]), false, 'a marker in an older reply is not the one she is told about now');
  const other = known();
  assert.equal(adoptToldCut(other, [{ role: 'user', content: '早' }, { role: 'assistant', content: '早呀！' }, { role: 'user', content: '讲个故事' }, { role: 'assistant', content: marked }]), false, 'another difference stays a difference');
  assert.deepEqual(other, known(), 'and the record is left as it was');
});

test('journal: a call turn says why it did not reuse the warm process (closed words, never text)', () => {
  const rows: { process: string; reuse?: string }[] = [];
  const tee = teeCallTiming(undefined, { on: () => true, record: (process, _ms, reuse) => { rows.push({ process, ...(reuse ? { reuse } : {}) }); } }, () => 0);
  tee.dispatched('r1', { mode: 'persistent', process: 'cold', sessionTurn: 1, reuse: 'diverged-reply' }); tee.firstDelta('r1');
  tee.dispatched('r2', { mode: 'persistent', process: 'warm', sessionTurn: 2, reuse: 'warm' }); tee.firstDelta('r2');
  tee.dispatched('r3', { mode: 'per-message', process: 'cold', sessionTurn: 0 }); tee.firstDelta('r3');
  assert.deepEqual(rows, [{ process: 'cold', reuse: 'diverged-reply' }, { process: 'warm', reuse: 'warm' }, { process: 'cold' }]);
  const built = buildJournalEntry({ type: 'voice-call', characterId: 'c1', event: 'claude', process: 'cold', firstDeltaMs: 2400, reuse: 'diverged-reply' } as never, 1_800_000_000_000)!;
  assert.equal((built as { reuse?: string }).reuse, 'diverged-reply');
  const tr = (text: string, ...args: unknown[]) => args.reduce<string>((out, arg, index) => out.replace(`{${index}}`, String(arg)), text);
  assert.match(describeJournalEntry(built, tr), /没接上：diverged-reply/);
  const odd = buildJournalEntry({ type: 'voice-call', characterId: 'c1', event: 'claude', process: 'cold', firstDeltaMs: 1, reuse: '一句聊天' } as never, 1_800_000_000_000)!;
  assert.equal((odd as { reuse?: string }).reuse, undefined, 'only the closed words are kept');
});

/**
 * The main cause (coordinator's read of the real data: every NEW utterance of the 12-01 call was cold, only the add-on legs were warm).
 * Once her archive holds one I-209 stage line, her window labels every user message "你（用户）：…", and a message that starts a new day or
 * comes 3 hours after the one before gets a time marker; the voice leg sent the bare words, so the next window never lined up (diverged-user).
 */
const STAGE_AGO = 4 * 3_600_000; // a stage line 4 hours ago: the first call line is also the one with a time marker
async function stageLine(w: CallWorld): Promise<void> {
  await w.service.memory.appendStageLine(w.service.currentScope(), { id: 'stage-line-1', text: '大家好呀', at: Date.now() - STAGE_AGO, role: 'user' });
}

test('her archive holds a stage line (and the call starts 4 h later): every new call utterance stays on the one warm process', CALL_TEST, async () => {
  const p = probe(() => '');
  await callWorld(async w => {
    await stageLine(w);
    for (const line of ['第一句', '第二句', '第三句', '第四句']) await plainTurn(w, line);
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'warm', 'warm', 'warm'], JSON.stringify(p.lines));
    assert.equal((await w.claude.spawns()).length, 1);
    const users = await w.claude.users();
    assert.match(users[0], /^【\d+月\d+日 \d\d:\d\d】你（用户）：第一句$/u, 'the first line goes out as her window will read it: marker and label');
    assert.deepEqual(users.slice(1), ['你（用户）：第二句', '你（用户）：第三句', '你（用户）：第四句']);
    const archived = w.service.memory.chatWindowSource(w.service.currentScope()).filter(message => message.role === 'user').map(message => message.content);
    assert.deepEqual(archived, ['大家好呀', '第一句', '第二句', '第三句', '第四句'], 'the archive keeps the words only (the label and marker are the window\'s)');
  }, p.options);
});

test('a call over midnight: she answers after it what was said before it; the next lines stay on the one warm process', CALL_TEST, async () => {
  const p = probe(() => '');
  await callWorld(async w => {
    let now = new Date().setHours(23, 59, 0, 0); // the clock of this call: a millisecond a look
    const faked = mock.method(Date, 'now', () => ++now);
    const begin = w.service.memory.beginTurn.bind(w.service.memory);
    try {
      await plainTurn(w, '第一句');
      w.service.memory.beginTurn = async (...args) => { const turn = await begin(...args); now += 120_000; return turn; }; // filed before midnight; her first word comes after it
      await plainTurn(w, '第二句');
      w.service.memory.beginTurn = begin;
      await plainTurn(w, '第三句'); await plainTurn(w, '第四句');
    } finally { faked.mock.restore(); }
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'warm', 'warm', 'warm'], JSON.stringify(p.lines));
    const users = await w.claude.users();
    assert.deepEqual([users[1], users[3]], ['第二句', '第四句']); assert.match(users[2], /^【\d+月\d+日 00:01】第三句$/u, 'the first line after midnight says the new day');
  }, p.options);
});

test('the same call without the lead (the build before the fix): every new utterance reopens (diverged-user)', CALL_TEST, async () => {
  const p = probe(() => '');
  await callWorld(async w => {
    await stageLine(w);
    for (const line of ['第一句', '第二句', '第三句']) await plainTurn(w, line);
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'diverged-user', 'diverged-user']);
    assert.equal((await w.claude.spawns()).length, 3);
  }, { ...p.options, lead: false });
});

test('stage line + the 12-01 shape (add-on, barge-in, plain lines): one warm process; the add-on utterance regroups with its lead', CALL_TEST, async () => {
  let pending = '';
  const p = probe(() => { const note = pending; pending = ''; return note; });
  await callWorld(async w => {
    await stageLine(w);
    await theCall(w, () => { pending = NOTE; });
    assert.deepEqual(p.turns.map(info => info.reuse), ['first', 'warm', 'warm', 'warm', 'warm'], JSON.stringify(p.lines));
    assert.equal((await w.claude.spawns()).length, 1);
    const users = await w.claude.users();
    assert.ok(users[0].endsWith('你（用户）：#hold:g 讲个故事吧') && users[1] === '要短一点', 'only the utterance\'s first leg carries the lead');
  }, p.options);
});
