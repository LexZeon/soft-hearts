// deep edition: what plugs together (edition file, blocks, the key agent, the channel client), the default/fallback choice, Harness's
// routes, the shipped plugin's hooks on a stand-in Harness context, and the old key's one-time move. No process, no network.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EDITION, KEY_AGENT, keyAgent, parseEdition, SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import type { ChatLine, ChatSlot } from '../electron/brain/chat-slot/contract';
import { createDeepConnectionSlot, deepConnection } from '../electron/brain/chat-slot/deepseek-harness/connection';
import { deepChatSlot, deepSmallCallSlot } from '../electron/brain/chat-slot/deepseek-harness';
import { pickRoute, thinkingOff, parseRouteValue } from '../electron/brain/chat-slot/deepseek-harness/routing';
import { harnessFailureKind } from '../electron/brain/chat-slot/deepseek-harness/failures';
import { migrateOldDeepKey, OLD_DEEP_KEY_FIELD } from '../electron/brain/chat-slot/deepseek/old-key';
import { AgentKeyService, type SecretBox } from '../electron/brain/agent-key';
import { EDITION_AGENT_PROGRAMS, EDITION_CHAT_BLOCKS, EDITION_SMALL_CALL_BLOCKS } from '../electron/brain/edition-blocks';
import { findAgentProgram } from '../electron/brain/agent-program';
import { pluggedChatSlot } from '../electron/wiring/chat-slot-wiring';
import { pluggedSmallCalls, smallCallsKeepWarm } from '../electron/brain/small-call';
import { channelLinkFor } from '../electron/safety/agent-channel/link-slot';
import { harnessPatchFile, harnessPatchListed } from '../electron/safety/agent-channel/clients/deepseek-harness';
import { apply as applyPlugin, personaFor, toolNames } from '../scripts/editions/deep/harness/soft-hearts-chat.mjs';

test('版本文件：聊天、小调用、通道接 DeepSeek Harness；API 直连是备用的密钥 agent（借这一版没有的任务插口登记）', () => {
  assert.equal(EDITION.id, 'deep');
  assert.deepEqual({ ...EDITION.slots }, { chat: 'deepseek-harness', smallCalls: 'deepseek-harness', channel: 'deepseek-harness', tasks: 'deepseek' });
  assert.deepEqual([...EDITION.lacks], ['tasks', 'assistant']);
  assert.equal(SLOT_AGENTS.chat.command, 'dsh');
  assert.equal(SLOT_AGENTS.chat.signIn, 'program');
  assert.equal(KEY_AGENT.id, 'deepseek');
  assert.equal(KEY_AGENT.signIn, 'api-key');
  assert.equal(pluggedChatSlot(), deepChatSlot);
  assert.ok(EDITION_CHAT_BLOCKS.includes(deepChatSlot));
  const small = pluggedSmallCalls();
  assert.equal(small.slot, deepSmallCallSlot);
  assert.equal(small.pictures, true);
  assert.equal(smallCallsKeepWarm(), false);
  assert.ok(EDITION_SMALL_CALL_BLOCKS.length === 1);
  assert.equal(typeof deepChatSlot.engine, 'function', 'the chat brings the host engine plus the prewarm');
  assert.equal(deepSmallCallSlot.engine, undefined);
});

test('密钥 agent：聊天 agent 用密钥时就是它；否则是版本文件里用密钥的那个；都没有就是聊天 agent（不要密钥）', () => {
  const base = JSON.parse(JSON.stringify({ ...EDITION, agents: { ...EDITION.agents }, slots: { ...EDITION.slots }, lacks: [...EDITION.lacks] }));
  const direct = parseEdition({ ...base, slots: { ...base.slots, chat: 'deepseek' } });
  assert.equal(keyAgent(direct).id, 'deepseek');
  const onlyProgram = parseEdition({ ...base, agents: { 'deepseek-harness': base.agents['deepseek-harness'] }, slots: { chat: 'deepseek-harness', smallCalls: 'deepseek-harness', channel: 'deepseek-harness', tasks: 'deepseek-harness' } });
  assert.equal(keyAgent(onlyProgram).id, 'deepseek-harness');
  assert.equal(keyAgent(onlyProgram).signIn, 'program', 'then it wants no key');
});

