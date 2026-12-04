// I-246 shared pieces, item 7 (deep's key entrance, made general): an edition whose chat agent says `signIn: "api-key"` gets one panel on
// the settings page and a main-process service (electron/brain/agent-key/). The key is encrypted with the system's box into
// `<profile>/<agent>-key.json`; the page only learns stored / wanted, never the key; a packaged app never reads the environment; nothing
// of her chat or the internal channel can reach it. The Claude edition wants none: no panel, nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AgentKeyService, agentKeyFile, agentKeyVariable, registerAgentKeyHandlers, type SecretBox } from '../electron/brain/agent-key/service';
import { AgentKeyPanel, agentKeyWanted } from '../src/settings/AgentKeyPanel';
import { ChatFallbackPanel, chatFallbackNames } from '../src/settings/ChatFallbackPanel';
import { EDITION, KEY_AGENT, SLOT_AGENTS, keyAgent } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';
import { editionBlockAgent } from './helpers/edition-block-files';

const ROOT = path.resolve(import.meta.dirname, '..');
const KEY = 'sk-mumi-0123456789abcdef';

/** A box that "encrypts" by reversing and tagging (no plaintext in the output), and can be switched off. */
function box(available = true): SecretBox {
  return {
    isEncryptionAvailable: () => available,
    encryptString: value => Buffer.from(`box:${[...value].reverse().join('')}`),
    decryptString: value => { const text = value.toString(); if (!text.startsWith('box:')) throw new Error('not ours'); return [...text.slice(4)].reverse().join(''); },
  };
}

async function profile(t: test.TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-agent-key-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('saved encrypted, never echoed: the page learns stored / wanted only; the block in the main process gets the key', async t => {
  const directory = await profile(t);
  const keys = new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(), packaged: true, environment: {} });
  assert.deepEqual(await keys.status(), { stored: false, wanted: true });
  const saved = await keys.save(`  ${KEY}  `);
  assert.deepEqual(saved, { stored: true, wanted: true });
  assert.deepEqual(Object.keys(saved).sort(), ['stored', 'wanted']);
  const text = await readFile(path.join(directory, agentKeyFile('mumi-direct')), 'utf8');
  assert.equal(agentKeyFile('mumi-direct'), 'mumi-direct-key.json');
  assert.ok(!text.includes(KEY) && !text.includes('mumi-0123'), 'no plaintext on disk');
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['keyEncrypted', 'updatedAt', 'version']);
  assert.deepEqual(await keys.status(), { stored: true, wanted: true });
  assert.equal(await keys.key(), KEY);
  assert.deepEqual(await keys.clear(), { stored: false, wanted: true });
  assert.equal(await keys.key(), null);
  assert.ok(!(await readFile(path.join(directory, 'mumi-direct-key.json'), 'utf8')).includes('keyEncrypted'));
  for (const bad of ['', '   ', 'two words', 'a\nb', 42, null, 'x'.repeat(513)]) await assert.rejects(keys.save(bad), /API Key/, JSON.stringify(bad)?.slice(0, 20));
  await assert.rejects(new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(false), packaged: true }).save(KEY), /系统加密不可用/);
});

test('the environment only in a development run; a packaged app reads the encrypted file only', async t => {
  const directory = await profile(t);
  assert.equal(agentKeyVariable('mumi-direct'), 'SOFT_HEARTS_MUMI_DIRECT_API_KEY');
  assert.equal(agentKeyVariable('deepseek'), 'SOFT_HEARTS_DEEPSEEK_API_KEY');
  // 2026-11-29 (I-261): the user's general variable (set for other tools) is never taken; only the project's own prefixed one.
  const general = new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(), packaged: false,
    environment: { MUMI_DIRECT_API_KEY: 'sk-set-for-another-tool' } });
  assert.equal(await general.key(), null, 'a plain <AGENT>_API_KEY is not read, even in a development run');
  const environment = { SOFT_HEARTS_MUMI_DIRECT_API_KEY: 'sk-from-the-environment', MUMI_DIRECT_API_KEY: 'sk-not-this-one', OTHER_API_KEY: 'sk-not-this-one' };
  const dev = new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(), packaged: false, environment });
  const packaged = new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(), packaged: true, environment });
  assert.equal(await dev.key(), 'sk-from-the-environment');
  assert.equal(await packaged.key(), null, 'packaged: never the environment');
  assert.deepEqual(await packaged.status(), { stored: false, wanted: true }, 'and the page does not count it as stored');
  await packaged.save(KEY);
  assert.equal(await packaged.key(), KEY);
});

