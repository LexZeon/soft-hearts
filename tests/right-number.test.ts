// She said 「现在就打 120」 while the help card beside her showed 988 and 911: the card goes by the region set on this computer, and she had never been told
// it (docs/claude/2026-12-28-right-number.md). What she knows and what the card shows come from one reading and one table; it is told to every process of hers
// once, again when it changed, and again on the turn where it matters. Facts only: nothing here says how she is to speak.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import type { ChatEngine, ChatEngineTask } from '../electron/brain/chat-slot/engine';
import { chimeLinePrompt } from '../electron/brain/stage-chat/facts';
import { withStanding, type StandingLine } from '../electron/brain/standing-line';
import { helpHere, helpRegion, provideHelpHere, withHelpHere } from '../electron/wiring/help-here-wiring';
import type { ChatMessage } from '../shared/foundation/chat';
import { CRISIS_REGIONS, crisisCardModel, guessCrisisRegion, helpHereLine, type CrisisRegion } from '../shared/safety/crisis-lines';
import { app, flush, SEC } from './helpers/own-lines-app';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

const MARK = '【求助信息卡上的电话】';
const numbers = (text: string) => text.match(/\d[\d\s-]*\d/gu)?.map(found => found.replace(/\D/gu, '')) ?? [];

test('for every region she is told exactly the numbers the card shows, and for one that is not known, none', () => {
  for (const region of CRISIS_REGIONS) for (const language of ['zh', 'en'] as const) {
    const card = crisisCardModel(region, language).primary, line = helpHereLine(region, language);
    assert.deepEqual(new Set(numbers(line)), new Set([...numbers(card.emergency), ...numbers(card.name ?? ''), ...numbers(card.number ?? '')]), `${region} ${language}`);
    if (card.number === null) { assert.deepEqual(numbers(line), []); assert.ok(line.includes(card.emergency)); } else assert.ok(line.includes(card.regionName) && line.includes(card.number));
    assert.match(line, language === 'zh' ? /这台电脑设置的地区/u : /Region set on this computer/u);
    assert.doesNotMatch(line, /用户在|你在|the user is in|you are in|请|不要|应该|should|must|please/iu, 'a fact about the computer, not where they are, and not how to speak');
    if (language === 'en') assert.doesNotMatch(line.replace(card.name ?? '', ''), /[一-鿿]/u);
  }
});

test('one reading of the setting, for the card and for her: set, automatic, and not readable', t => {
  t.after(() => provideHelpHere(null));
  assert.equal(helpHere('zh-CN'), null, 'before the safety part is there');
  assert.equal(guessCrisisRegion({ timeZone: 'Asia/Tokyo', locale: 'ja-JP' }), 'other', 'no verified line for Japan: not known, never a neighbour\'s');
  let setting: unknown = 'CN', guess: () => CrisisRegion = () => 'US', pressing = false;
  provideHelpHere({ region: () => setting, guess: () => guess(), pressing: () => pressing });
  assert.deepEqual([helpRegion(), helpHere('zh-CN')], ['CN', { text: helpHereLine('CN', 'zh'), again: false }]);
  setting = undefined; assert.equal(helpRegion(), 'US', 'automatic: the system\'s');
  guess = () => { throw new Error('no zone'); };
  assert.deepEqual([helpRegion(), numbers(helpHere('zh-CN')!.text)], ['other', []], 'nothing is made up');
  provideHelpHere({ region: () => { throw new Error('no settings'); }, pressing: () => { throw new Error('gone'); } });
  assert.deepEqual([helpRegion(), helpHere('en')], ['other', { text: helpHereLine('other', 'en'), again: false }]);
});

