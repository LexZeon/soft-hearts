// deep edition: her chat through the user's DeepSeek Harness (electron/brain/chat-slot/deepseek-harness/), on the in-process fake dsh
// (scripts/editions/deep/fake-dsh.mjs). The board's own rules are in tests/chat-slot-contract.test.ts and
// tests/chat-engine-contract.test.ts; this file holds what is the block's own: one resident process, live text and its fallback, tools
// stopped, stop, the route order, what she receives, where her sessions are kept.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatTurnEnd } from '../electron/brain/chat-slot/contract';
import { harnessEnvironment, harnessHome, neutralDirectory, readPluginLine, HARNESS_ARGS } from '../electron/brain/chat-slot/deepseek-harness/resident';
import { inlinePersona, promptBlocks } from '../electron/brain/chat-slot/deepseek-harness/slot';
import { FAKE_DSH_REPLY } from '../scripts/editions/deep/fake-dsh.mjs';
import { harnessWorld, sceneText } from './helpers/deep-harness-world';

const PERSONA = '你是测试角色 Mumi：话少、温柔。';
type World = Awaited<ReturnType<typeof harnessWorld>>;

async function turn(world: World, text: string, options: { stopAfterFirst?: boolean; abortAfterFirst?: boolean; images?: string[] } = {}) {
  const line = await world.slot.open({ model: 'deepseek-flash', systemPrompt: PERSONA });
  const conversation = guardLine(world.slot, line);
  const shown: string[] = [];
  const controller = new AbortController();
  let end: ChatTurnEnd | null = null, error: unknown = null;
  try {
    end = await conversation.turn({ text, ...(options.images ? { images: options.images } : {}) }, controller.signal, piece => {
      shown.push(piece);
      if (options.stopAfterFirst && shown.length === 1) conversation.stopTurn();
      if (options.abortAfterFirst && shown.length === 1) controller.abort(new Error('用户停下了'));
    });
  } catch (caught) { error = caught; }
  conversation.close();
  return { end, error, shown, report: conversation.report };
}
const settle = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));
const withWorld = (name: string, options: Parameters<typeof harnessWorld>[0], body: (world: World) => Promise<void>) =>
  test(name, { timeout: 20_000 }, async () => { const world = await harnessWorld(options); try { await body(world); } finally { await world.dispose(); } });

withWorld('常驻：第一句起一次 dsh（acp 配置、只聊天补丁），第二句起不再起进程；每句一个新会话', {}, async world => {
  const first = await turn(world, '你好');
  const second = await turn(world, '还在吗');
  assert.ok(first.end?.ok && second.end?.ok);
  assert.equal(world.spawned.length, 1, 'one process for both turns');
  assert.equal(world.resident.starts, 1);
  assert.deepEqual([...world.spawned[0].args], [...HARNESS_ARGS]);
  assert.deepEqual([...HARNESS_ARGS], ['--profile', 'acp', '--patch', 'chat-only.yml']);
  assert.equal(world.spawned[0].cwd, world.home, 'it runs in the app folder that holds the patch (the patch goes by its plain name)');
  assert.ok(existsSync(path.join(world.home, 'chat-only.yml')) && existsSync(path.join(world.home, 'soft-hearts-chat.mjs')), 'the shipped patch and plugin were copied in');
  const sessions = new Set(world.prompts().map(entry => entry.sessionId));
  assert.equal(sessions.size, 2, 'every turn its own session');
});

withWorld('逐字：插件的 text-delta 一段段到，结束带着全部的字；定稿和显示一致', {}, async world => {
  const { end, shown, report } = await turn(world, '你好');
  assert.deepEqual(shown, [...FAKE_DSH_REPLY]);
  assert.ok(end?.ok && end.output === FAKE_DSH_REPLY.join(''));
  assert.deepEqual(report?.tools, []);
  assert.equal(report?.model, 'deepseek-flash');
  // Harness reports usage as a usage_update ({ used, size }), not in the prompt answer: the session's tokens, recorded as the input.
  assert.ok(end?.ok && end.usage && end.usage.inputTokens === 640 && end.usage.outputTokens === null, 'the usage Harness reported');
});

withWorld('插件没加载：退回整条消息，照样能聊；她的设定放在消息开头', { fake: { FAKE_DSH_PLUGIN: 'none' } }, async world => {
  const { end, shown } = await turn(world, '你好');
  assert.ok(end?.ok);
  assert.deepEqual(shown, [FAKE_DSH_REPLY.join('')], 'the whole message, once');
  const prompt = world.prompts()[0].prompt;
  assert.equal(prompt[0].text, inlinePersona(PERSONA), 'persona inline when the plugin is not there');
  assert.equal(world.resident.pluginLoaded, false);
});

