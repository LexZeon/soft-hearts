// deep edition: her chat's Harness process must hold no MCP client and no tool (2026-12-04, docs/claude/2026-12-04-deep-acp-mcp.md).
// Measured on the real Harness 0.2.2-rc.5: an MCP client the user's own acp layer adds survives the chat-only patch (a patch names
// entries by id only), Harness starts that server when her chat boots, and its tools reach the model. Three layers close it:
//   1. chat-only.yml turns off the app's own channel entry by its documented ids (the likely way one gets into acp);
//   2. before every start the app reads the composed tree (`--dump-config`) and refuses when an MCP client, a tool plugin, an unknown
//      plugin or an include is left on (electron/brain/chat-slot/deepseek-harness/tree-check.ts);
//   3. inside the process, the plugin hides every global tool from her session and refuses every call (soft-hearts-chat.mjs closeTools),
//      and its tool report now reads Harness 0.2.2's step tool set (before, the report never fired: measured).
// The fixtures are real dumps (tests/fixtures/deep-harness-tree-*.yml): machine paths replaced by made-up ones, and Harness's own
// plan-mode instructions (prose that is not ours to republish) by a short stand-in of the same folded shape.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { guardLine } from '../electron/brain/chat-slot/board';
import { unavailableFailure } from '../electron/brain/chat-slot/deepseek-harness/failures';
import { HARNESS_ARGS, HARNESS_DUMP_ARGS, HarnessUnavailableError } from '../electron/brain/chat-slot/deepseek-harness/resident';
import { NOT_TOOLS, parseComposedTree, pluginRisk, TOOL_PACKAGES, TREE_WORDS, TreeParseError, treeFindings, treeVerdict, unsafeWords } from '../electron/brain/chat-slot/deepseek-harness/tree-check';
import { apply, closeTools, NO_TOOLS_REASON, toolNames } from '../scripts/editions/deep/harness/soft-hearts-chat.mjs';
import { FAKE_DSH_DUMP, fakeComposedTree } from '../scripts/editions/deep/fake-dsh.mjs';
import { harnessWorld } from './helpers/deep-harness-world';

const fixture = (name: string) => readFileSync(path.join('tests', 'fixtures', `deep-harness-tree-${name}.yml`), 'utf8');
/** Where the recorded dumps' app folder was (made up when the fixtures were written). */
const OWN = path.win32.join('D:\\homes\\one\\app\\deepseek-harness', 'soft-hearts-chat.mjs');
const findingsOf = (name: string, own = OWN) => treeFindings(parseComposedTree(fixture(name)), own, 'win32');
const PERSONA = '你是测试角色 Mumi：话少、温柔。';

// ---- the recorded trees ----

test('真树：只聊天补丁合成后的 acp 整棵树读得出来，没有一个工具或 MCP 客户端开着（她自己的插件不算）', () => {
  const entries = parseComposedTree(fixture('chat-only'));
  assert.ok(entries.length > 90, `the whole tree (${entries.length} entries)`);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  assert.equal(byId.get('tool-bash')?.disabled, 'yes');
  assert.equal(byId.get('mcp-resources')?.disabled, 'yes');
  assert.equal(byId.get('plugin-manager')?.disabled, 'expr', 'a !!js expression is read as unknown');
  assert.equal(byId.get('agent-loop')?.name, '@deepseek-ai/dsh-agent-loop');
  assert.match(byId.get('soft-hearts-chat')?.name ?? '', /^file:\/\/\/D:\/homes\/one\/app\/deepseek-harness\/soft-hearts-chat\.mjs$/u, 'a folded (>-) name');
  assert.deepEqual(findingsOf('chat-only'), []);
  assert.equal(treeVerdict({ code: 0, stdout: fixture('chat-only'), stderr: '' }, OWN, 0, 'win32').ok, true);
});

