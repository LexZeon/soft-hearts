// DeepSeek c608 (review of one wrist, one owner, round 2): 2.1 a wait that moves from a hand to her words was told `after-hand`;
// 2.2 a wave whose clip loads past its cue's life never answered (the host only timed out). Their repros, as tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';
import type { HandTarget, HandTargets } from '../src/unbound/arm-reach-types';
import { TurnHands } from '../src/unbound/window-mode/window-turn-hands';
import { turnHandsRun } from './helpers/turn-hands-run';

const WAVE = HER_ACTION_SPECS['hello-wave'];
const hand = (pose: HandTarget['pose'], over: Partial<HandTarget> = {}): HandTarget => ({ pose, weight: 1, wave: 0, ...over });
const right = (target: HandTarget | null): HandTargets => ({ left: null, right: target });
const cue = (id: string, turn: string): HerActionCue => ({ id, action: 'hello-wave', at: 0, expiresAt: 8000, turn });

test('DeepSeek c608 2.1: a wait that moves from a hand to her words resumes as words', () => {
  let now = 0, drawn = true, wordsHeld = false;
  const turns = new TurnHands({ scope: () => 'her\u0000token', actionLive: () => false, now: () => now, armsDrawn: () => drawn });
  turns.wordsHeld = turn => turn === 'reply-b' && wordsHeld;
  const resumed: string[] = [];
  const frame = (t: number, h: HandTargets | null, arms: boolean) => { now = t; drawn = arms; turns.settle(); turns.tick(t, true, false); return turns.gate(h); };
  turns.beat('reply-a', true);
  frame(0, right(hand('cheek')), true); frame(33, right(hand('cheek')), true);
  assert.equal(turns.held(cue('cue-b', 'reply-b'), WAVE, 40, 40, (_ms, what) => resumed.push(what), () => {}), true, 'held on reply A\'s hand first');
  turns.beginning('reply-b'); wordsHeld = true; turns.released('cancelled');
  frame(1000, right(hand('cheek')), true);
  frame(1033, right(null), false);
  frame(1066, right(null), false);
  assert.deepEqual(resumed, [], 'words still held: not resumed');
  wordsHeld = false;
  frame(2000, right(null), false);
  assert.deepEqual(resumed, ['words'], 'what it waited for last was her words');
});

test('DeepSeek c608 2.2: a wave whose clip loads past its cue\'s life answers busy once (the host never waits for nothing)', async () => {
  const r = await turnHandsRun({ fps: 30, beat: 'hand-cheek', waveAt: 0.4, beatTurn: 'reply-a', waveTurn: 'reply-a', cueLifeMs: 8000, loadFrames: 180, seconds: 12 });
  assert.equal(r.waveFrom, 0, 'the clip came back after the cue expired: it never wrote');
  assert.equal(r.reports.length, 1, 'one answer');
  assert.equal(r.reports[0].status, 'busy');
  assert.equal(r.reports[0].how, 'timeout');
  assert.ok(r.reports[0].f <= Math.ceil((0.4 + 8) * 30) + 1, `answered when its life ran out (F${r.reports[0].f}), not when the load came back`);
});
