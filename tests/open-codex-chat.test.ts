// soft hearts open (I-246 step 7; the kept app-server since 11-28): this edition from end to end on a stand-in codex (tests/helpers/open-fake-codex.ts, put in front
// of the brain's one launcher through its harness hook; CODEX_PATH names a file that exists, so the real discovery "finds" it). The
// app's own code paths run on the plugged Codex block: the chat engine the wiring picks, her conversation archive (CompanionService),
// the inner loop's decision and a quick judgement, a small call with a picture, the reactions' warm-line choice and the usage outlet.
// Nothing reaches a real Codex: every launch goes to the stand-in, which answers locally.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EDITION } from '../shared/foundation/edition.mjs';
import { CLAUDE_LAUNCH_HOOK, type ClaudeLaunchHook } from '../electron/brain/claude-launch';
import { observeTurnUsage, pluggedSmallCalls, smallCallsKeepWarm } from '../electron/brain';
import { pluggedChatEngine, pluggedChatSlot } from '../electron/wiring/chat-slot-wiring';
import { CompanionService } from '../electron/brain/companion';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { INNER_LOOP_MODEL, decideWithClaude, quickLineWithClaude } from '../electron/initiative/inner-loop/model';
import { reactionsWantWarmLine } from '../electron/mood/reactions/wiring';
import { codexChatSlot } from '../electron/brain/chat-slot/codex/slot';
import { codexSmallCalls } from '../electron/brain/small-call/codex';
import { CODEX_SCENE, FakeCodex } from './helpers/open-fake-codex';

const overridesOf = (argv: readonly string[]) => argv.flatMap((arg, i) => arg === '-c' ? [argv[i + 1]!] : []);
const turnsOf = (codex: FakeCodex) => (codex.servers.length ? codex.server.turnStarts : []);