test('真树：用户的 acp 层加的 MCP 客户端（任何 id、没 id、两个、在组里、在 ~/.dsh 那一层）都被找出来；工具插件、include、别的插件也是', () => {
  assert.deepEqual(findingsOf('mcp-other-id'), [{ kind: 'mcp', id: 'my-tools', name: '@deepseek-ai/dsh-mcp-client' }]);
  assert.deepEqual(findingsOf('mcp-two-ids').map(finding => finding.id), ['mcp-a', 'mcp-b']);
  assert.deepEqual(findingsOf('mcp-no-id'), [{ kind: 'mcp', id: null, name: '@deepseek-ai/dsh-mcp-client' }]);
  assert.deepEqual(findingsOf('mcp-in-group'), [{ kind: 'mcp', id: 'mcp-in-group', name: '@deepseek-ai/dsh-mcp-client' }]);
  assert.deepEqual(findingsOf('mcp-home-layer'), [{ kind: 'mcp', id: 'mcp-home', name: '@deepseek-ai/dsh-mcp-client' }]);
  assert.deepEqual(findingsOf('tool-plugin'), [{ kind: 'tool', id: 'my-terminal', name: '@deepseek-ai/dsh-tool-terminal' }]);
  assert.deepEqual(findingsOf('include'), [{ kind: 'include', id: 'my-include', name: 'cordis:include' }]);
  assert.deepEqual(findingsOf('file-plugin').map(finding => [finding.kind, finding.id]), [['unknown-plugin', 'my-plugin']]);
  for (const name of ['mcp-other-id', 'mcp-in-group', 'include', 'file-plugin']) {
    const verdict = treeVerdict({ code: 0, stdout: fixture(name), stderr: '' }, OWN, 0, 'win32');
    assert.ok(!verdict.ok && verdict.why === 'unsafe', name);
  }
});

test('真树：应用自己的频道用文档里的 id 登记进 acp 时，补丁按 id 关掉它，可以照常启动；用户层想重开 bash 也被补丁盖住', () => {
  const entries = parseComposedTree(fixture('mcp-channel-id'));
  assert.equal(entries.find(entry => entry.id === 'mcp-soft-hearts-deep')?.disabled, 'yes');
  assert.deepEqual(findingsOf('mcp-channel-id'), []);
  assert.deepEqual(findingsOf('reenable-bash'), []);
});

test('她自己的插件只认补丁旁边那一个文件：换个位置的同名文件也算别的插件', () => {
  assert.deepEqual(findingsOf('chat-only', 'D:\\elsewhere\\soft-hearts-chat.mjs').map(finding => finding.id), ['soft-hearts-chat']);
  assert.deepEqual(findingsOf('chat-only', 'd:\\HOMES\\one\\app\\deepseek-harness\\soft-hearts-chat.mjs'), [], 'Windows compares paths case-insensitively');
});

// ---- the rules ----

test('哪些插件算风险：MCP、工具插件、Harness 以外的；Harness 自己的执行器和超时策略不算', () => {
  const own = '/app/deepseek-harness/soft-hearts-chat.mjs';
  const risk = (name: string) => pluginRisk(name, own, 'linux');
  assert.equal(risk('@deepseek-ai/dsh-mcp-client'), 'mcp');
  assert.equal(risk('@deepseek-ai/dsh-mcp-manager'), 'mcp');
  assert.equal(risk('@deepseek-ai/dsh-tool-bash'), 'tool');
  assert.equal(risk('@deepseek-ai/dsh-tool-executor-ptc'), 'tool');
  assert.equal(risk('@deepseek-ai/dsh-cua'), 'tool');
  assert.equal(risk('@deepseek-ai/dsh-plugin-manager/tools'), 'tool');
  for (const name of NOT_TOOLS) assert.equal(risk(`@deepseek-ai/${name}`), null, name);
  for (const name of TOOL_PACKAGES) assert.notEqual(risk(`@deepseek-ai/${name}`), null, name);
  assert.equal(risk('@deepseek-ai/dsh-tools'), null, 'the tool registry itself adds no tool');
  assert.equal(risk('@deepseek-ai/dsh-agent-loop'), null);
  assert.equal(risk('cordis-plugin-mcp'), 'unknown-plugin');
  assert.equal(risk('file:///other/plugin.mjs'), 'unknown-plugin');
  assert.equal(risk('file:///app/deepseek-harness/soft-hearts-chat.mjs'), null);
});

