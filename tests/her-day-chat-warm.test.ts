// 她的一天 in the chat turn (I-287 step 1g): her day's lines change from turn to turn (the facts, today's entries, the names after a stretch away, the
// lines a message touches), and they ride in the turn's private context, never the system prompt: every turn after the first stays on the warm
// process. Same fake `claude` and the renderer's own window helpers as tests/claude-session-reuse.test.ts; the lines come from a real host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ChatMessage } from '../shared/foundation/chat';
import type { LastStop } from '../shared/foundation/app-session';
import { buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { PersistentClaudeChat, type ClaudeTimingInfo, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { createHerDayChatPort } from '../electron/memory/her-day/chat-port';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { appendReplyHistory, outgoingChatMessages } from '../src/brain/reply-history';
import { FIRST, HOUR, MIN, makeWorld, settle, stamp } from './her-day-host-support';
import { world } from './her-day-support';

const fakeSource = `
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
  const text = "第" + turn + "轮回复。";
  if (turn === 1) out({ type: "system", subtype: "init", tools: [], mcp_servers: [] });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
  out({ type: "assistant", message: { id: "m" + turn, role: "assistant", content: [{ type: "text", text }] } });
  out({ type: "result", subtype: "success", is_error: false, result: text });
}
`;
const persona = '你是测试角色小桃，说话温柔。';

test('her day\'s lines change every turn and every turn after the first stays on the warm process', async () => {
  const T = stamp('2026-12-10', '09:00');
  const w = makeWorld({ start: T });
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-her-day-warm-'));
  const script = path.join(root, 'fake-claude.cjs');
  await writeFile(script, fakeSource);
  const infos: ClaudeTimingInfo[] = [];
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script], provider: () => ({ kind: 'claude', model: 'haiku' }),
    chattedBefore: () => true, interruptGraceMs: 300, log: () => {}, timing: { dispatched: (_id, info) => infos.push(info), firstDelta: () => {} }, maxTurns: 100, maxChars: 10_000_000 });
  try {
    const stop: LastStop = { at: stamp('2026-12-09', '23:00'), closedMs: 9 * HOUR + 50 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    w.state.lastStop = stop; w.tickAt(T);
    await w.host.saveGeneratedWorld(FIRST, world());
    await settle(w);
    const port = createHerDayChatPort(w.host);
    let history: ChatMessage[] = [{ role: 'assistant', content: '早呀。' }];
    const sent: string[] = [];
    for (let index = 1; index <= 8; index++) {
      const now = T + index * 3 * MIN;
      w.host.noteInteraction(FIRST, 'chat', now); w.state.now = now + 1000;
      if (index === 3) await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: `早上去了面包店。` }] });
      if (index === 5) await w.host.markReturnWritten(FIRST, T);
      const text = index % 2 ? '你昨晚干嘛了' : '面包店的老杨还好吗';
      const lines = port.lines({ owner: FIRST, text, startedAt: now - 500 });
      sent.push(lines);
      const composed = `${persona}\n\n当前心情：平静。${turnFactsText({ ownTime: '', herDay: lines })}`;
      const user: ChatMessage = { role: 'user', content: text };
      const messages = outgoingChatMessages(history, user);
      const task: CompanionClaudeTask = {
        kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, get prompt() { return buildCodexChatPrompt(composed, messages); },
        imageDataUrls: [], replyId: `r${index}`, session: { key: 'conversation-1', basePersona: persona, persona: composed, messages, data: () => null },
      };
      const { output } = await chat.stream(task, new AbortController().signal, () => {});
      history = appendReplyHistory(history, { role: 'user', content: text }, output);
    }
    assert.ok(sent.every(lines => lines.length > 0), 'every turn had her-day lines');
    assert.ok(new Set(sent).size >= 3, 'and they changed');
    assert.ok(sent[0].includes('她自己世界里的名字') && !sent[6].includes('她自己世界里的名字'), 'the names came and went');
    assert.deepEqual(infos.map(info => info.reuse ?? '-'), ['first', ...Array(7).fill('warm')]);
  } finally {
    chat.dispose();
    w.cleanup();
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});
