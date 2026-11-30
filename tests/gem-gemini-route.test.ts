// soft hearts gem (2026-11-29, owner: "做一个密钥版本吧，原来的路也保留"): which route her chat and the small calls take, by deep's rule:
// a Gemini API key stored in settings -> the direct Gemini block; no key -> the Antigravity block (agy), unchanged. Here: the chooser, the
// routed engine (agy is never started with a key stored, every call reaches agy in order without one), the wiring as plugged in, the key
// section's note, and the key staying out of every log, usage report, failure and window message. Local stand-ins only.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createChatAgentKey, registerAgentKeyHandlers, type SecretBox } from '../electron/brain/agent-key';
import { slotChatEngine } from '../electron/brain/chat-slot';
import type { ChatEngine } from '../electron/brain/chat-slot/engine';
import type { ChatLine, ChatSlot } from '../electron/brain/chat-slot/contract';
import { AGY_AGENT, AGY_HELP, AGY_BOARD_WORDS } from '../electron/brain/chat-slot/antigravity/descriptor';
import { createGemConnectionSlot, createRoutedEngine, gemConnection } from '../electron/brain/chat-slot/gemini/connection';
import { GEMINI_HELP, GEMINI_KEY_NOTE } from '../electron/brain/chat-slot/gemini/descriptor';
import { gemChatSlot, gemSmallCallSlot } from '../electron/brain/chat-slot/gemini';
import { EDITION_CHAT_BLOCKS, EDITION_KEY_NOTES, EDITION_SMALL_CALL_BLOCKS } from '../electron/brain/edition-blocks';
import { gemSmallCalls } from '../electron/brain/small-call/gemini';
import { AgentKeyPanel } from '../src/settings/AgentKeyPanel';
import { EDITION, KEY_AGENT, SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import { chunk, FAKE_GEMINI_KEY, GeminiServer, sse, testGeminiSlot } from './helpers/gem-gemini-world';
import { idleAgyEngine } from './helpers/gem-route-kit';

const flush = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };

function fakeSlot(agent: string, opened: string[], help = { setup: 'https://a.example/', networkConfig: 'https://b.example/' }): ChatSlot {
  return { agent, firstResponseMs: agent === 'gemini' ? 30_000 : 60_000, help, words: { toolsAtStart: agent, noStartReport: 'b', toolWanted: 'c', noAnswer: 'd', empty: 'e' },
    async open() { opened.push(agent); return { alive: true, send() {}, stopTurn: () => false, close() {} } satisfies ChatLine; } };
}

test('选路：存了 Gemini Key 就直连，清掉就回到 agy；Key 读不出来当没有；插口上的名字一直是 antigravity，帮助页和板子的话跟着这次的路', async () => {
  const opened: string[] = [];
  let stored = false;
  const slot = createGemConnectionSlot({ agy: fakeSlot('antigravity', opened, AGY_HELP), direct: fakeSlot('gemini', opened, GEMINI_HELP), useDirect: async () => stored });
  assert.equal(slot.agent, 'antigravity');
  await slot.open({ model: 'gemini-4-hydrogen-low', systemPrompt: 'p' });
  assert.equal(slot.help, AGY_HELP);
  stored = true;
  await slot.open({ model: 'gemini-4-hydrogen-low', systemPrompt: 'p' });
  assert.equal(slot.help, GEMINI_HELP, 'a bad key points at Google AI Studio\'s key page');
  assert.equal(slot.words.toolsAtStart, 'gemini');
  assert.equal(slot.firstResponseMs, 30_000);
  stored = false;
  await slot.open({ model: 'gemini-4-hydrogen-low', systemPrompt: 'p' });
  assert.deepEqual(opened, ['antigravity', 'gemini', 'antigravity']);
  assert.equal(await gemConnection({ useDirect: async () => { throw new Error('box locked'); } }), 'agy');
});

