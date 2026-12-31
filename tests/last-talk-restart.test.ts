// 2026-12-25 (docs/claude/2026-12-25-behind-lasttalk.md): after a restart the chat page shows the talk before it, as past. The real
// CompanionService and chat memory in a temporary folder; "restart" is a second service on the same folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { CompanionService, type CompanionTurn } from '../electron/brain/companion';
import type { ProviderConfig } from '../shared/foundation/settings';
import type { RecentChat } from '../shared/memory';
import { restoredChatHistory } from '../src/brain/chat-continuity';
import { earlierTalk, earlierWhen, showLatest } from '../src/brain/last-talk';
import { rendererSource } from './helpers/renderer-source';
import { wiringHandler } from './helpers/wiring-source';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GENE = '角色名称：Gene', AOI = '角色名称：小葵';

async function say(service: CompanionService, id: string, text: string, reply: string, persona = GENE): Promise<void> {
  const turn: CompanionTurn = await service.begin(id, text, persona, () => {});
  const opening = turn.persona.match(/<sh-state-[a-f0-9]+>/)![0];
  turn.push('delta', `${reply}\n${opening}${JSON.stringify({ context: 'positive', delta: { O: 1 }, confidence: 0.8, reason: '聊天' })}${opening.replace('<', '</')}`);
  await turn.finish('complete');
}
/** `run(start)`: every `start()` closes the app that is open and opens it again on the same folder. */
async function world(run: (start: () => Promise<CompanionService>) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-last-talk-'));
  let open: CompanionService | null = null;
  try {
    await run(async () => {
      await open?.flush();
      open = new CompanionService(directory, () => {});
      await open.load(); await open.context('gene', provider, GENE);
      return open;
    });
  } finally { await (open as CompanionService | null)?.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const past = (service: CompanionService) => service.recentChat(true).last?.rows.map(row => `${row.role}:${row.content}`) ?? [];

test('重启以后：上一次聊的给页面看，不算在现在这段对话里', () => world(async start => {
  let service = await start();
  assert.equal(service.recentChat(true).last, undefined, '从来没聊过：没有');
  await say(service, 'g1', '明天要考试', '早点睡。');
  assert.equal(service.recentChat(true).last, undefined, '这段对话里已经说过话：照旧只有现在这段');
  service = await start();
  const recent = service.recentChat(true);
  assert.deepEqual(past(service), ['user:明天要考试', 'assistant:早点睡。']);
  assert.deepEqual(recent.messages, [], '现在这段是空的：读“刚说过什么”的地方读不到旧话');
  assert.deepEqual(restoredChatHistory(recent, 'gene', 'gene'), [], '窗口的 history 不带旧话');
  assert.equal(recent.last!.more, false);
  assert.ok(recent.last!.rows.every(row => Number.isSafeInteger(row.at) && row.at > 0), '带时间');
  await say(service, 'g2', '我回来啦', '欢迎。');
  assert.equal(service.recentChat(true).last, undefined);
}));

test('跨着几次打开软件说的话连着给，往回到上一次「新对话」为止', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '关掉之前', '好。');
  await service.newConversation(true);
  await say(service, 'g2', '昨晚说的', '嗯。');
  service = await start();
  await say(service, 'g3', '早上一句', '早。');
  service = await start();
  assert.deepEqual(past(service), ['user:昨晚说的', 'assistant:嗯。', 'user:早上一句', 'assistant:早。']);
}));

test('换角色再换回来还看得到，别的角色看不到她的', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '只和 Gene 说的', '嗯。');
  service = await start();
  await service.context('aoi', provider, AOI);
  assert.equal(service.recentChat(true).last, undefined);
  await service.context('gene', provider, GENE);
  assert.deepEqual(past(service), ['user:只和 Gene 说的', 'assistant:嗯。']);
}));

test('「新对话」之后不显示上一段，重启也不；删掉后面那段，也不把关掉的带回来', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '旧话题', '好。');
  await service.newConversation(true);
  assert.equal(service.recentChat(true).last, undefined, '刚点完');
  service = await start();
  assert.equal(service.recentChat(true).last, undefined, '点完就关了软件');
  await say(service, 'g2', '新话题', '嗯。');
  service = await start();
  assert.deepEqual(past(service), ['user:新话题', 'assistant:嗯。'], '只有新的那段');
  const newest = service.memory.list(service.currentScope(), {}).records.find(record => record.title.includes('新话题'))!;
  await service.removeMemory(newest.id);
  service = await start();
  assert.equal(service.recentChat(true).last, undefined, '删掉新的以后，「新对话」关掉的那段还是关着');
}));