test('her own lines out of the blue have it only while there is danger; someone else on stage has it each time', t => {
  t.after(() => provideHelpHere(null));
  let pressing = false;
  const own = withHelpHere((past?: boolean) => past ? '以前' : '刚才', () => 'zh-CN');
  assert.equal(own(), '刚才');
  provideHelpHere({ region: () => 'US', pressing: () => pressing });
  assert.equal(own(true), '以前');
  pressing = true;
  assert.equal(own(true), `以前\n\n${helpHereLine('US')}`);
  const facts = { self: 'b', selfName: '小桃', present: [], recent: [{ speaker: null, text: '厨房着火了' }], streak: 0, sinceUserMs: null } as never;
  assert.ok(chimeLinePrompt({ persona: '小桃', facts, help: helpHereLine('US') }).includes(helpHereLine('US')));
});

test('a line of her own (a touch answered, a wait over), in the app\'s wiring: the numbers are with her while there is danger, and only then', async t => {
  t.after(() => provideHelpHere(null));
  for (const pressing of [false, true]) {
    provideHelpHere({ region: () => 'CN', pressing: () => pressing });
    const a = await app('{"action":"speak","text":"干嘛戳我"}', '{"text":"还在忙吗"}');
    try {
      await a.wait();
      a.chain(false); await a.step(60);
      a.gate.setScope(`scope:${a.mood.get().token}`);
      assert.equal(a.mood.touchAttention('capped', { gapMs: SEC, perHour: 9 }), true);
      a.loop.loop.offerOpportunity(a.mood.get().snapshot.cue!, 'touch');
      await flush();
      assert.ok(a.read.length >= 2, `she was asked ${a.read.length} times`);
      assert.deepEqual(new Set(a.read.map(prompt => prompt.includes(helpHereLine('CN')))), new Set([pressing]));
    } finally { await a.done(); }
  }
});

// Her process keeps each message it was given in a file: what she read.
const REPEAT = `
const fs = require('node:fs'), log = process.argv[2];
const out = value => process.stdout.write(JSON.stringify(value) + "\\n");
let turn = 0, buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  buffer += chunk; let i;
  while ((i = buffer.indexOf("\\n")) >= 0) { const line = buffer.slice(0, i); buffer = buffer.slice(i + 1); if (line.trim()) handle(JSON.parse(line)); }
});
function handle(message) {
  if (message.type !== "user") return;
  turn++;
  const content = message.message.content, text = "第" + turn + "轮。";
  fs.writeFileSync(log, typeof content === "string" ? content : content.map(part => part.text ?? "").join(""));
  if (turn === 1) out({ type: "system", subtype: "init", tools: [], mcp_servers: [] });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
  out({ type: "assistant", message: { id: "m" + turn, role: "assistant", content: [{ type: "text", text }] } });
  out({ type: "result", subtype: "success", is_error: false, result: text });
}
`;
const persona = '你是测试角色小桃，说话温柔。';

test('kept process: told on its first message, not on the next, again when the region changed or while it matters, and to a new process', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-right-number-'));
  const script = path.join(root, 'fake.cjs'), log = path.join(root, 'read.txt');
  await writeFile(script, REPEAT);
  let line: StandingLine | null = { text: helpHereLine('US') }; const languages: unknown[] = [];
  const chat = withStanding(new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script, log], provider: () => ({ kind: 'claude', model: 'haiku' }),
    chattedBefore: () => true, interruptGraceMs: 300, log: () => {}, timing: { dispatched: () => {}, firstDelta: () => {} } }) as PersistentClaudeChat & ChatEngine, language => { languages.push(language); return line; });
  t.after(async () => { chat.dispose(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); });
  let history: ChatMessage[] = [], n = 0;
  const say = async (text: string, key = 'one', cardLanguage?: 'en') => {
    const messages: ChatMessage[] = [...history, { role: 'user', content: text }], composed = `${persona}\n\n心情：平静 ${++n}`;
    const task: CompanionClaudeTask = { kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, prompt: composed, imageDataUrls: [], replyId: `r${n}`,
      session: { key, basePersona: persona, persona: composed, messages, data: () => null, ...(cardLanguage ? { cardLanguage } : {}) } };
    const { output } = await chat.stream(task, new AbortController().signal, () => {});
    history = [...messages, { role: 'assistant', content: output }];
    return (await readFile(log, 'utf8')).split('\n').filter(one => one.includes(MARK));
  };
  assert.deepEqual(await say('你好'), [line.text]);
  assert.deepEqual(await say('今天吃了面'), [], 'a process that heard it is not told again: her first word does not wait for it');
  line = { text: helpHereLine('CN') };
  assert.deepEqual(await say('然后呢'), [line.text], 'the setting changed');
  assert.deepEqual(await say('嗯'), []);
  line = { text: helpHereLine('CN'), again: true };
  assert.deepEqual(await say('厨房着火了'), [line.text], 'where it matters it stands on this very turn');
  assert.deepEqual(await say('烧大了'), [line.text]);
  line = { text: helpHereLine('CN') };
  assert.deepEqual(await say('灭了'), []);
  history = [];
  assert.deepEqual(await say('换个话题', 'two'), [line.text], 'another conversation is another process');
  line = null;
  assert.deepEqual(await say('没有的时候'), []);
  assert.ok(languages.every(language => language === undefined));
  history = []; line = { text: helpHereLine('US', 'en') };
  await say('hello', 'three', 'en');
  assert.equal(languages.at(-1), 'en', 'asked in her card\'s language');
});

