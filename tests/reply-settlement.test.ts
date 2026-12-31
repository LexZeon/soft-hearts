// One reply, one ending, one reward (docs/claude/2026-12-11-codex-c514-settlement.md; the first seven cases come from Codex T-691). Real
// CompanionService, MemoryStore and RelationshipHost in a temporary folder; the waits are made where a slow disk would make them.
// The rule: the archive writes the closing line once and asks, right there, whether the reply may still end complete
// (electron/memory/turn-settlement.ts); familiarity, mood, voice follow only a closing line of 'complete', once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { MemoryStore } from '../electron/memory/memory';
import { TurnSettlement } from '../electron/memory/turn-settlement';

const provider = { kind: 'claude' as const, baseUrl: 'https://t652.invalid/v1', model: 'fixture' };

async function fixture(run: (service: CompanionService, directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-t652-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load();
    await service.context('gene', provider, '原创测试角色');
    await run(service, directory);
  } finally {
    await service.flush();
    await rm(directory, { recursive: true, force: true });
  }
}

function barrier() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

type Turn = Awaited<ReturnType<CompanionService['begin']>>;
function support(turn: Turn) {
  const marker = turn.persona.match(/<sh-state-[a-f0-9]+>/)?.[0];
  assert.ok(marker);
  turn.push('delta', `我听着。\n${marker}{"context":"support","delta":{"O":2},"confidence":0.9,"reason":"测试"}${marker.replace('<', '</')}`);
}
const reply = (service: CompanionService, turn: Turn) =>
  service.memory.read(turn.scope, turn.recordId)!.messages.find(m => m.role === 'assistant' && m.turnId === turn.id)!;

test('取消发生在归档等待时：旧正文只保留一次，停下且没有熟悉度或质量日', async () => {
  await fixture(async service => {
    const cancel = new AbortController();
    const turn = await service.begin('cancel', '测试消息', 'Gene', () => {}, { signal: cancel.signal });
    const wrote = barrier(), release = barrier();
    const append = service.memory.appendAssistant.bind(service.memory);
    service.memory.appendAssistant = async (...args) => {
      const accepted = await append(...args);
      wrote.open();
      await release.wait;
      return accepted;
    };
    support(turn);
    const closing = turn.finish('complete');
    await wrote.wait;
    cancel.abort();
    release.open();
    await closing;
    await service.relationship.flush();
    const state = await service.relationship.snapshot('gene');
    assert.deepEqual([reply(service, turn).content, reply(service, turn).status,
      state.today.rounds, state.qualityDays, turn.speechMood()], ['我听着。', 'stopped', 0, [], null]);
  });
});

test('终态已经被前一个结算抢先关闭：后到的完成不能再计分', async () => {
  await fixture(async service => {
    const turn = await service.begin('closed', '测试消息', 'Gene', () => {});
    support(turn);
    await service.memory.finishTurn(turn.scope, turn.id, 'stopped', Date.now());
    const outcome = await turn.finish('complete').then(() => null, (error: unknown) => error);
    await service.relationship.flush();
    const state = await service.relationship.snapshot('gene');
    assert.deepEqual([reply(service, turn).status, state.today.rounds, state.qualityDays, turn.speechMood()],
      ['stopped', 0, [], null]);
    assert.match(String(outcome), /已经结束/u);
  });
});

