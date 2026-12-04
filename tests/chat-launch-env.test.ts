// I-246 shared pieces, item 6 (gem's gap 1): a chat block may add a few plain environment variables to its program's start
// (electron/brain/chat-slot/launch.ts ChatLaunch.env), merged on top of claudeEnvironment at the two spawns. Never a key: names that
// sound like one, Claude Code's own plumbing and values shaped like a key are refused before anything starts. The Claude Code block
// adds none, so its processes get exactly claudeEnvironment() as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { chatLaunch, launchEnvironmentProblem, launchEnvOption, provideChatLaunch, withLaunchEnvironment } from '../electron/brain/chat-slot/launch';
import { ClaudeChatProcess } from '../electron/brain/claude-process';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { parseEdition } from '../shared/foundation/edition.mjs';
import { manualClock } from './helpers/manual-clock';

const ROOT = path.resolve(import.meta.dirname, '..');
const mumi = parseEdition(JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures/edition-direct.json'), 'utf8')));

const KEY_SHAPED = ['sk-' + 'a1b2c3d4e5f6g7h8', 'Bearer abc', 'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0', 'A'.repeat(20) + 'b'.repeat(20)];

test('plain variables pass; a key never does, by its name or by its value, nor Claude Code\'s own plumbing', () => {
  assert.equal(launchEnvironmentProblem(undefined), null);
  assert.equal(launchEnvironmentProblem({ ELECTRON_RUN_AS_NODE: '1', SH_RELAY_SCRIPT: 'C:\\Program Files\\one garden\\resources\\relay.mjs' }), null);
  for (const name of ['DEEPSEEK_API_KEY', 'OPENAI_TOKEN', 'MY_SECRET', 'DB_PASSWORD', 'X_AUTH', 'GOOGLE_CREDENTIALS', 'SESSION_ID', 'ANTHROPIC_BASE_URL', 'CLAUDE_CONFIG_DIR', 'claudecode'])
    assert.match(launchEnvironmentProblem({ [name]: 'x' }) ?? '', /不能带/, name);
  for (const value of KEY_SHAPED) assert.match(launchEnvironmentProblem({ SH_X: value }) ?? '', /像一把密钥/, value.slice(0, 8));
  for (const env of [{ 'BAD NAME': 'x' }, { SH_X: 'a\nb' }, { SH_X: 1 }, ['x'], null, Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`SH_${i}`, 'x']))])
    assert.ok(launchEnvironmentProblem(env), JSON.stringify(env));
});

test('the spawn\'s environment: the same object when the block adds nothing; its plain variables on top otherwise; a key throws', () => {
  const base = { PATH: 'x', NO_COLOR: '1' };
  assert.equal(withLaunchEnvironment(base, undefined), base);
  assert.equal(withLaunchEnvironment(base, {}), base);
  assert.deepEqual(withLaunchEnvironment(base, { ELECTRON_RUN_AS_NODE: '1' }), { PATH: 'x', NO_COLOR: '1', ELECTRON_RUN_AS_NODE: '1' });
  assert.throws(() => withLaunchEnvironment(base, { MUMI_API_KEY: 'x' }), /不能带/);
  assert.throws(() => withLaunchEnvironment(base, { SH_X: KEY_SHAPED[0] }), /像一把密钥/);
  assert.deepEqual(launchEnvOption({ program: 'p', leadingArgs: [] }), {}, 'options keep their old shape');
  assert.deepEqual(launchEnvOption({ program: 'p', leadingArgs: [], env: { SH_X: '1' } }), { launchEnv: { SH_X: '1' } });
});

test('a block\'s launcher: its variables come back frozen; one that carries a key is refused before anything starts', async () => {
  let env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1' };
  provideChatLaunch('mumi-direct', async () => ({ program: 'C:\\apps\\mumi.exe', leadingArgs: ['relay.mjs'], env }));
  const launch = await chatLaunch(mumi);
  assert.deepEqual(launch.env, { ELECTRON_RUN_AS_NODE: '1' });
  assert.ok(Object.isFrozen(launch.env));
  env = { MUMI_API_KEY: 'x' };
  await assert.rejects(chatLaunch(mumi), /不能带 MUMI_API_KEY/);
  env = { SH_X: KEY_SHAPED[0] };
  await assert.rejects(chatLaunch(mumi), /像一把密钥/);
});

test('the long-lived chat process gets the block\'s variables on top of claudeEnvironment, and refuses a key one', async () => {
  const seen: NodeJS.ProcessEnv[] = [];
  const spawn = ((_file: string, _args: string[], options: { env: NodeJS.ProcessEnv }) => {
    seen.push(options.env);
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => { setImmediate(() => child.emit('close', null)); return true; } });
    return child;
  }) as never;
  const clock = manualClock();
  const gate = new ClaudeStartGate({ now: clock.now, timers: clock.timers });
  gate.enterNow()!.answered();
  const start = (launchEnv?: Record<string, string>) => ClaudeChatProcess.start({ binary: 'claude', model: 'sonnet', systemPrompt: '你好', spawn, gate, timers: clock.timers, ...(launchEnv ? { launchEnv } : {}) });
  (await start()).close();
  assert.equal(seen[0].SH_RELAY, undefined);
  assert.equal(seen[0].NO_COLOR, '1', 'claudeEnvironment as before');
  (await start({ SH_RELAY: 'on' })).close();
  assert.equal(seen[1].SH_RELAY, 'on');
  assert.equal(seen[1].NO_COLOR, '1');
  await assert.rejects(start({ SH_RELAY: KEY_SHAPED[0] }), /像一把密钥/);
  assert.equal(seen.length, 2, 'nothing started with it');
});
