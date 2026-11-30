// soft hearts gem: the packaging smoke's chat stand-in for this edition (scripts/editions/gem/smoke-stand-in.mjs, fake-agy.mjs) and the
// one way the Antigravity block reaches it (electron/brain/chat-slot/antigravity/process.ts harnessPlaceholder). The packaged smoke itself
// runs in the candidate (node scripts/dev/ops.mjs candidate); here: the stand-in passes the shared check, the fake agy accepts exactly the
// block's argv and speaks the stream the block reads, through the block's real starter and its engine, writing the log shape the smoke
// reads; and the harness's placeholder is used only where a launch hook is installed and the file is that placeholder.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkStandIn, smokeChatStandIn } from '../scripts/lib/smoke-stand-in.mjs';
import { FAKE_CLAUDE_HOLD, FAKE_CLAUDE_REPLY, readFakeClaudeLogs } from '../scripts/lib/fake-claude.mjs';
import { SMOKE_STAND_IN } from '../scripts/editions/gem/smoke-stand-in.mjs';
import { FAKE_AGY_DENY, FAKE_AGY_MARKER, verifyAgyArguments } from '../scripts/editions/gem/fake-agy.mjs';
import { createAgyChatEngine } from '../electron/brain/chat-slot/antigravity/engine';
import { AGY_DENY_RULES, agySettings } from '../electron/brain/chat-slot/antigravity/tool-rules';
import { agyArguments, harnessPlaceholder } from '../electron/brain/chat-slot/antigravity/process';
import { agyModel } from '../electron/brain/chat-slot/antigravity/models';
import { CLAUDE_LAUNCH_HOOK } from '../electron/brain/claude-launch';
import { EDITION } from '../shared/foundation/edition.mjs';
import { agyWorld } from './helpers/gem-agy-world';

const { CLAUDE_PLACEHOLDER_TEXT } = await import(new URL('../scripts/lib/smoke-isolation.mjs', import.meta.url).href) as { CLAUDE_PLACEHOLDER_TEXT: string };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('冒烟用的假 agy：过得了共用的检查；型号就是这一版把冒烟配置里的 haiku 读成的型号', async () => {
  const checked = checkStandIn(SMOKE_STAND_IN, 'scripts/editions/gem/smoke-stand-in.mjs');
  assert.equal(checked.script, 'scripts/editions/gem/fake-agy.mjs');
  assert.equal(checked.model, agyModel('haiku'), 'the smoke profile selects haiku; the block starts agy with this edition\'s small model');
  assert.deepEqual([...FAKE_AGY_DENY], [...AGY_DENY_RULES], 'the fake checks the block\'s whole deny list');
  if (EDITION.id === 'gem') assert.equal((await smokeChatStandIn()).script, checked.script, 'the smoke picks it on this edition');
});