test('语音已发起结算但尚未落盘：换角色后，旧归档只能停下', async () => {
  await fixture(async service => {
    const group = await service.beginVoiceGroup('voice', '测试语音', 'Gene');
    const leg = await group.beginLeg({
      replyId: 'leg', groupId: 'voice', epoch: 'fixture', kind: 'initial',
      merged: false, inputText: '测试语音', priorUserText: '', fromSeq: 1, throughSeq: 1,
      canonicalUserText: '测试语音', segments: [],
    }, () => {});
    leg.push('这一句已收到。');
    await leg.finish('complete');
    const entered = barrier(), release = barrier();
    const finish = service.memory.finishTurn.bind(service.memory);
    service.memory.finishTurn = async (...args) => {
      entered.open();
      await release.wait;
      return finish(...args);
    };
    const closing = group.settle({ groupId: 'voice', epoch: 'fixture', lastSeq: 1,
      canonicalUserText: '测试语音', status: 'complete', appraisalReplyId: 'leg', unsentSequences: [] });
    await entered.wait;
    const switchToNew = service.context('new', provider, '另一个角色');
    release.open();
    await Promise.all([closing, switchToNew]);
    const old = service.memory.read(group.scope, group.recordId)!.messages.find(m => m.role === 'assistant')!;
    assert.deepEqual([old.status, group.speechMood(), service.currentScope().characterId], ['stopped', null, 'new']);
  });
});

/** A spoken utterance whose closing line waits where a slow disk would hold it. */
async function heldVoice(service: CompanionService) {
  const group = await service.beginVoiceGroup('voice', '测试语音', 'Gene');
  const leg = await group.beginLeg({
    replyId: 'leg', groupId: 'voice', epoch: 'fixture', kind: 'initial',
    merged: false, inputText: '测试语音', priorUserText: '', fromSeq: 1, throughSeq: 1,
    canonicalUserText: '测试语音', segments: [],
  }, () => {});
  leg.push('这一句已收到。');
  await leg.finish('complete');
  const entered = barrier(), release = barrier();
  const finish = service.memory.finishTurn.bind(service.memory);
  service.memory.finishTurn = async (...args) => { entered.open(); await release.wait; return finish(...args); };
  const closing = group.settle({ groupId: 'voice', epoch: 'fixture', lastSeq: 1,
    canonicalUserText: '测试语音', status: 'complete', appraisalReplyId: 'leg', unsentSequences: [] });
  await entered.wait;
  const row = () => service.memory.read(group.scope, group.recordId)!.messages.find(m => m.role === 'assistant')!;
  return { group, closing, release, row };
}

test('语音收尾时被停下：存成停下，不加轮数；没被打扰的照常算一轮', async () => {
  await fixture(async service => {
    const { group, closing, release, row } = await heldVoice(service);
    const stopping = group.finish('stopped');
    release.open();
    await Promise.all([closing, stopping]);
    await service.relationship.flush();
    assert.deepEqual([row().content, row().status, group.speechMood(), (await service.relationship.snapshot('gene')).today.rounds],
      ['这一句已收到。', 'stopped', null, 0]);
  });
  await fixture(async service => {
    const { group, closing, release, row } = await heldVoice(service);
    release.open();
    await closing;
    await group.finish('stopped'); // after the closing line: the reply was complete, and stays it
    await service.relationship.flush();
    assert.deepEqual([row().status, (await service.relationship.snapshot('gene')).today.rounds], ['complete', 1]);
  });
});

test('语音：档已经被别的结算停下，后到的收尾什么都不带来', async () => {
  await fixture(async service => {
    const { group, closing, release, row } = await heldVoice(service);
    const key = [group.scope, group.id, 'stopped', Date.now()] as const;
    await MemoryStore.prototype.finishTurn.call(service.memory, ...key);
    release.open();
    await closing;
    await service.relationship.flush();
    assert.deepEqual([row().status, group.speechMood(), (await service.relationship.snapshot('gene')).today.rounds], ['stopped', null, 0]);
  });
});

test('打字聊天：存成完成以后才来的停止不改它，也不再算第二次', async () => {
  await fixture(async service => {
    const cancel = new AbortController();
    const turn = await service.begin('late-stop', '测试消息', 'Gene', () => {}, { signal: cancel.signal });
    support(turn);
    await turn.finish('complete');
    cancel.abort();
    await turn.finish('stopped');
    assert.equal(await service.memory.finishTurn(turn.scope, turn.id, 'complete', Date.now()), false);
    await service.relationship.flush();
    const state = await service.relationship.snapshot('gene');
    assert.deepEqual([reply(service, turn).status, state.today.rounds, state.qualityDays.length], ['complete', 1, 1]);
  });
});

