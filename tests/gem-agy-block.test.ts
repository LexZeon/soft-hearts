// soft hearts gem (I-246 step 5): the Antigravity block (electron/brain/chat-slot/antigravity/) on the stand-in agy, through its real
// starter. What the contract suite does not look at: what agy is started with, what the block tells the board in which order (its own
// sink calls, without the board), that a turn with an unsafe start is never written to agy, that every stop ends agy's whole process
// tree and the failure kinds. The agy kept running across turns (her chat's engine) is tested in tests/gem-agy-engine.test.ts.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatLine, ChatTurnEnd, ChatTurnSink } from '../electron/brain/chat-slot/contract';
import { AGENT_FRONTMATTER, CHAT_ONLY } from '../electron/brain/chat-slot/antigravity/agent-file';
import { AGY_DENY_RULES } from '../electron/brain/chat-slot/antigravity/tool-rules';
import { AGY_SCENE, agyWorld, type AgyWorld, type AgyWorldOptions } from './helpers/gem-agy-world';

const SYSTEM = '你是 Gene，一个桌面陪伴角色。';
const pause = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, what: string, ms = 8_000): Promise<void> {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`); await pause(10); }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as { code?: string }).code === 'EPERM'; } };

/** Everything the block told its sink, in order (no board in between). */
function recorder() {
  const seen: string[] = [];
  const ends: ChatTurnEnd[] = [];
  const sink: ChatTurnSink = {
    report: report => seen.push(report.tools === null ? 'report:unsaid' : report.tools.length ? `report:${report.tools.length}` : 'report:clean'),
    answered: () => seen.push('answered'),
    delta: text => seen.push(`delta:${text}`),
    toolWanted: what => seen.push(`tool:${what}`),
    end: end => { seen.push('end'); ends.push(end); },
  };
  return { seen, ends, sink };
}

async function withWorld(options: AgyWorldOptions, body: (world: AgyWorld) => Promise<void>): Promise<void> {
  const world = agyWorld(options);
  try { await body(world); } finally { await world.dispose(); }
}

async function open(world: AgyWorld, model = '', systemPrompt = SYSTEM): Promise<ChatLine> { return world.slot.open({ model, systemPrompt }); }

test('agy 是怎么起的：只说话的自定义 agent、整张拒绝表、工作文件夹里只有那份 agent 文件、不带软件和别的 agent 的环境变量', async () => {
  await withWorld({ env: { SOFT_HEARTS_SECRET_LIKE: 'x', CLAUDE_CODE_ENTRYPOINT: 'y', ANTHROPIC_API_KEY: 'z', ELECTRON_RUN_AS_NODE: '1' } }, async world => {
    const line = await open(world);
    const { sink, ends } = recorder();
    line.send({ text: '你好' }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    assert.equal(ends[0].ok, true);
    const start = world.records().find(entry => entry.start)!.start!;
    const flag = (name: string) => start.args[start.args.indexOf(name) + 1];
    assert.deepEqual(start.args.slice(0, 5), ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands']);
    assert.equal(flag('--agent'), 'companion');
    assert.equal(flag('--model'), 'gemini-4-hydrogen-low', 'an empty model is the edition\'s chat model');
    assert.deepEqual(start.settings, { permissions: { deny: [...AGY_DENY_RULES] } }, 'the whole deny list, from the file agy reads');
    assert.deepEqual(AGY_DENY_RULES, ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'], 'the rules, pinned (mcp(*) keeps her chat off the internal channel)');
    assert.deepEqual(start.cwdEntries, ['.agents/', '.agents/agents/', '.agents/agents/companion.md'], 'the folder agy works in holds the agent file and nothing else');
    assert.ok(start.agentFile!.startsWith(['---', ...AGENT_FRONTMATTER, '---'].join('\n')), 'the frontmatter, exactly');
    assert.ok(start.agentFile!.includes(SYSTEM) && start.agentFile!.includes(CHAT_ONLY));
    assert.deepEqual(start.plumbing, [], 'none of the app\'s or other agents\' variables reach agy');
    await pause(150);
    assert.deepEqual(world.records().filter(entry => entry.message !== undefined).map(entry => entry.message), ['你好']);
  });
});

test('启动报告：自定义 agent、整张拒绝表、不自动放行，三样都在才报"没有能用的工具"；少一样就把 agy 列的工具全报上去', async () => {
  await withWorld({}, async world => {
    const line = await open(world);
    const { seen, ends, sink } = recorder();
    line.send({ text: `${AGY_SCENE}reply` }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    assert.equal(seen[0], 'report:clean');
    assert.ok(ends[0].ok && ends[0].output === '你好，在呢。', 'the trailing newline agy ends with is not part of the reply');
    line.close();
  });
  for (const [what, fake] of [['没认出自定义 agent', { FAKE_AGY_AGENT: 'ignored' }], ['权限模式自动放行', { FAKE_AGY_MODE: 'bypassPermissions' }]] as const) {
    await withWorld({ fake }, async world => {
      const line = await open(world);
      await until(() => world.records().some(entry => entry.start), 'agy started');
      await pause(300); // its init is in
      const conversation = guardLine(world.slot, line);
      const shown: string[] = [];
      const end = await conversation.turn({ text: '你好' }, new AbortController().signal, text => shown.push(text));
      assert.ok(!end.ok && end.failure.unsafe, `${what}: a safety stop`);
      assert.deepEqual(shown, []);
      assert.equal(conversation.report?.tools?.length, 60, `${what}: every tool agy named is reported`);
      await pause(150);
      assert.equal(world.records().filter(entry => entry.message !== undefined).length, 0, `${what}: the turn was never written to agy`);
    });
  }
});

test('见工具就停：工具步骤和不认识的步骤都如实报给板子，agy 连同它起的子进程一起结束，之后的字不再读', async () => {
  for (const scene of ['wants-tool', 'unknown-step']) {
    await withWorld({ fake: { FAKE_AGY_CHILD: '1' } }, async world => {
      const line = await open(world);
      const { seen, sink } = recorder();
      line.send({ text: `${AGY_SCENE}${scene}` }, sink, new AbortController().signal);
      await until(() => seen.some(entry => entry.startsWith('tool:')), 'the tool report');
      const start = world.records().find(entry => entry.start)!.start!;
      await until(() => !alive(start.pid) && !alive(start.helper!), 'agy and its helper ended');
      await pause(100);
      assert.deepEqual(seen.filter(entry => entry.startsWith('delta:')), ['delta:先说'], `${scene}: nothing after the tool step`);
      assert.equal(seen.find(entry => entry.startsWith('tool:')), scene === 'wants-tool' ? 'tool:run_command' : 'tool:browser_action');
      assert.equal(line.alive, false);
    });
  }
});

test('一轮只完成一次：agy 报了两次结束、之后又冒字、进程再退出，块自己也只交一次结束，结束之后不再交字', async () => {
  await withWorld({}, async world => {
    const line = await open(world);
    const { seen, ends, sink } = recorder();
    line.send({ text: `${AGY_SCENE}ends-twice` }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    await pause(150);
    line.close();
    const start = world.records().find(entry => entry.start)!.start!;
    await until(() => !alive(start.pid), 'agy ended');
    await pause(100);
    assert.equal(ends.length, 1);
    assert.ok(ends[0].ok && ends[0].output === '一次');
    assert.deepEqual(seen.slice(seen.indexOf('end') + 1), [], 'nothing after the end');
  });
});

test('中途停和用户停下：结束 agy 的整棵进程树；停下那一轮按停下结束，已说的留着', async () => {
  await withWorld({ fake: { FAKE_AGY_CHILD: '1' } }, async world => {
    const line = await open(world);
    const { seen, ends, sink } = recorder();
    line.send({ text: `${AGY_SCENE}held` }, sink, new AbortController().signal);
    await until(() => seen.includes('delta:先说'), 'the first piece');
    assert.equal(line.stopTurn(), true);
    const start = world.records().find(entry => entry.start)!.start!;
    await until(() => !alive(start.pid) && !alive(start.helper!), 'agy and its helper ended');
    await pause(100);
    assert.equal(ends.length, 1);
    assert.ok(ends[0].ok && ends[0].stopped && ends[0].output === '先说');
    assert.equal(ends[0].ok && ends[0].usage, undefined, 'a stopped turn has no usage');
  });
  await withWorld({ fake: { FAKE_AGY_CHILD: '1' } }, async world => {
    const line = await open(world);
    const { seen, sink } = recorder();
    const user = new AbortController();
    line.send({ text: `${AGY_SCENE}held` }, sink, user.signal);
    await until(() => seen.includes('delta:先说'), 'the first piece');
    user.abort(new Error('用户停下了'));
    const start = world.records().find(entry => entry.start)!.start!;
    await until(() => !alive(start.pid) && !alive(start.helper!), 'agy and its helper ended after the user stopped');
  });
});

test('失败分到契约的几类：额度、登录、型号、网络、agy 自己的出错步骤、意外退出、没装 agy', async () => {
  const cases: [string, Record<string, string>, string][] = [
    [`${AGY_SCENE}fails-midway`, {}, 'quota'],
    [`${AGY_SCENE}login`, {}, 'login-expired'],
    ['你好', { FAKE_AGY_START: 'auth' }, 'login-expired'],
    [`${AGY_SCENE}model`, {}, 'not-found'],
    [`${AGY_SCENE}network`, {}, 'network'],
    [`${AGY_SCENE}error-message`, {}, 'other'],
    [`${AGY_SCENE}crash`, {}, 'other'],
  ];
  for (const [text, fake, kind] of cases) {
    await withWorld({ fake }, async world => {
      const line = await open(world);
      const { seen, ends, sink } = recorder();
      line.send({ text }, sink, new AbortController().signal);
      await until(() => ends.length > 0, `the end of ${text}`);
      const end = ends[0];
      assert.ok(!end.ok, text);
      assert.equal(!end.ok && end.failure.kind, kind, text);
      assert.equal(!end.ok && end.failure.unsafe, false);
      assert.ok(!seen.some(entry => entry.includes('AFTER_ERROR')), 'nothing after agy\'s error step');
      if (fake.FAKE_AGY_START && process.env.USERPROFILE) assert.ok(!end.ok && !end.failure.detail.includes(process.env.USERPROFILE ?? '\u0000'), 'the home folder is scrubbed from the detail');
    });
  }
  await withWorld({ command: [path.join(path.parse(process.cwd()).root, 'nowhere-sh-gem', 'agy-missing.exe')] }, async world => {
    const line = await open(world);
    const { ends, sink } = recorder();
    line.send({ text: '你好' }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    assert.equal(!ends[0].ok && ends[0].failure.kind, 'not-found');
  });
});

test('用量：agy 报的是这个进程的累计数，每一轮交的是这一轮的差', async () => {
  await withWorld({}, async world => {
    const line = await open(world);
    const conversation = guardLine(world.slot, line);
    const first = await conversation.turn({ text: '第一句' }, new AbortController().signal, () => {});
    const second = await conversation.turn({ text: '第二句' }, new AbortController().signal, () => {});
    assert.deepEqual(first.ok && first.usage, { inputTokens: 3300, outputTokens: 20, cacheWriteTokens: null, cacheReadTokens: 0, costUsd: null });
    assert.deepEqual(second.ok && second.usage, { inputTokens: 3300, outputTokens: 20, cacheWriteTokens: null, cacheReadTokens: 2900, costUsd: null });
    conversation.close();
  });
});

test('图片：agy 的输入只收文字，图不发过去，换成一句"这一版看不到图"的话', async () => {
  await withWorld({}, async world => {
    const line = await open(world);
    const { ends, sink } = recorder();
    line.send({ text: '看看这个', images: ['data:image/png;base64,AAAA'] }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    const sent = world.records().find(entry => entry.message !== undefined)!.message!;
    assert.ok(sent.startsWith('看看这个') && sent.includes('看不到图片内容') && !sent.includes('base64'));
  });
});

test('会话文件：agy 结束后它的工作文件夹和拒绝表文件都删掉', async () => {
  await withWorld({}, async world => {
    const line = await open(world);
    const { ends, sink } = recorder();
    line.send({ text: '你好' }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    line.close();
    const start = world.records().find(entry => entry.start)!.start!;
    await until(() => !alive(start.pid), 'agy ended');
    await until(() => readdirSync(path.join(world.base, 'ws')).length === 0, 'the session files removed');
  });
});