test('重启后直接点「新对话」：屏上那段从此不再出来', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '上一次的话', '好。');
  service = await start();
  await service.newConversation(true);
  assert.equal(service.recentChat(true).last, undefined);
  service = await start();
  assert.equal(service.recentChat(true).last, undefined);
}));

test('软件自己开的新对话（删记录时）不算你点的；删掉的话不在，剩下的还看得到', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '留着的', '好。');
  await service.newConversation();
  service = await start();
  assert.deepEqual(past(service), ['user:留着的', 'assistant:好。']);
  await say(service, 'g2', '要删的', '嗯。');
  const doomed = service.memory.list(service.currentScope(), {}).records.find(record => record.title.includes('要删的'))!;
  await service.removeMemory(doomed.id);
  service = await start();
  assert.deepEqual(past(service), ['user:留着的', 'assistant:好。']);
}));

test('长的一段只带最后 12 来回，并说明前面还有', () => world(async start => {
  let service = await start();
  for (let n = 1; n <= 14; n++) await say(service, `g${n}`, `第${n}句`, '嗯。');
  service = await start();
  const last = service.recentChat(true).last!;
  assert.equal(last.rows.length, 24);
  assert.equal(last.rows[0]!.content, '第3句');
  assert.equal(last.more, true);
}));

test('删角色进回收站再找回来，关掉的那段还是关着', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '关掉的', '好。');
  await service.newConversation(true);
  const owners = service.memory.ownersCopy('gene');
  await service.memory.forgetOwners('gene');
  await service.memory.restoreOwners('gene', JSON.parse(JSON.stringify(owners)));
  service = await start();
  assert.equal(service.recentChat(true).last, undefined);
}));

const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).getTime();
const recent = (rows: NonNullable<RecentChat['last']>['rows'], more = false): RecentChat => ({ characterId: 'gene', messages: [], last: { rows, more } });

test('页面上的样子：日期在前，隔天或隔 3 小时再写一次，末尾一条线；不是她的不画', () => {
  const rows = [{ role: 'user' as const, content: '一', at: at(23, 22) }, { role: 'assistant' as const, content: '二', at: at(23, 22) },
    { role: 'user' as const, content: '三', at: at(24, 9) }, { role: 'assistant' as const, content: ' ', at: at(24, 9) }];
  assert.deepEqual(earlierTalk(recent(rows, true), 'gene', 'gene').map(item => item.kind === 'row' ? item.content : item.kind), ['more', 'when', '一', '二', 'when', '三', 'end']);
  assert.deepEqual(earlierTalk(recent(rows), 'gene', 'aoi'), [], '已经换了角色');
  assert.deepEqual(earlierTalk(recent(rows), 'aoi', 'aoi'), [], '答的是别人的');
  assert.deepEqual(earlierTalk({ characterId: 'gene', messages: [] }, 'gene', 'gene'), []);
  assert.match(earlierWhen(at(24, 9), 'zh-CN', at(25, 9)), /^12月24日 ?09:00$/);
  assert.match(earlierWhen(at(24, 9), 'zh-CN', new Date(2027, 0, 1).getTime()), /^2026年12月24日/);
});

test('画的时候聊天页没在屏上：第一次露出来时落在最新那句，只这一次', () => {
  const list = { clientHeight: 0, scrollHeight: 0, scrollTop: 0 };
  let changed: () => void = () => {}, watching = 0;
  class Watch { constructor(run: () => void) { changed = run; } observe() { watching++; } disconnect() { watching--; } unobserve() {} }
  showLatest(list as unknown as HTMLElement, Watch);
  assert.equal(watching, 1);
  changed();
  assert.equal(watching, 1, '还没露出来：继续等');
  Object.assign(list, { clientHeight: 300, scrollHeight: 2000 }); changed();
  assert.equal(list.scrollTop, 2000);
  assert.equal(watching, 0);
  showLatest(list as unknown as HTMLElement, Watch);
  assert.equal(watching, 0, '在屏上的直接滚到底，不挂东西');
  for (const name of ['addMessage', 'drawEarlierTalk']) assert.match(rendererSource(), new RegExp(`function ${name}\\b[\\s\\S]{0,1800}?showLatest\\(messages\\)`));
});

