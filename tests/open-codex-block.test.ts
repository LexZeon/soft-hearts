// soft hearts open (I-246 step 7, 11-28 rework): the Codex block's own rules (electron/brain/chat-slot/codex/), beside the contract
// suites (tests/chat-slot-contract.test.ts, tests/chat-engine-contract.test.ts) and the end-to-end chat (tests/open-codex-chat.test.ts):
// one `codex app-server` kept open with every tool off, what her chat may send it and what it refuses, a fresh warm thread per turn,
// the zero-tool check, the turn read in the board's terms, stopping (turn/interrupt, then the process tree), failures in the contract's
// kinds, the model's way down (Sol, Terra, Luna), and what the process's environment keeps.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EDITION } from '../shared/foundation/edition.mjs';
import { CHAT_MODEL_SWITCH_NOTICES, chatModelSwitchNotice } from '../shared/brain/claude-model';
import { observeChatModelSwitch, type ModelSwitchReport } from '../electron/brain/model-switch';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatTurnEnd } from '../electron/brain/chat-slot/contract';
import { CODEX_CHAT_OVERRIDES, CODEX_FEATURES_OFF, codexAppServerArguments, codexProbeArguments, missingOffSwitches, stripCatalog, toolsInPromptInput } from '../electron/brain/chat-slot/codex/args';
import { CodexTurnReader, codexUsage } from '../electron/brain/chat-slot/codex/events';
import { classifyCodexFailure, codexErrorKind, failureDetail } from '../electron/brain/chat-slot/codex/failure';
import { locateCodex } from '../electron/brain/chat-slot/codex/locate';
import { CODEX_CHAT_FALLBACK, CodexModelMemory, codexModelPlan } from '../electron/brain/chat-slot/codex/models';
import { codexEnvironment } from '../electron/brain/chat-slot/codex/process';
import { CodexRpc } from '../electron/brain/chat-slot/codex/rpc';
import { codexFollowUp, codexPrompt, createCodexChatSlot } from '../electron/brain/chat-slot/codex/slot';
import {
  CODEX_BASE_INSTRUCTIONS, CODEX_CLIENT_METHODS, codexClientMethodAllowed, codexThreadStart, serverRequestAnswer, threadParamProblems, threadStartProblems,
} from '../electron/brain/chat-slot/codex/thread';
import { launchClaudeOffMain } from '../electron/brain/claude-launch';
import { CODEX_SCENE, FAKE_CATALOG, FakeCodex } from './helpers/open-fake-codex';
import { openCodexBlock, type OpenCodexBlockWorld } from './helpers/open-codex-world';

const here = path.dirname(fileURLToPath(import.meta.url));
const never = { set: () => ({}), clear: () => {} };
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
/** Waits for a condition, failing (not hanging) after a few seconds. */
async function until(ready: () => boolean, label = 'the stand-in', limitMs = 5_000): Promise<void> {
  const start = Date.now();
  while (!ready()) { if (Date.now() - start > limitMs) assert.fail(`${label} never got there`); await tick(5); }
}
const overridesOf = (argv: readonly string[]) => argv.flatMap((arg, i) => arg === '-c' ? [argv[i + 1]!] : []);

/** The overrides her chat must run with, written out here on purpose (a change to the block's list has to change this too). */
const EXPECTED_OFF = [
  'approval_policy="never"', 'sandbox_mode="read-only"', 'web_search="disabled"', 'mcp_servers={}', 'project_doc_max_bytes=0',
  ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'computer_use', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
    'in_app_browser', 'image_generation', 'view_image', 'multi_agent', 'skill_search', 'hooks', 'code_mode', 'code_mode_only', 'code_mode_host',
    'workspace_dependencies', 'sleep_tool', 'goals', 'send_message_to_user_async', 'default_mode_request_user_input', 'current_time_reminder',
    'tool_suggest', 'memories'].map(name => `features.${name}=false`),
  'features.multi_agent_v2={enabled=false,disable_native_tools=true}', 'features.skip_host_skill_discovery=true',
  'tools.experimental_request_user_input.enabled=false', 'tools.update_plan.enabled=false',
  'include_environment_context=false', 'include_permissions_instructions=false', 'include_apps_instructions=false',
  'include_collaboration_mode_instructions=false', 'skills.include_instructions=false', 'analytics.enabled=false', 'suppress_unstable_features_warning=true',
  'notify=[]', 'check_for_update_on_startup=false',
];

// ---------------------------------------------------------------- the command line and the thread

test('关工具的开关一个不少：app-server 和零工具检查用同一套，写在这里的清单和块里的一字不差', () => {
  assert.deepEqual([...CODEX_CHAT_OVERRIDES], EXPECTED_OFF);
  const server = codexAppServerArguments('C:/t/models.json');
  const probe = codexProbeArguments({ model: 'gpt-6.2-sol', effort: 'low', catalogFile: 'C:/t/models.json' });
  for (const value of [...EXPECTED_OFF, 'model_catalog_json="C:/t/models.json"']) {
    assert.ok(overridesOf(server).includes(value), `app-server: ${value}`);
    assert.ok(overridesOf(probe).includes(value), `probe: ${value}`);
  }
  assert.equal(CODEX_FEATURES_OFF.length, 25);
});

test('常驻的命令行：不接共享的后台服务、只走标准输入输出；型号、思考档、文件夹都不在命令行上（每个线程、每一轮自己带）', () => {
  const argv = codexAppServerArguments('C:/t/models.json');
  assert.deepEqual(argv.slice(0, 4), ['--no-daemon', 'app-server', '--listen', 'stdio://']);
  for (const flag of ['exec', '-m', '--cd', '--image', '--enable', '--remote', '--ignore-user-config']) assert.equal(argv.includes(flag), false, flag);
  assert.deepEqual(missingOffSwitches(argv), []);
});

test('命令行少了一个开关、或者多了放开的开关，都当成"工具没关"报出来', () => {
  const argv = codexAppServerArguments('C:/t/models.json');
  const without = (value: string) => { const at = argv.indexOf(value); return [...argv.slice(0, at - 1), ...argv.slice(at + 1)]; };
  assert.deepEqual(missingOffSwitches(without('mcp_servers={}')), ['switch:mcp_servers={}']);
  assert.deepEqual(missingOffSwitches(without('notify=[]')), ['switch:notify=[]']);
  assert.deepEqual(missingOffSwitches(argv.filter(arg => arg !== '--no-daemon')), ['switch:--no-daemon']);
  assert.deepEqual(missingOffSwitches([...argv.slice(0, 2), '--listen', 'ws://127.0.0.1:9', ...argv.slice(4)]), ['switch:--listen stdio://']);
  for (const loose of ['--enable', '--remote', '--code-mode-host', '--dangerously-bypass-approvals-and-sandbox', '--analytics-default-enabled'])
    assert.deepEqual(missingOffSwitches([...argv, loose, 'x']), [`switch:${loose}`], loose);
  assert.ok(missingOffSwitches(argv.filter(arg => !arg.startsWith('model_catalog_json='))).includes('switch:model_catalog_json'));
});

