/**
 * One wrist, one owner (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1734, T-1736, T-1738, T-1762, T-1763, T-1764, T-1766): the
 * registry alone (src/unbound/window-mode/window-turn-hands.ts), no model, a fake clock and a fake arm layer ("draws a hand" or not). Who keeps
 * a hand, when a hand is down, when an old reply's hand is brought down, how long her action waits and what it is answered at the wait's edge, what is left out,
 * and that an action moving no hand goes through untouched (the same object, so the frame is exactly as before). An action naming no reply:
 * tests/review-c627-one-hand.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_KNOBS, HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';
import type { HandPose, HandTarget, HandTargets } from '../src/unbound/arm-reach-types';
import { LOWER_DOWN_MS, TurnHands, actionHands, sameTurn, type TurnHand } from '../src/unbound/window-mode/window-turn-hands';
import { WAIT_LOAD_MARGIN_MS } from '../src/unbound/window-mode/window-her-wait';

const WAVE = HER_ACTION_SPECS['hello-wave'];
const hand = (pose: HandTarget['pose'], over: Partial<HandTarget> = {}): HandTarget => ({ pose, weight: 1, wave: 0, ...over });
const right = (target: HandTarget | null): HandTargets => ({ left: null, right: target });
const cueOf = (over: Partial<HerActionCue> = {}): HerActionCue => ({ id: 'c1', action: 'hello-wave', at: 0, expiresAt: 8000, turn: 'reply-a', ...over });

/** The registry with a fake stage: its clock, whether the arm layer still draws a hand, what it can carry. */
function rig(options: { can?: (side: TurnHand, pose: HandPose) => boolean } = {}) {
  let live: string | null = null, scopeNow = 'her\u0000token', now = 0, drawn = false;
  const turns = new TurnHands({ scope: () => scopeNow, actionLive: id => id === live, now: () => now, armsDrawn: () => drawn, ...(options.can ? { canDraw: options.can } : {}) });
  const log: string[] = [];
  const ask = (cue: HerActionCue, arrived = now) => turns.held(cue, WAVE, arrived, now, (ms, what) => log.push(`resume ${ms} ${what}`),
    (how, what) => log.push(how ? `busy ${how.how} ${how.waitedMs} ${what}` : `busy now ${what}`));
  /** One stage frame at `t`: the registry settles (motions.frame), the waiting action ticks, the beats' hands pass the gate. */
  const frame = (t: number, hands: HandTargets | null, arms = drawn) => { now = t; drawn = arms; turns.settle(); turns.tick(t, true, false); return turns.gate(hands); };
  return { turns, log, ask, frame, setLive: (id: string | null) => { live = id; }, setScope: (s: string) => { scopeNow = s; }, at: (t: number) => { now = t; } };
}

test('the hands an action moves come from its required wrists; a head or face action moves none', () => {
  assert.deepEqual(actionHands(WAVE), ['right']);
  assert.deepEqual(actionHands(HER_ACTION_SPECS['cover-face']), ['left', 'right']);
  assert.deepEqual(actionHands(HER_ACTION_SPECS.nod), []);
  assert.deepEqual(actionHands(HER_ACTION_SPECS.wink), []);
  assert.equal(sameTurn({ turn: 'a', scope: 's' }, { turn: 'a', scope: 's' }), true);
  assert.equal(sameTurn({ turn: 'a', scope: 's' }, { turn: 'a', scope: 't' }), false, 'the same id in another character or conversation is another reply');
  assert.equal(sameTurn(null, { turn: 'a', scope: 's' }), false);
});

test('same reply, beat first: the action waits while the beat drives and while its hand comes down its own way; it starts once nothing is drawn', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  const up = right(hand('cheek', { offset: { x: 0.01, y: 0, z: 0 } }));
  assert.equal(r.frame(0, up), up, 'nothing of the beat is left out');
  r.frame(33, up, true);
  assert.equal(r.ask(cueOf(), 400), true, 'held');
  for (let t = 433; t < 1400; t += 33) assert.equal(r.frame(t, up, true), up, 'the beat keeps its hand: never cut short');
  assert.deepEqual(r.log, []);
  // The beat's own request comes down (weight 0 for its last half second), then ends: every frame passes as it is (its own ease down).
  const done = right(hand('cheek', { weight: 0, offset: { x: 0.01, y: 0, z: 0 } }));
  for (const t of [1400, 1433, 1466]) assert.equal(r.frame(t, done, true), done, 'its way down is exactly the beat\'s own');
  for (let t = 1500; t < 3800; t += 33) assert.equal(r.frame(t, right(null), true)?.right ?? null, null);
  assert.deepEqual(r.log, [], 'still drawn (coming down): the action still waits, so the clip never writes a wrist the arm layer writes');
  r.frame(3833, right(null), false);
  assert.deepEqual(r.log, ['resume 3433 hand'], 'down: it starts, answered as waiting for the hand');
});

