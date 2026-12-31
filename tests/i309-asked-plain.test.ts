// I-309: asking her whether she wants to speak, without saying it for her (switch 'asked-plain', docs/claude/2026-12-25-asked-whether-she-speaks.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInnerLoopPrompt, type InnerLoopPromptInput } from '../shared/initiative/inner-loop';
import { askedPlainOn } from '../shared/initiative/asked-plain/knobs';
import { lineWouldBeRead } from '../shared/initiative/asked-plain/words';
import { setEarlyOn, HELD_EARLY } from '../shared/foundation/early-features';
import { slipLine } from '../shared/behaviors/impulse/expression';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';

const day = { asleep: false, drowsy: false, night: false, quiet: false };
const input = (over: Partial<InnerLoopPromptInput> = {}): InnerLoopPromptInput => ({ persona: 'p', mood: 'm', weights: DEFAULT_MOOD_PARAMETERS.weights,
  intensity: DEFAULT_MOOD_PARAMETERS.intensity, localMinute: 14 * 60, minutesSinceInteraction: 90, cue: 'speech', allowSpeech: true, quiet: day, ...over });
const PUSH = ['想找用户说点什么', '这次可以开口', '有点闲', '你想找这个人说点什么'];
const on = { turn: 1, readAloud: true };

test('开着：不念出声时不说会念；松一点的那套也不替她说想开口', () => {
  const quiet = buildInnerLoopPrompt(input({ asked: { turn: 0, readAloud: false } }));
  assert.ok(quiet.includes('这次不念出声，气泡只显示字') && !quiet.includes('用你的声音念出声'));
  const relaxed = buildInnerLoopPrompt(input({ relaxed: true, asked: on }));
  assert.ok(!PUSH.some(said => relaxed.includes(said)) && relaxed.includes('选了以后会发生什么'));
  assert.ok(buildInnerLoopPrompt(input({ relaxed: true })).includes('你想找这个人说点什么'), 'off: as before');
});

test('开着也只动时钟给的、可以说话的那一种；别的时机一字不变', () => {
  const others: Partial<InnerLoopPromptInput>[] = [{ cue: 'motion', allowSpeech: false }, { allowSpeech: false },
    { quiet: { ...day, night: true, quiet: true, restReminder: true } }, { quiet: { ...day, drowsy: true, quiet: true } },
    { play: true, inviteOnly: true }, { touch: '用户刚才点了你一下。' }, { noticed: '用户刚回来。' }, { moment: '用户刚回来。' }, { give: '你想递一杯茶。' }];
  for (const over of others) for (const relaxed of [false, true]) {
    assert.equal(buildInnerLoopPrompt(input({ ...over, relaxed, asked: on })), buildInnerLoopPrompt(input({ ...over, relaxed })), JSON.stringify(over));
  }
});

test('开着：邀请、举手、话头照样在', () => {
  const full = buildInnerLoopPrompt(input({ play: true, reach: '可以把手举起来', asked: on, topic: '话头：此刻。' }));
  assert.match(full, /可选：look（看用户一眼）、motion（一个小动作）、none（这次不做）、speak（说一句话）、invite（邀请用户玩猜拳）、reach/u);
  assert.ok(full.includes('"action":"invite"') && full.includes('话头：此刻。'));
});

test('接线那头：开关给的朗读事实和轮到谁排头；开关关着或读不到就是原样', () => {
  const sources = (over: Partial<InnerLoopContextSources>): InnerLoopContextSources => ({ now: () => 0, persona: () => 'p', language: () => '', mood: () => 'm',
    parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => null, localMinute: () => 14 * 60, profileEnabled: () => false, profilePoints: () => '',
    audioReading: () => false, ambientText: () => '', ...over });
  const claim = { id: 'c', kind: 'speech' as const, at: 0, characterId: 'one' };
  const make = (over: Partial<InnerLoopContextSources>) => innerLoopPrompt(sources(over), claim as never, true, day);
  const off = make({});
  assert.equal(make({ asked: () => null }), off);
  assert.equal(make({ asked: () => { throw Error('x'); } }), off);
  assert.match(make({ asked: () => ({ readAloud: true }), random: () => 0.6 }), /可选：motion（一个小动作）、none（这次不做）、speak（说一句话）、look（看用户一眼）。/u);
  assert.ok(make({ asked: () => ({ readAloud: false }), random: () => 0 }).includes('这次不念出声'));
  // The slip that says she wants to find the user is not passed on; other slips are, and with the switch off all are.
  const slip = (kind: 'deny' | 'distracted', over: Partial<InnerLoopContextSources> = {}) => make({ expression: () => ({ topic: null, slip: kind, openings: [] }), ...over });
  const plain = { asked: () => ({ readAloud: true }) };
  assert.ok(!slip('deny', plain).includes(slipLine('deny')) && slip('distracted', plain).includes(slipLine('distracted')));
  assert.ok(slip('deny').includes(slipLine('deny')), 'off: as before');
  // An English card keeps its one language line at the very end.
  assert.match(make({ asked: () => ({ readAloud: true }), cardLanguage: () => 'en' }), /only the words you speak are English\.$/u);
});

test('选了开口会不会念出声：和念气泡的条件一样', () => {
  assert.equal(lineWouldBeRead({ enabled: true, volume: 0.8 }, 'here'), true);
  assert.equal(lineWouldBeRead({ enabled: true, volume: 0.8 }, undefined), true);
  assert.equal(lineWouldBeRead({ enabled: true, volume: 0.8 }, 'meeting'), false);
  assert.equal(lineWouldBeRead({ enabled: false, volume: 0.8 }, 'here'), false);
  assert.equal(lineWouldBeRead({ enabled: true, volume: 0 }, 'here'), false);
});

test('旋钮默认关着；在早开名单上，只有用户自己的开发版会打开', () => {
  assert.equal(askedPlainOn(), false);
  assert.ok(!HELD_EARLY.has('asked-plain')); // open in the edition the user lives with since 2026-12-25
  setEarlyOn(['asked-plain']);
  try { assert.equal(askedPlainOn(), true); } finally { setEarlyOn([]); }
});