test('假 agy 只认这一块真的启动参数：固定的几项、型号、带整张拒绝表的设置文件', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'sh-fake-agy-args-'));
  try {
    const settings = path.join(folder, 'deny.json');
    writeFileSync(settings, JSON.stringify(agySettings()));
    assert.deepEqual(verifyAgyArguments(agyArguments({ model: 'gemini-4-hydrogen-low', settings, agent: 'companion' })), { ok: true, model: 'gemini-4-hydrogen-low' });
    assert.equal(verifyAgyArguments(agyArguments({ model: 'm', effort: 'high', settings, agent: 'companion' })).ok, true);
    writeFileSync(settings, JSON.stringify({ permissions: { deny: ['command(*)'] } }));
    assert.equal(verifyAgyArguments(agyArguments({ model: 'm', settings, agent: 'companion' })).ok, false, 'a missing deny rule');
    assert.equal(verifyAgyArguments(['--input-format', 'stream-json']).ok, false);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('假 agy 经这一块真的启动代码和引擎跑：开场带窗口、第二句只发新的、WAIT 一直等到 agy 被结束；日志是冒烟读的样子', { timeout: 30_000 }, async () => {
  const log = mkdtempSync(path.join(tmpdir(), 'sh-fake-agy-log-'));
  const world = agyWorld({ command: [process.execPath, path.join(root, SMOKE_STAND_IN.script), FAKE_AGY_MARKER, path.join(log, 'spawn-0.jsonl')] });
  const engine = createAgyChatEngine(world.slot, { provider: () => ({ kind: 'claude', model: 'haiku' }) });
  try {
    const window: { role: 'user' | 'assistant'; content: string }[] = [];
    const say = async (text: string, signal = new AbortController().signal) => {
      window.push({ role: 'user', content: text });
      const shown: string[] = [];
      const outcome = await engine.stream({ kind: 'chat', model: 'haiku', workingDirectory: '', writable: false, prompt: text, replyId: `r-${window.length}`,
        session: { key: 'one', basePersona: '角色名称：小测', persona: '角色名称：小测', messages: [...window] } }, signal, (type, piece) => { if (type === 'delta') shown.push(piece); });
      window.push({ role: 'assistant', content: outcome.output });
      return shown.join('').replace(/<sh-open[^>]*>/g, ''); // the app's reply protocol takes the opening marker off
    };
    assert.equal(await say('你好'), FAKE_CLAUDE_REPLY.join(''));
    assert.equal(await say('第二句'), FAKE_CLAUDE_REPLY.join(''));
    const stop = new AbortController();
    const held = say(FAKE_CLAUDE_HOLD, stop.signal).catch(error => error);
    await new Promise(resolve => setTimeout(resolve, 300));
    stop.abort(new Error('新对话'));
    assert.ok(await held instanceof Error);
    const { spawns, turns } = readFakeClaudeLogs(log);
    assert.equal(spawns.length, 1);
    assert.deepEqual({ argvOk: spawns[0].start?.argvOk, model: spawns[0].start?.model, cwdEmpty: spawns[0].cwdEmpty, unexpected: spawns[0].unexpected },
      { argvOk: true, model: SMOKE_STAND_IN.model, cwdEmpty: true, unexpected: 0 });
    assert.deepEqual(turns.map(turn => [turn.parsed, turn.opening, turn.historyLength, turn.replies]), [[true, true, 0, 1], [true, false, 0, 1], [true, false, 0, 0]],
      'the opening with an empty window, then follow-ups that send only what is new; the held one never answered');
  } finally { engine.dispose(); await world.dispose(); rmSync(log, { recursive: true, force: true }); }
});

test('冒烟的占位程序：只有装了启动钩子、带着替身环境的两个变量、文件正是那个占位程序时才用它', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'sh-placeholder-'));
  try {
    const placeholder = path.join(folder, 'claude-placeholder.exe'), other = path.join(folder, 'claude.exe');
    writeFileSync(placeholder, CLAUDE_PLACEHOLDER_TEXT);
    writeFileSync(other, 'MZ a real program');
    const env = { CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: path.join(folder, 'home') };
    assert.equal(await harnessPlaceholder(env, undefined, true), placeholder);
    assert.equal(await harnessPlaceholder(env, undefined, false), null, 'no launch hook: nothing could turn it into a stand-in');
    assert.equal(await harnessPlaceholder({ CLAUDE_PATH: placeholder }, undefined, true), null);
    assert.equal(await harnessPlaceholder({ ...env, CLAUDE_PATH: other }, undefined, true), null, 'any other program is never started for her chat');
    assert.equal(await harnessPlaceholder({ ...env, CLAUDE_PATH: path.join(folder, 'missing.exe') }, undefined, true), null);
    assert.equal(typeof (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK], 'undefined');
    assert.equal(await harnessPlaceholder(env), null, 'the default reads whether a hook is installed: none in a test');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('真聊入口的计数声明：行的形状正是块写给 agy 的那一行（用户消息），别的事件不算一次调用', () => {
  const real = SMOKE_STAND_IN.realCount;
  assert.ok(real, 'declared');
  const line = new RegExp(real.line);
  assert.ok(line.test(real.sample));
  assert.ok(line.test(JSON.stringify({ event: 'user', message: { content: '你好，她在吗' } })), 'what session.ts write() sends');
  assert.ok(!line.test(JSON.stringify({ event: 'init', init: {} })));
  assert.ok(!line.test(JSON.stringify({ event: 'result', message: { content: 'x' } })));
  assert.equal(real.liveVariable, 'SOFT_HEARTS_GEM_AGY_LIVE');
});