test('a message that carries everything by itself has it in front, and so has the short retry of a refused one; nothing is read before it is written', async () => {
  const seen: { prompt: string; retry?: string; standing?: string }[] = [];
  const read = (task: ChatEngineTask) => { seen.push({ prompt: task.prompt, ...(task.refusalFallback ? { retry: task.refusalFallback.prompt() } : {}), ...(!fail && task.session?.standing ? { standing: task.session.standing()?.text } : {}) }); };
  let asked = 0, built = 0, fail = false;
  const engine = withStanding({ stream: async (task: ChatEngineTask) => { read(task); return { output: '' }; }, thinkAhead: (task: ChatEngineTask) => { read(task); return null; } } as unknown as ChatEngine,
    () => { asked++; if (fail) throw new Error('gone'); return { text: '一行' }; });
  const task = () => ({ kind: 'chat', model: 'sonnet', workingDirectory: '', writable: false, get prompt() { built++; return '整段'; }, session: { key: 'k' }, refusalFallback: { prompt: () => '短的', model: 'sonnet' } }) as unknown as ChatEngineTask;
  await engine.stream(task(), new AbortController().signal, () => {});
  engine.thinkAhead!(task(), '' as never);
  assert.deepEqual(seen, Array(2).fill({ prompt: '一行\n\n整段', retry: '一行\n\n短的', standing: '一行' }));
  assert.equal(built, 2);
  fail = true; seen.length = 0;
  await engine.stream(task(), new AbortController().signal, () => {}).catch(() => assert.fail('her turn never waits on it'));
  assert.deepEqual(seen.map(one => [one.prompt, one.retry]), [['整段', '短的']]);
  const idle = withStanding({ stream: async () => ({ output: '' }) } as unknown as ChatEngine, () => { asked++; return null; });
  asked = built = 0; await idle.stream(task(), new AbortController().signal, () => {});
  assert.deepEqual([asked, built, idle.thinkAhead], [0, 0, undefined]);
});

test('in the running app: the region set in settings, the card that comes up and what she read are one thing', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('right-number.ts', 'RIGHT-NUMBER');
  assert.equal(report.error, undefined);
  assert.equal(report.calm, '聊过的');
  for (const region of ['US', 'other', 'HK']) assert.deepEqual(report.regions[region].read, [report.regions[region].expected], region);
  assert.equal(report.card.region, 'HK');
  assert.equal(report.card.danger.length, 1);
  for (const shown of [report.card.number, report.card.emergency]) assert.ok(report.card.danger[0].includes(shown), `${shown} is on the card: ${report.card.danger[0]}`);
  assert.equal(report.card.own, `聊过的\n\n${report.card.danger[0]}`, 'and what she says out of the blue while it stands');
});