test('存了 Key：会起 agy 的事一件都不交给 agy（预热、窗口出现、换上下文、忘掉角色），留着的 agy 立刻放掉，这一轮走直连', async () => {
  const agy = idleAgyEngine();
  const server = await GeminiServer.start((_body, res) => sse(res, [chunk({ content: '直连' }, 'stop'), '[DONE]']));
  try {
    const engine = createRoutedEngine({ agy: agy.engine, useDirect: async () => true, direct: () => slotChatEngine(testGeminiSlot(server)) });
    engine.prewarm('start');
    engine.noteVisible(true);
    engine.close('context');
    engine.forgetCharacter('one');
    engine.holdWarm(true);
    const outcome = await engine.stream({ kind: 'chat', model: 'gemini-4-hydrogen-low', workingDirectory: tmpdir(), writable: false, prompt: '你好' }, new AbortController().signal, () => {});
    assert.equal(outcome.output, '直连');
    await settle();
    assert.equal(agy.calls.filter(call => /^(?:prewarm|noteVisible:true|stream|forgetCharacter|close:context)/.test(call)).length, 0, agy.calls.join(', '));
    assert.equal(agy.calls[0], 'close:route', 'the first decision drops what agy kept');
    assert.equal(server.requests.length, 1);
    assert.equal(engine.active, false, 'no conversation is kept warm on the key route');
    engine.dispose();
  } finally { await server.close(); }
});

test('没存 Key：每件事按原来的顺序交给 agy 的引擎，直连一次都不碰', async () => {
  const agy = idleAgyEngine();
  let directMade = 0;
  const engine = createRoutedEngine({ agy: agy.engine, useDirect: async () => false, direct: () => { directMade++; throw new Error('no'); } });
  engine.prewarm('start');
  engine.noteVisible(false);
  engine.noteVisible(true);
  engine.holdWarm(true);
  engine.close('context');
  engine.forgetCharacter('one');
  await assert.rejects(engine.stream({ kind: 'chat', model: 'm', workingDirectory: tmpdir(), writable: false, prompt: 'x' }, new AbortController().signal, () => {}), /agy must not run/);
  engine.forgetFrames();
  engine.dispose();
  assert.deepEqual(agy.calls, ['prewarm:start', 'noteVisible:false', 'noteVisible:true', 'holdWarm:true', 'close:context', 'forgetCharacter:one', 'stream', 'forgetFrames', 'dispose']);
  assert.equal(directMade, 0);
  assert.equal(engine.active, true);
});

test('换路：用着 agy 时存了 Key，下一件事先放掉 agy 再走直连；清掉 Key 又回到 agy、照常预热', async () => {
  const agy = idleAgyEngine();
  let stored = false;
  const direct = idleAgyEngine();
  const engine = createRoutedEngine({ agy: agy.engine, useDirect: async () => stored, direct: () => direct.engine });
  engine.prewarm('start');
  await settle();
  stored = true;
  engine.prewarm('visible');
  await settle();
  stored = false;
  engine.prewarm('context');
  await settle();
  assert.deepEqual(agy.calls, ['prewarm:start', 'close:route', 'prewarm:context']);
  assert.deepEqual(direct.calls, []);
});

test('先换上下文再来一轮：agy 先收到换上下文，再收到这一轮（不会被后来的那一轮抢先）', async () => {
  const agy = idleAgyEngine();
  let calls = 0;
  const engine = createRoutedEngine({ agy: agy.engine, useDirect: async () => { calls++; await new Promise(resolve => setTimeout(resolve, calls === 1 ? 30 : 0)); return false; }, direct: () => agy.engine });
  engine.close('context');
  await assert.rejects(engine.stream({ kind: 'chat', model: 'm', workingDirectory: tmpdir(), writable: false, prompt: 'x' }, new AbortController().signal, () => {}));
  assert.deepEqual(agy.calls, ['close:context', 'stream']);
});

