// soft hearts gem (I-246 step 5): her chat from end to end on this edition's own plugged blocks, on the stand-in agy
// (tests/fixtures/gem-fake-agy.mjs). Nothing is provided by hand: the wiring picks the chat engine from the edition file
// (electron/wiring/chat-slot-wiring.ts pluggedChatEngine), the small calls go through the plugged block (smallCall), and the block starts
// "agy" through its real starter; the only seams are the environment's stand-in program and a temporary workspace (process.ts).
// Covered: send a line, the text arrives, the reply is archived once; a tool step mid-turn is stopped by the board; a start report with
// usable tools never reaches her; the inner loop and a quick judgement are small calls on the same agy; a picture call is refused with
// nothing sent; the reactions build no warm process; every turn's usage reaches the one outlet ("not known" for a stopped turn).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EDITION } from '../shared/foundation/edition.mjs';
import { AGY_COMMAND_SEAM, AGY_WORKSPACE_SEAM } from '../electron/brain/chat-slot/antigravity/process';
import { FAKE_AGY, AGY_SCENE } from './helpers/gem-agy-world';

const ROOT = mkdtempSync(path.join(tmpdir(), 'sh-gem-e2e-'));
const RECORD = path.join(ROOT, 'record.ndjson');
// Before anything starts "agy": the stand-in, a workspace of the test's own, and where the stand-in records what it got.
Object.assign(process.env, { [AGY_COMMAND_SEAM]: JSON.stringify([process.execPath, FAKE_AGY]), [AGY_WORKSPACE_SEAM]: path.join(ROOT, 'ws'), FAKE_AGY_RECORD: RECORD });
const records = () => existsSync(RECORD) ? readFileSync(RECORD, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { start?: { args: string[]; agentFile: string | null }; message?: string }) : [];

let result: Record<string, any> | undefined;
async function run(): Promise<Record<string, any>> {
  if (result) return result;
  const brain = await import('../electron/brain');
  const { pluggedChatEngine } = await import('../electron/wiring/chat-slot-wiring');
  const { CompanionService } = await import('../electron/brain/companion');
  const { ChatAvailability } = await import('../electron/brain/chat-availability');
  const { INNER_LOOP_MODEL, decideWithClaude, quickLineWithClaude } = await import('../electron/initiative/inner-loop/model');
  const { reactionsWantWarmLine } = await import('../electron/mood/reactions/wiring');

  const usage: { call: string; known: boolean; inputTokens?: number | null }[] = [];
  const stopUsage = brain.observeTurnUsage(report => usage.push({ call: report.call, known: report.usage !== null, ...(report.usage ? { inputTokens: report.usage.inputTokens } : {}) }));
  const directory = path.join(ROOT, 'profile');
  const availability = new ChatAvailability({ line: () => null, cardKey: () => 'gene' });
  const engine = pluggedChatEngine({ availability, provider: () => ({ kind: 'claude', model: '' }) });
  const service = new CompanionService(directory, () => {});
  const out: Record<string, any> = { engineActive: engine.active };
  try {
    await service.load();
    await service.context('gene', { kind: 'claude', baseUrl: 'https://agy.invalid/v1', model: '' }, '角色名称：Gene');
    let count = 0;
    // The conversation as the app keeps it (the chat turn's task.session): her chat's engine keeps one agy for it across turns.
    const window: { role: 'user' | 'assistant'; content: string }[] = [];
    const say = async (text: string) => {
      const id = `turn-${++count}`;
      const shown: string[] = [];
      const turn = await service.begin(id, text, '角色名称：Gene', (type: string, piece: string) => { if (type === 'delta') shown.push(piece); });
      let error: unknown = null;
      try {
        window.push({ role: 'user', content: text });
        const session = { key: 'gene', owner: 'gene', basePersona: '角色名称：Gene', persona: '角色名称：Gene', messages: [...window] };
        const outcome = await engine.stream({ kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: `角色名称：Gene\n\n${text}`, replyId: id, session },
          new AbortController().signal, turn.push);
        window.push({ role: 'assistant', content: outcome.output });
        await turn.finish('complete');
      } catch (failure) { error = failure; window.pop(); await turn.finish('error'); }
      await turn.finish('complete'); // a late second finish changes nothing
      const record = service.memory.read(turn.scope, turn.recordId, { messageLimit: 100 })!;
      const messages = record.messages.map(message => [message.role, message.content, message.status]);
      return { shown, error: error ? { message: (error as Error).message, unsafe: (error as { unsafe?: unknown }).unsafe === true } : null, messages: messages.slice(-2), total: messages.length };
    };
    out.reply = await say(`${AGY_SCENE}reply`);
    out.second = await say('今天还好吗');
    out.chatStartsAfterTwo = records().filter(entry => entry.start).length;
    out.sentAfterTwo = records().filter(entry => entry.message !== undefined).map(entry => entry.message!);
    out.wantsTool = await say(`${AGY_SCENE}wants-tool`);
    out.toolsAtStart = await say(`${AGY_SCENE}tools-at-start`);
    const signal = new AbortController().signal;
    out.quick = (await quickLineWithClaude('这句话要不要反应？', '只输出一个 JSON 对象。', signal)).text;
    out.decide = (await decideWithClaude('现在要不要动？', signal)).text;
    const before = records().filter(entry => entry.start).length;
    try { await quickLineWithClaude('看看这张图', '只输出一个 JSON 对象。', signal, undefined, ['data:image/png;base64,iVBORw0KGgo=']); out.picture = 'answered'; }
    catch (error) { out.picture = (error as Error).message; }
    out.pictureStarts = records().filter(entry => entry.start).length - before;
    out.smallModel = INNER_LOOP_MODEL;
    out.reactionsWarm = reactionsWantWarmLine({});
    out.keepsWarm = brain.smallCallsKeepWarm();
    out.usage = usage;
    out.available = availability.view().state;
    out.records = records();
  } finally {
    stopUsage();
    engine.dispose();
    await service.flush().catch(() => {});
  }
  return (result = out);
}

