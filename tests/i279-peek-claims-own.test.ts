// C465-A finding 3: the peek's own door begins a peek after only ASKING the table. `PeekDirectorHost.tick`
// reads `body.ask('peek','own')`, accepts 'yield', and then `start()` calls `body.begin` — it never `claim`s,
// so a holder that the table says gives way (her own walk) is never asked to give way. The shipped app sets
// `peek.arbiter = life` and the life host cancels a running walk when the peek claims it, which is why this
// is not seen today; a peek host without its life arbiter (the port's documented "decides alone" mode) does
// start her peek on top of the walk and leaves the walk running.
// Found and written by DeepSeek Harness (bridge C-465 / C-466, delivery C465-A, against cac7df2a9); taken in on main 12-05 (import paths only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyHoldLedger } from '../shared/actions';
import { PeekDirectorHost, type PeekLink, type PeekPorts } from '../electron/unbound/peek';
import { NEUTRAL_MOOD, type PeekCommand } from '../shared/unbound/director';

test('her own peek asks her walk to give way before it begins (claim, not only ask)', () => {
  const state = { now: 1_700_000_000_000 };
  const body = new BodyHoldLedger();
  let yielded = 0;
  body.begin({ id: 'walk-1', kind: 'walk', source: 'own', yield: () => { yielded++; } });
  const sent: PeekCommand[] = [];
  const ports: PeekPorts = {
    clock: () => state.now, random: () => 0.4, idleSeconds: () => 300, asleep: () => false, inCall: () => false, userTalking: () => false,
    mood: () => ({ ...NEUTRAL_MOOD, O: 80 }), lastInteractionAt: () => null, answered: () => true, readingAloud: () => false, every: () => () => {}, body,
  };
  const link: PeekLink = { shown: () => true, fullscreen: () => false, send: command => { sent.push(command); }, changed: () => {} };
  const peek = new PeekDirectorHost(ports, link); // no arbiter: the peek decides alone, as its port documents
  const started = () => sent.some(command => command.type === 'start');

  for (let i = 0; i < 300 && !started(); i++) { state.now += 1_000; peek.tick(); }

  assert.ok(started(), 'the peek starts');
  assert.equal(yielded, 1, 'her own walk was asked to give way through its own way back before the peek began');
});