test('an edition that does not want a key: nothing stored, saving refused, no key even with the variable set', { skip: skipUnlessClaudeCode('chat') }, async t => {
  const directory = await profile(t);
  const keys = new AgentKeyService({ agent: 'claude-code', wanted: false, directory, secret: box(), packaged: false, environment: { SOFT_HEARTS_CLAUDE_CODE_API_KEY: KEY } });
  assert.deepEqual(await keys.status(), { stored: false, wanted: false });
  await assert.rejects(keys.save(KEY), /不用填/);
  assert.deepEqual(await keys.clear(), { stored: false, wanted: false });
  assert.equal(await keys.key(), null);
  assert.deepEqual(await readdir(directory), [], 'nothing written');
  assert.equal(SLOT_AGENTS.chat.signIn, 'program', 'the Claude edition signs in through Claude Code');
  assert.equal(agentKeyWanted(SLOT_AGENTS.chat), false, 'so its settings page has no key panel');
});

test('the window handlers: control window only, and never the key in what they answer', async t => {
  const directory = await profile(t);
  const handlers = new Map<string, { operation: (...args: unknown[]) => unknown; controlOnly?: boolean }>();
  registerAgentKeyHandlers((method, operation, controlOnly) => { handlers.set(method, { operation, controlOnly }); },
    new AgentKeyService({ agent: 'mumi-direct', wanted: true, directory, secret: box(), packaged: true }));
  assert.deepEqual([...handlers.keys()], ['getAgentKey', 'setAgentKey', 'clearAgentKey']);
  for (const [method, handler] of handlers) assert.equal(handler.controlOnly, true, method);
  const answers = [await handlers.get('setAgentKey')!.operation(KEY), await handlers.get('getAgentKey')!.operation(), await handlers.get('clearAgentKey')!.operation()];
  assert.ok(!JSON.stringify(answers).includes(KEY), 'no answer holds the key');
});

test('nothing of her chat or the internal channel reaches the key: only the brain index imports the module, the channel catalog has no such tool', async () => {
  const importers: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { await walk(rel); continue; }
      if (!/\.(ts|mts|mjs)$/.test(entry.name) || rel.startsWith('electron/brain/agent-key/')) continue;
      const text = await readFile(path.join(ROOT, rel), 'utf8');
      if (/from ['"][^'"]*agent-key(?:\/[^'"]*)?['"]/.test(text)) importers.push(rel);
      if (rel.startsWith('electron/safety/agent-channel/') || rel.startsWith('electron/initiative/') || rel.startsWith('electron/memory/'))
        assert.doesNotMatch(text, /\b(?:chatAgentKey|createChatAgentKey|AgentKeyService|registerAgentKeyHandlers)\b/, `${rel} reaches the key`);
    }
  };
  await walk('electron');
  // I-246 fifth batch: an edition's own block may read its agent's key (chatAgentKey exists for it: deep's direct fallback); nothing else
  // may, the Claude Code block and the host's shared chat files included (tests/helpers/edition-block-files.ts). The Claude edition has none.
  assert.deepEqual(importers.filter(file => editionBlockAgent(file) === null), ['electron/brain/index.ts']);
  const catalog = await readFile(path.join(ROOT, 'shared/safety/agent-channel-catalog.json'), 'utf8');
  assert.doesNotMatch(catalog, /AgentKey|agent-key|-key\.json/i);
});

test('I-246 fifth batch: an edition block\'s files are the only extra readers, never the Claude Code block, the shared chat files or an unnamed agent', () => {
  const edition = { agents: { 'claude-code': {}, 'mumi-shell': {}, 'mumi-direct': {} } } as never;
  assert.equal(editionBlockAgent('electron/brain/chat-slot/mumi-shell/index.ts', edition), 'mumi-shell');
  assert.equal(editionBlockAgent('electron/brain/chat-slot/mumi-direct/deep/inner.ts', edition), 'mumi-direct');
  for (const file of ['electron/brain/chat-slot/claude-code/engine.ts', 'electron/brain/chat-slot/engine.ts', 'electron/brain/chat-slot/launch.ts',
    'electron/brain/chat-slot/other-agent/index.ts', 'electron/brain/small-call/mumi-shell.ts', 'electron/safety/agent-channel/chat-slot/mumi-shell/x.ts',
    'electron/brain/chat-slot/mumi-shell', 'electron/brain/chat-slot/../agent-key/index.ts'])
    assert.equal(editionBlockAgent(file, edition), null, file);
});