test.after(async () => {
  for (let i = 0; i < 60; i++) { try { rmSync(ROOT, { recursive: true, force: true }); return; } catch { await new Promise(resolve => setTimeout(resolve, 50)); } }
});

const gem = EDITION.id === 'gem';

test('gem：聊天走插着的 agy 块：发一句、收到字、回复只归档一次，第二句照样能聊', { skip: !gem }, async () => {
  const o = await run();
  assert.equal(o.engineActive, true, 'her chat brings its own engine: one agy kept running');
  assert.equal(o.chatStartsAfterTwo, 1, 'the second line went to the same agy (no new process)');
  assert.equal(o.sentAfterTwo.length, 2);
  assert.ok(o.sentAfterTwo[0].includes('角色名称：Gene') && !o.sentAfterTwo[1].includes('角色名称：Gene') && !o.sentAfterTwo[1].includes(`${AGY_SCENE}reply`) && o.sentAfterTwo[1].includes('今天还好吗'),
    'the first turn opens with the persona and the window; the second sends only what is new');
  assert.deepEqual(o.reply.shown, ['你好，', '在呢。']);
  assert.equal(o.reply.error, null);
  assert.deepEqual(o.reply.messages, [['user', `${AGY_SCENE}reply`, 'complete'], ['assistant', '你好，在呢。', 'complete']], 'archived once, the reply as shown');
  assert.equal(o.reply.total, 2);
  assert.equal(o.second.error, null);
  assert.ok(o.second.shown.join('').startsWith('收到'));
  assert.equal(o.second.total, 4);
  assert.equal(o.available, 'ok');
  const starts = o.records.filter((entry: { start?: unknown }) => entry.start);
  assert.ok(starts.every((entry: { start: { args: string[] } }) => entry.start.args.includes('--agent') && entry.start.args.includes('--settings')));
});

test('gem：半路要用工具、启动报告带能用的工具，都被板子拦下，按安全停止结束、只归档一次', { skip: !gem }, async () => {
  const o = await run();
  assert.deepEqual(o.wantsTool.shown, ['先说'], 'only what came before the tool');
  assert.equal(o.wantsTool.error?.unsafe, true);
  assert.equal(o.wantsTool.total, 6);
  assert.deepEqual(o.toolsAtStart.shown, []);
  assert.equal(o.toolsAtStart.error?.unsafe, true);
  assert.deepEqual(o.toolsAtStart.messages, [['user', `${AGY_SCENE}tools-at-start`, 'complete'], ['assistant', '', 'error']]);
  assert.equal(o.toolsAtStart.total, 8);
});

test('gem：小调用也走 agy：内心循环和快速判断用版本的小模型；看不了图的照实拒绝、连 agy 都不起；反应判断不留待命进程', { skip: !gem }, async () => {
  const o = await run();
  assert.equal(o.quick, '{"ok":true}');
  assert.ok(typeof o.decide === 'string' && o.decide.length > 0);
  assert.equal(o.smallModel, 'gemini-4-hydrogen-low');
  assert.match(o.picture, /看不了图/);
  assert.equal(o.pictureStarts, 0, 'nothing started for the picture call');
  assert.equal(o.keepsWarm, false);
  assert.equal(o.reactionsWarm, false);
  const small = o.records.filter((entry: { start?: { agentFile: string | null } }) => entry.start?.agentFile?.includes('只输出一个 JSON 对象'));
  assert.ok(small.length >= 1, 'the small call\'s system prompt went in as the agent file');
});

test('gem：每一轮的用量交到同一个出口：成功的带数字，被板子停下的报"不知道"', { skip: !gem }, async () => {
  const o = await run();
  const chat = o.usage.filter((entry: { call: string }) => entry.call === 'chat');
  assert.deepEqual(chat.map((entry: { known: boolean }) => entry.known), [true, true, false, false], 'reply, second, wants-tool, tools-at-start');
  assert.equal(chat[0].inputTokens, 3300);
  const small = o.usage.filter((entry: { call: string }) => entry.call === 'small');
  assert.deepEqual(small.map((entry: { known: boolean }) => entry.known), [true, true, false]);
});
