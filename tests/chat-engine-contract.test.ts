// I-246 step 4: her chat as the host drives it (electron/brain/chat-slot/engine.ts ChatEngine), one contract for every engine. The
// board's scenes are played through engine.stream, the call the chat turn makes (electron/wiring/brain-chat-wiring.ts):
//   - the Claude Code block's own engine (the session pool, unchanged), per message and with its warm process, on scripts/lib/fake-claude.mjs;
//   - the host's engine (slotChatEngine) over the scripted fake and over the in-process direct block.
// Each: the reply's text arrives and the outcome carries exactly it; a start report with a tool and a tool wanted mid-turn are safety
// stops with nothing (or only what came before) shown; a stopped turn rejects; a used-up allowance is an outage of that kind; and
// every turn tells its usage exactly once, null (not known) unless it finished cleanly. Every block in the wiring's table is here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ClaudeChatProcess } from '../electron/brain/claude-process';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { CLAUDE_LAUNCH_HOOK } from '../electron/brain/claude-launch';
import { claudeChatSlot, slotChatEngine, type ChatEngine, type ChatEngineOptions, type ChatEngineTask, type ChatUsage } from '../electron/brain/chat-slot';
import { failureText, slotFailureKind } from '../electron/brain/chat-availability';
import { classifyClaudeFailure } from '../shared/brain/claude-failure';
import { chatEngines, chatSlots, pluggedChatEngine } from '../electron/wiring/chat-slot-wiring';
import { claudeChatEngine } from '../electron/brain/chat-slot/claude-code/engine';
import { FAKE_CLAUDE_HOLD, FAKE_CLAUDE_SCENE } from '../scripts/lib/fake-claude.mjs';
import { fakeClaudeChildren, fakeClaudeText } from './helpers/fake-claude-child';
import { scriptedChatWorld } from './helpers/scripted-chat-slot';
import { DIRECT_SCENE, directChatBlock } from './helpers/direct-chat-block';
import type { ChatScene } from './helpers/chat-slot-contract';
import type { ClaudeChild } from '../electron/brain/claude-launch';
import { skipUnlessClaudeCode } from './helpers/edition-skips';
import { editionChatWorlds, type EngineWorldMaker, type EngineWorld, type Seen } from './helpers/edition-chat-worlds';
import { EDITION, type Edition } from '../shared/foundation/edition.mjs';

const never = { set: () => ({}), clear: () => {} };
type Scene = Extract<ChatScene, 'reply' | 'tools-at-start' | 'wants-tool' | 'held' | 'fails-midway'>;

// EngineWorld and Seen live in tests/helpers/edition-chat-worlds.ts (I-246 fifth batch): an edition's own block declares its worlds there.

/** Claude Code's result events with numbers, the way the real CLI reports them (the fake reports none). */
function withUsage(spawn: (file: string, args: readonly string[]) => ClaudeChild) {
  return (file: string, args: readonly string[]) => {
    const child = spawn(file, args) as unknown as { stdout: { write(chunk: unknown, ...rest: unknown[]): boolean } };
    const write = child.stdout.write.bind(child.stdout);
    child.stdout.write = (chunk: unknown, ...rest: unknown[]) => {
      const text = String(chunk);
      try {
        const event = JSON.parse(text);
        if (event?.type === 'result' && event.subtype === 'success') {
          return write(JSON.stringify({ ...event, usage: { input_tokens: 7, output_tokens: 11, cache_read_input_tokens: 2300, cache_creation_input_tokens: 0 }, total_cost_usd: 0.0021 }) + '\n', ...rest);
        }
      } catch { /* not one event */ }
      return write(chunk, ...rest);
    };
    return child as unknown as ClaudeChild;
  };
}

const sceneUser = (scene: Scene) => scene === 'reply' ? '你好' : scene === ('silent' as Scene) ? FAKE_CLAUDE_HOLD : FAKE_CLAUDE_SCENE + scene;
const plain = (prompt: string): ChatEngineTask => ({ kind: 'chat', model: 'sonnet', workingDirectory: '', writable: false, prompt });

