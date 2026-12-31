// I-246 step 4: a made-up agent, from end to end. Under tests/fixtures/edition-direct.json (loaded in a child process through
// tests/helpers/edition-override-hook.mjs) the chat and small-call slots are plugged into an in-process direct block (no child
// process: tests/helpers/direct-chat-block.ts), and the app's own code paths run on it: the chat engine the wiring picks
// (electron/wiring/chat-slot-wiring.ts pluggedChatEngine), her conversation archive (CompanionService), the inner loop's decision and
// a quick judgement (initiative/inner-loop/model.ts, the reactions' one-off call), the reactions' warm-line choice and the usage outlet.
// This is the road deep's and gem's blocks take.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reactionsWantWarmLine } from '../electron/mood/reactions/wiring';
import { claudeSmallCalls, pluggedSmallCalls, smallCallsKeepWarm } from '../electron/brain/small-call';
import { streamClaude } from '../electron/brain/claude';
import { EDITION } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let probed: Record<string, any> | undefined;
function probe(): Record<string, any> {
  if (probed) return probed;
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx',
    path.join(root, 'tests/helpers/fake-agent-probe.ts')], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, windowsHide: true,
    env: { ...process.env, SOFT_HEARTS_TEST_EDITION_FILE: path.join(root, 'tests/fixtures/edition-direct.json') },
  });
  assert.equal(run.status, 0, run.stderr.slice(-3000));
  return (probed = JSON.parse(run.stdout));
}

test('假 agent：聊天走插着的直连块：发一句、收到字、回复只归档一次，第二句照样能聊', () => {
  const o = probe();
  assert.equal(o.edition, 'mumi');
  assert.equal(o.engineActive, false, 'the host\'s engine for a conversation-shaped block keeps nothing warm');
  assert.deepEqual(o.reply.shown, ['你好，', '在呢。']);
  assert.equal(o.reply.error, null);
  assert.equal(o.reply.records, 1);
  assert.deepEqual(o.reply.messages, [['user', '场景:reply', 'complete'], ['assistant', '你好，在呢。', 'complete']], 'archived once, the reply as shown');
  assert.equal(o.reply.total, 2, 'one user message and one reply: archived once, a late second finish adds nothing');
  assert.equal(o.second.error, null);
  assert.ok(o.second.shown.join('').startsWith('收到'), 'an ordinary second turn answers too');
  assert.deepEqual(o.second.messages.map((m: string[]) => [m[0], m[2]]), [['user', 'complete'], ['assistant', 'complete']]);
  assert.equal(o.second.total, 4);
  assert.equal(o.available, 'ok');
});

test('假 agent：启动报告带工具、半路要用工具，都被板子拦下：一个字不出或只出工具之前的字，按安全停止结束', () => {
  const o = probe();
  assert.deepEqual(o.toolsAtStart.shown, [], 'nothing of a turn whose start report lists a tool');
  assert.equal(o.toolsAtStart.error?.unsafe, true);
  assert.deepEqual(o.toolsAtStart.messages, [['user', '场景:tools-at-start', 'complete'], ['assistant', '', 'error']], 'archived once, as an error, with nothing of it');
  assert.equal(o.toolsAtStart.total, 6);
  assert.deepEqual(o.wantsTool.shown, ['先说'], 'only what came before the tool');
  assert.equal(o.wantsTool.error?.unsafe, true);
  assert.equal(o.wantsTool.total, 8);
});

test('假 agent：小调用也走它：内心循环和快速判断用版本的小模型，请求里没有工具字段；看不了图的块照实拒绝、什么都不发', () => {
  const o = probe();
  assert.equal(o.quick, '{"ok":true}');
  assert.equal(o.decide, '{"ok":true}');
  assert.equal(o.smallModel, 'mumi-small');
  const small = o.requests.filter((request: { model: string }) => request.model === 'mumi-small');
  assert.equal(small.length, 2, 'the two small calls, and not the refused picture call');
  for (const request of o.requests) assert.deepEqual(request.keys, ['messages', 'model', 'system'], 'no tools field in any request');
  assert.equal(o.requests.some((request: { images: boolean }) => request.images), false);
  assert.match(o.picture, /看不了图/);
  assert.equal(o.keepsWarm, false);
  assert.equal(o.reactionsWarm, false, 'the reactions build no warm process for a block that keeps none: every reaction is a smallCall');
});

test('假 agent：每一轮的用量交到同一个出口：成功的带数字，被板子停下的报"不知道"（不是 0）', () => {
  const o = probe();
  const chat = o.usage.filter((entry: { call: string }) => entry.call === 'chat');
  assert.deepEqual(chat.map((entry: { known: boolean }) => entry.known), [true, true, false, false], 'reply, second, tools-at-start, wants-tool');
  assert.equal(chat[0].inputTokens, 40);
  const small = o.usage.filter((entry: { call: string }) => entry.call === 'small');
  assert.deepEqual(small.map((entry: { known: boolean }) => entry.known), [true, true, false], 'two answered small calls, then the refused picture');
});

test('Claude 版：小调用插口接的是 Claude Code 那一块（走 streamClaude），反应判断照旧有待命进程', { skip: skipUnlessClaudeCode('smallCalls') }, () => {
  assert.equal(pluggedSmallCalls(), claudeSmallCalls);
  assert.equal(typeof claudeSmallCalls.run, 'function'); // streamClaude, its text in one piece (tests/refused-reply.test.ts)
  assert.equal(smallCallsKeepWarm(), true);
  assert.equal(reactionsWantWarmLine({}), true);
  assert.equal(reactionsWantWarmLine({ ask: async () => '' }), false, 'a test that hands in its own call gets no warm process, as before');
  assert.equal(reactionsWantWarmLine({ ask: async () => '', warmLine: {} }), true);
});
