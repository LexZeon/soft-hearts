// I-279 the paths of through the real hosts: her hand host and her life host
// share her body's one ledger the way electron/wiring/body-hold-wiring.ts shares it. At the baseline (b974e8cde, where the life host read
// `playing = a hand reach on` and the hand host read nothing of her walk) the first two tests failed: "her own reach does not start over her
// walk: true !== false" and "what she wrote counts: she will come: 'stay' !== 'go'" (docs/claude/2026-12-05-body-hold.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HANDS_BODY, HandsHost } from '../electron/initiative/hands/host';
import { emptyHandsLedger, type HandsMood } from '../shared/behaviors/hands/choose';
import type { HandsEvent } from '../shared/behaviors/hands/interface';
import { LifeHost, type LifeLink, type LifePorts, type LifeReadings } from '../electron/unbound/life';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import type { LifeCommand } from '../shared/unbound/life/types';
import { referenceSize } from '../shared/unbound/screen-terms';
import type { BodyStartRow } from '../shared/actions';
import { bodyOf } from './helpers/body-hold';

const V = (o: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C' | 'S', number>> = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, S: 50, ...o }) as HandsMood['values'];

function world() {
  const state = { character: 'gene', now: Date.UTC(2026, 11, 5, 8, 0, 0), sent: [] as LifeCommand[], hands: [] as HandsEvent[], here: { across: 0.8, size: referenceSize(8) }, rows: [] as BodyStartRow[] };
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const body = bodyOf({}, row => state.rows.push(row));
  let stored = emptyHandsLedger();
  const hands = new HandsHost({
    store: { load: async () => {}, loaded: () => true, ledger: () => stored, set: async (_id, next) => { stored = next; return true; }, eraseRecorded: async () => {} },
    enabled: () => true, free: () => true, body, characterId: () => state.character, mood: () => ({ values: V({ O: 90 }), baseline: V(), evidence: 1, A: 0.1 }),
    send: event => { state.hands.push(event); return true; }, moment: () => {}, recording: () => false,
    clock: () => state.now, random: () => 0,
    timers: { set: (run, ms) => { const t = { at: state.now + ms, run, live: true }; timers.push(t); return t; }, clear: handle => { if (handle) (handle as { live: boolean }).live = false; } },
  });
  const ports: LifePorts = {
    clock: () => state.now, random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause', pose: null, activity: null, talkedAt: null, sound: null } as Partial<LifeReadings>),
    asleep: () => false, inCall: () => false, waiting: () => false, typing: () => false, readingAloud: () => false,
    mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => null, answered: () => true, every: () => () => {}, body,
  };
  const link: LifeLink = {
    shown: () => true, fullscreen: () => false, out: () => true, send: command => state.sent.push(command), here: () => state.here,
    toWorld: spot => ({ xM: (spot.across - 0.5) * 3, depthM: 4.275 / spot.size - 0.55 }), arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {},
    nearSize: () => referenceSize(2),
  };
  const life = new LifeHost(ports, link);
  body.probe('pull', () => life.pulledNow);
  const walks = () => state.sent.filter((c): c is Extract<LifeCommand, { type: 'start' }> => c.type === 'start' && !!c.plan.walk);
  const offers = () => state.hands.filter((e): e is Extract<HandsEvent, { type: 'offer' }> => e.type === 'offer');
  /** Time passes: her life ticks once a second; due timers run. */
  const pass = (ms: number) => {
    const end = state.now + ms;
    while (state.now < end) {
      state.now = Math.min(end, state.now + 1_000);
      for (const t of timers) if (t.live && t.at <= state.now) { t.live = false; t.run(); }
      life.tick();
    }
  };
  /** The page: the last walk is done (she stands where it went). */
  const arrive = () => { const walk = walks().at(-1)!; life.report({ id: walk.id, phase: 'done', at: { xM: walk.plan.walk!.xM, depthM: walk.plan.walk!.depthM } }); };
  return { state, body, hands, life, walks, offers, pass, arrive };
}

test('walk first, then her own reach: while she walks up to you no hand reach of her own starts; it is not kept for later (rule 3)', () => {
  const w = world();
  assert.equal(w.life.goAsk({ goBeat: 'come-near' }), 'go');
  assert.equal(w.walks().length, 1, 'her walk is on');
  assert.equal(w.hands.claimCue({ id: 'cue-1', kind: 'motion' }), false, 'her own reach does not start over her walk');
  assert.equal(w.state.hands.length, 0, 'nothing went to her page');
  assert.deepEqual(w.state.rows.at(-1), { type: 'body-start', start: 'hands', source: 'own', verdict: 'refuse', why: 'walking' }, 'one journal row, closed words');
  w.arrive(); w.pass(1_000);
  assert.equal(w.offers().length, 0, 'she stands: no reach comes by itself afterwards (not this time)');
});

test('her own reach first, then her reply writes come-near: the hand goes back through its own reach, then she walks (rule 1)', () => {
  const w = world();
  assert.equal(w.hands.claimCue({ id: 'cue-1', kind: 'motion' }), true, 'her own reach is out');
  const id = w.offers()[0].id;
  assert.equal(w.life.goAsk({ goBeat: 'come-near' }), 'go', 'what she wrote counts: she will come');
  assert.deepEqual(w.state.hands.at(-1), { type: 'cancel', id }, 'her hand goes back through its own reach (never a jump)');
  assert.equal(w.walks().length, 0, 'not yet: her hand is still on its way back');
  w.pass(1_000);
  assert.equal(w.walks().length, 0, 'a second later, still coming back: she waits');
  assert.equal(w.hands.answer(true, { id, back: true }), true, 'her page: the hand is back at rest');
  w.pass(1_000);
  assert.equal(w.walks().length, 1, 'then she walks over');
  assert.ok(!w.state.rows.some(r => r.verdict === 'refuse'), 'nothing was turned away');
});

test('rule 1 with a quiet page: the hand never says it is back; the cap gives her body back and the walk still comes (within the go wait)', () => {
  const w = world();
  w.hands.claimCue({ id: 'cue-1', kind: 'motion' });
  w.life.goAsk({ goBeat: 'come-near' });
  w.pass(HANDS_BODY.backCapMs - 1_000);
  assert.equal(w.walks().length, 0);
  w.pass(2_000);
  assert.equal(w.walks().length, 1, 'the cap ran out: she walks');
});

test('walking, then your mouse rests near her: she does not reach yet; once she has arrived and stands she reaches (rule 2)', () => {
  const w = world();
  w.life.goAsk({ goBeat: 'come-near' });
  assert.equal(w.walks().length, 1);
  assert.equal(w.hands.request(true, { use: 'hold' }), false, 'not while she walks');
  assert.equal(w.offers().length, 0);
  assert.deepEqual(w.state.rows.at(-1), { type: 'body-start', start: 'hands', source: 'user', verdict: 'wait', why: 'walking' });
  w.pass(2_000);
  assert.equal(w.offers().length, 0, 'still walking: still waiting');
  w.arrive();
  assert.equal(w.offers().length, 1, 'she stands: now her hand reaches for yours');
  assert.equal(w.offers()[0].use, 'hold');
});

test('rule 2 has a cap: a walk that ends long after your mouse rested does not bring a reach', () => {
  const w = world();
  w.life.goAsk({ goBeat: 'come-near' });
  w.hands.request(true, { use: 'hold' });
  w.pass(HANDS_BODY.restWaitMs + 1_000);
  w.arrive();
  assert.equal(w.offers().length, 0, 'too long ago: your mouse has to rest again');
});

test('holding hands, then her own walk: it waits until the hands are done and her hand is back (rule 4)', () => {
  const w = world();
  assert.equal(w.hands.request(true, { use: 'hold' }), true);
  const id = w.offers()[0].id;
  assert.equal(w.hands.answer(true, { id, outcome: 'taken' }), true, 'you took her hand');
  assert.equal(w.body.ask('walk', 'own').verdict, 'wait', 'her own walk waits');
  assert.equal(w.life.trial('place'), false, 'her own walk does not start over your held hands');
  w.hands.cancel();
  assert.equal(w.body.ask('walk', 'own').verdict, 'wait', 'let go: her hand is still coming back');
  w.hands.answer(true, { id, back: true });
  assert.equal(w.body.ask('walk', 'own').verdict, 'start');
  assert.equal(w.life.trial('place'), true, 'then she may walk');
});

test('her own walk (换个地方站), then her own reach: not this time either (rule 3 holds for any walk of hers)', () => {
  const w = world();
  assert.equal(w.life.trial('place'), true, 'her own walk is on');
  assert.equal(w.walks().length, 1);
  assert.equal(w.hands.claimCue({ id: 'cue-1', kind: 'motion' }), false, 'her own reach does not start over her own walk');
  assert.equal(w.offers().length, 0);
  assert.deepEqual(w.state.rows.at(-1), { type: 'body-start', start: 'hands', source: 'own', verdict: 'refuse', why: 'walking' });
});

// T-704 (Codex, 2026-12-13): your mouse rested while she walked up, then the moment was cancelled (character changed, her switch
// off, hidden) or another character stood there. At f3ec50408 the waiting rest outlived that and reached out once the walk ended:
// "queued mouse rest does not survive cancel: [0, 0, 1] !== [0, 0, 0, 1]" (the first three rows below).
function waitTrace(event: 'cancel' | 'switch' | 'round-trip' | 'stop' | 'none') {
  const w = world();
  const offers: number[] = [];
  assert.equal(w.life.goAsk({ goBeat: 'come-near' }), 'go');
  assert.equal(w.hands.request(true, { use: 'hold' }), false, 'not while she walks');
  offers.push(w.offers().length);
  w.pass(1_000);
  if (event === 'cancel' || event === 'stop' || event === 'round-trip') w.hands.cancel(); // the app cancels her hands on every switch
  if (event === 'switch' || event === 'round-trip') w.state.character = 'second';
  if (event === 'round-trip') w.state.character = 'gene';
  offers.push(w.offers().length);
  w.pass(1_000);
  if (event === 'stop') w.life.stop(); else w.arrive();
  offers.push(w.offers().length);
  return { w, offers };
}

for (const event of ['cancel', 'switch', 'round-trip', 'stop'] as const) {
  test(`T-704: a mouse rest queued behind her walk does not come back after ${event}; a fresh rest still works`, () => {
    const { w, offers } = waitTrace(event);
    assert.deepEqual(offers, [0, 0, 0], 'nothing reaches out on its own');
    assert.equal(w.life.view().running?.action === 'place', false, 'her walk is over');
    assert.equal(w.hands.request(true, { use: 'hold' }), true, 'your mouse resting again: she reaches');
    assert.equal(w.offers().length, 1);
  });
}

test('T-704: with nothing in between the queued rest still reaches once she stands (rule 2 unchanged)', () => {
  assert.deepEqual(waitTrace('none').offers, [0, 0, 1]);
});

test('T-704: cancelled while her hand comes back, her walk stopped: the late back report counts once, a new walk starts once', () => {
  const w = world();
  assert.ok(w.hands.claimCue({ id: 'reset', kind: 'motion' }));
  const id = w.offers()[0].id;
  assert.equal(w.life.goAsk({ goBeat: 'come-near' }), 'go');
  w.hands.cancel();
  w.life.stop();
  assert.equal(w.hands.answer(true, { id, back: true }), true);
  assert.equal(w.hands.answer(true, { id, back: true }), false, 'a second back report is ignored');
  w.pass(1_000);
  assert.equal(w.walks().length, 0, 'the stopped walk does not come back');
  assert.equal(w.life.goAsk({ goBeat: 'come-near' }), 'go');
  assert.equal(w.walks().length, 1);
});