test('线程：一次性、只读、从不问批准、换掉写代码的底稿、没有动态工具和环境；用户配置里的每个 MCP 服务器都关掉', () => {
  const params = codexThreadStart({ model: 'gpt-6.2-sol', cwd: 'D:/t/chat', mcpServers: ['soft-hearts-open', 'notes'] });
  assert.deepEqual(params, {
    ephemeral: true, model: 'gpt-6.2-sol', modelProvider: 'openai', cwd: 'D:/t/chat', sandbox: 'read-only', approvalPolicy: 'never',
    baseInstructions: CODEX_BASE_INSTRUCTIONS, developerInstructions: params.developerInstructions, dynamicTools: [], environments: [], selectedCapabilityRoots: [],
    config: { mcp_servers: { 'soft-hearts-open': { enabled: false }, notes: { enabled: false } } },
  });
  assert.doesNotMatch(CODEX_BASE_INSTRUCTIONS, /cod(e|ing)|repositor/i, 'not a coding agent');
  assert.deepEqual(threadParamProblems(params, ['soft-hearts-open', 'notes']), []);
  const broken = (change: Record<string, unknown>) => threadParamProblems({ ...params, ...change }, ['soft-hearts-open', 'notes']);
  assert.deepEqual(broken({ ephemeral: false }), ['thread:not-ephemeral']);
  assert.deepEqual(broken({ sandbox: 'workspace-write' }), ['thread:sandbox']);
  assert.deepEqual(broken({ approvalPolicy: 'on-request' }), ['thread:approvals']);
  assert.deepEqual(broken({ baseInstructions: undefined }), ['thread:coding-base-prompt']);
  assert.deepEqual(broken({ dynamicTools: [{ name: 'x' }] }), ['thread:dynamic-tools']);
  assert.deepEqual(broken({ environments: undefined }), ['thread:environments']);
  assert.deepEqual(broken({ permissions: 'full' }), ['thread:permissions']);
  assert.deepEqual(broken({ config: { mcp_servers: { notes: { enabled: false } } } }), ['mcp:soft-hearts-open']);
});

test('线程的回答：没存、只读、不问批准、OpenAI 的服务，照它说的核对，不照我们问的假定', () => {
  const good = { thread: { id: 't1', ephemeral: true, path: null }, sandbox: { type: 'readOnly' }, approvalPolicy: 'never', modelProvider: 'openai' };
  assert.deepEqual(threadStartProblems(good), []);
  assert.deepEqual(threadStartProblems({ ...good, thread: { id: 't1', ephemeral: false, path: 'D:/s.jsonl' } }), ['thread:saved']);
  assert.deepEqual(threadStartProblems({ ...good, sandbox: { type: 'workspaceWrite' } }), ['thread:sandbox']);
  assert.deepEqual(threadStartProblems({ ...good, approvalPolicy: 'on-request' }), ['thread:approvals']);
  assert.deepEqual(threadStartProblems({ ...good, modelProvider: 'custom' }), ['thread:provider']);
  assert.deepEqual(threadStartProblems(null), ['thread:no-id', 'thread:saved', 'thread:sandbox', 'thread:approvals', 'thread:provider']);
});

test('她的聊天对 app-server 只说六件事；写配置、写文件、装插件、登录登出、跑命令、启动 MCP 一概不发', () => {
  assert.deepEqual([...CODEX_CLIENT_METHODS], ['initialize', 'config/read', 'thread/start', 'turn/start', 'turn/interrupt', 'thread/unsubscribe']);
  for (const method of ['config/value/write', 'config/batchWrite', 'fs/writeFile', 'fs/remove', 'plugin/install', 'skills/config/write', 'account/logout',
    'account/login/start', 'command/exec', 'process/spawn', 'mcpServerStatus/list', 'config/mcpServer/reload', 'thread/shellCommand', 'marketplace/add'])
    assert.equal(codexClientMethodAllowed(method), false, method);
});

test('app-server 反过来问的事一律拒绝：命令、改文件、权限、提问、工具调用、刷新登录都不批', () => {
  assert.deepEqual(serverRequestAnswer('item/commandExecution/requestApproval'), { result: { decision: 'decline' } });
  assert.deepEqual(serverRequestAnswer('item/fileChange/requestApproval'), { result: { decision: 'decline' } });
  assert.deepEqual(serverRequestAnswer('execCommandApproval'), { result: { decision: 'denied' } });
  assert.deepEqual(serverRequestAnswer('applyPatchApproval'), { result: { decision: 'denied' } });
  assert.deepEqual(serverRequestAnswer('mcpServer/elicitation/request'), { result: { action: 'decline', content: null } });
  assert.deepEqual(serverRequestAnswer('item/tool/call'), { result: { success: false, contentItems: [] } });
  for (const method of ['item/permissions/requestApproval', 'item/tool/requestUserInput', 'account/chatgptAuthTokens/refresh', 'attestation/generate', 'anything/new'])
    assert.ok('error' in serverRequestAnswer(method), method);
  assert.doesNotMatch(JSON.stringify(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'execCommandApproval', 'applyPatchApproval'].map(serverRequestAnswer)), /accept|approved/);
});

