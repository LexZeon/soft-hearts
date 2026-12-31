// C465-A finding 2: a pull you are giving when she leaves full-screen is not ended. `pulled('start')`
// sets a 120 s lease; leaving (or the window crashing) destroys the page before its pull `end` report and
// calls `LifeHost.stop()`, which resets everything but the lease. The `pull` probe (the app registers
// `() => unbound?.life?.pulledNow`) then keeps holding her body at home: her own reach, a match you start,
// an offer, a walk, her own peek and her reply's kiss are all refused with why 'pulled' until the lease
// runs out. `stop()` says "nothing carries over except the knobs"; the pull must end there.
// Found and written by DeepSeek Harness (bridge C-465 / C-466, delivery C465-A, against cac7df2a9); taken in on main 12-05 (import paths only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyHoldLedger } from '../shared/actions';
import { LifeHost, LIFE_TIMING, type LifeLink, type LifePorts, type LifeReadings } from '../electron/unbound/life';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import { referenceSize } from '../shared/unbound/screen-terms';

function world() {
  const state = { now: Date.UTC(2026, 11, 5, 8, 0, 0) };
  const body = new BodyHoldLedger();
  const ports: LifePorts = {
    clock: () => state.now, random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause', pose: null, activity: null, talkedAt: null, sound: null } as Partial<LifeReadings>),
    asleep: () => false, inCall: () => false, waiting: () => false, typing: () => false, readingAloud: () => false,
    mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => null, answered: () => true, every: () => () => {}, body,
  };
  const link: LifeLink = {
    shown: () => true, fullscreen: () => false, out: () => true, send: () => {}, here: () => ({ across: 0.8, size: referenceSize(8) }),
    toWorld: spot => ({ xM: (spot.across - 0.5) * 3, depthM: 4.275 / spot.size - 0.55 }), arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {},
    nearSize: () => referenceSize(2),
  };
  const life = new LifeHost(ports, link);
  body.probe('pull', () => life.pulledNow); // exactly what electron/wiring/unbound-wiring.ts registers
  return { state, body, life };
}

test('leaving full-screen during a pull ends it with the window: no pull row is left holding her at home', () => {
  const w = world();
  w.life.pulled('start'); // you are pulling her in full-screen
  assert.deepEqual(w.body.rows(), ['pull'], 'the pull holds her body');
  assert.equal(w.body.ask('walk', 'own').verdict, 'refuse', 'while it lasts: her own walk is refused');
  assert.equal(w.body.ask('hands', 'own').verdict, 'refuse', 'and her own reach');
  assert.equal(w.body.ask('game', 'user').verdict, 'refuse', 'and a match you start');

  w.life.stop(); // she left full-screen (or the window went): the page can no longer report the pull's end

  assert.equal(w.life.pulledNow, false, 'the pull ended with the window (stop: "nothing carries over")');
  assert.deepEqual(w.body.rows(), [], 'no pull row is left behind');
  assert.equal(w.body.ask('walk', 'own').verdict, 'start', 'she may walk now, not after the lease');
  assert.equal(w.body.ask('hands', 'own').verdict, 'start', 'and reach for your hand');
  assert.equal(LIFE_TIMING.pullLeaseMs, 120_000, 'the lease that used to be the only way out is two minutes');
});
