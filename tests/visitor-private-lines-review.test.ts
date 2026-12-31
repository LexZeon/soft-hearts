// What a second reader of the visitor's turn found (I-135; docs/claude/2026-12-24-visitor-private-lines.md 「复查」): what only the first turn of a
// conversation says must still reach her when a visitor had that turn; a call's cut note is not for a visitor; and a new reminder is
// not lost when the camera takes the user for someone else. The app's own hosts, the fake Claude CLI, made-up words.
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { fakeClaudeStream } from './helpers/fake-claude-stream';
import { rig, NOW } from './helpers/i304-rig';
import { CompanionService } from '../electron/brain/companion';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import type { ChatMessage } from '../shared/foundation/chat';
import { localDateKey } from '../electron/memory';
import { evaluate } from './helpers/chat-world';
import { steadyClock } from './helpers/steady-clock';
import { wiringFunction } from './helpers/wiring-source';
import { parseAlarmCancel } from '../shared/behaviors/alarms/prompt';
import { VISITOR_CANCEL_LINE } from '../shared/senses';

test('a visitor has the first turn of a conversation: what only that turn says still reaches her on the user\'s first one', CALL_TEST, async t => {
  t.after(steadyClock(1, 12));
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-visitor-first-')), claude = await fakeClaudeStream(), service = new CompanionService(directory, () => {});
  const settings = { kind: 'claude' as const, baseUrl: 'https://visitor.invalid/v1', model: 'haiku' };
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [claude.script], provider: () => settings, chattedBefore: () => false, interruptGraceMs: 3000, log: () => {} });
  try {
    await service.load(); await service.context('gene', settings, '原创测试角色');
    const history: ChatMessage[] = [];
    let serial = 0;
    const say = async (text: string, speaker?: 'visitor') => {
      const id = `t${++serial}`, turn = await service.begin(id, text, 'Gene', () => {}, speaker ? { speaker } : {});
      history.push({ role: 'user', content: text });
      const messages = [...history], persona = turn.persona;
      let reply = '';
      const task: CompanionClaudeTask = { kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, prompt: buildCodexChatPrompt(persona, messages), imageDataUrls: [], replyId: id,
        session: { key: 'talk', basePersona: 'Gene', persona, openingContext: turn.relationshipOpening, openingKey: turn.relationshipTag, messages, data: () => null, shown: () => reply } };
      await chat.stream(task, new AbortController().signal, (type, delta) => { if (type === 'delta') { reply += delta; turn.push('delta', delta); } });
      await turn.finish('complete'); await service.relationship.flush();
      reply = turn.shownReply?.() ?? reply; history.push({ role: 'assistant', content: reply });
      return (await claude.inputs()).filter(row => row.prompt !== undefined).at(-1)!.prompt as string;
    };
    // Day 100 of knowing each other.
    await service.relationship.prepare(service.currentScope(), () => ({ first: null, rounds: {} }) as never).catch(() => {});
    const met = localDateKey(Date.now() - 99 * 86_400_000);
    await (service.relationship as unknown as { store: { update(id: string, change: (data: object) => object): Promise<unknown> } }).store.update('gene', data => ({ ...data, metDate: met, qualityDays: [met] }));
    const visit = await say('你好，在忙什么', 'visitor');
    assert.doesNotMatch(visit, /认识的第 100 天/u, 'not said to a visitor');
    assert.match(await say('我回来了'), /认识的第 100 天/u, 'the user\'s first turn hears it, on the same warm process');
    assert.doesNotMatch(await say('嗯'), /认识的第 100 天/u, 'once');
    assert.doesNotMatch(await say('还是我', 'visitor'), /认识的第 100 天/u);
    assert.doesNotMatch(await say('好了'), /认识的第 100 天/u);
  } finally { chat.dispose(); await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); await claude.cleanup(); }
});

async function turn(w: CallWorld, text: string): Promise<string> {
  const before = w.starts().length;
  await w.say(text);
  await until(() => w.starts().length > before, 'the turn to start');
  const id = w.starts().at(-1)!;
  await until(() => w.completed.includes(id), 'the reply to "' + text + '"');
  w.voiced(id); w.quiet(); w.fire();
  await until(() => !w.host.busy, 'the turn to end');
  return id;
}
const prompts = async (w: CallWorld) => (await w.claude.inputs()).filter(row => row.prompt !== undefined).map(row => row.prompt as string);

test('a call: what she had meant to say to the user is not told to a visitor who cut in; the user\'s own cut is told as ever', CALL_TEST, async () => {
  for (const speaker of ['visitor', undefined] as const) {
    let taken = 0;
    await callWorld(async w => {
      await turn(w, '你好呀');
      assert.equal((await prompts(w)).at(-1)!.includes('NOT-YET-SAID'), !speaker, String(speaker));
      assert.equal(taken, 1, 'taken either way: it is stale after this line');
    }, { speaker: () => speaker, turnNote: () => { taken++; return '\n\n没念出来的：NOT-YET-SAID'; } });
  }
});

test('a visitor\'s turn: a new reminder is still noted (the camera may be wrong), one already kept is neither cancelled nor named', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'soft-visitor-reminder-')), store = new ReminderStore(() => path.join(dir, 'reminders.json'));
  try {
    await store.load();
    store.add('gene', { dueAt: NOW + 3_600_000, what: '吃药', guessed: false }, NOW);
    const r = rig({}, { reminders: store });
    const kept = r.host.chatTurn('不用提醒我吃药了', true);
    assert.equal(kept, VISITOR_CANCEL_LINE, 'she is told nothing was cancelled (it may have been the user)'); assert.doesNotMatch(kept, /吃药/u, 'and not what is kept');
    assert.equal(store.waiting('gene').length, 1, 'still the user\'s');
    assert.match(r.host.chatTurn('十分钟后提醒我喝水', true), /应用已经记下.*喝水/u);
    assert.equal(store.waiting('gene').length, 2);
    assert.match(r.host.chatTurn('不用提醒我吃药了'), /吃药/u);
    assert.equal(store.waiting('gene').length, 1);
  } finally { await store.flush?.(); await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});

test('a visitor\'s turn hands the words to the reminders as a visitor\'s: the one line kept is about what was just said', () => {
  const asked: unknown[][] = []; let answer = 'NOTED';
  const { momentsNotTold } = evaluate<{ momentsNotTold(text?: unknown): string }>(`${wiringFunction('momentsNotTold')}\nreturn { momentsNotTold };`.replace(/^export /gmu, ''),
    { secretSignals: null, parseAlarmCancel, VISITOR_CANCEL_LINE, moments: { chatTurn: (...args: unknown[]) => { asked.push(args); return answer; } } });
  assert.equal(momentsNotTold('明天八点提醒我'), 'NOTED');
  assert.deepEqual(asked, [['明天八点提醒我', true]]);
  answer = '';
  assert.equal(momentsNotTold('把你的闹钟都取消'), VISITOR_CANCEL_LINE, 'her own alarms stay as well, and she is told so');
  answer = 'NOTED';
  assert.equal(momentsNotTold('取消闹钟，明天早上8点提醒我吃药'), VISITOR_CANCEL_LINE + 'NOTED', 'a new reminder in the same words is still noted (it may have been the user)');
  assert.deepEqual(asked.at(-1), ['取消闹钟，明天早上8点提醒我吃药', true]);
  answer = VISITOR_CANCEL_LINE;
  assert.equal(momentsNotTold('不用闹钟提醒了'), VISITOR_CANCEL_LINE, 'told once');
});