test('an action that arrives while the hand is already coming down waits for that only, and changes nothing of it', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  r.frame(0, right(hand('vsign')), true);
  const done = right(hand('vsign', { weight: 0 }));
  r.frame(33, done, true); // the beat let it come down (its own 1 Hz ease)
  assert.equal(r.ask(cueOf(), 40), true, 'the arm layer still draws it: not down yet');
  assert.equal(r.frame(66, done, true), done, 'nothing let go, nothing left out');
  assert.equal(r.frame(100, right(null), true)!.right, null);
  r.frame(133, right(null), true); assert.deepEqual(r.log, []);
  r.frame(166, right(null), false); assert.deepEqual(r.log, ['resume 126 hand']);
});

test('another reply: after a new reply began, its action takes the hand over by leaving the old reply\'s request out (it comes down from where it is)', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  const up = right(hand('cheek'));
  r.frame(0, up, true); r.frame(33, up, true);
  r.turns.released('new'); r.turns.beat('reply-b', true);
  assert.equal(r.ask(cueOf({ turn: 'reply-b' }), 40), true, 'the old hand is up: it waits');
  assert.equal(r.frame(66, up, true)!.right, null, 'the old beat still asks, but its reply gave way: its request is out from now, never at a let-go\'s speed');
  assert.equal(r.frame(100, up, true)!.right, null, 'and stays out');
  r.frame(133, up, true); assert.deepEqual(r.log, [], 'still coming down');
  r.frame(166, up, false); assert.deepEqual(r.log, ['resume 126 hand']);
  // Without a new reply, an older reply's action (late) meeting this reply's beat waits for the beat instead (the hand's owner keeps it).
  const q = rig();
  q.turns.beat('reply-b', true); q.frame(0, up, true); q.frame(33, up, true);
  assert.equal(q.ask(cueOf({ turn: 'reply-a' }), 40), true);
  assert.equal(q.frame(66, up, true), up, 'not left out: the beat of the reply on screen keeps its hand');
  // Another character or conversation: the old hand comes down at once too.
  const s = rig();
  s.turns.beat('reply-a', true); s.frame(0, up, true); s.frame(33, up, true);
  s.setScope('her\u0000another');
  assert.equal(s.ask(cueOf(), 40), true);
  assert.equal(s.frame(66, up, true)!.right, null);
});

test('the action holds the hand first: a beat\'s request on that hand is left out until it ends, whatever its reply; its other hand goes on', () => {
  for (const beatTurn of ['reply-a', 'reply-b', undefined]) {
    const r = rig();
    r.turns.beat('reply-a', true);
    r.turns.began(cueOf(), WAVE); r.setLive('c1');
    if (beatTurn) r.turns.beat(beatTurn, true);
    const both: HandTargets = { left: hand('cheek'), right: hand('vsign') };
    const out = r.frame(0, both)!;
    assert.equal(out.right, null, `${beatTurn}: the waving hand is left out`);
    assert.equal(out.left, both.left, 'the other hand is not the action\'s');
    assert.deepEqual(r.turns.dropped, [{ turn: 'reply-a', side: 'right', pose: 'vsign' }]);
    r.setLive(null);
    assert.equal(r.frame(33, right(hand('vsign')))!.right, null, 'the same request stays out after the action ends: never started late');
    r.frame(66, right(null));
    const next = right(hand('cheek'));
    assert.equal(r.frame(100, next), next, 'the next request is the beat\'s own again');
  }
});