withWorld('插件在、但没确认她的设定：一个字都不放，换一个新会话把设定放进消息里重说', { fake: { FAKE_DSH_PLUGIN: 'persona-missing' } }, async world => {
  const { end, shown } = await turn(world, '你好');
  assert.ok(end?.ok, 'the turn still completes, once');
  assert.equal(shown.join(''), FAKE_DSH_REPLY.join(''), 'only the second session\'s words, never twice');
  const prompts = world.prompts();
  assert.equal(prompts.length, 2);
  assert.notEqual(prompts[0].sessionId, prompts[1].sessionId);
  assert.notEqual(prompts[0].prompt[0].text, inlinePersona(PERSONA));
  assert.equal(prompts[1].prompt[0].text, inlinePersona(PERSONA));
  assert.equal(world.resident.personaWorks, false);
  const next = await turn(world, '再来');
  assert.ok(next.end?.ok);
  assert.equal(world.prompts()[2].prompt[0].text, inlinePersona(PERSONA), 'every later session of this process is inline from the start');
});

withWorld('插件给了逐字却一直没确认设定（会话编号对不上）：照样不放，内联重说', { fake: { FAKE_DSH_PLUGIN: 'no-ack' } }, async world => {
  const { end, shown } = await turn(world, '你好');
  assert.ok(end?.ok);
  assert.equal(shown.join(''), FAKE_DSH_REPLY.join(''));
  assert.equal(world.prompts().length, 2);
});

withWorld('见工具就停：tool_call 一来就报"想用工具"，取消这一轮，按安全停止结束', {}, async world => {
  const { end, shown } = await turn(world, sceneText('wants-tool'));
  assert.ok(end && !end.ok && end.failure.unsafe);
  assert.deepEqual(shown, ['先说']);
  await settle();
  assert.ok(world.requests().some(request => request.method === 'session/cancel'), 'Harness was told to stop');
});

withWorld('权限请求：一律回"取消"，当成想用工具，按安全停止结束', {}, async world => {
  const { end } = await turn(world, sceneText('asks-permission'));
  assert.ok(end && !end.ok && end.failure.unsafe);
  await settle();
  const answer = world.fakes[0].records.find(entry => entry.type === 'answer') as { result?: { outcome?: { outcome?: string } } } | undefined;
  assert.equal(answer?.result?.outcome?.outcome, 'cancelled', 'never allowed');
});

withWorld('插件报出工具：启动报告带上它，板子不放行', {}, async world => {
  const { end, shown } = await turn(world, sceneText('tools-at-start'));
  assert.ok(end && !end.ok && end.failure.unsafe);
  assert.deepEqual(shown, []);
});

withWorld('停得下：中途停先用 session/cancel，已说的留着', {}, async world => {
  const { end } = await turn(world, sceneText('held'), { stopAfterFirst: true });
  assert.ok(end?.ok && end.stopped && end.output === '先说');
  await settle();
  assert.ok(world.requests().some(request => request.method === 'session/cancel'));
  assert.equal(world.fakes[0].process.killed, false, 'Harness honoured the cancel: the process stays');
});

withWorld('停不下：session/cancel 后还在跑，就结束整个进程树，下一句重起', { cancelGraceMs: 50 }, async world => {
  // A turn whose cancel the fake ignores: the stand-in's `slow` scene never answers a cancel.
  const line = await world.slot.open({ model: 'deepseek-flash', systemPrompt: PERSONA });
  const conversation = guardLine(world.slot, line);
  const running = conversation.turn({ text: sceneText('slow') }, new AbortController().signal, () => {});
  await settle(60);
  assert.equal(conversation.stopTurn(), true);
  assert.ok((await running).ok);
  await settle(150);
  assert.equal(world.fakes[0].process.killed, true, 'the tree went');
  const after = await turn(world, '你好');
  assert.ok(after.end?.ok);
  assert.equal(world.spawned.length, 2, 'the next turn started a fresh process');
});

withWorld('进程崩了：什么都没说出口时，新起进程、新会话重说一次', {}, async world => {
  await turn(world, '先暖一下');
  const { end } = await turn(world, sceneText('crash'));
  // The retry goes to a fresh process; the stand-in crashes again on the same scene, so this turn ends as offline, once.
  assert.ok(end && !end.ok && end.failure.kind === 'network');
  assert.ok(world.spawned.length >= 2);
  const after = await turn(world, '你好');
  assert.ok(after.end?.ok, 'and the next turn works');
});

withWorld('账号路由优先：选 deepseek-account 的 deepseek-flash，思考关', {}, async world => {
  await turn(world, '你好');
  const sets = world.requests().filter(request => request.method === 'session/set_config_option').map(request => request.params);
  assert.ok(sets.some(set => set.configId === 'model' && set.value === '["deepseek-account","deepseek-flash"]'));
  assert.ok(sets.some(set => set.configId === 'reasoning_effort' && set.value === 'off'));
});

