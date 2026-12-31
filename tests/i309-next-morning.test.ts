// I-309: the user left and came back, and what she reads of it (docs/claude/2026-12-25-the-next-morning.md). Fake clock, fake input, made-up lines, no model.
import assert from 'node:assert/strict';
import test from 'node:test';
import { at, MIN, morningRig, SEC } from './helpers/i309-morning-rig';
import { PresenceJudge, backSentence } from '../shared/behaviors/user-activity/presence';
import { firstToday } from '../shared/behaviors/moments/recognise';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';
import { awayLine } from '../shared/initiative/asked-plain/words';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

const CLOCK = '是应用在问你现在要不要做点什么', FIRST = '这是你们今天第一次见';
const STAY = '陪我待会儿，不用说话。';

test('整个早上：回来那一刻问她一次（今天第一次见），之后时钟每次问她都写着几点离开、几点回来；用户又和她说了话就不写了', async () => {
  const r = await morningRig({ start: at(14, 23, 29), seed: 7919, plain: true, kept: true });
  try {
    await r.say(STAY); await r.until(at(14, 23, 40), true, 5 * SEC);
    r.lock(); await r.until(at(15, 8, 50), false, 30 * SEC); r.unlock();
    assert.equal(r.asked.length, 0, 'nobody asks her while the user is away');
    await r.until(at(15, 8, 50) + 5 * SEC, true);
    assert.equal(r.asked.length, 1); assert.ok(r.asked[0]!.prompt.includes(FIRST) && r.asked[0]!.prompt.includes(`「${STAY}」`));
    await r.until(at(15, 10, 20), true, 5 * SEC);
    const clock = r.asked.filter(one => one.prompt.includes(CLOCK));
    assert.ok(clock.length >= 1, 'the clock asked her at least once by 10:20');
    for (const one of clock) assert.ok(one.prompt.includes('用户昨天 23:40 离开电脑，今天 08:50 回来。'), new Date(one.at).toString());
    await r.say('早。', false);
    const before = r.asked.length; await r.until(at(15, 13, 0), true, 5 * SEC);
    const later = r.asked.slice(before).filter(one => one.prompt.includes(CLOCK));
    assert.ok(later.length >= 1); for (const one of later) assert.ok(!one.prompt.includes('离开电脑'));
  } finally { await r.close(); }
});

test('不知道就不写：「知道你是不是在忙」关着、刚重启、只离开十分钟、还没回来；锁屏前后各是哪一刻', async () => {
  const off = await morningRig({ start: at(15, 8, 0), followed: false });
  try { off.lock(); await off.until(at(15, 8, 45), false, 20 * SEC); off.unlock(); await off.until(at(15, 8, 46), true); assert.equal(off.activity.awayStretch(), null); } finally { await off.close(); }
  const r = await morningRig({ start: at(15, 8, 0) });
  try {
    await r.until(at(15, 8, 5), true, 5 * SEC); assert.equal(r.activity.awayStretch(), null, 'just started: nothing known');
    r.lock(); await r.until(at(15, 8, 15), false, 5 * SEC); r.unlock(); await r.until(at(15, 8, 16), true); assert.equal(r.activity.awayStretch(), null, 'ten minutes are not told');
    await r.until(at(15, 9, 0), false, 5 * SEC); assert.equal(r.activity.awayStretch(), null, 'not back yet');
    await r.until(at(15, 9, 1), true);
    assert.deepEqual(r.activity.awayStretch(), { from: at(15, 8, 16), to: at(15, 9, 0) + SEC, shut: false });
    r.lock(); await r.until(at(15, 9, 7), false, 5 * SEC); r.unlock(); await r.until(at(15, 9, 8), true);
    assert.equal(r.activity.awayStretch()?.from, at(15, 8, 16), 'a short one later does not take its place');
    r.activity.setEnabled(false); assert.equal(r.activity.awayStretch(), null);
    r.activity.setEnabled(true); assert.equal(r.activity.awayStretch(), null, 'switched off, it was forgotten');
  } finally { await r.close(); }
});