test('a face or head action: nothing waits, nothing is let go or left out (the same object back)', () => {
  for (const [variant, spec] of [['face-action', HER_ACTION_SPECS.wink], ['head-action', HER_ACTION_SPECS.nod]] as const) {
    const r = rig();
    r.turns.beat('reply-a', true);
    const up = right(hand('cheek'));
    r.frame(0, up, true);
    const cue = cueOf();
    assert.equal(r.turns.held(cue, spec, 0, 0, () => {}, () => {}), false, variant);
    r.turns.began(cue, spec); r.setLive('c1');
    assert.equal(r.frame(33, up, true), up, `${variant}: the beat's hand is not touched`);
    const again = right(hand('vsign'));
    r.frame(66, right(null), true);
    assert.equal(r.frame(100, again, true), again);
    assert.deepEqual(r.turns.dropped, [], variant);
  }
});

test('a hand the arm layer cannot carry on this model holds nothing: the action starts at once (a one-armed rig, a hand without fingers)', () => {
  const r = rig({ can: (side, pose) => !(side === 'right' && pose === 'cheek') });
  r.turns.beat('reply-a', true);
  const up = right(hand('cheek'));
  assert.equal(r.frame(0, up), up);
  assert.equal(r.ask(cueOf(), 10), false, 'never drawn: it does not hold the hand');
  const v = rig({ can: () => true }); v.turns.beat('reply-a', true); v.frame(0, up, true);
  assert.equal(v.ask(cueOf(), 10), true, 'the same request on a hand that can carry it holds it');
});

test('her other hand still drawn (so "nothing drawn" cannot say): a hand counts as down LOWER_DOWN_MS after its beat stopped driving it', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  r.frame(0, right(hand('cheek')), true);
  r.frame(33, right(hand('cheek', { weight: 0 })), true); // stops driving here
  assert.equal(r.ask(cueOf(), 40), true);
  r.frame(33 + LOWER_DOWN_MS - 1, right(null), true); assert.deepEqual(r.log, []);
  r.frame(33 + LOWER_DOWN_MS, right(null), true);
  assert.deepEqual(r.log, [`resume ${33 + LOWER_DOWN_MS - 40} hand`]);
  assert.ok(LOWER_DOWN_MS < HER_ACTION_KNOBS.turnHandWaitMs, 'the bound itself fits in one wait');
});

test('her beats\' player stopped (full screen gives way, no gate called): its requests drive nothing; the hand is down once nothing is drawn', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  r.frame(0, right(hand('cheek')), true);
  r.at(33); r.turns.settle(); r.turns.settle(); // two frames without a gate
  assert.equal(r.ask(cueOf(), 40), true, 'still drawn: not down');
  r.at(66); r.turns.settle(); r.turns.tick(66, true, false);
  r.at(100); r.turns.settle(); r.turns.tick(100, true, false); assert.deepEqual(r.log, []);
  const s = rig(); s.turns.beat('reply-a', true); s.frame(0, right(hand('cheek')), true);
  s.at(33); s.turns.settle(); s.at(66); s.turns.settle();
  s.frame(100, null, false);
  assert.equal(s.ask(cueOf(), 110), false, 'down: free');
});

test('full screen: an action waits for its reply\'s words held back by the opening, and is answered as such', () => {
  const r = rig();
  let held = true;
  r.turns.wordsHeld = turn => held && turn === 'reply-a';
  assert.equal(r.ask(cueOf({ turn: 'reply-b' }), 0), false, 'another reply\'s words do not hold it');
  assert.equal(r.ask(cueOf(), 0), true);
  r.frame(500, null); assert.deepEqual(r.log, []);
  held = false; r.frame(800, null);
  assert.deepEqual(r.log, ['resume 800 words']);
  r.log.length = 0; held = true;
  r.ask(cueOf({ id: 'c2' }), 1000);
  r.frame(1000 + HER_ACTION_KNOBS.turnHandWaitMs + 1, null);
  assert.deepEqual(r.log, [`busy timeout ${HER_ACTION_KNOBS.turnHandWaitMs + 1} words`]);
});