test('型号目录：去掉每个型号要工具的元数据（luna 靠它要代码模式和命令行），型号名留着；读不懂就报错', () => {
  const stripped = JSON.parse(stripCatalog(FAKE_CATALOG)) as { models: Record<string, unknown>[] };
  assert.deepEqual(stripped.models.map(model => model.slug), ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-luna']);
  for (const model of stripped.models) {
    assert.equal(model.shell_type, 'disabled');
    assert.deepEqual(model.experimental_supported_tools, []);
    assert.equal(model.supports_search_tool, false);
    for (const field of ['tool_mode', 'apply_patch_tool_type', 'multi_agent_version']) assert.equal(field in model, false, field);
    assert.deepEqual(model.input_modalities, ['text', 'image'], 'inference settings stay');
  }
  assert.throws(() => stripCatalog('{"models":[]}'));
  assert.throws(() => stripCatalog('not json'));
});

test('零工具检查读渲染出来的请求：命名空间里的工具都算，读不懂就是"没有结果"', () => {
  assert.deepEqual(toolsInPromptInput(JSON.stringify([{ type: 'message', role: 'developer', content: [] }])), []);
  assert.deepEqual(toolsInPromptInput(JSON.stringify([{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'functions', tools: [{ name: 'exec' }, { name: 'wait' }] }, { type: 'web_search' }] }])),
    ['functions.exec', 'functions.wait', 'web_search']);
  assert.deepEqual(toolsInPromptInput(JSON.stringify([{ type: 'additional_tools', tools: 'all' }])), ['?']);
  assert.deepEqual(toolsInPromptInput(JSON.stringify([{ type: 'message', role: 'developer', content: [{ type: 'input_text', text: '<skills_instructions>Skill roots: D:/homes/one/.codex/skills</skills_instructions>' }] }])), ['skills_instructions'],
    "Codex's skills paragraph carries the user's home folder: seeing it in the rendered request is unsafe");
  assert.equal(toolsInPromptInput('Error: unknown command'), null);
  assert.equal(toolsInPromptInput('[]'), null);
});

test('一轮的字：新线程上系统提示词在前，之前几轮、开场、这一轮的字依次在后；同一线程的下一轮只带新的', () => {
  assert.equal(codexPrompt('你是 Gene。', [], { text: '你好' }), '你是 Gene。\n\n你好');
  assert.equal(codexPrompt('你是 Gene。', [{ user: '早', reply: '早呀' }], { text: '吃了吗', preface: '开场' }), '你是 Gene。\n\n用户：早\n你：早呀\n\n开场\n\n吃了吗');
  assert.equal(codexFollowUp({ text: '吃了吗', preface: '开场' }), '开场\n\n吃了吗');
});

// ---------------------------------------------------------------- the turn's messages