withWorld('没有账号登录、Harness 存了 API 密钥：走 deepseek-official', { fake: { FAKE_DSH_ROUTES: 'official' } }, async world => {
  const { end, report } = await turn(world, '你好');
  assert.ok(end?.ok);
  assert.equal(report?.model, 'deepseek-v4-flash', 'the same family on the official route');
  assert.ok(world.requests().some(request => request.method === 'session/set_config_option' && request.params.value === '["deepseek-official","deepseek-v4-flash"]'));
});

withWorld('官方路由也没有密钥：按登录问题进"需要处理"', { fake: { FAKE_DSH_ROUTES: 'official', FAKE_DSH_OFFICIAL_KEY: '0' } }, async world => {
  const { end } = await turn(world, '你好');
  assert.ok(end && !end.ok && end.failure.kind === 'login-expired');
});

withWorld('都没有：不发一句，进"需要处理"，告诉用户去 Harness 登录或改用 API 密钥直连', { fake: { FAKE_DSH_ROUTES: 'none' } }, async world => {
  const { end } = await turn(world, '你好');
  assert.ok(end && !end.ok && end.failure.kind === 'login-expired');
  assert.match(end.ok ? '' : end.failure.message, /登录.*API 密钥直连/u);
  assert.equal(world.prompts().length, 0, 'nothing was sent');
});

withWorld('没装 Harness：按找不到程序进"需要处理"，不起任何进程', { program: null }, async world => {
  const { end } = await turn(world, '你好');
  assert.ok(end && !end.ok && end.failure.kind === 'not-found');
  assert.equal(world.spawned.length, 0);
});

withWorld('她收到的东西里没有用户名和用户的路径：会话的工作目录是中立的盘符根，提示词里只有应用给的字', {}, async world => {
  await turn(world, '你好');
  const user = userInfo().username, home = homedir();
  const received = JSON.stringify({ news: world.requests().filter(request => request.method === 'session/new').map(request => request.params), prompts: world.prompts().map(entry => entry.prompt) });
  for (const leak of [user, home, home.replaceAll('\\', '\\\\'), world.home, world.home.replaceAll('\\', '\\\\')]) assert.ok(!received.includes(leak), `she must not receive ${leak}`);
  const cwd = world.requests().find(request => request.method === 'session/new')!.params.cwd as string;
  assert.equal(cwd, neutralDirectory());
  assert.match(cwd, /^(?:[A-Z]:\\|\/)$/u);
  // Her persona file holds the app's prompt only.
  assert.equal(neutralDirectory({ SystemDrive: 'D:' }, 'win32'), 'D:\\');
  assert.equal(neutralDirectory({ SystemDrive: 'nonsense' }, 'win32'), 'C:\\');
});

withWorld('会话存档在应用自己的文件夹里，不进 ~/.dsh/sessions；每段聊天结束就删；Harness 拿不到 DeepSeek 密钥和跳过批准的开关',
  { base: { DEEPSEEK_API_KEY: 'sk-not-for-harness', SOFT_HEARTS_DEEPSEEK_API_KEY: 'sk-not-for-harness-either', DSH_PERMISSION_MODE: 'danger-full-access', ELECTRON_RUN_AS_NODE: '1' } }, async world => {
    await turn(world, '你好');
    const start = world.fakes[0].records.find(entry => entry.type === 'start') as { env: Record<string, unknown> };
    const home = harnessHome(world.home);
    assert.equal(start.env.SH_SESSIONS, home.sessions);
    assert.equal(start.env.SH_STORAGES, home.storages);
    assert.equal(start.env.SH_ATTACHMENTS, home.attachments);
    assert.equal(start.env.deepseekKey, false, 'no DeepSeek key handed to Harness');
    assert.equal(start.env.permissionMode, false, 'no approval bypass inherited');
    assert.ok(!String(start.env.SH_SESSIONS).includes(`${path.sep}.dsh${path.sep}`));
    await settle(80);
    const used = world.prompts()[0].sessionId;
    assert.ok(!readdirSync(home.sessions, { recursive: true }).some(name => String(name).includes(used)), 'the finished conversation\'s archive went with it');
    assert.deepEqual(readdirSync(home.personas), [], 'and its persona file');
  });

