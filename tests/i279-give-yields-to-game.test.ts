// C465-A finding 1: an offer she is holding out (the table's `give` row, read as a probe) cannot be
// asked to give way. The table says a game you start takes over (`give` × `game.user` = yield), but
// BodyHoldLedger.claim only runs `yield` callbacks of begun holders (walk / peek / close / hands);
// a probe's give-way is never called, so the match starts while the offer is still out.
// Found and written by DeepSeek Harness (bridge C-465 / C-466, delivery C465-A, against cac7df2a9); taken in on main 12-05 (import paths only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyHoldLedger } from '../shared/actions';
import { EMPTY_GIVE_LEDGER, type GiveMood } from '../shared/behaviors/give/choose';
import type { GiveEvent } from '../shared/behaviors/give/interface';
import { GiveHost } from '../electron/initiative/give/host';
import { RpsHost } from '../electron/initiative/rps/host';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

const NOON = new Date(2026, 11, 5, 12, 0).getTime();
const base = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const mood: GiveMood = { values: { ...base, O: 70 }, baseline: { ...base }, evidence: 1, longing: 0, A: 0.1 };

/** An offer is out: her line was shown and the stage got it. */
function giving(body: BodyHoldLedger) {
  const sent: GiveEvent[] = [];
  let ledger = EMPTY_GIVE_LEDGER;
  const host = new GiveHost({
    store: {
      load: async () => {}, loaded: () => true, list: () => [], ledger: () => ledger,
      setLedger: async (_id, next) => { ledger = next; return true; }, add: async () => null, remove: async () => false,
      mark: async () => false, picture: async () => null,
    },
    enabled: () => true, mood: () => mood, user: () => ({ localMinute: 12 * 60, tired: false, stillMinutes: 10 }), pictureHere: () => true, specialDay: () => false,
    send: event => { sent.push(event); return true; }, moment: () => {}, recording: () => false, thumb: () => null,
    clock: () => NOON, random: () => 0.5, timers: { set: () => 0, clear: () => {} }, body,
  });
  assert.ok(host.peek('gene'), 'she chose to hold something out');
  host.delivered('gene', 'claim-1', '给你，别饿着。');
  assert.ok(host.current(), 'the offer is out');
  return { host, sent };
}

function matching(body: BodyHoldLedger) {
  let n = 0;
  return new RpsHost({
    store: { games: () => [], clears: () => 0, record: async () => true, flush: async () => {} } as never,
    character: () => ({ id: 'gene', persona: 'P', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' }) as never,
    visible: () => true, recording: () => false, localDate: () => '2026-12-05', publish: () => {}, mood: () => {}, chatBusy: () => false,
    clock: () => NOON, random: () => 0.5, nonce: () => `nonce${++n}`, createId: () => `id${++n}`, timers: { set: () => 0, clear: () => {} }, body,
  } as never);
}

test('a game you start takes over the offer she holds out: her offer goes back (give × game.user = yield)', () => {
  const body = new BodyHoldLedger();
  const { host: give, sent } = giving(body);
  // I-279: the probe is where the offer lives; `yield` is how it gives way through its own path.
  body.probe('give', () => !!give.current(), () => give.cancel());
  assert.equal(body.ask('game', 'user').verdict, 'yield', 'the table says yield');

  const rps = matching(body);
  assert.equal(rps.testStart(), true, 'the match starts');

  assert.equal(give.current(), null, 'the offer she was holding out went back before the match took over');
  assert.ok(sent.some(event => event.type === 'cancel'), 'the companion window was told to withdraw it');
});