test('接在板子上的样子：聊天和小调用都是选路的那块，名字 antigravity；小调用看不了图；版本文件里 Gemini 用 Key 登录、两条路型号一样', () => {
  assert.equal(gemChatSlot.agent, AGY_AGENT);
  assert.equal(typeof gemChatSlot.engine, 'function', 'her chat brings the routed engine');
  assert.equal(gemSmallCallSlot.agent, AGY_AGENT);
  assert.equal(gemSmallCallSlot.engine, undefined, 'a small call is one conversation of one turn');
  assert.equal(gemSmallCalls.pictures, false);
  assert.equal(gemSmallCalls.keepsWarm, false);
  assert.equal(gemSmallCalls.slot, gemSmallCallSlot);
  assert.equal(gemChatSlot.words, AGY_BOARD_WORDS, 'before any conversation the default route\'s words');
  if (EDITION.id !== 'gem') return;
  assert.deepEqual(EDITION_CHAT_BLOCKS, [gemChatSlot]);
  assert.deepEqual(EDITION_SMALL_CALL_BLOCKS, [gemSmallCalls]);
  assert.equal(SLOT_AGENTS.chat.id, 'antigravity');
  assert.equal(KEY_AGENT.id, 'gemini');
  assert.equal(KEY_AGENT.signIn, 'api-key');
  const gemini = EDITION.agents.gemini, agy = EDITION.agents.antigravity;
  assert.equal(agy.models.chat, 'gemini-4-hydrogen-low', 'agy\'s default as before');
  assert.equal(gemini.models.chat, 'gemini-3.5-flash-lite', 'the key route\'s own default');
  assert.equal(gemini.models.small, 'gemini-3.5-flash-lite');
  // The settings page has one list for both routes: its default line must name both defaults, and the key note names the key route's.
  assert.match(agy.models.chatLabel, /Hydrogen low.*agy.*3\.5 Flash-Lite.*API key/u);
  assert.match(GEMINI_KEY_NOTE.zh, /默认用轻量的 Gemini 3\.5 Flash-Lite/u);
  assert.match(GEMINI_KEY_NOTE.en, /default is the light Gemini 3\.5 Flash-Lite/u);
  assert.deepEqual(Object.values(agy.models.choices), ['Gemini 4 Hydrogen low', 'Gemini 4 Hydrogen medium', 'Gemini 4 Hydrogen high'], 'hydrogen stays a choice at every level');
  assert.deepEqual(Object.keys(gemini.models.choices), Object.keys(agy.models.choices), 'the same choices on both routes');
  assert.deepEqual(EDITION_KEY_NOTES, { gemini: GEMINI_KEY_NOTE }, 'the note belongs to the Gemini key only');
});

const box = (): SecretBox => ({ isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`enc:${value}`), decryptString: value => value.toString().replace(/^enc:/, '') });

test('设置页：Key 那一节带一句隐私说明（免费额度可能被拿去改进产品、付费不会）；页面只知道已填未填和这句话，永远拿不到 Key', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'sh-gem-key-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const keys = createChatAgentKey({ directory, secret: box(), packaged: true, environment: {} });
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  registerAgentKeyHandlers((method, operation) => { handlers.set(method, operation); }, keys);
  const answers = [await handlers.get('setAgentKey')!(FAKE_GEMINI_KEY), await handlers.get('getAgentKey')!()];
  assert.ok(!JSON.stringify(answers).includes(FAKE_GEMINI_KEY), 'no answer holds the key');
  const status = answers[1] as { stored: boolean; wanted: boolean; note?: { zh: string; en: string } };
  if (EDITION.id === 'gem') {
    assert.deepEqual(status, { stored: true, wanted: true, note: { ...GEMINI_KEY_NOTE } }, 'the whole note (the key entry cuts a note at 400 characters)');
    assert.match(status.note!.zh, /免费额度.*改进.*个人信息.*结算/u);
    assert.match(status.note!.en, /free-tier.*improve.*personal information.*billing/u);
  }
  assert.equal(await keys.key(), FAKE_GEMINI_KEY, 'the main process gets it for the request');

  // The panel shows the note as plain text next to the field.
  class Element {
    children: Element[] = []; className = ''; textContent: string | null = ''; type = ''; value = ''; placeholder = ''; hidden = false;
    disabled = false; autocomplete = ''; spellcheck = true; dataset: Record<string, string> = {}; onclick: (() => void) | null = null;
    constructor(readonly tagName: string) {}
    append(...children: Element[]) { this.children.push(...children); }
    replaceChildren(...children: Element[]) { this.children = [...children]; }
    setAttribute() {}
    addEventListener() {}
    set innerHTML(_value: string) { throw new Error('no markup'); }
  }
  (globalThis as any).document = { createElement: (tag: string) => new Element(tag) };
  const root = new Element('div');
  new AgentKeyPanel(root as unknown as HTMLElement, 'Gemini', { get: async () => ({ stored: false, wanted: true, note: GEMINI_KEY_NOTE }),
    set: async () => ({ stored: true, wanted: true }), clear: async () => ({ stored: false, wanted: true }), error: () => {} });
  await settle();
  const all = (node: Element): Element[] => [node, ...node.children.flatMap(all)];
  const note = all(root).find(node => node.dataset.agentKey === 'note')!;
  assert.equal(note.textContent, GEMINI_KEY_NOTE.zh);
  assert.equal(note.hidden, false);
  const plain = new Element('div');
  new AgentKeyPanel(plain as unknown as HTMLElement, 'Mumi', { get: async () => ({ stored: false, wanted: true }), set: async () => ({ stored: true, wanted: true }), clear: async () => ({ stored: false, wanted: true }), error: () => {} });
  await settle();
  assert.equal(all(plain).find(node => node.dataset.agentKey === 'note')!.hidden, true, 'no note: nothing shown');
});