test('open：聊天和小调用都走 Codex 那一块；发一句、收到字、回复只归档一次；工具被板子拦下；小调用、看图也走它；用量到同一个出口', { timeout: 60_000 }, async () => {
  assert.equal(EDITION.id, 'open');
  assert.equal(pluggedChatSlot(), codexChatSlot);
  assert.equal(pluggedSmallCalls(), codexSmallCalls);
  assert.equal(smallCallsKeepWarm(), false);
  assert.equal(reactionsWantWarmLine({}), false, 'no warm process: every reaction is a small call');

  const codex = new FakeCodex();
  const hook: ClaudeLaunchHook = (file, args, options) => codex.launch(file, args, options);
  const previousPath = process.env.CODEX_PATH;
  (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] = hook;
  process.env.CODEX_PATH = process.execPath; // a file that exists: discovery takes it; the hook turns every launch into the stand-in
  const usage: { call: string; known: boolean; input?: number | null }[] = [];
  const stopUsage = observeTurnUsage(report => usage.push({ call: report.call, known: report.usage !== null, ...(report.usage ? { input: report.usage.inputTokens } : {}) }));
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-open-chat-'));
  const availability = new ChatAvailability({ line: () => null, cardKey: () => 'gene' });
  const engine = pluggedChatEngine({ availability, provider: () => ({ kind: 'claude', model: EDITION.agents.codex!.models.chat }) });
  const service = new CompanionService(directory, () => {});
  try {
    await service.load();
    await service.context('gene', { kind: 'claude', baseUrl: 'https://codex.invalid/v1', model: '' }, '角色名称：Gene');
    let count = 0;
    const say = async (scene: string | null, text: string) => {
      const id = `turn-${++count}`;
      const shown: string[] = [];
      codex.next = scene;
      const turn = await service.begin(id, text, '角色名称：Gene', (type: string, piece: string) => { if (type === 'delta') shown.push(piece); });
      let error: unknown = null;
      try {
        await engine.stream({ kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: `角色名称：Gene\n\n${text}`, replyId: id }, new AbortController().signal, turn.push);
        await turn.finish('complete');
      } catch (failure) { error = failure; await turn.finish('error'); }
      await turn.finish('complete'); // a late second finish changes nothing
      const record = service.memory.read(turn.scope, turn.recordId, { messageLimit: 100 })!;
      const messages = record.messages.map(message => [message.role, message.content, message.status]);
      return { shown, error: error as { unsafe?: boolean } | null, messages: messages.slice(-2), total: messages.length };
    };

    // A start report with a tool first (before any clean check is kept): nothing of the turn, a safety stop, no turn started.
    const toolsAtStart = await say('tools-at-start', `${CODEX_SCENE}tools-at-start`);
    assert.deepEqual(toolsAtStart.shown, []);
    assert.equal(toolsAtStart.error?.unsafe, true);
    assert.deepEqual(toolsAtStart.messages, [['user', `${CODEX_SCENE}tools-at-start`, 'complete'], ['assistant', '', 'error']]);
    assert.equal(turnsOf(codex).length, 0, 'no turn for a check that found a tool');

    const reply = await say('reply', `${CODEX_SCENE}reply`);
    assert.equal(reply.error, null);
    assert.deepEqual(reply.shown, ['你好，', '在呢。']);
    assert.deepEqual(reply.messages, [['user', `${CODEX_SCENE}reply`, 'complete'], ['assistant', '你好，在呢。', 'complete']], 'archived once, the reply as shown');
    assert.equal(reply.total, 4);
    const sent = turnsOf(codex).at(-1)!;
    assert.equal(sent.model, 'gpt-6.2-sol', 'the edition\'s chat model');
    assert.ok(String(sent.input[0].text).includes('角色名称：Gene'), 'her persona and the window go with the turn');
    assert.equal(codex.appServers.length, 1);
    assert.ok(overridesOf(codex.appServers[0]!.args).includes('mcp_servers={}'), 'no MCP server on the command line');
    assert.ok(codex.server.threadStarts.every(params => params.ephemeral === true && params.sandbox === 'read-only' && params.approvalPolicy === 'never'));

    const second = await say(null, '今天还好吗');
    assert.equal(second.error, null);
    assert.ok(second.shown.join('').startsWith('收到'));
    assert.equal(second.total, 6);

    const wantsTool = await say('wants-tool', `${CODEX_SCENE}wants-tool`);
    assert.deepEqual(wantsTool.shown, ['先说'], 'only what came before the tool');
    assert.equal(wantsTool.error?.unsafe, true);
    assert.equal(wantsTool.total, 8);
    assert.ok(codex.server.interrupts >= 1, 'the tool turn was interrupted');

    // Small calls on the same block, with the edition's small model.
    codex.next = null;
    const signal = new AbortController().signal;
    assert.equal((await quickLineWithClaude('这句话要不要反应？', '只输出一个 JSON 对象。', signal)).text, '{"ok":true}');
    assert.equal((await decideWithClaude('现在要不要动？', signal)).text.length > 0, true);
    assert.equal(INNER_LOOP_MODEL, 'gpt-5.6-luna');
    const smallTurns = turnsOf(codex).filter(turn => turn.model === 'gpt-5.6-luna');
    assert.equal(smallTurns.length, 2, 'the two small calls ran on the small model');
    const picture = await quickLineWithClaude('看看这张图', '只输出一个 JSON 对象。', signal, undefined, ['data:image/png;base64,iVBORw0KGgo=']);
    assert.equal(picture.text, '{"ok":true}', 'the luna models take pictures');
    assert.equal(turnsOf(codex).at(-1)!.input[1].type, 'image');
    assert.equal(codex.appServers.length, 1, 'her chat and the small calls on one app-server');
    assert.deepEqual(codex.server.forbidden, []);

    assert.deepEqual(usage.filter(entry => entry.call === 'chat').map(entry => entry.known), [false, true, true, false], 'tools-at-start, reply, second, wants-tool');
    assert.equal(usage.find(entry => entry.call === 'chat' && entry.known)!.input, 1066, 'the input that was not cached');
    assert.deepEqual(usage.filter(entry => entry.call === 'small').map(entry => entry.known), [true, true, true]);
    assert.equal(availability.view().state, 'ok');
    for (const run of codex.launches) assert.equal(run.options.env.MMD_DESK_USER_DATA, undefined, 'only the kept variables reach codex');
  } finally {
    stopUsage();
    engine.dispose();
    delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK];
    if (previousPath === undefined) delete process.env.CODEX_PATH; else process.env.CODEX_PATH = previousPath;
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
