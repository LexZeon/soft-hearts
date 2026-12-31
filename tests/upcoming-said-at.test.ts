/**
 * A plan's day is counted from when its sentence was said (electron/memory/upcoming/said-at.ts), through the real chat archive and both
 * ways a plan is noted: the look two minutes after it was said, and the segment's note. Fake clock and haiku, made-up conversation.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MemoryStore } from '../electron/memory/memory';
import { UpcomingHost } from '../electron/memory/upcoming/host';
import { saidTimes } from '../electron/memory/upcoming/said-at';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import type { UpcomingBook, UpcomingCandidate } from '../shared/behaviors/upcoming/interface';
import type { MemoryScope } from '../shared/memory/memory';

const scope: MemoryScope = { characterId: 'char-a', providerScope: 'p' };
/** Wednesday 2026-12-16, local. */
const at = (hour: number, minute = 0) => new Date(2026, 11, 16, hour, minute).getTime();
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const ANSWER = JSON.stringify({ upcoming: [{ what: '去面试', when: '明天下午' }] });
const day = (items: readonly UpcomingCandidate[]) => items.map(item => new Date(item.dueAt).getDate());

async function withRig(run: (rig: Awaited<ReturnType<typeof makeRig>>) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-said-at-'));
  try {
    const rig = await makeRig(dir);
    try { await run(rig); } finally { await rig.host.dispose(); }
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

async function makeRig(dir: string) {
  const clock = { t: at(4, 58), activity: null as number | null };
  const memory = new MemoryStore(dir);
  await memory.load();
  const added: UpcomingCandidate[] = [];
  const book = { add: async (input: { items: readonly UpcomingCandidate[] }) => { added.push(...input.items); return input.items.length; },
    settle: async () => 0, list: () => [], due: () => [] } as unknown as UpcomingBook;
  const host = new UpcomingHost({ directory: path.join(dir, 'user-profiles'), book, recording: () => true, scopeOf: () => 'a'.repeat(64), now: () => clock.t,
    saidAt: saidTimes(memory, () => ['someone-else', scope.characterId]),
    early: { archive: memory, write: async () => ANSWER, userBusy: () => false, modelBusy: () => false, lastActivityAt: () => clock.activity } });
  await host.start();
  memory.onTurnBegun(info => host.turnBegun(info));
  let turn = 0;
  const say = async (user: string, when: number) => {
    clock.t = when;
    const id = `t-${++turn}`;
    const handle = await memory.beginTurn(scope, { id, userText: user, at: when, conversationId: 'talk' });
    await memory.appendAssistant(scope, id, '嗯嗯。', when + 1_000);
    await memory.finishTurn(scope, id, 'complete', when + 2_000);
    clock.activity = when + 2_000;
    return handle.recordId;
  };
  return { clock, memory, host, added, say };
}

test('a segment that began before five and a sentence said after it: the early look counts from the sentence', () => withRig(async rig => {
  const first = await rig.say('睡不着，陪我聊聊', at(4, 58));
  assert.equal(await rig.say('我明天下午有个面试', at(5, 1)), first, 'one segment');
  rig.clock.t = at(5, 4);
  assert.equal(rig.host.early!.tick(), true);
  await settle();
  assert.deepEqual(day(rig.added), [17]);
}));

test('the segment note counts from the sentence too, and before five "明天" is the day about to begin', () => withRig(async rig => {
  const id = await rig.say('睡不着，陪我聊聊', at(4, 58));
  await rig.say('我明天下午有个面试', at(5, 1));
  const messages = rig.memory.noteSegment(id, at(5, 30))!.messages;
  const note = (recordId: string, said: typeof messages) => rig.host.hooks().noted({ recordId, scope: rig.memory.noteScope(scope), at: at(4, 58), raw: ANSWER, messages: said });
  note(id, messages);
  await settle();
  assert.deepEqual(day(rig.added), [17]);
  rig.added.length = 0;
  note(id, messages.slice(0, 2).concat({ role: 'user', content: '我明天下午有个面试' }));
  await settle();
  assert.deepEqual(day(rig.added), [17], 'the same words found again in the archive');
}));

test('said at half past midnight: the same calendar day', () => withRig(async rig => {
  await rig.say('我明天下午有个面试', at(0, 30));
  rig.clock.t = at(0, 33);
  assert.equal(rig.host.early!.tick(), true);
  await settle();
  assert.deepEqual(day(rig.added), [16]);
}));

test('the times are read for the user\'s own messages only, without changing the ones handed over', async () => withRig(async rig => {
  const id = await rig.say('晚安', at(0, 10));
  await rig.say('晚安', at(0, 20));
  const messages = rig.memory.noteSegment(id, at(0, 30))!.messages;
  const read = saidTimes(rig.memory, () => [scope.characterId]);
  const timed = read(id, rig.memory.noteScope(scope), messages);
  assert.deepEqual(timed.map(message => message.at), [at(0, 10), undefined, at(0, 20), undefined]);
  assert.ok(messages.every(message => !('at' in message)));
  assert.deepEqual(read(id, 'f'.repeat(64), messages), messages, 'an unknown key: as they were');
  assert.deepEqual(read('gone', rig.memory.noteScope(scope), messages), messages);
}));

test('a long segment is read to its end', () => withRig(async rig => {
  let id = '';
  for (let i = 0; i < 14; i++) { const got = await rig.say(`第 ${i} 句`, at(4, 40 + i)); if (!id) id = got; else if (got !== id) break; }
  const messages = rig.memory.noteSegment(id, at(6))!.messages;
  assert.ok(messages.length > 10, 'more than one page');
  const timed = saidTimes(rig.memory, () => [scope.characterId])(id, rig.memory.noteScope(scope), messages);
  assert.ok(timed.filter(message => message.role === 'user').every(message => typeof message.at === 'number'));
}));

test('in the app: the plan memory is handed the archive\'s times', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('plan-said-day.ts', 'PLAN-DAY-REPORT') as { error?: string; recording?: boolean; due?: number[]; expected?: number[] };
  assert.equal(report.error, undefined);
  assert.equal(report.recording, true);
  assert.deepEqual(report.due, report.expected);
});
