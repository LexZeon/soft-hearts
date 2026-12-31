// Only the user's own words say the user is there (electron/brain/companion.ts userAt): a visitor's, typed or spoken, move her mood and nothing
// else. And with nobody speaking to her the judgment is exactly the keyboard and mouse's. Every word is made up.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { PresenceJudge, backSentence } from '../shared/behaviors/user-activity/presence';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const provider = { kind: 'claude' as const, baseUrl: 'https://presence.invalid/v1', model: 'fixture' };
const MIN = 60_000, T0 = Date.UTC(2026, 10, 10, 2);

test('the time of the user\'s own words: a visitor\'s typed or spoken turn leaves it alone', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'presence-user-')), service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', provider, '原创测试角色');
    const typed = async (id: string, speaker?: 'visitor') => { const turn = await service.begin(id, '我们接着聊吧', 'Gene', () => {}, speaker ? { speaker } : {}); turn.push('delta', '好呀。'); await turn.finish('complete'); };
    const spoken = async (id: string, speaker?: 'visitor') => {
      const group = await service.beginVoiceGroup(id, '我们接着聊吧', 'Gene', speaker ? { speaker } : {});
      const leg = await group.beginLeg({ replyId: `${id}-leg`, groupId: id, epoch: 'fixture', kind: 'initial', merged: false, inputText: '我们接着聊吧', priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: '我们接着聊吧', segments: [] }, () => {});
      leg.push('好呀。'); await leg.finish('complete');
      await group.settle({ groupId: id, epoch: 'fixture', lastSeq: 1, canonicalUserText: '我们接着聊吧', status: 'complete', appraisalReplyId: `${id}-leg`, unsentSequences: [] });
    };
    await typed('other', 'visitor');
    assert.equal(service.userAt, null, 'typed by a visitor');
    await spoken('spoken-other', 'visitor');
    assert.equal(service.userAt, null, 'said by a visitor');
    await typed('mine');
    const mine = service.userAt;
    assert.ok(typeof mine === 'number');
    service.userAt = 1;
    await spoken('spoken-mine');
    assert.ok((service.userAt as number) >= mine, 'said by the user');
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('nobody has spoken to her: the judgment is the same as without the time, whatever happens', () => {
  let s = 41; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  for (let run = 0; run < 200; run++) {
    const plain = new PresenceJudge(), told = new PresenceJudge();
    let now = T0, idle = 0;
    for (let step = 0; step < 120; step++) {
      const jump = Math.floor(rnd() * 200);
      now += jump * 1000; idle = rnd() < 0.2 ? Math.floor(rnd() * jump) : idle + jump;
      const sample = { now, idleSeconds: rnd() < 0.05 ? null : idle, locked: rnd() < 0.05, asleep: rnd() < 0.03, windowFocused: false };
      const person = rnd() < 0.2 ? rnd() < 0.5 : null;
      plain.tick(sample, person); told.tick(sample, person, false, null);
      const context = { switchOn: true, lastInteractionAt: null, activity: null, person, screenOn: rnd() < 0.3 };
      assert.deepEqual(told.judge(now, context), plain.judge(now, context), `run ${run} step ${step}`);
    }
  }
});

test('talking counts, but not while the camera sees nobody, and a locked computer comes first', () => {
  const at = (person: boolean | null, locked = false) => {
    const judge = new PresenceJudge(), now = T0 + 20 * MIN;
    judge.tick({ now, idleSeconds: 20 * 60, locked, asleep: false, windowFocused: false }, person, false, now - 30_000);
    return judge.judge(now, { switchOn: true, lastInteractionAt: now - 30_000, activity: null, person }).presence;
  };
  assert.deepEqual([at(null), at(true), at(false), at(null, true)], ['idle', 'idle', 'away', 'away']);
});

test('back by speaking to her: the line does not claim the keyboard was touched', () => {
  const judge = new PresenceJudge(), tick = (minute: number, talked: number | null) => judge.tick({ now: T0 + minute * MIN, idleSeconds: minute * 60, locked: false, asleep: false, windowFocused: false }, null, false, talked);
  tick(0, null); tick(40, null); tick(41, T0 + 41 * MIN);
  const view = judge.judge(T0 + 41 * MIN, { switchOn: true, lastInteractionAt: T0 + 41 * MIN, activity: null });
  assert.equal(view.presence, 'back');
  assert.equal(backSentence(view), '用户有约 41 分钟没碰键盘和鼠标，刚又理你了。');
});