function options(seen: Seen, more: Record<string, unknown> = {}): ChatEngineOptions {
  return { availability: { success() {}, failure(error) { seen.failures.push(error); } }, usage: usage => { seen.usage.push(usage); }, ...more } as ChatEngineOptions;
}

const shared: Record<string, EngineWorldMaker> = {
  'Claude 版自己的引擎（每条一个进程）': seen => {
    const children = fakeClaudeChildren();
    (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] = withUsage(children.spawn);
    const engine = claudeChatEngine(options(seen, { enabled: false, binary: async () => 'claude' }));
    return { engine, task: scene => plain(fakeClaudeText(scene)), reportsUsage: true,
      dispose: () => { engine.dispose(); delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK]; } };
  },
  'Claude 版自己的引擎（常驻进程）': seen => {
    const children = fakeClaudeChildren();
    const spawn = withUsage(children.spawn), gate = new ClaudeStartGate({ timers: never });
    const engine = claudeChatEngine(options(seen, { enabled: true, binary: async () => 'claude', chattedBefore: () => false, timers: never, interruptGraceMs: 300,
      provider: () => ({ kind: 'claude', model: 'sonnet' }), startProcess: (o: Parameters<typeof ClaudeChatProcess.start>[0]) => ClaudeChatProcess.start({ ...o, spawn, gate }) }));
    let n = 0;
    return { engine, reportsUsage: true, dispose: () => engine.dispose(),
      task: scene => ({ ...plain(''), replyId: `r-${++n}`, session: { key: 'one', basePersona: '角色名称：Gene', persona: '角色名称：Gene', messages: [{ role: 'user', content: sceneUser(scene) }] } }) };
  },
  '宿主的引擎 · 照剧本的假实现': seen => {
    const world = scriptedChatWorld();
    const engine = slotChatEngine(world.slot, options(seen));
    return { engine, task: scene => plain(scene), reportsUsage: false, dispose: () => { void world.dispose(); engine.dispose(); } };
  },
  '宿主的引擎 · 进程内的直连假块': seen => {
    const { slot, endpoint } = directChatBlock();
    const engine = slotChatEngine(slot, options(seen));
    return { engine, task: scene => plain(DIRECT_SCENE + scene), reportsUsage: true, dispose: () => { endpoint.release(); engine.dispose(); } };
  },
};
// I-246 fifth batch: this edition's own block, from tests/helpers/<edition id>-chat-worlds.ts (none on the Claude edition).
const own = (await editionChatWorlds()).engines;
for (const name of Object.keys(own)) if (Object.hasOwn(shared, name)) throw new Error(`an edition world takes a shared world's name: ${name}`);
const worlds: Record<string, EngineWorldMaker> = { ...shared, ...own };
const kit = { options, plain };

async function play(world: EngineWorld, scene: Scene, abortAfterFirst = false) {
  const shown: string[] = [];
  const controller = new AbortController();
  try {
    const outcome = await world.engine.stream(world.task(scene), controller.signal, (type, text) => {
      if (type !== 'delta') return;
      shown.push(text);
      if (abortAfterFirst) controller.abort(new Error('用户停下了')); // at once: a one-off fake process ends its held turn when its input ends
    });
    return { outcome, error: null as unknown, shown };
  } catch (error) { return { outcome: null, error, shown }; }
}