test('关掉的条目不算：只认明写的 true；!!js 表达式、带引号的 "true" 都按开着算；关掉的组里面也不看', () => {
  const tree = (disabled: string) => `- id: agent-loop\n  name: '@deepseek-ai/dsh-agent-loop'\n- id: x\n  name: '@deepseek-ai/dsh-mcp-client'\n  disabled: ${disabled}\n`;
  assert.deepEqual(treeFindings(parseComposedTree(tree('true')), '/own', 'linux'), []);
  for (const value of ["!!js 'false'", "'true'", 'false', 'null', '!!js >-\n    process.env.X === "1"']) {
    assert.equal(treeFindings(parseComposedTree(tree(value)), '/own', 'linux').length, 1, value);
  }
  const group = (disabled: string) => `- id: g\n  name: cordis:group\n  disabled: ${disabled}\n  config:\n    - id: inner\n      name: '@deepseek-ai/dsh-tool-fs'\n`;
  assert.deepEqual(treeFindings(parseComposedTree(group('true')), '/own', 'linux'), []);
  assert.deepEqual(treeFindings(parseComposedTree(group('false')), '/own', 'linux').map(finding => finding.id), ['inner']);
});

test('读树：js-yaml 的块标量、双引号转义、空列表都读得对；读不懂的就报错（检查就不放行）', () => {
  const entries = parseComposedTree([
    '# == a layer',
    '- id: "quoted\\u0041"',
    '  name: |-',
    '    @deepseek-ai/dsh-tool-',
    '  config:',
    '    text: >',
    '      # not a comment, a folded line',
    '- id: empty-group',
    '  name: cordis:group',
    '  config: []',
    '',
  ].join('\n'));
  assert.equal(entries[0].id, 'quotedA');
  assert.equal(entries[0].name, '@deepseek-ai/dsh-tool-');
  assert.deepEqual(entries[1].children, []);
  assert.deepEqual(parseComposedTree('# nothing\n[]\n'), []);
  for (const bad of ['', 'not: [a tree\n', '- id: x\n', "- id: x\n  name: 'open\n", '  - id: x\n    name: y\n', '- id: x\n  name: !!str y\n', '- id: g\n  name: cordis:group\n  config:\n    a: b\n'])
    assert.throws(() => parseComposedTree(bad), TreeParseError, JSON.stringify(bad));
});

test('判定：Harness 太旧（不认 --dump-config）、出错、超时、读不懂、树里没有 agent loop，都不放行', () => {
  const v = (run: Parameters<typeof treeVerdict>[0]) => treeVerdict(run, OWN, 7, 'win32');
  assert.deepEqual(v({ code: 1, stdout: '', stderr: "error: unknown option '--dump-config'\n" }), { ok: false, why: 'old', detail: "exit 1\nerror: unknown option '--dump-config'\n", ms: 7 });
  const failed = (run: Parameters<typeof treeVerdict>[0]) => { const verdict = v(run); return !verdict.ok && verdict.why === 'failed'; };
  assert.ok(failed({ code: 1, stdout: '', stderr: 'dsh: failed to parse patches' }));
  assert.ok(failed({ code: null, stdout: '', stderr: '', timedOut: true }));
  assert.ok(failed({ code: 0, stdout: 'not: [a tree', stderr: '' }));
  assert.ok(failed({ code: 0, stdout: "- id: x\n  name: '@deepseek-ai/dsh-llm'\n", stderr: '' }), 'no agent loop: not a tree this check can vouch for');
});

