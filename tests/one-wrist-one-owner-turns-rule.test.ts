// One wrist, one owner, third round (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮): replies in the host's order and her actions of
// older replies still on their way (src/unbound/window-mode/window-turn-order.ts, window-turn-hands.ts). Pure: a fake clock and scope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';
import type { HandTarget, HandTargets } from '../src/unbound/arm-reach-types';
import { TurnHands } from '../src/unbound/window-mode/window-turn-hands';
import { TurnOrder } from '../src/unbound/window-mode/window-turn-order';

const WAVE = HER_ACTION_SPECS['hello-wave'];
const hand = (pose: HandTarget['pose'], over: Partial<HandTarget> = {}): HandTarget => ({ pose, weight: 1, wave: 0, ...over });
const right = (target: HandTarget | null): HandTargets => ({ left: null, right: target });
const cue = (id: string, turn: string): HerActionCue => ({ id, action: 'hello-wave', at: 0, expiresAt: 8000, turn });

function order() {
  let now = 0, scope = 'her\u0000t1';
  const o = new TurnOrder({ scope: () => scope, now: () => now });
  const answers: string[] = [];
  const admit = (id: string, turn: string) => o.admit(id, turn, ms => answers.push(`${id}:${ms}`));
  return { o, answers, admit, at: (t: number) => { now = t; }, scope: (s: string) => { scope = s; } };
}

test('a newer reply withdraws an older reply\'s action still on its way, once, and spares its own', () => {
  const w = order();
  w.o.see('A');
  w.at(100); assert.equal(w.admit('wave-a', 'A'), 'open');
  w.at(4100); assert.equal(w.o.see('B'), true);
  assert.deepEqual(w.answers, ['wave-a:4000'], 'answered once, with how long it was on its way');
  assert.equal(w.o.withdrawn('wave-a'), true);
  w.o.close('wave-a');
  assert.equal(w.o.withdrawn('wave-a'), true, 'its run coming back from a load still finds it withdrawn');
  assert.equal(w.admit('wave-b', 'B'), 'open');
  w.o.see('B'); w.o.withdrawExcept('B');
  assert.deepEqual(w.answers, ['wave-a:4000'], 'the newest reply\'s own action is not withdrawn');
});

test('a late piece of an older reply changes nothing; a late cue naming it is old', () => {
  const w = order();
  w.o.see('A'); w.o.see('B');
  assert.equal(w.admit('wave-b', 'B'), 'open');
  assert.equal(w.o.see('A'), false, 'A gave way before: not the newest again');
  assert.equal(w.o.newest?.turn, 'B');
  assert.deepEqual(w.answers, [], 'B\'s action is not withdrawn by A\'s late piece');
  assert.equal(w.admit('wave-a', 'A'), 'old', 'A\'s late cue never starts');
});

test('a cue naming a reply this stage never saw begin is open but never the newest (it may be an older reply: Codex T-1851)', () => {
  const w = order();
  w.o.see('A');
  assert.equal(w.admit('wave-a', 'A'), 'open');
  assert.equal(w.admit('wave-x', 'X'), 'open', 'X is on its way');
  assert.deepEqual(w.answers, [], 'X withdrew nothing: A\'s action goes on');
  assert.equal(w.o.newest?.turn, 'A');
  assert.equal(w.o.see('X'), true, 'X begins after all (its first piece came late)');
  assert.deepEqual(w.answers, ['wave-a:0'], 'X spares its own cue and withdraws A\'s');
  w.o.see('B');
  assert.deepEqual(w.answers, ['wave-a:0', 'wave-x:0'], 'and the next reply withdraws X\'s');
});

test('another conversation: the older scope\'s action is withdrawn by the next reply seen there', () => {
  const w = order();
  w.o.see('A'); w.admit('wave-a', 'A');
  w.scope('her\u0000t2');
  assert.equal(w.o.newest, null, 'nothing seen in this scope yet');
  // Round 3D (Codex T-1962): a reply's id is the host's request id, never the same in two conversations: A is the other scope's reply. Its
  // late piece here changes nothing and its late cue is old (the window withdraws the moved-away scope's actions itself: TurnHands.left).
  assert.equal(w.o.see('A'), false);
  assert.equal(w.o.newest, null);
  assert.deepEqual(w.answers, []);
  w.o.see('B'); // this conversation's first reply
  assert.deepEqual(w.answers, ['wave-a:0']);
});

test('a closed action (its clip took her body) is never withdrawn', () => {
  const w = order();
  w.o.see('A'); w.admit('wave-a', 'A'); w.o.close('wave-a');
  w.o.see('B');
  assert.deepEqual(w.answers, []);
  assert.deepEqual(w.o.pending, []);
});

function hands() {
  let now = 0, drawn = true;
  const turns = new TurnHands({ scope: () => 'her\u0000t1', actionLive: () => false, now: () => now, armsDrawn: () => drawn });
  const frame = (t: number, h: HandTargets | null, arms = drawn) => { now = t; drawn = arms; turns.settle(); turns.tick(t, true, false); return turns.gate(h); };
  return { turns, frame, at: (t: number) => { now = t; } };
}

test('turn(): the waiting action of the older reply is answered (its wait dropped), the hands its beats put up come down for whoever needs them', () => {
  const { turns, frame, at } = hands();
  turns.turn('A'); turns.beat('A', true);
  frame(0, right(hand('cheek'))); frame(33, right(hand('cheek')));
  const told: string[] = [];
  assert.equal(turns.admit('wave-a', 'A', ms => told.push(`withdrawn ${ms}`)), 'open');
  assert.equal(turns.held(cue('wave-a', 'A'), WAVE, 40, 40, () => told.push('resumed'), how => told.push(`busy ${how?.how}`)), true);
  at(1000); turns.turn('B');
  assert.deepEqual(told, ['busy dropped', 'withdrawn 967'], 'the wait answers (the stage keeps the first answer only), and the ticket is withdrawn');
  assert.equal(turns.waiting, false);
  assert.equal(turns.withdrawn('wave-a'), true);
  turns.turn('A'); // A's late piece: nothing
  assert.equal(turns.order.newest?.turn, 'B');
});

test('released(cancelled): a stop withdraws every action on its way; full screen\'s beginning spares the reply that begins', () => {
  const a = hands();
  const told: string[] = [];
  a.turns.turn('A'); a.turns.admit('wave-a', 'A', () => told.push('a'));
  a.turns.released('cancelled');
  assert.deepEqual(told, ['a'], 'a stop: withdrawn');
  const b = hands();
  b.turns.turn('A'); b.turns.admit('wave-b', 'B', () => told.push('b')); // B's cue came before its first piece
  b.turns.beginning('B'); b.turns.released('cancelled'); // the player begins B, then drops the old reply's waiting things
  assert.deepEqual(told, ['a'], 'B\'s own action is spared');
});

test('admit of an old reply is \'old\' (the caller answers it busy and it never starts)', () => {
  const { turns } = hands();
  turns.turn('A'); turns.turn('B');
  assert.equal(turns.admit('wave-a', 'A', () => assert.fail('the caller answers an old one itself')), 'old');
});