test('页面补聊天时：旧话只画出来，不进 history；她这次先开口了也照样画在上面', async () => {
  const source = ts.createSourceFile('renderer.ts', rendererSource(), ts.ScriptTarget.Latest, true);
  let text = '';
  const visit = (node: ts.Node) => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'refillChat') text = node.getText(source); else ts.forEachChild(node, visit); };
  visit(source);
  const code = ts.transpileModule(text.replace(/^export /, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const history of [[], [{ role: 'assistant', content: '她自己先说的' }]]) {
    const drawn: unknown[] = [], scope = { history, activeChat: null, chatRefillGeneration: 0, characterState: { activeId: 'gene', cards: [] },
      chatRefill: { begin: () => () => {} }, restoredChatHistory, restoredChatRows: () => null, isTransientSwitch: () => false, TRANSIENT_SWITCH_RETRIES: 0, openingGreetingFor: () => false, stage: null,
      drawEarlierTalk: (value: unknown) => drawn.push(value), window: { desktop: { getRecentChat: () => Promise.resolve(recent([{ role: 'user', content: '旧话', at: at(24, 9) }])) } } };
    new Function('scope', `with (scope) { ${code}; refillChat(true); }`)(scope);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(drawn.length, 1);
    assert.deepEqual(scope.history, history, '下一句话带给她的内容里没有旧话');
  }
});

test('界面上的「新对话」走的那一步：按下去记下关掉了', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '关掉前说的', '好。');
  const noop = () => {}, needs = { companion: service, voiceHost: {}, revokeVoice: noop, stopSystemAudio: noop, clearVisionContext: noop, speechRuntime: { stop: noop }, clearReplySpeech: noop, refreshVisionContext: noop };
  const env = { needs, companion: service, userProfileManagement: null, proactiveSpeechGate: { cancel: noop }, pending: new Map() };
  const js = ts.transpileModule(`const it = (${wiringHandler('newConversation')});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  await (new Function(...Object.keys(env), `${js}\nreturn it;`)(...Object.values(env)) as () => Promise<void>)();
  service = await start();
  assert.equal(service.recentChat(true).last, undefined);
}));

test('「允许记录」关着：聊天页要到的一个字旧话也没有；开着才有', () => world(async start => {
  let service = await start();
  await say(service, 'g1', '关开关以前说的', '好。');
  service = await start();
  assert.equal(service.recentChat().last, undefined, '别处读“最近聊天”的拿不到旧话');
  const ask = (allowed: boolean) => {
    const env = { companion: service, mayReadRecorded: () => allowed, tellMissed: () => {}, ownerFor: () => null };
    const js = ts.transpileModule(`const it = (${wiringHandler('getRecentChat')});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    return (new Function(...Object.keys(env), `${js}\nreturn it;`)(...Object.values(env)) as (sender: number) => RecentChat)(1);
  };
  assert.equal(ask(false).last, undefined);
  assert.equal(JSON.stringify(ask(false)).includes('关开关以前说的'), false);
  assert.equal(ask(true).last!.rows[0]!.content, '关开关以前说的');
}));

test('页面开着时把「允许记录」关掉：画着的旧话当场拿走，别的行不动', () => {
  const source = ts.createSourceFile('renderer.ts', rendererSource(), ts.ScriptTarget.Latest, true);
  let text = '';
  const visit = (node: ts.Node) => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'wireChatReset') text = node.getText(source); else ts.forEachChild(node, visit); };
  visit(source);
  const code = ts.transpileModule(text.replace(/^export /, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let told: (page: unknown) => void = () => {}, removed = 0, asked = '';
  const scope = { clearChat: () => {}, memoryPanel: null, $: () => ({ querySelectorAll: (selector: string) => { asked = selector; return [{ remove: () => removed++ }]; } }),
    window: { desktop: { onChatReset: () => {}, onUserProfileChanged: (run: (page: unknown) => void) => { told = run; } } } };
  new Function('scope', `with (scope) { ${code}; wireChatReset(); }`)(scope);
  for (const page of [null, { scopeId: 'a', unreadable: true }, { scopeId: 'a', enabled: true }]) told(page);
  assert.equal(removed, 0, '换人途中、读不了、开着：都不动');
  told({ scopeId: 'a', enabled: false });
  assert.equal(removed, 1);
  assert.equal(asked, '.message-earlier');
});