test('找 dsh：PATH 上没有时，按 Harness 桌面版的安装位置找到 dsh.cmd（只看文件）', async () => {
  const entry = EDITION_AGENT_PROGRAMS.find(item => item.agent === 'deepseek-harness');
  assert.ok(entry);
  const wanted = path.win32.join('D:\\homes\\one\\local', 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
  const io = { stat: async (file: string) => ({ isFile: () => file === wanted }), access: async (file: string) => { if (file !== wanted) throw new Error('no'); } };
  const found = await findAgentProgram({ id: 'deepseek-harness', command: 'dsh' }, { platform: 'win32', env: { PATH: '', LOCALAPPDATA: 'D:\\homes\\one\\local', USERPROFILE: 'D:\\homes\\one' }, io });
  assert.deepEqual(found, { status: 'found', path: wanted });
});

function fakeSlot(agent: string, opened: string[]): ChatSlot {
  return { agent, firstResponseMs: 1, help: { setup: 'https://a.example/', networkConfig: 'https://b.example/' }, words: { toolsAtStart: 'a', noStartReport: 'b', toolWanted: 'c', noAnswer: 'd', empty: 'e' },
    async open() { opened.push(agent); return { alive: true, send() {}, stopTurn: () => false, close() {} } satisfies ChatLine; } };
}

test('默认和备用：存了 DeepSeek API 密钥就走直连，清掉就回到 Harness；读不出就当没有', async () => {
  const opened: string[] = [];
  let stored = false;
  const slot = createDeepConnectionSlot({ harness: fakeSlot('deepseek-harness', opened), direct: fakeSlot('deepseek', opened), useDirect: async () => stored });
  assert.equal(slot.agent, 'deepseek-harness');
  await slot.open({ model: 'deepseek-flash', systemPrompt: 'p' });
  stored = true;
  await slot.open({ model: 'deepseek-flash', systemPrompt: 'p' });
  stored = false;
  await slot.open({ model: 'deepseek-flash', systemPrompt: 'p' });
  assert.deepEqual(opened, ['deepseek-harness', 'deepseek', 'deepseek-harness']);
  assert.equal(await deepConnection({ useDirect: async () => { throw new Error('box locked'); } }), 'harness');
});

test('路由：先账号，再官方；同一族的型号算数；都没有就是 null；思考关的值', () => {
  const both = [{ id: 'model', options: [{ group: 'a', options: [{ value: '["deepseek-account","deepseek-flash"]' }] }, { group: 'b', options: [{ value: '["deepseek-official","deepseek-v4-flash"]' }] }] }];
  assert.deepEqual(pickRoute(both, 'deepseek-flash'), { value: '["deepseek-account","deepseek-flash"]', provider: 'deepseek-account', model: 'deepseek-flash' });
  const official = [{ id: 'model', options: [{ value: '["deepseek-official","deepseek-v4-flash"]' }, { value: '["deepseek-official","deepseek-v4-pro"]' }] }];
  assert.deepEqual(pickRoute(official, 'deepseek-flash'), { value: '["deepseek-official","deepseek-v4-flash"]', provider: 'deepseek-official', model: 'deepseek-v4-flash' });
  assert.equal(pickRoute(official, 'deepseek-v4-pro')?.model, 'deepseek-v4-pro');
  assert.equal(pickRoute([{ id: 'model', options: [{ value: '["someone-else","deepseek-flash"]' }] }], 'deepseek-flash'), null, 'another provider is never used');
  assert.equal(pickRoute([], 'deepseek-flash'), null);
  assert.equal(pickRoute(null, 'deepseek-flash'), null);
  assert.deepEqual(thinkingOff([{ id: 'reasoning_effort', options: [{ value: 'high' }, { value: 'off' }] }]), { configId: 'reasoning_effort', value: 'off' });
  assert.equal(thinkingOff([{ id: 'reasoning_effort', options: [{ value: 'high' }] }]), null);
  assert.deepEqual(parseRouteValue('a/b'), { provider: 'a', model: 'b' });
  assert.equal(parseRouteValue('[1,2]'), null);
});

test('失败分类：只看 Harness 自己的报错', () => {
  assert.equal(harnessFailureKind('HTTP 401 Unauthorized'), 'login-expired');
  assert.equal(harnessFailureKind('authentication required: not signed in'), 'login-expired');
  assert.equal(harnessFailureKind('Insufficient Balance (402)'), 'quota');
  assert.equal(harnessFailureKind('429 Too Many Requests'), 'rate-limited');
  assert.equal(harnessFailureKind('fetch failed: ECONNRESET'), 'network');
  assert.equal(harnessFailureKind('self signed certificate in chain'), 'certificate');
  assert.equal(harnessFailureKind('something odd'), 'other');
});

/** A stand-in for Harness's plugin context: events, and an agent whose scoped prompt registry records what the plugin adds. */
function harnessContext() {
  const listeners = new Map<string, ((payload: any) => unknown)[]>();
  const stderr: string[] = [];
  return {
    ctx: { on: (name: string, listener: (payload: any) => unknown) => { listeners.set(name, [...(listeners.get(name) ?? []), listener]); } },
    emit: (name: string, payload: unknown) => (listeners.get(name) ?? []).map(listener => listener(payload)),
    agent(id: string, prompt: Record<string, unknown> | null = null) {
      const sections: any[] = [], contexts: any[] = [];
      const systemPrompt = prompt ?? { section: (entry: unknown) => { sections.push(entry); }, context: (entry: unknown) => { contexts.push(entry); }, getContextOrder: () => 100 };
      return { agent: { session: { id }, ctx: { systemPrompt } }, sections, contexts };
    },
    stderr,
  };
}

test('插件：她的设定按会话读应用写的文件（原样、不插值）；工作目录那条被同名的空条目盖住；逐字只转 text-delta', async t => {
  const personas = await mkdtemp(path.join(tmpdir(), 'sh-deep-personas-'));
  t.after(() => rm(personas, { recursive: true, force: true }));
  await writeFile(path.join(personas, 's-1.txt'), '我是 {{char}}，原样。', 'utf8');
  const writes: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  (process.stderr as any).write = (chunk: string) => { writes.push(String(chunk)); return true; };
  const previous = { SH_PERSONAS: process.env.SH_PERSONAS, SH_FRAME: process.env.SH_FRAME };
  process.env.SH_PERSONAS = personas;
  process.env.SH_FRAME = '设定在消息里';
  try {
    const host = harnessContext();
    applyPlugin(host.ctx);
    const one = host.agent('s-1');
    host.emit('agent/created', { agent: one.agent });
    assert.equal(one.sections.length, 1);
    assert.equal(one.sections[0].name, 'deployment:persona-prefix');
    assert.equal(one.sections[0].interpolate, false);
    assert.equal(one.sections[0].text({}), '我是 {{char}}，原样。');
    assert.equal(one.contexts.length, 1);
    assert.equal(one.contexts[0].name, 'working-directory:current');
    assert.equal(one.contexts[0].required, true);
    assert.equal(one.contexts[0].text(), '', 'the working directory is never in her prompt');
    const two = host.agent('s-2');
    host.emit('agent/created', { agent: two.agent });
    assert.equal(two.sections[0].text({}), '设定在消息里', 'no file: the frame that points at the message');
    host.emit('agent/assistant-stream', { agent: one.agent, frame: { type: 'chunk', chunk: { type: 'text-delta', text: '你' } } });
    host.emit('agent/assistant-stream', { agent: one.agent, frame: { type: 'chunk', chunk: { type: 'reasoning-delta', text: '想' } } });
    const broken = host.agent('s-3', {});
    host.emit('agent/created', { agent: broken.agent });
    const lines = writes.filter(line => line.startsWith('SHCHAT ')).map(line => JSON.parse(line.slice(7)));
    assert.deepEqual(lines[0], { type: 'loaded', v: 1 });
    assert.ok(lines.some(line => line.type === 'persona' && line.session === 's-1' && line.ok === true));
    assert.ok(lines.some(line => line.type === 'persona' && line.session === 's-2' && line.ok === false));
    assert.deepEqual(lines.filter(line => line.type === 'text-delta'), [{ type: 'text-delta', session: 's-1', text: '你' }], 'never the thinking');
    assert.ok(lines.some(line => line.type === 'hook-missing' && line.session === 's-3'), 'a missing hook is said, so the app falls back');
  } finally {
    (process.stderr as any).write = write;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
  assert.equal(personaFor('../escape', personas), null, 'a session id is never a path');
  assert.deepEqual(toolNames({ schemas: [{ name: 'bash' }] }), ['bash']);
  assert.equal(toolNames({ weird: true }), null);
});

function box(): SecretBox {
  return { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(`enc:${value}`), decryptString: (value: Buffer) => { const text = value.toString(); if (!text.startsWith('enc:')) throw new Error('bad'); return text.slice(4); } };
}

test('旧 deep 的密钥搬一次：搬进共用入口的文件，之后共用入口读得到；有了自己的文件就不再读旧字段；解不开的只记"看过"', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'sh-deep-oldkey-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const secret = box();
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify({ [OLD_DEEP_KEY_FIELD]: secret.encryptString('sk-old-one').toString('base64') }));
  assert.deepEqual(await migrateOldDeepKey({ directory, secret }), { moved: true });
  const keys = new AgentKeyService({ agent: 'deepseek', wanted: true, directory, secret, packaged: true });
  assert.equal(await keys.key(), 'sk-old-one');
  const text = await readFile(path.join(directory, 'deepseek-key.json'), 'utf8');
  assert.ok(!text.includes('sk-old-one'), 'never in plaintext');
  await keys.clear();
  assert.deepEqual(await migrateOldDeepKey({ directory, secret }), { moved: false }, 'a cleared file ends it for good');
  assert.equal(await keys.key(), null);
  const other = await mkdtemp(path.join(tmpdir(), 'sh-deep-oldkey-'));
  t.after(() => rm(other, { recursive: true, force: true }));
  await writeFile(path.join(other, 'settings.json'), JSON.stringify({ [OLD_DEEP_KEY_FIELD]: Buffer.from('not ours').toString('base64') }));
  assert.deepEqual(await migrateOldDeepKey({ directory: other, secret }), { moved: false });
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(other, 'deepseek-key.json'), 'utf8'))).sort(), ['oldSettingsReadAt', 'updatedAt', 'version']);
});