test('拒绝的话：说清找到了什么、她的聊天本来就不带工具、去哪里拿掉、也可以改用 API 密钥直连；用户的名字只留安全字符', () => {
  const words = unsafeWords([{ kind: 'mcp', id: 'my-tools', name: '@deepseek-ai/dsh-mcp-client' }, { kind: 'tool', id: 'term<script>', name: '@deepseek-ai/dsh-tool-terminal' }]);
  assert.match(words, /不带任何工具/u);
  assert.match(words, /MCP 服务器 my-tools、工具 termscript/u);
  assert.match(words, /profiles\/acp\/cordis\.patch\.yml/u);
  assert.match(words, /API 密钥直连/u);
  assert.match(unsafeWords([1, 2, 3, 4].map(n => ({ kind: 'mcp' as const, id: `m${n}`, name: 'x' }))), /等 4 项/u);
  assert.match(TREE_WORDS.old, /更新到最新版/u);
  const failure = unavailableFailure(new HarnessUnavailableError('unsafe-tree', words, '[]'));
  assert.deepEqual([failure.kind, failure.unsafe, failure.message], ['other', true, words], 'a safety stop, like a tool list reported at the start');
});

// ---- the shipped patch ----

test('补丁：关掉应用自己频道的两个登记 id（文档里的 mcp-soft-hearts-deep / -dev），也写明别的 id 靠启动前的检查', () => {
  const patch = readFileSync(path.join('scripts', 'editions', 'deep', 'harness', 'chat-only.yml'), 'utf8');
  for (const id of ['mcp-soft-hearts-deep', 'mcp-soft-hearts-deep-dev']) assert.match(patch, new RegExp(`^- \\{ id: ${id}, disabled: true \\}$`, 'mu'), id);
  assert.match(patch, /tree-check\.ts/u);
});

// ---- the resident: the check before every start ----

async function turnIn(world: Awaited<ReturnType<typeof harnessWorld>>) {
  const line = await world.slot.open({ model: 'deepseek-flash', systemPrompt: PERSONA });
  const conversation = guardLine(world.slot, line);
  const end = await conversation.turn({ text: '你好' }, new AbortController().signal, () => {}).catch(() => null);
  conversation.close();
  return end;
}

test('启动前先查树：同一个程序、同样的参数加 --dump-config、同一个文件夹和环境；查过才起她的进程', { timeout: 20_000 }, async () => {
  const world = await harnessWorld();
  try {
    const end = await turnIn(world);
    assert.ok(end?.ok, JSON.stringify(end));
    assert.equal(world.dumps.length, 1);
    assert.equal(FAKE_DSH_DUMP, '--dump-config');
    assert.deepEqual([...world.dumps[0].args], [...HARNESS_ARGS, '--dump-config']);
    assert.deepEqual([...HARNESS_DUMP_ARGS], [...HARNESS_ARGS, '--dump-config']);
    assert.equal(world.dumps[0].cwd, world.spawned[0].cwd);
    assert.deepEqual(world.dumps[0].env, world.spawned[0].env, 'the same environment: no key, no approval bypass');
    assert.ok((world.dumps[0].records.find(entry => entry.type === 'dump') as { argvOk: boolean }).argvOk);
    assert.equal(world.resident.starts, 1);
    assert.equal(typeof world.resident.lastTreeMs, 'number');
    await turnIn(world);
    assert.equal(world.dumps.length, 1, 'the running process is not checked again for the next turn');
  } finally { await world.dispose(); }
});

test('树里有 MCP 客户端：不起她的进程，这一轮按安全停止结束，话里说清是哪一个', { timeout: 20_000 }, async () => {
  const world = await harnessWorld({ fake: { FAKE_DSH_TREE: 'mcp' } });
  try {
    const end = await turnIn(world);
    assert.ok(end && !end.ok);
    assert.equal(end.failure.unsafe, true);
    assert.match(end.failure.message, /MCP 服务器 my-tools/u);
    assert.equal(world.spawned.length, 0, 'her chat\'s process never started (so the server was never started either)');
    assert.equal(world.dumps.length, 1);
    await turnIn(world);
    assert.equal(world.dumps.length, 2, 'the next message checks again (the user may have fixed it)');
    assert.equal(world.spawned.length, 0);
  } finally { await world.dispose(); }
});

