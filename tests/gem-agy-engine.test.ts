// soft hearts gem (11-28): her chat on ONE agy kept running (electron/brain/chat-slot/antigravity/engine.ts), on the stand-in agy through
// the block's real starter. The board stays around the conversation turn after turn, so what it guards holds on a kept agy too:
//   - started early (the app opening) and sent nothing; the first turn takes it, later turns run on the same process and send only what is new;
//   - the text arrives in pieces as agy streams it;
//   - a tool wanted mid-turn and a start report with usable tools are safety stops; the agy (with its helper processes) is ended and never
//     serves another turn;
//   - a stopped turn ends the agy's whole tree; a fresh one is started for the next turn;
//   - a turn ends once (a repeated result of agy's is not the next turn's);
//   - agy never keeps what the app no longer has: a window that does not line up, a new chat or another character ends it;
//   - limits: turns and characters, idle; without a conversation identity, or with the knob off, one agy per turn as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgyChatEngine, type AgyChatEngine, type AgyEngineLimits } from '../electron/brain/chat-slot/antigravity/engine';
import type { ChatEngineOptions, ChatEngineTask, ChatUsage } from '../electron/brain/chat-slot';
import { AGY_SCENE, agyWorld, type AgyWorld, type AgyWorldOptions } from './helpers/gem-agy-world';