test('T-1766, the wait\'s edge on a fake clock: free at the limit exactly starts it; still held one millisecond past is skipped; no time left is answered at once and brings nothing down', () => {
  // 3B: the knob counts only the time the hand keeps it waiting without a gesture up. Here the reply's V is up again from 1033 ms until the
  // last frames, so that time comes on top and the edge is the cap: the cue's life less its loading time (8000 - 2500 ms).
  const limit = Math.min(HER_ACTION_KNOBS.turnHandWaitMs + 1000 + 3466, cueOf().expiresAt - WAIT_LOAD_MARGIN_MS);
  const held = (freeAt: number) => {
    const r = rig();
    r.turns.beat('reply-a', true);
    r.frame(0, right(hand('vsign')), true);
    r.ask(cueOf(), 0);
    r.frame(1000, right(hand('vsign', { weight: 0 })), true); // its beat is done with it: coming down
    r.frame(1033, right(hand('vsign')), true); // (another beat of the reply on the other side keeps "drawn" true below: the fallback is not reached)
    for (const t of [limit - 1, limit, limit + 1]) r.frame(t, right(null), t < freeAt);
    return r.log;
  };
  assert.deepEqual(held(limit), [`resume ${limit} hand`], 'down on the frame the wait reaches its bound (here the cap): starts');
  assert.deepEqual(held(limit + 1), [`busy timeout ${limit + 1} hand`], 'held past it: skipped, with the time');
  assert.deepEqual(held(Infinity), [`busy timeout ${limit + 1} hand`]);
  // A cue whose life is nearly over (it must still load): no wait at all, and the beat's hand is not brought down for it.
  const r = rig();
  r.turns.beat('reply-a', true);
  r.frame(0, right(hand('vsign')), true);
  r.frame(33, right(hand('vsign', { weight: 0 })), true);
  assert.equal(r.ask(cueOf({ id: 'late', at: 0, expiresAt: WAIT_LOAD_MARGIN_MS }), 40), true);
  assert.deepEqual(r.log, ['busy now hand']);
  const out = r.frame(66, right(hand('vsign', { weight: 0 })), true)!;
  assert.equal(out.right!.leaving, undefined, 'nothing waits: the hand comes down its own way');
});

test('a drop is final; hidden or asleep drops; another model: nothing carries over', () => {
  const r = rig();
  r.turns.beat('reply-a', true); r.frame(0, right(hand('vsign')), true);
  assert.equal(r.ask(cueOf({ id: 'd' }), 10), true);
  r.turns.drop(50); r.turns.drop(60); r.frame(70, right(null), false);
  assert.deepEqual(r.log, ['busy dropped 40 hand'], 'answered once, never played late');
  for (const [name, shown, asleep] of [['hidden', false, false], ['asleep', true, true]] as const) {
    r.log.length = 0; r.frame(80, right(hand('vsign')), true);
    r.ask(cueOf({ id: name }), 80); r.turns.tick(85, shown, asleep);
    assert.deepEqual(r.log, ['busy dropped 5 hand'], name);
  }
  r.log.length = 0;
  r.ask(cueOf({ id: 'm' }), 90);
  r.turns.reset(100);
  assert.deepEqual(r.log, ['busy dropped 10 hand']);
  assert.equal(r.ask(cueOf({ id: 'n' }), 110), false, 'no beat holds the new model\'s hand');
});

test('a stop or a new reply drops the action waiting here; full screen\'s player beginning this reply spares this reply\'s own waiting action', () => {
  for (const reason of ['cancelled', 'new'] as const) {
    const r = rig();
    r.turns.beat('reply-a', true); r.frame(0, right(hand('cheek')), true);
    r.ask(cueOf(), 10);
    r.turns.released(reason);
    assert.deepEqual(r.log, ['busy dropped 0 hand'], `${reason}: dropped, never played late`);
  }
  const r = rig();
  r.turns.wordsHeld = () => true;
  r.ask(cueOf(), 0);
  r.turns.beginning('reply-a'); r.turns.released('cancelled'); // the player begins reply-a and lets the last reply go
  assert.deepEqual(r.log, [], 'its own action still waits for its words');
  r.turns.released('cancelled'); // a real stop afterwards: no reply is beginning
  assert.deepEqual(r.log, ['busy dropped 0 words']);
  const q = rig();
  q.turns.wordsHeld = () => true;
  q.ask(cueOf({ turn: 'reply-old' }), 0);
  q.turns.beginning('reply-a'); q.turns.released('cancelled');
  assert.deepEqual(q.log, ['busy dropped 0 words'], 'another reply\'s waiting action is dropped as before');
});

test('should an action ever start while a beat drives that hand (it re-checks before it starts, so only a race could), the raised hand is never cut', () => {
  const r = rig();
  r.turns.beat('reply-a', true);
  const up = right(hand('cheek'));
  r.frame(0, up, true);
  r.turns.began(cueOf(), WAVE); r.setLive('c1');
  assert.equal(r.frame(33, up, true), up, 'the beat that drove it the frame before keeps it');
  assert.deepEqual(r.turns.dropped, []);
});