test('Key 不进任何日志、用量记录、失败、窗口消息：直连跑一轮好的、一轮 Key 被拒（服务器回显 Key）、一轮半路出错', async () => {
  const server = await GeminiServer.start((body, res, req) => {
    const text = JSON.stringify(body.messages);
    if (text.includes('拒绝')) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `key ${String(req.headers.authorization)} rejected` } })); return; }
    if (text.includes('半路')) { sse(res, [chunk({ content: '先' }), { error: { code: 503, message: `upstream saw ${String(req.headers.authorization)}` } }]); return; }
    sse(res, [chunk({ role: 'assistant', content: '' }), chunk({ content: '好' }, 'stop'), { choices: [], usage: { prompt_tokens: 3, completion_tokens: 1 } }, '[DONE]']);
  });
  const seen: unknown[] = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const original = methods.map(name => console[name]);
  for (const name of methods) console[name] = (...args: unknown[]) => { seen.push(['console', name, ...args]); };
  try {
    const options = {
      usage: (usage: unknown) => { seen.push(['usage', usage]); },
      availability: { success: () => { seen.push(['ok']); }, failure: (error: unknown) => { seen.push(['failure', error instanceof Error ? { ...(error as object), message: error.message } : error]); } },
      timing: { dispatched: (...args: unknown[]) => { seen.push(['dispatched', ...args]); }, firstDelta: (...args: unknown[]) => { seen.push(['first', ...args]); } },
    } as never;
    const engine: ChatEngine = createRoutedEngine({ agy: idleAgyEngine().engine, useDirect: async () => true, direct: () => slotChatEngine(testGeminiSlot(server), options) });
    for (const prompt of ['你好', '拒绝', '半路']) {
      try {
        await engine.stream({ kind: 'chat', model: 'gemini-4-hydrogen-low', workingDirectory: tmpdir(), writable: false, prompt, replyId: `r-${prompt}` },
          new AbortController().signal, (type, text) => { seen.push(['window', type, text]); });
      } catch (error) { seen.push(['thrown', error instanceof Error ? { ...(error as object), message: error.message } : error]); }
    }
    engine.dispose();
  } finally {
    methods.forEach((name, index) => { console[name] = original[index]; });
    await server.close();
  }
  const everything = JSON.stringify(seen);
  assert.ok(everything.includes('"usage"') && everything.includes('"failure"') && everything.includes('"window"'), 'the outlets were reached');
  assert.equal(everything.includes(FAKE_GEMINI_KEY), false, 'the key is nowhere in what the app was told');
  assert.equal(server.headers.every(header => header.authorization === `Bearer ${FAKE_GEMINI_KEY}`), true, 'only the request header carries it');
});