test('补丁：所有工具条目都关、遥测关、会话存档改到应用的文件夹、不读 AGENTS.md、不起标题、开账号路由、插上插件', () => {
  const patch = readFileSync(path.join('scripts', 'editions', 'deep', 'harness', 'chat-only.yml'), 'utf8');
  const disabled = new Set([...patch.matchAll(/\{ id: ([a-z0-9-]+), disabled: true \}/gu)].map(match => match[1]));
  // Every tool-providing entry of Harness's acp profile as measured on 2026-11-28 (docs/claude/2026-11-28-deep-harness-acp-measure.md).
  for (const id of ['tool-working-directory', 'tool-bash', 'tool-pwsh', 'tool-jobs', 'tool-fs', 'tool-fs-search', 'tool-skill', 'skill', 'skill-filesystem',
    'tool-agent-team', 'tool-subagent-control', 'tool-subagent', 'tool-subagent-fork', 'tool-workflow', 'tool-todo', 'tool-goal', 'tool-web', 'web-search-deepseek',
    'mcp-resources', 'plan-mode', 'agent-instructions', 'session-title-llm', 'tool-plugin-manager']) assert.ok(disabled.has(id), `${id} off`);
  assert.ok(![...patch.matchAll(/\{ id: (tool-[a-z0-9-]+), disabled: false \}/gu)].length, 'no tool turned on');
  assert.match(patch, /includeHarnessIdentity: false/);
  assert.match(patch, /includeRuntimeContext: false/);
  assert.match(patch, /session-telemetry-otel\n {2}config:\n {4}mode: DISABLED/u);
  assert.match(patch, /session-persistence-jsonl\n {2}config:\n {4}root: !!js process\.env\.SH_SESSIONS/u);
  assert.match(patch, /\{ id: deepseek-account, disabled: false \}/);
  assert.match(patch, /name: \.\/soft-hearts-chat\.mjs/);
  assert.doesNotMatch(patch, /DEEPSEEK_API_KEY|apiKey|credential.*:\s*['"]/i, 'no key in the patch');
});

test('插件的 stderr 行：只认 SHCHAT 开头的 JSON；别的行不算', () => {
  assert.deepEqual(readPluginLine('noise SHCHAT {"type":"text-delta","session":"s1","text":"你"}'), { type: 'text-delta', session: 's1', text: '你' });
  assert.deepEqual(readPluginLine('SHCHAT {"type":"loaded","v":1}'), { type: 'loaded' });
  assert.equal(readPluginLine('{"type":"text-delta","text":"假"}'), null);
  assert.equal(readPluginLine('SHCHAT not json'), null);
  assert.deepEqual(readPluginLine('SHCHAT {"type":"tools","session":"s","names":["bash",3]}'), { type: 'tools', session: 's', names: ['bash'] });
});

test('环境：去掉 DeepSeek 密钥、跳过批准的开关和应用自己的变量，加上应用的文件夹', () => {
  const env = harnessEnvironment({ PATH: 'D:\\tools', deepseek_api_key: 'x', DSH_PERMISSION_MODE: 'danger-full-access', ELECTRON_RUN_AS_NODE: '1', DSH_HOME: 'D:\\homes\\one\\.dsh' }, harnessHome('D:\\homes\\one\\app\\deepseek-harness'));
  assert.equal(env.deepseek_api_key, undefined);
  assert.equal(env.DSH_PERMISSION_MODE, undefined);
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(env.DSH_HOME, 'D:\\homes\\one\\.dsh', 'the user\'s own Harness home stays (its sign-in lives there)');
  assert.equal(env.SH_SESSIONS, path.join('D:\\homes\\one\\app\\deepseek-harness', 'sessions'));
});

test('一轮的提示：内联时设定在最前，然后开场和话；图片按 ACP 的 image 块', () => {
  const blocks = promptBlocks({ text: '看这个', preface: '开场', images: ['data:image/png;base64,AAAA', 'data:text/plain;base64,BBBB'] }, PERSONA, true);
  assert.deepEqual(blocks.map(block => block.type), ['text', 'text', 'text', 'image']);
  assert.equal(blocks[0].text, inlinePersona(PERSONA));
  assert.deepEqual(blocks[3], { type: 'image', mimeType: 'image/png', data: 'AAAA' });
  assert.deepEqual(promptBlocks({ text: '你好' }, PERSONA, false), [{ type: 'text', text: '你好' }]);
});

withWorld('图片：Harness 说收图就带上；不收就照实说收不了，不悄悄丢掉', { fake: { FAKE_DSH_IMAGES: '1' } }, async world => {
  const { end } = await turn(world, '你好', { images: ['data:image/png;base64,AAAA'] });
  assert.ok(end?.ok);
  assert.ok(world.prompts()[0].prompt.some(block => block.type === 'image'));
});

withWorld('图片：不收图的 Harness', {}, async world => {
  const { end } = await turn(world, '你好', { images: ['data:image/png;base64,AAAA'] });
  assert.ok(end && !end.ok && /收不了图片/u.test(end.failure.message));
});