test('Harness 太旧、查不了：不起她的进程，请用户更新；连着失败按起不来限速', { timeout: 20_000 }, async () => {
  for (const [tree, words] of [['old', TREE_WORDS.old], ['broken', TREE_WORDS.failed]] as const) {
    const world = await harnessWorld({ fake: { FAKE_DSH_TREE: tree } });
    try {
      const end = await turnIn(world);
      assert.ok(end && !end.ok);
      assert.equal(end.failure.message, words, tree);
      assert.equal(world.spawned.length, 0);
      await turnIn(world); await turnIn(world);
      const fourth = await turnIn(world);
      assert.ok(fourth && !fourth.ok && /一直启动不了/u.test(fourth.failure.message), 'three failed checks in a minute: it rests');
      assert.equal(world.dumps.length, 3);
    } finally { await world.dispose(); }
  }
});

test('假 Harness 打印的树（冒烟、预试用用它）在检查里也读得通：安全的放行，带 MCP 的拒绝', () => {
  const cwd = path.resolve('fake-home', 'deepseek-harness');
  const own = path.join(cwd, 'soft-hearts-chat.mjs');
  assert.equal(treeVerdict({ code: 0, stdout: fakeComposedTree(cwd), stderr: '' }, own).ok, true);
  const unsafe = treeVerdict({ code: 0, stdout: fakeComposedTree(cwd, true), stderr: '' }, own);
  assert.ok(!unsafe.ok && unsafe.why === 'unsafe');
});

// ---- inside the process: the plugin ----

test('插件：每个会话一开始就把全局工具全部挡在外面（restrict allow 空）、每次调用都拒绝；做不到就说出来', () => {
  const restricted: unknown[] = [], guards: ((call: unknown) => unknown)[] = [];
  const missing = closeTools({ tools: { restrict: (filter: unknown) => { restricted.push(filter); return () => {}; }, guard: (guard: (call: unknown) => unknown) => { guards.push(guard); return () => {}; } } });
  assert.deepEqual(missing, []);
  assert.deepEqual(restricted, [{ allow: [] }]);
  assert.equal(guards.length, 1);
  assert.equal(guards[0]({ name: 'mcp__x__y' }), NO_TOOLS_REASON);
  assert.deepEqual(closeTools({}), ['tool restriction', 'tool guard']);
  assert.match(closeTools({ tools: { restrict: () => { throw new Error('requires a scoped context'); }, guard: () => () => {} } })[0], /tool restriction: requires a scoped context/u);
});

test('插件：Harness 一建会话（agent/created）就先关工具，再写她的设定', () => {
  const listeners = new Map<string, (payload: unknown) => unknown>();
  const order: string[] = [];
  const agentCtx = {
    tools: { restrict: (filter: unknown) => { order.push(`restrict ${JSON.stringify(filter)}`); return () => {}; }, guard: () => { order.push('guard'); return () => {}; } },
    systemPrompt: { section: () => { order.push('section'); }, context: () => { order.push('context'); }, getContextOrder: () => 100 },
  };
  const stderr = process.stderr.write;
  process.stderr.write = (() => true) as typeof process.stderr.write; // the plugin's SHCHAT lines
  try {
    apply({ on: (name: string, listener: (payload: unknown) => unknown) => { listeners.set(name, listener); } });
    listeners.get('agent/created')!({ agent: { session: { id: 'session-1' }, ctx: agentCtx } });
  } finally { process.stderr.write = stderr; }
  assert.deepEqual(order, ['restrict {"allow":[]}', 'guard', 'section', 'context']);
});

test('插件的工具报告读得懂 Harness 0.2.2 的步骤工具集（view(scope) 给出的 Map）：以前这一路从来报不出来', () => {
  const agent = {};
  const toolSet = { dispose() {}, view: (scope: unknown) => new Map(scope === agent ? [['mcp__stub__stub_probe_tool', {}]] : []) };
  assert.deepEqual(toolNames(toolSet, agent), ['mcp__stub__stub_probe_tool']);
  assert.equal(toolNames(toolSet), null, 'without the scope it says nothing (as before)');
  assert.deepEqual(toolNames({ view: () => new Map() }, agent), []);
  assert.deepEqual(toolNames({ schemas: [{ name: 'bash' }] }), ['bash'], 'the older shapes still read');
});