test('读一轮：字一段段到；完成的消息只补没到的尾巴；工具、命令、改文件、搜索、计划、未知条目都如实报成要用工具', () => {
  const reader = new CodexTurnReader('t1');
  assert.deepEqual(reader.read('turn/started', { threadId: 't1', turn: {} }), { answered: true });
  assert.deepEqual(reader.read('item/started', { threadId: 't1', item: { type: 'reasoning', id: 'r' } }), { answered: true });
  assert.deepEqual(reader.read('item/agentMessage/delta', { threadId: 't1', itemId: 'a', delta: '你好，' }), { answered: true, delta: '你好，' });
  assert.deepEqual(reader.read('item/completed', { threadId: 't1', item: { type: 'agentMessage', id: 'a', text: '你好，在呢。' } }), { answered: true, delta: '在呢。' });
  assert.deepEqual(reader.read('item/completed', { threadId: 't1', item: { type: 'agentMessage', id: 'a', text: '改写了' } }), { answered: true }, 'a rewrite cannot be unsaid');
  assert.deepEqual(reader.read('item/agentMessage/delta', { threadId: 't1', itemId: 'b', delta: '第二段' }), { answered: true, delta: '\n第二段' });
  assert.equal(reader.output, '你好，在呢。\n第二段');
  assert.deepEqual(reader.read('item/agentMessage/delta', { threadId: 'other', itemId: 'a', delta: '别人的' }), {}, 'another thread says nothing here');
  for (const type of ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch', 'plan', 'collabAgentToolCall', 'dynamicToolCall', 'imageGeneration', 'imageView', 'somethingNew'])
    assert.equal(new CodexTurnReader('t1').read('item/started', { threadId: 't1', item: { type, id: 'x' } }).toolWanted, type, type);
  for (const method of ['turn/diff/updated', 'turn/plan/updated', 'item/commandExecution/outputDelta', 'process/outputDelta', 'item/mcpToolCall/progress', 'hook/started'])
    assert.equal(new CodexTurnReader('t1').read(method, { threadId: 't1' }).toolWanted, method, method);
  assert.equal(new CodexTurnReader('t1').read('mcpServer/startupStatus/updated', { threadId: 't1', name: 'soft-hearts-open', status: 'starting' }).toolWanted, 'mcp:soft-hearts-open');
  assert.deepEqual(new CodexTurnReader('t1').read('mcpServer/startupStatus/updated', { threadId: 't2', name: 'x', status: 'starting' }), {});
  assert.equal(new CodexTurnReader('t1').read('item/commandExecution/requestApproval', { threadId: 't1' }, true).toolWanted, 'item/commandExecution/requestApproval');
  for (const quiet of ['thread/status/changed', 'account/rateLimits/updated', 'warning', 'model/rerouted', 'item/reasoning/textDelta', 'thread/started'])
    assert.deepEqual(new CodexTurnReader('t1').read(quiet, { threadId: 't1' }), {}, quiet);
});

test('读一轮的结束：完成、被停下、失败（Codex 自己说的类别优先）；用量照它报的（缓存的部分单算），没报就是不知道', () => {
  const reader = new CodexTurnReader('t1');
  assert.deepEqual(reader.read('thread/tokenUsage/updated', { threadId: 't1', tokenUsage: { last: { inputTokens: 16066, cachedInputTokens: 15000, outputTokens: 5, cacheWriteInputTokens: 0 } } }),
    { usage: { inputTokens: 1066, outputTokens: 5, cacheWriteTokens: 0, cacheReadTokens: 15000, costUsd: null } });
  assert.deepEqual(reader.read('turn/completed', { threadId: 't1', turn: { status: 'completed' } }), { answered: true, completed: true });
  assert.deepEqual(reader.read('turn/completed', { threadId: 't1', turn: { status: 'interrupted' } }), { interrupted: true });
  assert.deepEqual(reader.read('turn/completed', { threadId: 't1', turn: { status: 'failed', error: { message: 'limit', codexErrorInfo: 'usageLimitExceeded' } } }), { failed: { text: 'limit', kind: 'quota' } });
  assert.deepEqual(reader.read('error', { threadId: 't1', willRetry: true, error: { message: 'Reconnecting... 1/5' } }), { notice: 'Reconnecting... 1/5', noticeKind: null });
  assert.equal(codexUsage({}), null, 'not known is not zero');
  assert.equal(codexUsage(null), null);
});

test('失败分类：Codex 给的结构化类别先认，再按字认；登录、额度、型号用不了、太频繁、网络、证书、其他', () => {
  assert.equal(codexErrorKind('usageLimitExceeded'), 'quota');
  assert.equal(codexErrorKind('rateLimitExceeded'), 'rate-limited');
  assert.equal(codexErrorKind('modelNotFound'), 'not-found');
  assert.equal(codexErrorKind('unauthorized'), 'login-expired');
  assert.equal(codexErrorKind({ httpConnectionFailed: { httpStatusCode: null } }), 'network');
  assert.equal(codexErrorKind('contextWindowExceeded'), null);
  assert.equal(codexErrorKind(undefined), null);
  const cases: [string, string][] = [
    ['unexpected status 401 Unauthorized: Your session has expired, please run codex login', 'login-expired'],
    ["You've hit your usage limit. Upgrade to Plus to continue.", 'quota'],
    ["The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account.", 'not-found'],
    ['未找到 Codex。请安装官方 Codex', 'not-found'],
    ['exceeded retry limit, last status: 429 Too Many Requests', 'rate-limited'],
    ['stream disconnected before completion: error sending request for url', 'network'],
    ['invalid peer certificate: UnknownIssuer', 'certificate'],
    ['something odd', 'other'],
  ];
  for (const [text, kind] of cases) assert.equal(classifyCodexFailure(text), kind, text);
  assert.equal(failureDetail('Code Mode is unavailable because the host was not found; code mode tools will fail closed.\nreal problem'), 'real problem');
});

// ---------------------------------------------------------------- models

test('型号：版本文件里聊天默认 6.2 Sol，退路 Sol → Terra → Luna 都在型号表里；小调用和看图照旧 Luna', () => {
  const models = EDITION.agents.codex!.models;
  assert.equal(models.chat, 'gpt-6.2-sol');
  assert.equal(models.small, 'gpt-5.6-luna');
  assert.equal(models.picture, 'gpt-5.6-luna');
  const offered = new Set([models.chat, ...Object.keys(models.choices)]);
  for (const model of CODEX_CHAT_FALLBACK) assert.ok(offered.has(model), model);
  assert.deepEqual([...CODEX_CHAT_FALLBACK], ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']);
  for (const model of CODEX_CHAT_FALLBACK) assert.ok(models.pictures!.includes(model), `${model} takes pictures`);
  for (const model of CODEX_CHAT_FALLBACK) {
    const label = model === models.chat ? models.chatLabel : models.choices[model]!;
    assert.ok(CHAT_MODEL_SWITCH_NOTICES.includes(chatModelSwitchNotice(label)), `the window can show the line for ${label}`);
  }
});

test('型号计划：没选（空的、Claude 的名字、跟随）走退路，跳过暂时用不了的；选了的只用它；小调用没写型号就用小模型、从不换', () => {
  const models = EDITION.agents.codex!.models;
  for (const unchosen of ['', 'haiku', 'opus', 'follow-default', 'gpt-6-sol'])
    assert.deepEqual(codexModelPlan(unchosen, models), { models: ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'], implied: true }, unchosen);
  assert.deepEqual(codexModelPlan('', models, model => model === 'gpt-6.2-sol'), { models: ['gpt-6.1-terra', 'gpt-6-luna'], implied: true });
  assert.deepEqual(codexModelPlan('', models, () => true), { models: ['gpt-6-luna'], implied: true }, 'all skipped: the last is still tried');
  assert.deepEqual(codexModelPlan('gpt-6.2-sol', models), { models: ['gpt-6.2-sol'], implied: false }, 'chosen in the settings');
  assert.deepEqual(codexModelPlan('gpt-6.2-astra', models), { models: ['gpt-6.2-astra'], implied: false });
  assert.deepEqual(codexModelPlan('haiku', models, () => false, 'small'), { models: ['gpt-5.6-luna'], implied: false });
  assert.deepEqual(codexModelPlan('gpt-5.6-luna', models, () => false, 'small'), { models: ['gpt-5.6-luna'], implied: false });
});

test('型号记忆：只有型号用不了、额度、太频繁会往下换；跳过一段时间后再试；换了只说一次，换回来也说', () => {
  let now = 0;
  const memory = new CodexModelMemory(() => now);
  assert.equal(memory.failed('gpt-6.2-sol', 'network'), false);
  assert.equal(memory.failed('gpt-6.2-sol', 'login-expired'), false);
  assert.equal(memory.skipped('gpt-6.2-sol'), false);
  assert.equal(memory.failed('gpt-6.2-sol', 'quota'), true);
  assert.equal(memory.skipped('gpt-6.2-sol'), true);
  memory.answered('gpt-6.1-terra', 'gpt-6.2-sol');
  assert.equal(memory.takeNotice(), 'gpt-6.1-terra');
  assert.equal(memory.takeNotice(), null, 'once');
  assert.deepEqual(memory.takeSwitch(), { from: 'gpt-6.2-sol', to: 'gpt-6.1-terra', why: 'quota' }, 'the journal row: from, to, why');
  assert.equal(memory.takeSwitch(), null, 'reported once');
  memory.answered('gpt-6.1-terra', 'gpt-6.2-sol');
  assert.equal(memory.takeNotice(), null, 'still on Terra: nothing new to say');
  now += 3_600_001;
  assert.equal(memory.skipped('gpt-6.2-sol'), false, 'an hour later Sol is tried again');
  memory.answered('gpt-6.2-sol', 'gpt-6.2-sol');
  assert.equal(memory.takeNotice(), 'gpt-6.2-sol', 'back on Sol: said once');
  assert.deepEqual(memory.takeSwitch(), { from: 'gpt-6.1-terra', to: 'gpt-6.2-sol', why: 'back' });
  const fresh = new CodexModelMemory(() => 0);
  fresh.answered('gpt-6.2-sol', 'gpt-6.2-sol');
  assert.equal(fresh.takeNotice(), null, 'the first answer on the usual model says nothing');
  assert.equal(fresh.takeSwitch(), null);
  const free = new CodexModelMemory(() => 0);
  free.answered('gpt-6-luna', 'gpt-6.2-sol');
  assert.deepEqual(free.takeSwitch(), { from: 'gpt-6.2-sol', to: 'gpt-6-luna', why: 'unavailable' }, 'a plan that can only use Luna starts there: unavailable');
});

// ---------------------------------------------------------------- environment and discovery

test('环境：只留找登录和上网要的几个变量；内部通道、别的 Codex 设置、别的服务的密钥都不带', () => {
  const env = codexEnvironment({ PATH: 'D:/bin', SystemRoot: 'C:/Windows', USERPROFILE: 'D:/homes/one', CODEX_HOME: 'D:/homes/one/.codex', HTTPS_PROXY: 'http://proxy:8080',
    SOFT_HEARTS_AGENT_PIPE: 'pipe', SOFT_HEARTS_TOKEN: 'secret', CODEX_THREAD_ID: 'parent', CODEX_SANDBOX: 'x', ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k2',
    MMD_DESK_USER_DATA: 'D:/profile', ELECTRON_RUN_AS_NODE: '1' });
  assert.deepEqual(Object.keys(env).sort(), ['CODEX_HOME', 'HTTPS_PROXY', 'NO_COLOR', 'PATH', 'RUST_LOG', 'SystemRoot', 'USERPROFILE']);
});

test('找程序：先按共用的找法；CODEX_PATH 指向的不存在就报找不到、不再去别处找；都没有时找 Codex 应用自己那份', async () => {
  assert.equal(await locateCodex({ discover: async () => ({ status: 'found', path: 'D:/codex.exe' }) }), 'D:/codex.exe');
  await assert.rejects(locateCodex({ env: { CODEX_PATH: 'D:/nowhere' }, discover: async () => ({ status: 'invalid-override', path: null }), runnable: async () => true }), /CODEX_PATH/);
  assert.equal(await locateCodex({ env: { CODEX_HOME: 'D:\\homes\\one\\.codex' }, platform: 'win32', discover: async () => ({ status: 'missing', path: null }),
    runnable: async () => true }), 'D:\\homes\\one\\.codex\\.sandbox-bin\\codex.exe');
  await assert.rejects(locateCodex({ env: {}, platform: 'win32', home: 'D:\\homes\\one', discover: async () => ({ status: 'missing', path: null }), runnable: async () => false }), /未找到 Codex/);
});

// ---------------------------------------------------------------- the block, on the stand-in codex

async function say(world: OpenCodexBlockWorld, scene: string | null, options: { model?: string; images?: string[]; signal?: AbortSignal; text?: string } = {}) {
  const line = await world.slot.open({ model: options.model ?? 'gpt-6-luna', systemPrompt: '你是 Gene，一个桌面上的陪伴。' });
  const reports: (readonly string[] | null)[] = [];
  const conversation = guardLine(world.slot, {
    get alive() { return line.alive; }, stopTurn: () => line.stopTurn(), close: () => line.close(),
    send: (input, sink, signal) => line.send(input, { ...sink, report: report => { reports.push(report.tools); sink.report(report); } }, signal),
  }, { timers: never });
  world.codex.next = scene;
  const shown: string[] = [];
  const end = await conversation.turn({ text: options.text ?? (scene ? `${CODEX_SCENE}${scene}` : '今天还好吗'), ...(options.images ? { images: options.images } : {}) },
    options.signal ?? new AbortController().signal, text => shown.push(text));
  conversation.close();
  return { end, shown, reports };
}
const methodsOf = (world: OpenCodexBlockWorld) => world.server.starts ? world.codex.server.methods : [];

test('常驻：三轮聊天只起一个 app-server；每轮一个新的、提前备好的线程；用完退订；她的聊天只发允许的六件事', async () => {
  const world = await openCodexBlock();
  try {
    for (const scene of ['reply', null, 'reply']) { const { end } = await say(world, scene); assert.ok(end.ok, JSON.stringify(end)); }
    await tick(20);
    assert.equal(world.codex.appServers.length, 1, 'one app-server for the whole run');
    assert.equal(world.codex.launches.filter(run => run.command === 'catalog').length, 1);
    assert.equal(world.codex.probes.length, 1, 'the clean check of a model is kept');
    const state = world.codex.server;
    assert.equal(state.turnStarts.length, 3);
    assert.deepEqual(new Set(state.turnStarts.map(turn => turn.threadId)).size, 3, 'a fresh thread per turn');
    assert.equal(state.threadStarts.length, 4, 'three used and one kept warm for the next turn');
    assert.equal(state.unsubscribed.length, 3, 'each used thread is let go');
    assert.deepEqual(state.forbidden, []);
    assert.ok(methodsOf(world).every(method => [...CODEX_CLIENT_METHODS, 'initialized'].includes(method as never)), methodsOf(world).join(','));
    assert.ok(state.initialized);
  } finally { await world.dispose(); }
});

test('零工具检查和型号目录在一个空的 CODEX_HOME 里跑（不带登录）；app-server 用用户自己的 CODEX_HOME；带的型号目录去掉了工具元数据', async () => {
  const world = await openCodexBlock({ env: () => ({ PATH: 'D:/bin', CODEX_HOME: 'D:/homes/one/.codex' }) });
  try {
    const { end, reports } = await say(world, 'reply');
    assert.ok(end.ok);
    assert.deepEqual(reports, [[]], 'a clean start report');
    const [catalog] = world.codex.launches.filter(run => run.command === 'catalog');
    const [probe] = world.codex.probes;
    const [server] = world.codex.appServers;
    assert.match(catalog!.options.env.CODEX_HOME!, /soft-hearts-codex-.*probe-home$/);
    assert.equal(probe!.options.env.CODEX_HOME, catalog!.options.env.CODEX_HOME);
    assert.equal(server!.options.env.CODEX_HOME, 'D:/homes/one/.codex', 'the login stays where the user has it');
    assert.match(server!.options.cwd, /soft-hearts-codex-.*chat$/, 'an empty folder');
    assert.deepEqual(missingOffSwitches(server!.args), []);
  } finally { await world.dispose(); }
});

test('用户配置里的 MCP 服务器：每个线程都关掉、一个都不起；关不掉（还是起了）就当成工具，这一轮不放行；轮中途冒出来的也停', async () => {
  const world = await openCodexBlock();
  world.codex.mcp = ['soft-hearts-open', 'notes'];
  try {
    const clean = await say(world, 'reply');
    assert.ok(clean.end.ok);
    for (const params of world.codex.server.threadStarts) assert.deepEqual(params.config, { mcp_servers: { 'soft-hearts-open': { enabled: false }, notes: { enabled: false } } });
    const late = await say(world, 'mcp-late');
    assert.ok(!late.end.ok && late.end.failure.unsafe);
    assert.deepEqual(late.shown, ['先说']);
  } finally { await world.dispose(); }
  const stubborn = await openCodexBlock();
  stubborn.codex.mcp = ['soft-hearts-open'];
  stubborn.codex.ignoreMcpOff = true;
  try {
    const { end, shown, reports } = await say(stubborn, 'reply');
    assert.deepEqual(shown, []);
    assert.ok(!end.ok && end.failure.unsafe);
    assert.ok(reports[0]?.includes('mcp:soft-hearts-open'), JSON.stringify(reports));
    assert.equal(stubborn.codex.server.turnStarts.length, 0, 'no turn on a thread with a server running');
  } finally { await stubborn.dispose(); }
});

test('全局 AGENTS.md：线程的回答里看得到它进来了（日志照实写一行），去不掉也不改用户的文件', async () => {
  const lines: string[] = [];
  const world = await openCodexBlock({ log: line => lines.push(line) });
  world.codex.agentsMd = true;
  try {
    assert.ok((await say(world, 'reply')).end.ok);
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /global AGENTS\.md is in her requests/);
    assert.doesNotMatch(lines[0]!, /homes|\.codex/, 'no path in the log');
  } finally { await world.dispose(); }
});

test('app-server 要批准命令：块拒绝（decline），如实报成要用工具，这一轮停下（turn/interrupt），之后的字不出', async () => {
  const world = await openCodexBlock();
  try {
    const { end, shown } = await say(world, 'approval');
    assert.ok(!end.ok && end.failure.unsafe);
    assert.deepEqual(shown, ['先说']);
    await tick(20);
    assert.ok(world.codex.server.answers.some(answer => (answer.result as { decision?: string } | undefined)?.decision === 'decline'), JSON.stringify(world.codex.server.answers));
    assert.equal(world.codex.server.interrupts, 1);
    assert.equal(world.codex.terminated, 0, 'it stopped when asked: the app-server stays');
  } finally { await world.dispose(); }
});

test('流里冒出工具（命令、改文件、MCP、搜索、计划、动态工具）：报给板子，这一轮和这段聊天停掉，turn/interrupt，之后的字不出', async () => {
  for (const scene of ['wants-tool', 'file_change', 'mcp_tool_call', 'web_search', 'plan', 'dynamic']) {
    const world = await openCodexBlock();
    try {
      const { end, shown } = await say(world, scene);
      assert.ok(!end.ok && end.failure.unsafe, scene);
      assert.deepEqual(shown, ['先说'], scene);
      await tick(10);
      assert.equal(world.codex.server.interrupts, 1, scene);
    } finally { await world.dispose(); }
  }
});

test('中途停：turn/interrupt，已说的留着、按停下结束，app-server 不用结束；停不下来时过一会儿结束整棵进程树', async () => {
  const world = await openCodexBlock();
  try {
    const line = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
    const conversation = guardLine(world.slot, line, { timers: never });
    world.codex.next = 'held';
    const shown: string[] = [];
    const running = conversation.turn({ text: '你好' }, new AbortController().signal, text => shown.push(text));
    await until(() => shown.length > 0, 'the first text');
    assert.equal(conversation.stopTurn(), true);
    const end = await running;
    assert.ok(end.ok && end.stopped && end.output === '先说', JSON.stringify(end));
    assert.equal(world.codex.server.interrupts, 1);
    assert.equal(world.codex.terminated, 0);
    conversation.close();
  } finally { await world.dispose(); }
  const stuck = await openCodexBlock({ interruptGraceMs: 30 });
  stuck.codex.ignoreInterrupt = true;
  try {
    const line = await stuck.slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
    const conversation = guardLine(stuck.slot, line, { timers: never });
    stuck.codex.next = 'held';
    const shown: string[] = [];
    const running = conversation.turn({ text: '你好' }, new AbortController().signal, text => shown.push(text));
    await until(() => shown.length > 0, 'the first text');
    conversation.stopTurn();
    const end = await running;
    assert.ok(end.ok && end.stopped && end.output === '先说');
    assert.equal(stuck.codex.terminated, 1, 'the whole app-server ended');
    stuck.codex.ignoreInterrupt = false;
    const after = await say(stuck, 'reply');
    assert.ok(after.end.ok, 'the next turn starts a new app-server');
    assert.equal(stuck.codex.appServers.length, 2);
  } finally { await stuck.dispose(); }
});

test('用户停下（取消）和收尾：turn/interrupt，什么都不再到应用；app-server 退出时这一轮按失败结束，下一轮重起', async () => {
  const world = await openCodexBlock();
  try {
    const controller = new AbortController();
    const line = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
    const conversation = guardLine(world.slot, line, { timers: never });
    world.codex.next = 'held';
    const shown: string[] = [];
    const running = conversation.turn({ text: '你好' }, controller.signal, text => shown.push(text));
    await until(() => shown.length > 0, 'the first text');
    controller.abort(new Error('用户停下了'));
    await assert.rejects(running);
    await tick(20);
    assert.equal(world.codex.server.interrupts, 1);
    conversation.close();
    // The app-server goes away in the middle of a turn: that turn fails (not a success), the next one gets a new app-server.
    const line2 = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
    const conversation2 = guardLine(world.slot, line2, { timers: never });
    world.codex.next = 'held';
    const shown2: string[] = [];
    const running2 = conversation2.turn({ text: '你好' }, new AbortController().signal, text => shown2.push(text));
    await until(() => shown2.length > 0, 'the first text');
    world.slot.shutdown();
    const end = await running2;
    assert.ok(!end.ok, JSON.stringify(end));
    assert.ok((await say(world, 'reply')).end.ok);
    assert.equal(world.codex.appServers.length, 2);
  } finally { await world.dispose(); }
});

test('失败分到约定的几类（用户自己选了型号时不换）：登录、型号用不了、网络、太频繁、额度；找不到 Codex 时什么都不起', async () => {
  const expected: Record<string, string> = { login: 'login-expired', model: 'not-found', network: 'network', rate: 'rate-limited', quota: 'quota' };
  const world = await openCodexBlock();
  try {
    for (const [scene, kind] of Object.entries(expected)) {
      const { end } = await say(world, scene, { model: 'gpt-6.2-sol' });
      assert.ok(!end.ok && end.failure.kind === kind && !end.failure.unsafe, `${scene}: ${JSON.stringify(end)}`);
    }
    assert.ok(world.codex.server.turnStarts.every(turn => turn.model === 'gpt-6.2-sol'), 'a model the user chose is never replaced');
  } finally { await world.dispose(); }
  const missing = await openCodexBlock({ binary: async () => { throw new Error('未找到 Codex。'); } });
  try {
    const { end } = await say(missing, 'reply');
    assert.ok(!end.ok && end.failure.kind === 'not-found');
    assert.equal(missing.codex.launches.length, 0);
  } finally { await missing.dispose(); }
});

test('退路：没选型号时 Sol 用不了就在同一轮换 Terra（新线程），再用不了换 Luna；之后的轮直接从能用的开始；聊天页说一句', async () => {
  const world = await openCodexBlock();
  world.codex.refuse = { 'gpt-6.2-sol': 'model' };
  const engine = world.chat.engine({});
  const switches: ModelSwitchReport[] = [];
  const stopListening = observeChatModelSwitch(report => switches.push(report));
  try {
    const statuses: string[] = [];
    const run = async (text: string) => {
      const shown: string[] = [];
      await engine.stream({ kind: 'chat', model: '', workingDirectory: world.temp, writable: false, prompt: text }, new AbortController().signal,
        (type, piece) => { if (type === 'delta') shown.push(piece); if (type === 'status') statuses.push(piece); });
      return shown.join('');
    };
    assert.match(await run('第一句'), /^收到/);
    const turns = world.codex.server.turnStarts;
    assert.deepEqual(turns.map(turn => turn.model), ['gpt-6.2-sol', 'gpt-6.1-terra']);
    assert.notEqual(turns[0]!.threadId, turns[1]!.threadId, 'the next model on a fresh thread');
    assert.deepEqual(statuses, [chatModelSwitchNotice('GPT-6.1 Terra')]);
    assert.deepEqual(switches, [{ agent: 'codex', from: 'gpt-6.2-sol', to: 'gpt-6.1-terra', why: 'unavailable' }], 'one chat-model-switched row for the experience journal');
    assert.match(await run('第二句'), /^收到/);
    assert.deepEqual(world.codex.server.turnStarts.slice(2).map(turn => turn.model), ['gpt-6.1-terra'], 'Sol is skipped for now');
    assert.equal(statuses.length, 1, 'said once');
    world.codex.refuse = { 'gpt-6.1-terra': 'quota' };
    assert.match(await run('第三句'), /^收到/);
    assert.deepEqual(world.codex.server.turnStarts.slice(3).map(turn => turn.model), ['gpt-6.1-terra', 'gpt-6-luna']);
    assert.deepEqual(statuses.at(-1), chatModelSwitchNotice('GPT-6 Luna'));
    assert.deepEqual(switches.at(-1), { agent: 'codex', from: 'gpt-6.1-terra', to: 'gpt-6-luna', why: 'quota' });
    assert.equal(switches.length, 2, 'the second turn on Terra reports nothing');
  } finally { stopListening(); engine.dispose(); await world.dispose(); }
});

test('退路只在一个字都没出之前：说到一半撞上额度，就按额度失败结束，不换型号重说', async () => {
  const world = await openCodexBlock();
  try {
    const { end, shown } = await say(world, 'fails-midway', { model: '' });
    assert.ok(!end.ok && end.failure.kind === 'quota');
    assert.deepEqual(shown, ['说到一半']);
    assert.equal(world.codex.server.turnStarts.length, 1);
  } finally { await world.dispose(); }
});

test('小调用：同一个 app-server；没写这一版的型号就用小模型（Luna），用不了也不换', async () => {
  const world = await openCodexBlock();
  try {
    const line = await world.small.open({ model: 'haiku', systemPrompt: '只输出一个 JSON 对象。' });
    const conversation = guardLine(world.small, line, { timers: never });
    const end = await conversation.turn({ text: '要不要反应？JSON' }, new AbortController().signal, () => {});
    assert.ok(end.ok && end.output === '{"ok":true}');
    assert.equal(world.codex.server.turnStarts.at(-1)!.model, 'gpt-5.6-luna');
    world.codex.refuse = { 'gpt-5.6-luna': 'quota' };
    const line2 = await world.small.open({ model: 'haiku', systemPrompt: 'x' });
    const end2 = await guardLine(world.small, line2, { timers: never }).turn({ text: '再问' }, new AbortController().signal, () => {});
    assert.ok(!end2.ok && end2.failure.kind === 'quota');
    assert.equal(world.codex.appServers.length, 1);
  } finally { await world.dispose(); }
});

test('预热：软件打开时起 app-server、做零工具检查、备好一个线程，不发任何一轮；第一句直接用备好的线程；收尾时结束进程树', async () => {
  const world = await openCodexBlock();
  const engine = world.chat.engine({ provider: () => ({ kind: 'claude', model: '' }) as never });
  try {
    engine.prewarm('start');
    await until(() => world.server.starts > 0 && world.codex.server.threadStarts.length > 0, 'the warm thread');
    await tick(20);
    assert.equal(world.codex.server.turnStarts.length, 0, 'no model call to warm up');
    assert.equal(world.codex.probes.length, 1);
    assert.equal(world.codex.server.threadStarts[0]!.model, 'gpt-6.2-sol', 'the model her chat would run');
    const warmThread = [...world.codex.server.threads.keys()][0];
    await engine.stream({ kind: 'chat', model: '', workingDirectory: world.temp, writable: false, prompt: '你好' }, new AbortController().signal, () => {});
    assert.equal(world.codex.server.turnStarts[0]!.threadId, warmThread, 'the first turn ran on the thread made ahead');
    engine.dispose();
    assert.equal(world.codex.terminated, 1, 'the app quitting ends the app-server');
  } finally { await world.dispose(); }
});

test('零工具检查有工具或没有结果：按工具没关或没报告停下，一轮都不发；没结果的下一轮再查', async () => {
  const world = await openCodexBlock();
  try {
    const tools = await say(world, 'tools-at-start');
    assert.ok(!tools.end.ok && tools.end.failure.unsafe);
    assert.ok(tools.reports[0]?.includes('shell'));
    const none = await say(world, 'no-start-report');
    assert.ok(!none.end.ok && none.end.failure.unsafe);
    assert.deepEqual(none.reports, [null]);
    assert.equal(world.codex.server.turnStarts.length, 0);
    assert.ok((await say(world, 'reply')).end.ok, 'checked again, clean now');
  } finally { await world.dispose(); }
});

test('图片：作为这一轮的图片输入交给 Codex，不落盘；不是 PNG/JPEG/WebP 的什么都不发', async () => {
  const world = await openCodexBlock();
  try {
    const picture = 'data:image/png;base64,iVBORw0KGgo=';
    assert.ok((await say(world, null, { images: [picture] })).end.ok);
    assert.deepEqual(world.codex.server.turnStarts[0]!.input.slice(1), [{ type: 'image', url: picture }]);
    const bad = await say(world, null, { images: ['data:image/gif;base64,R0lGOD=='] });
    assert.ok(!bad.end.ok);
    assert.equal(world.codex.server.turnStarts.length, 1);
  } finally { await world.dispose(); }
});

test('一轮只完成一次：Codex 报了两次结束只认第一次；结束后紧跟着到的用量也算上，没报就不编', async () => {
  const world = await openCodexBlock();
  try {
    const twice = await say(world, 'ends-twice');
    assert.ok(twice.end.ok && twice.end.output === '一次');
    const late = await say(world, 'usage-late');
    assert.ok(late.end.ok && late.end.usage?.inputTokens === 200 && late.end.usage.cacheReadTokens === 100, JSON.stringify(late.end));
  } finally { await world.dispose(); }
});

test('块自己也只结束一次（不靠板子）：结束两次、停下后迟到，都只调一次 end', async () => {
  for (const scene of ['ends-twice', 'late-after-stop', 'held']) {
    const world = await openCodexBlock();
    try {
      const line = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: 'x' });
      const ends: ChatTurnEnd[] = [];
      let first = false;
      world.codex.next = scene;
      line.send({ text: `${CODEX_SCENE}${scene}` }, { report: () => {}, answered: () => {}, toolWanted: () => {}, delta: () => { first = true; }, end: end => ends.push(end) }, new AbortController().signal);
      await until(() => first, 'the first text');
      if (scene !== 'ends-twice') line.stopTurn();
      await tick(80);
      assert.equal(ends.length, 1, `${scene}: ${JSON.stringify(ends)}`);
      line.close();
    } finally { await world.dispose(); }
  }
});

test('真的进程：收尾（软件退出）和停不下来时，结束整棵进程树（假 Codex 自己起的子进程也结束了）', { timeout: 90_000 }, async () => {
  for (const how of ['shutdown', 'stuck'] as const) {
    const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-open-tree-'));
    const pidFile = path.join(temp, 'pids.txt');
    const slot = createCodexChatSlot({ launch: launchClaudeOffMain, binary: async () => process.execPath, binaryArgs: [path.join(here, '..', 'scripts', 'editions', 'open', 'fake-codex.mjs')],
      env: () => ({ ...codexEnvironment(), FAKE_CODEX_PID_FILE: pidFile, ...(how === 'stuck' ? { FAKE_CODEX_IGNORE_INTERRUPT: '1' } : {}) }), tempRoot: temp, log: () => {}, interruptGraceMs: 500 });
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    try {
      const line = await slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
      const conversation = guardLine(slot, line, { timers: never });
      const shown: string[] = [];
      const running = conversation.turn({ text: '你好' }, new AbortController().signal, text => shown.push(text));
      const start = Date.now();
      while (!shown.length || !existsSync(pidFile)) {
        if (Date.now() - start > 30_000) assert.fail('the stand-in never answered');
        await tick(20);
      }
      const [child, grandchild] = (await readFile(pidFile, 'utf8')).trim().split(' ').map(Number);
      assert.ok(alive(child!) && alive(grandchild!));
      if (how === 'shutdown') slot.shutdown(); else assert.equal(conversation.stopTurn(), true);
      const end = await running;
      if (how === 'stuck') assert.ok(end.ok && end.stopped && end.output === '先说', JSON.stringify(end));
      const gone = Date.now();
      while (alive(grandchild!) || alive(child!)) {
        if (Date.now() - gone > 15_000) assert.fail(`${how}: the process tree is still running`);
        await tick(50);
      }
    } finally { slot.shutdown(); await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  }
});

test('同一份 FakeCodex 的检查：在只有 mcp_servers={} 的旧做法下，用户配置里的服务器其实关不掉（所以每个线程逐个关）', async () => {
  // The stand-in follows what was measured (thread.ts header): only the thread's own `enabled: false` keeps a listed server from starting.
  const world = await openCodexBlock({}, Object.assign(new FakeCodex(), { mcp: ['soft-hearts-open'] }));
  try {
    assert.ok((await say(world, 'reply')).end.ok);
    assert.ok(overridesOf(world.codex.appServers[0]!.args).includes('mcp_servers={}'), 'the switch is still there');
    assert.deepEqual(world.codex.server.threadStarts[0]!.config, { mcp_servers: { 'soft-hearts-open': { enabled: false } } });
  } finally { await world.dispose(); }
});

test('连接层：不在六件事里的请求一个字节都不发（直接拒绝）；app-server 反问的事先拒绝再告诉听的人', async () => {
  const written: string[] = [];
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
  child.stdin.setEncoding('utf8');
  child.stdin.on('data', (chunk: string) => written.push(chunk));
  const rpc = new CodexRpc(child as never);
  for (const method of ['config/value/write', 'fs/writeFile', 'plugin/install', 'mcpServerStatus/list', 'command/exec'])
    await assert.rejects(rpc.request(method, {}), /never sends/, method);
  await tick(5);
  assert.deepEqual(written, [], 'nothing reached the app-server');
  const heard: string[] = [];
  rpc.listen(message => heard.push(`${message.method}:${message.request}`));
  child.stdout.write(`${JSON.stringify({ id: 'srv-1', method: 'item/fileChange/requestApproval', params: { threadId: 't1' } })}\n`);
  await tick(5);
  assert.deepEqual(written.map(line => JSON.parse(line)), [{ id: 'srv-1', result: { decision: 'decline' } }]);
  assert.deepEqual(heard, ['item/fileChange/requestApproval:true']);
  rpc.close();
});

test('app-server 的命令行少了一个开关（测试递一个缺了的进去）：启动报告里写着，这一轮不放行', async () => {
  const world = await openCodexBlock({ serverArgs: file => codexAppServerArguments(file).filter(arg => arg !== 'notify=[]').filter((arg, i, all) => !(arg === '-c' && all[i + 1] === '-c')) });
  try {
    const { end, reports, shown } = await say(world, 'reply');
    assert.deepEqual(shown, []);
    assert.ok(!end.ok && end.failure.unsafe);
    assert.ok(reports[0]?.includes('switch:notify=[]'), JSON.stringify(reports));
    assert.equal(world.codex.server.turnStarts.length, 0);
  } finally { await world.dispose(); }
});

test('块自己（不靠板子）：见到工具就 turn/interrupt；没选型号的一轮答完就停手，不再拿下一个型号接着发', async () => {
  const world = await openCodexBlock();
  try {
    const ends: ChatTurnEnd[] = [];
    const sink = { report: () => {}, answered: () => {}, delta: () => {}, toolWanted: () => {}, end: (end: ChatTurnEnd) => ends.push(end) };
    const line = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: 'x' });
    world.codex.next = 'wants-tool';
    line.send({ text: `${CODEX_SCENE}wants-tool` }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    await tick(30);
    assert.equal(world.codex.server.interrupts, 1, 'the block itself asked Codex to stop');
    const implied = await world.slot.open({ model: '', systemPrompt: 'x' });
    world.codex.next = 'reply';
    implied.send({ text: `${CODEX_SCENE}reply` }, sink, new AbortController().signal);
    await until(() => ends.length > 1, 'the second end');
    await tick(80);
    assert.equal(ends.length, 2);
    assert.deepEqual(world.codex.server.turnStarts.slice(1).map(turn => turn.model), ['gpt-6.2-sol'], 'one turn, on the first model');
    implied.close(); line.close();
  } finally { await world.dispose(); }
});