test('通道：DeepSeek Harness 是安装时接好的，运行期只读它桌面配置的补丁文件，不跑命令', async () => {
  assert.equal(harnessPatchListed("- insert:\n    - id: soft-hearts-deep\n      name: '@deepseek-ai/dsh-mcp-client'\n", 'soft-hearts-deep'), true);
  assert.equal(harnessPatchListed('servers:\n  "soft-hearts-deep":\n    command: x\n', 'soft-hearts-deep'), true);
  assert.equal(harnessPatchListed('- id: something-else\n', 'soft-hearts-deep'), false);
  assert.equal(harnessPatchListed('- id: soft-hearts-deep-dev\n', 'soft-hearts-deep'), false, 'the development name is another server');
  assert.equal(harnessPatchListed('', 'soft-hearts-deep'), null);
  assert.equal(harnessPatchFile('D:\\homes\\one'), path.join('D:\\homes\\one', '.dsh', 'profiles', 'desktop', 'cordis.patch.yml'));
  const reads: string[] = [];
  const files = { readFile: async (file: string) => { reads.push(file); return '- insert:\n    - id: soft-hearts-deep\n'; } };
  const link = channelLinkFor(SLOT_AGENTS.channel, undefined, files);
  assert.equal(link.mode, 'install');
  const view = await link.link({ name: 'soft-hearts-deep', profileDirectory: 'D:\\homes\\one\\AppData\\Roaming\\soft-hearts-deep', appDataDirectory: 'D:\\homes\\one\\AppData\\Roaming',
    env: {}, runner: async () => { throw new Error('no command may run'); } } as never);
  assert.ok(['linked', 'skipped'].includes(view.state), view.state);
  assert.ok(reads.every(file => file.endsWith(path.join('.dsh', 'profiles', 'desktop', 'cordis.patch.yml'))), 'only that one file is read');
});