test('前一个结算已存成完成：后到的完成还是报已经结束，不加分', async () => {
  await fixture(async service => {
    const turn = await service.begin('twice', '测试消息', 'Gene', () => {});
    support(turn);
    await service.memory.finishTurn(turn.scope, turn.id, 'complete', Date.now());
    await assert.rejects(turn.finish('complete'), /已经结束/u);
    await service.relationship.flush();
    assert.equal((await service.relationship.snapshot('gene')).today.rounds, 0);
  });
});

test('换角色发生在打字回复归档等待时：旧档停下，旧角色和新角色都不加分', async () => {
  await fixture(async service => {
    const turn = await service.begin('switch', '测试消息', 'Gene', () => {});
    support(turn);
    const wrote = barrier(), release = barrier(), append = service.memory.appendAssistant.bind(service.memory);
    service.memory.appendAssistant = async (...args) => { const accepted = await append(...args); wrote.open(); await release.wait; return accepted; };
    const closing = turn.finish('complete');
    await wrote.wait;
    const switching = service.context('new', provider, '另一个角色');
    release.open();
    await Promise.all([closing, switching]);
    await service.relationship.flush();
    assert.equal(reply(service, turn).status, 'stopped');
    for (const id of ['gene', 'new']) assert.equal((await service.relationship.snapshot(id)).today.rounds, 0, id);
  });
});

test('收尾的规矩本身：只算一次；停了的不算；写盘失败不算；被撤掉后不能再算完成', () => {
  let live = true;
  const endings: string[] = [], one = new TurnSettlement(() => live, ending => { endings.push(ending); });
  assert.equal(one.count(), false, 'nothing counts before the closing line is written');
  assert.equal(one.ending('complete'), 'complete');
  one.close('complete');
  one.close('stopped');
  assert.deepEqual([one.count(), one.count(), one.standing, endings], [true, false, true, ['complete']]);
  const stopped = new TurnSettlement(() => live);
  live = false;
  assert.deepEqual([stopped.ending('complete'), stopped.ending('error'), stopped.ending('stopped')], ['stopped', 'error', 'stopped']);
  stopped.close('stopped');
  assert.deepEqual([stopped.count(), stopped.standing], [false, false]);
  const revoked = new TurnSettlement(() => true);
  revoked.revoke();
  assert.equal(revoked.ending('complete'), 'stopped');
});

test('拒绝旧 ID 重试时，不撤掉新回复尚未返回的判断', async () => {
  await fixture(async service => {
    const calls: { signal: AbortSignal; release: () => void }[] = [];
    service.setSpeakOnly({ ask: async (_prompt, _system, signal) => {
      const answer = barrier();
      calls.push({ signal, release: answer.open });
      await answer.wait;
      return '{"context":"support","delta":{"O":2},"confidence":0.9,"reason":"测试"}';
    } });
    async function say(id: string) {
      const turn = await service.begin(id, '测试消息', 'Gene', () => {});
      turn.push('delta', '我听着。');
      await turn.finish('complete');
      return turn;
    }
    const old = await say('old');
    calls[0].release();
    assert.equal((await old.speakOnlyJudged!())?.kind, 'judged');
    const fresh = await say('fresh');
    try {
      await assert.rejects(service.begin('old', '重投', 'Gene', () => {}), /已经结束/u);
      await assert.rejects(service.beginVoiceGroup('old', '重投', 'Gene'), /已经结束/u);
      assert.equal(calls[1].signal.aborted, false);
    } finally {
      calls[1].release();
    }
    assert.equal((await fresh.speakOnlyJudged!())?.kind, 'judged');
  });
});