test('电脑睡过去的那一晚也算离开：睡之前没来得及再看一眼，或者醒来才知道睡过', async () => {
  for (const noticed of [true, false]) {
    const r = await morningRig({ start: at(14, 23, 39) });
    try {
      await r.until(at(14, 23, 40), true); r.sleep(at(15, 8, 50), noticed); await r.until(at(15, 8, 51), true);
      assert.deepEqual(r.activity.awayStretch(), { from: at(14, 23, 40), to: at(15, 8, 50) + SEC, shut: true }, String(noticed));
    } finally { await r.close(); }
  }
});

test('那句话：锁着或睡着才说离开；只是没人碰，就只说没碰；说过话以后、时间不对，都不写', () => {
  const now = at(15, 9, 0), night = { from: at(14, 23, 40), to: at(15, 8, 50) }, said = at(14, 14, 0);
  assert.equal(awayLine({ ...night, shut: true }, said, now), '用户昨天 23:40 离开电脑，今天 08:50 回来。');
  assert.equal(awayLine({ ...night, shut: false }, said, now), '用户从昨天 23:40 起没有碰过键盘和鼠标，今天 08:50 又碰了。');
  assert.equal(awayLine({ ...night, shut: true }, at(15, 8, 55), now), '');
  assert.equal(awayLine({ ...night, shut: true }, null, now) !== '', true);
  assert.equal(awayLine({ ...night, shut: true }, said, at(15, 8, 0)), '', 'the clock went back');
  assert.equal(awayLine(null, said, now), '');
  // A stretch that began still and was locked later is one the computer was locked in; the next one starts afresh.
  const judge = new PresenceJudge(), tick = (minute: number, idle: number, locked = false) => judge.tick({ now: minute * MIN, idleSeconds: idle * 60, locked, asleep: false, windowFocused: false });
  tick(0, 0); tick(10, 10); tick(40, 40, true); tick(41, 0); assert.deepEqual(judge.away(41 * MIN), { from: 0, to: 41 * MIN, shut: true });
  tick(80, 39); tick(81, 0); assert.deepEqual(judge.away(81 * MIN), { from: 41 * MIN, to: 81 * MIN, shut: false });
});

test('只写进应用自己来问的那一次，开关关着一个字不多；坐在电脑前的不是用户时也不写', () => {
  const now = at(15, 9, 0), sources = (over: Partial<InnerLoopContextSources>): InnerLoopContextSources => ({ now: () => now, persona: () => 'p', language: () => '', mood: () => 'm',
    parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => at(14, 14, 0), localMinute: () => 540, random: () => 0, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '',
    awayStretch: () => ({ from: at(14, 23, 40), to: at(15, 8, 50), shut: true }), ...over });
  const make = (over: Partial<InnerLoopContextSources>, focus?: 'touch' | 'moment') => innerLoopPrompt(sources(over), { id: 'c', kind: 'speech', at: now, characterId: 'one' } as never, true, { asleep: false, drowsy: false, night: false, quiet: false }, null, false, focus);
  const asked = () => ({ readAloud: true }), told = (text: string) => text.includes('今天 08:50 回来');
  assert.ok(told(make({ asked })));
  assert.ok(!told(make({})) && make({}) === make({ awayStretch: undefined }), 'switch off');
  assert.ok(!told(make({ asked, touch: () => '用户刚才点了你一下。' }, 'touch')) && !told(make({ asked, visitor: () => true })));
  assert.equal(make({ asked, awayStretch: () => { throw Error('x'); } }), make({ asked, awayStretch: () => null }));
});

test('离开很久：分钟数照实写，不停在 999；没互动过、或只知道上次互动，不说「离上次见」', () => {
  assert.equal(backSentence({ presence: 'back', awayMinutes: 3000 }), '用户离开电脑约 3000 分钟，刚回来。');
  const base = { active: true, now: at(15, 9, 0), weekday: 2, lastNight: 'x', nights: {}, bedMinute: 30 };
  const line = (over: Partial<Parameters<typeof firstToday>[0]>) => momentPromptLine({ kind: 'first-today', facts: firstToday({ ...base, back: null, lastInteractionAt: null, ...over })! });
  assert.equal(line({}), '这是你们今天第一次见。', 'never met: no made-up hours');
  assert.equal(line({ lastInteractionAt: at(14, 14, 0) }), '这是你们今天第一次见。', 'the last talk is not the last time she saw the user');
  assert.equal(line({ back: 550 }), '这是你们今天第一次见，离上次见约 9 小时。');
});
