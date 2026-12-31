// The switch's preparation (I-134, prepare() in electron/brain/claude-session.ts) asks "is this still wanted" again right before each of
// its two launches (ClaudeProcessOptions.wanted), as the start warm does (docs/claude/2026-11-27-packaged-smoke-fake-claude-start.md).
// The stand-in for ClaudeChatProcess.start keeps the real order: it waits (the start gate), asks `wanted`, and only then launches.
// A preparation dropped while it waits for the gate must not launch anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import type { ChatMessage } from '../shared/foundation/chat';
import { buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { ClaudeChatProcess, type ClaudeProcessOptions } from '../electron/brain/claude-process';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { LONG_CHAT_KNOBS } from '../shared/behaviors/long-chat/knobs';
import { PREWARM_DELAY_MS } from '../electron/brain/long-chat/prewarm';
import { manualClock } from './helpers/manual-clock';
import { fake } from './helpers/prewarm-fake-claude';

const persona = '你是测试角色 Mumi，说话温柔。';
const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });
const pad = (index: number) => `第${index}句，` + '今天过得怎么样'.repeat(12);
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean | Promise<boolean>, ms = 60_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) { if (Date.now() > end) throw new Error('timed out waiting'); await wait(20); }
}
let count = 0;
function task(messages: ChatMessage[]): CompanionClaudeTask {
  const composed = [persona, '你们认识三天了。', '当前心情：平静。'].join('\n\n');
  return {
    kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false,
    get prompt() { return buildCodexChatPrompt(composed, messages); }, imageDataUrls: [], replyId: `w${++count}`,
    session: { key: 'conversation-1', basePersona: persona, persona: composed, openingContext: '你们认识三天了。', openingNote: '他喜欢猫。', messages, data: () => null },
  };
}

/** `holdFrom`: the nth start (1 = the first conversation process) and later ones wait at a gate the test opens. */
async function run(holdFrom: number) {
  const f = await fake();
  const clock = manualClock();
  let armed = 0;
  const timers = { set: (callback: () => void, ms: number) => { if (ms === PREWARM_DELAY_MS) armed++; return clock.timers.set(callback, ms); }, clear: clock.timers.clear };
  const archive: ChatMessage[] = [];
  let open!: () => void;
  const gate = new Promise<void>(resolve => { open = resolve; });
  const asked: boolean[] = [];
  let starts = 0;
  // Launches are counted here, where they happen: the fake's own spawns.log line can lag behind under load (the full suite on
  // 11-27 night counted 1 of 2 because the second fake had not written its line yet).
  let launches = 0;
  const startProcess = async (options: ClaudeProcessOptions) => {
    const n = ++starts;
    if (n >= holdFrom) await gate;
    if (n >= holdFrom && options.wanted) { const wanted = options.wanted(); asked.push(wanted); if (!wanted) throw Object.assign(Error('closed'), { kind: 'closed' }); }
    launches++;
    return ClaudeChatProcess.start(options);
  };
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [f.script], provider: () => ({ kind: 'claude', model: 'haiku' }),
    chattedBefore: () => true, interruptGraceMs: 300, log: () => {}, now: clock.now, timers, startProcess,
    longChat: { ...LONG_CHAT_KNOBS, enabled: true, sessionMaxChars: 4_000, restartPrepareAt: 0.5 }, openingWindow: () => [...archive] });
  const say = async (text: string) => {
    archive.push(u(text));
    let reply = '';
    await chat.stream(task([...archive]), new AbortController().signal, (type, value) => { if (type === 'delta') reply += value; });
    archive.push(a(reply));
  };
  return { f, chat, say, asked, open, starts: () => starts, launches: () => launches, clock, armed: () => armed };
}

for (const [label, holdFrom, launchedAfter] of [['the blank replacement', 2, 1], ['the hidden-request process', 3, 2]] as const) {
  test(`the switch's preparation dropped while ${label} waits for the start gate: it is not launched`, async () => {
    const h = await run(holdFrom);
    try {
      // A first reply with a held start would never finish when holdFrom is 1; here only the preparation's starts wait.
      let index = 0;
      while (h.starts() < holdFrom) {
        if (++index > 30) throw new Error('never prepared');
        const before = h.armed();
        await h.say(pad(index));
        if (h.armed() === before) continue;
        for (let round = 0; round < 5; round++) { const seen = h.armed(); h.clock.advance(PREWARM_DELAY_MS); if (h.armed() === seen) break; }
        await until(() => h.starts() >= holdFrom || h.armed() > before + 4, 60_000).catch(() => {}); // returns as soon as it holds; the long limit only matters under load (the full suite failed here once at 1.5 s)
      }
      h.chat.dispose(); // she is done with this preparation: the chat is closed for good
      h.open();
      await until(() => h.asked.length >= 1);
      // No waiting for the fakes' own log lines: the chat was disposed above, so a launched fake may be killed before it ever writes
      // one (the full suite on 383a0e200 timed out waiting for it). Launches are counted where they happen (launches()).
      await wait(200); // pause-ok: nothing more is asked or launched
      assert.deepEqual(h.asked, [false], 'asked once, right before the launch: not wanted');
      assert.equal(h.launches(), launchedAfter, 'no process was launched after the drop');
      assert.ok((await h.f.spawns()).length <= launchedAfter, 'no fake process started beyond the launches counted');
    } finally { h.chat.dispose(); await h.f.cleanup(); }
  });
}