test('同一编号在两位角色各自用一次：档与轮数分别各一，重开后同范围重投仍无新增', async () => {
  await fixture(async (service, directory) => {
    service.stage(['bea']);
    const a = await service.begin('shared', '甲', 'Gene', () => {});
    const b = await service.begin('shared', '乙', 'Bea', () => {}, { characterId: 'bea' });
    support(a);
    support(b);
    await Promise.all([a.finish('complete'), b.finish('complete'), a.finish('complete'), b.finish('complete')]);
    a.push('delta', '迟到');
    b.push('delta', '迟到');
    await service.flush();
    const reopened = new CompanionService(directory, () => {});
    try {
      await reopened.load();
      await reopened.context('gene', provider, '原创测试角色');
      reopened.stage(['bea']);
      for (const turn of [a, b]) {
        await assert.rejects(reopened.begin(turn.id, '重投', '原创角色', () => {},
          { characterId: turn.scope.characterId }), /已经结束/u);
        assert.equal(reopened.memory.list(turn.scope).total, 1);
        assert.equal(reply(reopened, turn).content, '我听着。');
        const state = await reopened.relationship.snapshot(turn.scope.characterId);
        assert.equal(state.today.rounds, 1);
        assert.equal(state.qualityDays.length, 1);
      }
    } finally { await reopened.flush(); }
  });
});

test('模拟进程丢失收尾或奖励：未收尾重开为 interrupted，已完成但未奖励不自动补发', async () => {
  await fixture(async (service, directory) => {
    const scope = service.currentScope();
    // Persist the existing scope's one-time backfill mark before either crash cut.
    await service.relationship.prepare(scope, dayOf => service.memory.chatActivity(scope, dayOf));
    await service.relationship.flush();
    const interrupted = await service.memory.beginTurn(scope, { id: 'unfinished', userText: '中断', at: Date.now() });
    await service.memory.appendAssistant(scope, 'unfinished', '已产生半句', Date.now());
    // Use the real reopen path after dropping the old store. No app-level flush writes a finish.
    const restored = new MemoryStore(directory);
    await restored.load();
    assert.equal(restored.read(scope, interrupted.recordId)!.messages[1].status, 'interrupted');
    assert.equal(await restored.appendAssistant(scope, 'unfinished', '迟到', Date.now()), false);
    await restored.beginTurn(scope, { id: 'unrewarded', userText: '另一轮', at: Date.now() });
    await restored.appendAssistant(scope, 'unrewarded', '已经完整。', Date.now());
    assert.equal(await restored.finishTurn(scope, 'unrewarded', 'complete', Date.now()), true);
    // The journal is complete. Deliberately omit the separate relationship update.
    const reopened = new CompanionService(directory, () => {});
    try {
      await reopened.load();
      await reopened.context('gene', provider, '原创测试角色');
      for (const id of ['unfinished', 'unrewarded'])
        await assert.rejects(reopened.begin(id, '重投', 'Gene', () => {}), /已经结束/u);
      assert.equal((await reopened.relationship.snapshot('gene')).today.rounds, 0);
    } finally { await reopened.flush(); }
  });
});

test('同一角色换连接后重投原编号：两份归档和两次轮数是当前范围定义', async () => {
  await fixture(async service => {
    const a = await service.begin('same-id', '测试消息', 'Gene', () => {});
    support(a);
    await a.finish('complete');
    await service.context('gene', { ...provider, baseUrl: 'https://other-t652.invalid/v1' }, 'Gene');
    const b = await service.begin('same-id', '测试消息', 'Gene', () => {});
    support(b);
    await b.finish('complete');
    assert.notEqual(a.scope.providerScope, b.scope.providerScope);
    assert.notEqual(a.recordId, b.recordId);
    for (const turn of [a, b]) assert.equal(reply(service, turn).content, '我听着。');
    await service.relationship.flush();
    const state = await service.relationship.snapshot('gene');
    assert.equal(state.today.rounds, 2);
    assert.equal(state.qualityDays.length, 1);
  });
});
