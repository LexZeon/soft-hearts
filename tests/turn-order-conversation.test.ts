// Round 3D (Codex T-1961, taken over by Claude): the stage keeps her replies' order per character and conversation, and the conversation is the
// one the host names (MoodView.conversation), not her mood token. Codex T-1961 found the token changes when she switches to another character
// and back (A → B → A), when her card changes in place, and after a long pause, while the conversation stays: keyed by the token, the window
// no longer knew the old reply r1 when it came back, and a late cue of r1 passed its order check (the host's own lateness check stopped the
// wave first, so nothing showed; the window's guard was still keyed on the wrong thing). Going back to the same conversation finds its own
// order; a new conversation gets a fresh one; a reply of another conversation the window remembers never starts in this one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_DETAILS } from '../shared/actions/her-actions';
import { TurnOrder, TURN_ORDER_KEEP, TURN_ORDER_SCOPES, turnScope } from '../src/unbound/window-mode/window-turn-order';
import { moodView as view, motionsStage } from './helpers/window-motions-stage';

test('the scope is her character and the conversation the host names; the token only when it names none', () => {
  assert.equal(turnScope(view('a', 't1', 'k1')), turnScope(view('a', 't2', 'k1')), 'another token, the same conversation: the same scope');
  assert.notEqual(turnScope(view('a', 't1', 'k1')), turnScope(view('a', 't1', 'k2')), 'a new conversation, the same token: another scope');
  assert.notEqual(turnScope(view('a', 't1', 'k1')), turnScope(view('b', 't1', 'k1')), 'another character: another scope');
  assert.equal(turnScope(view('a', 't1')), 'a\u0000t1', 'no conversation named: keyed by the token, as before');
  assert.notEqual(turnScope(view('a', 't1')), turnScope(view('a', 't1', 't1')), 'a key never reads as a token');
  assert.equal(turnScope(null), '\u0000');
});

test('a reply of another scope it remembers is old here, and its late piece makes nothing newest; going back, it is that scope\'s again', () => {
  let scope = 'x';
  const order = new TurnOrder({ scope: () => scope, now: () => 0 });
  order.see('r1'); order.see('r2');
  scope = 'y';
  assert.equal(order.old('r2'), true, 'the newest reply of x is old in y');
  assert.equal(order.admit('late-r2', 'r2', () => {}), 'old', 'its late cue never starts in y');
  assert.equal(order.see('r2'), false, 'its late piece changes nothing in y');
  assert.equal(order.newest, null, 'y has no newest reply yet');
  assert.equal(order.admit('never', 'r-unknown', () => {}), 'open', 'a reply seen nowhere is open (it may be an older one, T-1851)');
  scope = 'x';
  assert.equal(order.old('r2'), false, 'back in x, r2 is its newest again');
  assert.equal(order.old('r1'), true);
  assert.equal(TURN_ORDER_KEEP, 24, 'the cap per scope is kept');
  assert.equal(TURN_ORDER_SCOPES, 8, 'the scopes kept are bounded');
});

const stage = () => motionsStage();
const GONE = HER_ACTION_DETAILS.turnGone;

test('A → B → A, her card changed in place, a long pause: the same conversation finds its own order (Codex T-1961)', async () => {
  for (const between of [['b', 't2', 'kb'], ['a', 't2', 'ka'], null] as const) { // another character; her card in place (a new token); a pause of over 5 s (a new token)
    const s = await stage();
    try {
      s.mood(view('a', 't1', 'ka'));
      s.motions.speechBeatsReleased('new', 'r1'); s.motions.speechBeatsReleased('new', 'r2');
      if (between) s.mood(view(between[0], between[1], between[2]));
      s.mood(view('a', 't3', 'ka')); // back to A's conversation, her token new
      assert.equal(s.motions.turnHands.order.newest?.turn, 'r2', `${between?.join('/') ?? 'pause'}: her conversation's newest reply is still r2`);
      s.motions.speechBeatsReleased('new', 'r3');
      await s.wave('late-r1', 'r1');
      assert.deepEqual(s.asked, [], 'the late cue of r1 never asks for its clip');
      assert.deepEqual(s.reports.map(x => `${x.status}/${x.how}/${x.detail}`), [`busy/dropped/${GONE}`], 'answered busy at once');
      await s.wave('cue-r3', 'r3');
      assert.deepEqual(s.asked, ['cue-r3'], 'the newest reply\'s own cue goes on (the positive control)');
    } finally { s.close(); }
  }
});

test('a new conversation with the same character and token gets a fresh order; the old conversation\'s late cue never starts in it', async () => {
  const s = await stage();
  try {
    s.mood(view('a', 't1', 'ka'));
    s.motions.speechBeatsReleased('new', 'r1');
    s.mood(view('a', 't1', 'ka2')); // 新对话: her token stays
    assert.equal(s.motions.turnHands.order.newest, null, 'a fresh order');
    await s.wave('late-r1', 'r1');
    assert.deepEqual(s.asked, [], 'r1 belongs to the old conversation: never asked for');
    assert.deepEqual(s.reports.map(x => x.detail), [GONE]);
    s.motions.speechBeatsReleased('new', 'n1');
    await s.wave('cue-n1', 'n1');
    assert.deepEqual(s.asked, ['cue-n1']);
  } finally { s.close(); }
});

test('a view that names no conversation keeps the token as the scope (an older host; another character on the full-screen stage)', async () => {
  const s = await stage();
  try {
    s.mood(view('a', 't1'));
    s.motions.speechBeatsReleased('new', 'r1'); s.motions.speechBeatsReleased('new', 'r2');
    s.mood(view('a', 't2')); // a new token: a new scope, as before round 3D
    assert.equal(s.motions.turnHands.order.newest, null);
  } finally { s.close(); }
});