const PERSONA = '角色名称：小测\n她是测试用的角色。';
const pause = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, what: string, ms = 8_000): Promise<void> {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`); await pause(10); }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as { code?: string }).code === 'EPERM'; } };

type Message = { role: 'user' | 'assistant'; content: string };
interface Seen { usage: (ChatUsage | null)[]; failures: unknown[]; dispatched: string[]; spares: string[] }

interface Scene {
  world: AgyWorld;
  engine: AgyChatEngine;
  seen: Seen;
  starts(): { pid: number; helper: number | null }[];
  sent(): { message: string; pid: number }[];
  /** One turn on the window: the user's line is added, the reply after it when it finished. */
  say(window: Message[], text: string, options?: { abortAfterFirst?: boolean; session?: boolean; owner?: string }): Promise<{ output: string | null; shown: string[]; error: unknown }>;
}

async function withEngine(options: { world?: AgyWorldOptions; limits?: Partial<AgyEngineLimits>; engine?: Partial<ChatEngineOptions> }, body: (scene: Scene) => Promise<void>) {
  const world = agyWorld(options.world ?? {});
  const seen: Seen = { usage: [], failures: [], dispatched: [], spares: [] };
  const engine = createAgyChatEngine(world.slot, {
    provider: () => ({ kind: 'claude', model: 'gemini-4-hydrogen-low' }),
    availability: { success() {}, failure(error) { seen.failures.push(error); } },
    usage: usage => { seen.usage.push(usage); },
    timing: { dispatched: (_id, info) => { seen.dispatched.push(info.process); }, firstDelta() {} },
    onSpare: why => { seen.spares.push(why); },
    ...options.engine,
  }, { limits: { idleMs: 60_000, hiddenIdleMs: 60_000, ...options.limits } });
  let n = 0;
  const scene: Scene = {
    world, engine, seen,
    starts: () => world.records().filter(entry => entry.start).map(entry => ({ pid: entry.start!.pid, helper: entry.start!.helper })),
    sent: () => world.records().filter(entry => entry.message !== undefined).map(entry => ({ message: entry.message!, pid: entry.pid! })),
    async say(window, text, more = {}) {
      window.push({ role: 'user', content: text });
      const controller = new AbortController();
      const shown: string[] = [];
      const task: ChatEngineTask = { kind: 'chat', model: 'gemini-4-hydrogen-low', workingDirectory: '', writable: false, prompt: `${PERSONA}\n\n${text}`, replyId: `r-${++n}`,
        ...(more.session === false ? {} : { session: { key: 'one', owner: more.owner ?? 'c1', basePersona: PERSONA, persona: PERSONA, messages: [...window] } }) };
      try {
        const outcome = await engine.stream(task, controller.signal, (type, piece) => {
          if (type !== 'delta') return;
          shown.push(piece);
          if (more.abortAfterFirst) controller.abort(new Error('用户停下了'));
        });
        window.push({ role: 'assistant', content: outcome.output });
        return { output: outcome.output, shown, error: null };
      } catch (error) { window.pop(); return { output: null, shown, error }; }
    },
  };
  try { await body(scene); } finally { engine.dispose(); await world.dispose(); }
}

test('软件打开就起好一个 agy、什么都不发；第一句用它，第二句还在同一个进程上、只发新的话；字一段段到', { timeout: 30_000 }, async () => {
  await withEngine({}, async scene => {
    scene.engine.prewarm('start');
    await until(() => scene.starts().length === 1, 'the agy started at app open');
    await pause(150);
    assert.equal(scene.sent().length, 0, 'nothing is sent to the agy kept ready');
    assert.deepEqual(scene.seen.spares, ['start']);
    const window: Message[] = [];
    const first = await scene.say(window, `${AGY_SCENE}reply`);
    assert.equal(first.error, null);
    assert.deepEqual(first.shown, ['你好，', '在呢。'], 'the text arrives in pieces');
    const second = await scene.say(window, '第二句');
    assert.equal(second.error, null);
    assert.equal(scene.starts().length, 1, 'no new agy for the second turn');
    const [one, two] = scene.sent();
    assert.equal(one.pid, scene.starts()[0].pid);
    assert.equal(two.pid, scene.starts()[0].pid, 'the second turn went to the same process');
    assert.ok(one.message.includes('她是测试用的角色') && one.message.includes(`${AGY_SCENE}reply`), 'the first turn opens with the persona and the window');
    assert.ok(!two.message.includes('她是测试用的角色') && !two.message.includes(`${AGY_SCENE}reply`) && two.message.includes('第二句'), 'a follow-up sends only what is new');
    assert.deepEqual(scene.seen.dispatched, ['prewarmed', 'warm']);
    assert.equal(scene.seen.usage.length, 2);
    assert.ok(scene.seen.usage.every(usage => usage !== null && usage.inputTokens === 3300), 'each turn\'s own usage (agy counts over the process)');
  });
});

test('半路要用工具：安全停止，只出工具之前的字；这个 agy 连同它起的子进程马上结束、不再留着；下一句起新的、整段窗口重开', { timeout: 30_000 }, async () => {
  await withEngine({ world: { fake: { FAKE_AGY_CHILD: '1' } } }, async scene => {
    const window: Message[] = [];
    await scene.say(window, '第一句');
    const tool = await scene.say(window, `${AGY_SCENE}wants-tool`);
    assert.equal((tool.error as { unsafe?: boolean })?.unsafe, true);
    assert.deepEqual(tool.shown, ['先说']);
    assert.equal(scene.engine.kept, false, 'the agy that wanted a tool is not kept for another turn');
    const [{ pid, helper }] = scene.starts();
    await until(() => !alive(pid) && (helper === null || !alive(helper)), 'agy and its helper ended');
    assert.equal(scene.seen.failures.length, 1);
    const next = await scene.say(window, '再来一句');
    assert.equal(next.error, null);
    assert.equal(scene.starts().length, 2);
    const last = scene.sent().at(-1)!;
    assert.ok(last.pid === scene.starts()[1].pid && last.message.includes('她是测试用的角色') && last.message.includes('第一句'), 'a fresh agy opens with the whole window');
    assert.deepEqual(scene.seen.usage.map(usage => usage !== null), [true, false, true], 'a safety stop\'s usage is not known');
  });
});

test('启动报告带能用的工具（权限会自动放行）：一个字不出、这一轮根本不写给 agy，按安全停止结束', { timeout: 30_000 }, async () => {
  await withEngine({ world: { fake: { FAKE_AGY_MODE: 'bypassPermissions' } } }, async scene => {
    scene.engine.prewarm('start');
    await until(() => scene.starts().length === 1, 'started');
    await pause(300); // its start report (init) is in before the first line, as with the real agy kept ready since the app opened
    const turn = await scene.say([], '你好');
    assert.equal((turn.error as { unsafe?: boolean })?.unsafe, true);
    assert.deepEqual(turn.shown, []);
    assert.equal(scene.sent().length, 0, 'nothing was written to an agy whose start report has usable tools');
    assert.equal(scene.engine.kept, false);
  });
});

test('用户停下：这一轮不完成；agy 整棵进程树结束；马上再起一个等下一句，下一句在新的上面、整段窗口重开', { timeout: 30_000 }, async () => {
  await withEngine({ world: { fake: { FAKE_AGY_CHILD: '1' } } }, async scene => {
    const window: Message[] = [];
    await scene.say(window, '第一句');
    const raced = await Promise.race([scene.say(window, `${AGY_SCENE}held`, { abortAfterFirst: true }), pause(5_000).then(() => null)]);
    assert.ok(raced, 'the stop reached agy: the held turn ended at once');
    const stopped = raced;
    assert.equal(stopped.output, null);
    assert.ok(stopped.error);
    assert.deepEqual(stopped.shown, ['先说']);
    const [{ pid, helper }] = scene.starts();
    await until(() => !alive(pid) && (helper === null || !alive(helper)), 'the stopped agy\'s tree ended');
    await until(() => scene.starts().length === 2, 'a fresh agy started for the next turn');
    assert.equal(scene.seen.failures.length, 0, 'a stop is not an outage');
    const next = await scene.say(window, '接着说');
    assert.equal(next.error, null);
    assert.equal(scene.starts().length, 2, 'the next turn used the one started after the stop');
    const last = scene.sent().at(-1)!;
    assert.ok(last.pid === scene.starts()[1].pid && last.message.includes('第一句') && last.message.includes('接着说'));
    assert.deepEqual(scene.seen.dispatched, ['cold', 'warm', 'prewarmed']);
    assert.deepEqual(scene.seen.usage.map(usage => usage !== null), [true, false, true]);
  });
});

test('一轮只完成一次：agy 把结果报了两遍，多出来的那遍不算下一轮的', { timeout: 30_000 }, async () => {
  await withEngine({}, async scene => {
    const window: Message[] = [];
    const twice = await scene.say(window, `${AGY_SCENE}ends-twice`);
    assert.equal(twice.output, '一次');
    const next = await scene.say(window, '下一句');
    assert.equal(next.error, null);
    assert.ok(next.output!.startsWith('收到'), 'the next turn has its own answer');
    assert.equal(scene.starts().length, 1);
  });
});

test('agy 不留着应用已经没有的东西：窗口对不上（清了聊天）、新对话、换角色，都结束旧的 agy、新的从应用的窗口重开', { timeout: 30_000 }, async () => {
  await withEngine({}, async scene => {
    const window: Message[] = [];
    await scene.say(window, '要被清掉的话');
    await scene.say(window, '第二句');
    const cleared: Message[] = [];
    await scene.say(cleared, '清了以后的第一句');
    assert.equal(scene.starts().length, 2, 'a window that does not line up opens a fresh agy');
    await until(() => !alive(scene.starts()[0].pid), 'the agy that knew the cleared chat ended');
    assert.ok(!scene.sent().at(-1)!.message.includes('要被清掉的话'), 'the new agy is never told what the app cleared');
    scene.engine.close('context');
    await until(() => !alive(scene.starts()[1].pid), 'a context change ends the agy');
    await until(() => scene.starts().length === 3, 'and starts a fresh one for the next turn');
    assert.equal(scene.engine.kept, true);
    const other = await scene.say([], '换了个角色', { owner: 'c2' });
    assert.equal(other.error, null);
    scene.engine.forgetCharacter('c2'); // her chat deleted
    await until(() => !alive(scene.starts()[2].pid), 'a deleted chat leaves no agy holding it');
    scene.engine.close('quit');
    assert.equal(scene.engine.kept, false, 'quit keeps nothing');
  });
});

test('限额：聊满轮数换一个干净的（已经先起好）；闲着太久就收掉', { timeout: 30_000 }, async () => {
  await withEngine({ limits: { maxTurns: 2 } }, async scene => {
    const window: Message[] = [];
    await scene.say(window, '一');
    await scene.say(window, '二');
    await until(() => scene.starts().length === 2, 'the replacement started right after the last turn');
    await until(() => !alive(scene.starts()[0].pid), 'the full one ended');
    await scene.say(window, '三');
    assert.equal(scene.starts().length, 2);
    const last = scene.sent().at(-1)!;
    assert.ok(last.pid === scene.starts()[1].pid && last.message.includes('一') && last.message.includes('她是测试用的角色'), 'it opens with the whole window again');
  });
  await withEngine({ limits: { idleMs: 80 } }, async scene => {
    scene.engine.prewarm('start');
    await until(() => scene.starts().length === 1, 'started');
    await until(() => !scene.engine.kept && !alive(scene.starts()[0].pid), 'an agy nobody used is ended after the idle limit');
  });
});

test('没有对话身份的一轮、或者旋钮关掉常驻：照旧每轮现起一个 agy、整段窗口', { timeout: 30_000 }, async () => {
  await withEngine({ limits: { resident: false } }, async scene => {
    scene.engine.prewarm('start');
    await pause(150);
    assert.equal(scene.starts().length, 0, 'nothing kept ready with the knob off');
    const window: Message[] = [];
    await scene.say(window, '一');
    await scene.say(window, '二');
    assert.equal(scene.starts().length, 2);
  });
  await withEngine({}, async scene => {
    await scene.say([], '没有身份的一轮', { session: false });
    await scene.say([], '又一轮', { session: false });
    assert.equal(scene.starts().length, 2);
    assert.equal(scene.engine.kept, false);
  });
});

test('属于旧对话的一轮（已经换了角色或开了新对话）：根本不发给 agy', { timeout: 30_000 }, async () => {
  await withEngine({ engine: { turn: () => ({ accepted: 'another', stage: [] }) as never } }, async scene => {
    const turn = await scene.say([], '旧的一轮');
    assert.equal((turn.error as { kind?: string })?.kind, 'closed');
    assert.equal(scene.sent().length, 0);
    assert.equal(scene.seen.failures.length, 0, 'not an outage');
  });
});