test('I-246 fifth batch: the key agent is the chat agent when it signs in with a key, else the first agent that does, else the chat agent (wanting none)', () => {
  const agent = (signIn?: string) => ({ name: 'Mumi', program: 'Mumi Shell', command: 'mumi', ...(signIn ? { signIn } : {}), models: { chat: 'm1', chatLabel: 'M1', small: 'm1', picture: 'm1', choices: {}, pictures: [] } });
  const edition = (agents: Record<string, unknown>, chat: string) => ({ ...EDITION, agents, slots: { chat, smallCalls: chat, channel: chat, tasks: chat } }) as never;
  assert.equal(keyAgent(edition({ direct: agent('api-key') }, 'direct')).id, 'direct');
  assert.equal(keyAgent(edition({ shell: agent(), direct: agent('api-key') }, 'shell')).id, 'direct', 'a program-signed chat agent with a key fallback');
  const none = keyAgent(edition({ shell: agent() }, 'shell'));
  assert.equal(none.id, 'shell');
  assert.equal(agentKeyWanted(none), false, 'no agent with a key: no key section');
  assert.equal(KEY_AGENT.id, keyAgent(EDITION).id);
  if (SLOT_AGENTS.chat.id === 'claude-code') assert.equal(agentKeyWanted(KEY_AGENT), false, 'the Claude edition: Claude Code wants no key, the settings page is as before');
});

// The panel, with the same tiny DOM stand-in as tests/agent-channel-panel.test.ts.
class Element {
  children: Element[] = []; className = ''; textContent: string | null = ''; type = ''; value = ''; placeholder = '';
  disabled = false; autocomplete = ''; spellcheck = true; dataset: Record<string, string> = {}; attributes = new Map<string, string>();
  onclick: (() => void) | null = null; listeners: Record<string, (event: unknown) => void> = {};
  constructor(readonly tagName: string) {}
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.children = [...children]; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  addEventListener(name: string, listener: (event: unknown) => void) { this.listeners[name] = listener; }
  get innerHTML(): string { throw new Error('no markup'); }
  set innerHTML(_value: string) { throw new Error('no markup'); }
}
const all = (root: Element): Element[] => [root, ...root.children.flatMap(all)];
const part = (root: Element, name: string) => all(root).find(node => node.dataset.agentKey === name)!;
const flush = () => new Promise(resolve => setImmediate(resolve));

test('the panel: shows only 已填 / 未填, sends the typed key once, and clears the field; the key is never shown', async () => {
  (globalThis as any).document = { createElement: (tag: string) => new Element(tag) };
  let stored = false;
  const sent: string[] = [];
  const root = new Element('div');
  new AgentKeyPanel(root as unknown as HTMLElement, 'Mumi', { get: async () => ({ stored, wanted: true }),
    set: async key => { sent.push(key); stored = true; return { stored, wanted: true }; }, clear: async () => { stored = false; return { stored, wanted: true }; }, error: () => {} });
  await flush();
  assert.equal(part(root, 'status').textContent, '未填');
  assert.equal(part(root, 'input').type, 'password');
  part(root, 'input').value = KEY;
  part(root, 'save').onclick!();
  await flush();
  assert.deepEqual(sent, [KEY]);
  assert.equal(part(root, 'input').value, '', 'the field is cleared');
  assert.equal(part(root, 'status').textContent, '已填');
  assert.ok(!all(root).some(node => (node.textContent ?? '').includes(KEY) || node.placeholder.includes(KEY)), 'the key is shown nowhere');
  part(root, 'clear').onclick!();
  await flush();
  assert.equal(part(root, 'status').textContent, '未填');
});

test('I-246 fifth batch, the default-and-fallback panel: the program first, the key section behind one button; a stored key says so and hides the button', async () => {
  (globalThis as any).document = { createElement: (tag: string) => new Element(tag) };
  let stored = false;
  const root = new Element('div');
  new ChatFallbackPanel(root as unknown as HTMLElement, chatFallbackNames({ name: 'Mumi' }, { program: 'Mumi Shell' }), { get: async () => ({ stored, wanted: true }),
    set: async () => { stored = true; return { stored, wanted: true }; }, clear: async () => { stored = false; return { stored, wanted: true }; }, error: () => {} });
  await flush();
  const fallback = (name: string) => all(root).find(node => node.dataset.chatFallback === name)! as Element & { hidden?: boolean };
  assert.equal(fallback('now').textContent, '现在用：Mumi Shell。');
  assert.equal(fallback('key').hidden, true, 'the key section waits behind the button');
  assert.equal(fallback('toggle').textContent, '改用 API 密钥直连');
  fallback('toggle').onclick!();
  assert.equal(fallback('key').hidden, false);
  part(root, 'input').value = KEY;
  part(root, 'save').onclick!();
  await flush();
  assert.equal(fallback('now').textContent, '现在用：Mumi API 密钥直连。要换回 Mumi Shell，在下面点「清除」把 Key 删掉。');
  assert.equal(fallback('toggle').hidden, true);
  assert.ok(!all(root).some(node => (node.textContent ?? '').includes(KEY)), 'the key is shown nowhere');
  part(root, 'clear').onclick!();
  await flush();
  assert.equal(fallback('now').textContent, '现在用：Mumi Shell。');
});