for (const [name, make] of Object.entries(worlds)) {
  const it = (rule: string, body: (world: EngineWorld, seen: Seen) => Promise<void>) => test(`${name}：${rule}`, { timeout: 30_000 }, async () => {
    const seen: Seen = { usage: [], failures: [] };
    const world = await make(seen, kit);
    try { await body(world, seen); } finally { await world.dispose(); }
  });

  it('正常出字：字一段段到，结果带着全部的字；这一轮的用量报一次', async (world, seen) => {
    const { outcome, error, shown } = await play(world, 'reply');
    assert.equal(error, null);
    assert.ok(shown.length >= 1 && outcome!.output === shown.join('') && outcome!.output.length > 0);
    assert.equal(outcome!.superseded, false);
    assert.equal(seen.usage.length, 1, 'told once');
    if (world.reportsUsage) assert.ok(seen.usage[0] && Object.values(seen.usage[0]).some(value => typeof value === 'number' && value > 0), 'the numbers it reported');
    else assert.equal(seen.usage[0], null);
  });

  it('启动报告带工具：一个字都不出，按安全停止结束；用量是"不知道"，不是 0', async (world, seen) => {
    const { error, shown } = await play(world, 'tools-at-start');
    assert.ok(error);
    assert.equal((error as { unsafe?: unknown }).unsafe === true || (error as { kind?: unknown }).kind === 'unsafe', true, 'a safety stop');
    assert.deepEqual(shown, []);
    assert.deepEqual(seen.usage, [null]);
    assert.equal(failureText(error), null, 'a safety stop is not an outage');
  });

  it('半路要用工具：只出工具之前的字，按安全停止结束；用量"不知道"', async (world, seen) => {
    const { error, shown } = await play(world, 'wants-tool');
    assert.ok(error);
    assert.equal((error as { unsafe?: unknown }).unsafe === true || (error as { kind?: unknown }).kind === 'unsafe', true);
    assert.equal(shown.join(''), '先说');
    assert.deepEqual(seen.usage, [null]);
  });

  it('用户停下：这一轮不完成；用量"不知道"', async (world, seen) => {
    const { outcome, error, shown } = await play(world, 'held', true);
    assert.equal(outcome, null);
    assert.ok(error);
    assert.equal(shown.join(''), '先说');
    assert.deepEqual(seen.usage, [null]);
  });

  it('额度用完：按已分类的失败结束（额度），用量"不知道"', async (world, seen) => {
    const { error } = await play(world, 'fails-midway');
    assert.ok(error);
    assert.deepEqual(seen.usage, [null]);
    assert.equal(seen.failures.length, 1, 'the "needs attention" state is told once');
    const kind = slotFailureKind(seen.failures[0])?.kind ?? classifyClaudeFailure(failureText(seen.failures[0]) ?? '').kind;
    assert.equal(kind, 'quota');
  });
}

// I-246 fifth batch: split in three, so every edition runs the parts true of it (gem and open each changed this one test by hand).
test('接线表里每一块都在这份守约里跑（自己带引擎的块尤其要）', () => {
  for (const [agent, slot] of chatSlots()) {
    assert.ok(Object.keys(worlds).some(name => name.startsWith(slot === claudeChatSlot ? 'Claude 版' : agent)), `${agent} is not played through the engine contract`);
  }
});

test('Claude 版那一块的引擎就是这一个；这一版的聊天是常驻进程池，和以前一样', { skip: skipUnlessClaudeCode('chat') }, () => {
  assert.equal(chatEngines().get(claudeChatSlot), claudeChatEngine);
  const engine = pluggedChatEngine({});
  assert.equal(engine.constructor.name, 'ClaudeSessionPool', 'this edition\'s chat is the session pool, as before');
  engine.dispose();
});

test('插上的块自己带引擎就用它的，不带就用宿主的引擎（板子包着每一轮）', () => {
  const made: string[] = [];
  const ownEngine = { stream: async () => ({ output: '', superseded: false }), dispose: () => {} } as unknown as ChatEngine;
  const first = directChatBlock(), second = directChatBlock();
  const bring = { ...first.slot, agent: 'mumi-own', engine: (o: ChatEngineOptions) => { made.push(typeof o.usage); return ownEngine; } };
  const plainBlock = { ...second.slot, agent: 'mumi-plain' };
  const edition = (chat: string) => ({ ...EDITION, slots: { ...EDITION.slots, chat } }) as Edition;
  const blocks = new Map([[bring.agent, bring], [plainBlock.agent, plainBlock]]) as never;
  try {
    assert.equal(pluggedChatEngine({}, edition('mumi-own'), blocks), ownEngine, 'the block\'s own engine');
    assert.deepEqual(made, ['function'], 'given the metered usage outlet');
    const host = pluggedChatEngine({}, edition('mumi-plain'), blocks);
    assert.notEqual(host, ownEngine);
    assert.equal(typeof host.stream, 'function', 'the host\'s engine');
    host.dispose();
    assert.throws(() => pluggedChatEngine({}, edition('mumi-none'), blocks), /没有这块实现/);
  } finally { first.endpoint.release(); second.endpoint.release(); }
});
