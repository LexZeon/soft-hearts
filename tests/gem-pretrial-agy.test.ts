// soft hearts gem (I-246, joined to main's third batch): the pretrial's stand-in agy (scripts/editions/gem/pretrial-agy.mjs). The protocol on
// its own (what it says to the app and to the pretrial runner), then the real Antigravity block through its real starter talking to it as
// the pretrial runs it (node <script> <marker> <log folder>/spawn-<n>.jsonl <agy argv>) with the real relay runner
// (scripts/lib/claude-smoke-fixture.mjs): words arrive, the persona reaches the runner, a stop ends the turn at the runner, a runner
// failure is her failure. Nothing here can reach a real agy (the block's program is the stand-in, through the test seam).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ChatTurnEnd, ChatTurnSink } from '../electron/brain/chat-slot/contract';
import { CHAT_ONLY, agentDefinition } from '../electron/brain/chat-slot/antigravity/agent-file';
import { AGY_DENY_RULES } from '../electron/brain/chat-slot/antigravity/tool-rules';
import { createClaudeFixture } from '../scripts/lib/claude-smoke-fixture.mjs';
import { smokeChatStandIn } from '../scripts/lib/smoke-stand-in.mjs';
import { EDITION } from '../shared/foundation/edition.mjs';
import { PRETRIAL_AGY_MARKER, agentSystemPrompt, createRelayFakeAgy } from '../scripts/editions/gem/pretrial-agy.mjs';
import { agyWorld } from './helpers/gem-agy-world';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'editions', 'gem', 'pretrial-agy.mjs');
const SYSTEM = '你是 Gene，一个桌面陪伴角色。';
const ARGS = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--agent', 'companion', '--model', 'gemini-4-hydrogen-low', '--settings', 'D:\\homes\\one\\deny.json'];
const SETTINGS = JSON.stringify({ permissions: { deny: [...AGY_DENY_RULES] } });
const pause = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, what: string, ms = 10_000): Promise<void> {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`); await pause(10); }
}

function protocol(args = ARGS) {
  const out: any[] = [], toRunner: any[] = [], logs: any[] = [];
  let idle = 0;
  const fake = createRelayFakeAgy({ args, agentFile: agentDefinition(SYSTEM), output: event => out.push(event), relay: message => toRunner.push(message), log: entry => logs.push(entry),
    idle: () => { idle++; }, spawn: 3, pid: 9, readSettings: () => SETTINGS });
  const user = (content: string) => fake.line(JSON.stringify({ event: 'user', message: { content } }));
  return { fake, out, toRunner, logs, user, idle: () => idle };
}

test('预试用的假 agy：开头一次 init、hello 带 agent 文件里的人设；每一轮的话交给预试用、字一段段回来、一轮一个 result', () => {
  const { fake, out, toRunner, logs, user } = protocol();
  assert.equal(out[0].event, 'init');
  assert.equal(out[0].init.agent, 'companion', 'the custom agent is named, so the block reports no usable tools');
  assert.deepEqual(toRunner[0], { type: 'hello', spawn: 3, pid: 9, argvOk: true, reason: null, model: 'gemini-4-hydrogen-low', systemPrompt: agentSystemPrompt(agentDefinition(SYSTEM)), cwdEmpty: null });
  assert.ok(toRunner[0].systemPrompt.startsWith(SYSTEM) && toRunner[0].systemPrompt.endsWith(CHAT_ONLY), 'the agent file body: the system prompt and the chat-only sentence');
  user('第一句');
  assert.deepEqual(toRunner[1], { type: 'turn', seq: 1, text: '第一句', images: [] });
  user('排队的第二句');
  assert.equal(toRunner.length, 2, 'a second message waits for the first turn to end');
  fake.fromRunner({ type: 'delta', seq: 1, text: '你好' });
  fake.fromRunner({ type: 'delta', seq: 7, text: '别的轮' });
  fake.fromRunner({ type: 'delta', seq: 1, text: '，在呢。' });
  fake.fromRunner({ type: 'done', seq: 1 });
  const deltas = out.filter(event => event.event === 'step_update' && event.step_update.step_type === 'agent_response').map(event => event.step_update.text_delta);
  assert.deepEqual(deltas, ['你好', '，在呢。'], 'a delta for another turn is dropped');
  const results = out.filter(event => event.event === 'result');
  assert.equal(results.length, 1);
  assert.equal(results[0].result.status, 'SUCCESS');
  assert.equal(results[0].result.response, '你好，在呢。');
  assert.equal(results[0].result.num_turns, 1);
  assert.deepEqual(toRunner[2], { type: 'turn', seq: 2, text: '排队的第二句', images: [] }, 'the queued message starts when the first ends');
  fake.fromRunner({ type: 'fail', seq: 2, message: '合成的失败' });
  const second = out.filter(event => event.event === 'result')[1].result;
  assert.equal(second.status, 'ERROR');
  assert.equal(second.error, '合成的失败');
  assert.equal(second.num_turns, 2, 'totals over the process, so the block reads it as new');
  assert.ok(logs.every(entry => !JSON.stringify(entry).includes('第一句')), 'the log never holds what was said');
});

test('预试用的假 agy：参数不对、预试用断开都只回失败，不交给预试用；输入关掉时进行中的一轮在预试用那边取消', () => {
  const wrong = protocol(ARGS.slice(0, 7));
  assert.equal(wrong.toRunner[0].argvOk, false);
  wrong.user('你好');
  assert.equal(wrong.toRunner.length, 1, 'a turn on a wrong argv never reaches the runner');
  assert.equal(wrong.out.find(event => event.event === 'result').result.status, 'ERROR');

  const gone = protocol();
  gone.fake.runnerClosed();
  gone.user('你好');
  assert.equal(gone.toRunner.length, 1);
  assert.equal(gone.out.find(event => event.event === 'result').result.status, 'ERROR');

  const closed = protocol();
  closed.user('一直等着的一句');
  closed.fake.close();
  assert.deepEqual(closed.toRunner.at(-1), { type: 'cancel', seq: 1, reason: 'closed' });
  assert.equal(closed.idle(), 1);
  closed.fake.fromRunner({ type: 'done', seq: 1 });
  assert.equal(closed.out.filter(event => event.event === 'result').length, 0, 'nothing reaches agy\'s output after the cancel');

  const raw = protocol();
  raw.user('你好');
  raw.fake.fromRunner({ type: 'delta', seq: 1, text: '\u0000soft-hearts-pretrial-raw:{"type":"system"}' });
  assert.equal(raw.out.filter(event => event.event === 'step_update' && event.step_update.step_type === 'agent_response').length, 0, 'a raw Claude Code event is not her words');
});

test('这一版的替身声明的预试用假程序就是这个假 agy（scripts/pretrial/edition-fake.mjs 的 pretrialChatPlan 照它走），预试用不会起真的 agy', async () => {
  const standIn = await smokeChatStandIn();
  assert.equal(EDITION.slots.chat, 'antigravity');
  assert.deepEqual(standIn.pretrial, { script: 'scripts/editions/gem/pretrial-agy.mjs', marker: PRETRIAL_AGY_MARKER });
  assert.equal(standIn.process, 'per-conversation');
  assert.equal(standIn.programVariable, 'CLAUDE_PATH');
});

test('真的 Antigravity 块经真的启动器对着预试用的假 agy 和真的预试用接收端：字到、人设到、停下在接收端取消、接收端失败就是她的失败', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sh-gem-pretrial-'));
  const fixture = await createClaudeFixture({ root, respond: turn => {
    if (turn.text.includes('等着')) return undefined; // held until the block stops it
    if (turn.text.includes('失败')) { turn.fail('合成的失败'); return undefined; }
    return ['你好', '，在呢。'];
  } });
  const world = agyWorld({ command: [process.execPath, SCRIPT, PRETRIAL_AGY_MARKER, path.join(fixture.fakeLog, 'spawn-1.jsonl')] });
  const ends: ChatTurnEnd[] = [], deltas: string[] = [];
  const sink: ChatTurnSink = { report: () => {}, answered: () => {}, delta: text => deltas.push(text), toolWanted: what => assert.fail(`tool ${what}`), end: end => ends.push(end) };
  try {
    const line = await world.slot.open({ model: '', systemPrompt: SYSTEM });
    line.send({ text: '你好呀' }, sink, new AbortController().signal);
    await until(() => ends.length === 1, 'the first reply');
    assert.equal(ends[0].ok, true);
    assert.equal(ends[0].ok && ends[0].output, '你好，在呢。');
    assert.ok(deltas.length >= 1);
    assert.equal(fixture.spawns.length, 1);
    assert.equal(fixture.spawns[0].argvOk, true, 'the block\'s exact argv, with its deny file');
    assert.equal(fixture.spawns[0].model, 'gemini-4-hydrogen-low');
    assert.ok(fixture.spawns[0].systemPrompt.includes(SYSTEM), 'the persona reaches the runner (the pretrial reads systemPrompt + text)');
    assert.equal(fixture.turns[0].text, '你好呀');

    line.send({ text: '第二句' }, sink, new AbortController().signal);
    await until(() => ends.length === 2, 'the second reply');
    assert.equal(ends[1].ok, true);
    assert.equal(fixture.spawns.length, 1, 'the same agy for the next turn');

    line.send({ text: '这一句会失败' }, sink, new AbortController().signal);
    await until(() => ends.length === 3, 'the failure');
    assert.equal(ends[2].ok, false, 'a runner failure is her failure');

    const stop = new AbortController();
    const line2 = await world.slot.open({ model: '', systemPrompt: SYSTEM });
    line2.send({ text: '一直等着' }, sink, stop.signal);
    await until(() => fixture.turns.some(turn => turn.text === '一直等着'), 'the held turn at the runner');
    stop.abort();
    await until(() => ends.length === 4, 'the stopped turn ends');
    const held = fixture.turns.find(turn => turn.text === '一直等着')!;
    await until(() => held.cancelled, 'the runner hears the turn is gone');
    assert.deepEqual(fixture.errors, []);
    line.close(); line2.close();
  } finally {
    await world.dispose();
    for (let i = 0; i < 40; i++) { try { rmSync(root, { recursive: true, force: true }); break; } catch { await pause(50); } }
  }
});
