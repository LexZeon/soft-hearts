// Changing the model (another character, or the same one again) keeps the one on screen until the next is ready
// (docs/claude/2026-12-24-swap-keeps-her.md): the real applySettings and loadModel on a stage with no renderer; the models are the
// synthetic VRM, read through the real loader (tests/helpers/swap-stage.ts). When there is no next one: window-stage-swap-fails.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsFor, swapStage as shown, tick, URL_B, URL_C } from './helpers/swap-stage';

test('the one on screen stays until the next model, its textures and her motions are ready; then one swap, posed', async t => {
  const x = shown(t);
  assert.ok(x.stage.computeRegion(), 'she can be touched before the change');
  const applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  assert.equal(x.stage.body, x.old, 'the old body is still there while her motions are read');
  assert.equal(x.stage.presenceTarget, 1);
  assert.equal(x.stage.computeRegion(), null, 'the outgoing body takes no touch');
  assert.equal(x.stage.getFramingView().ready, false, 'and is not the picked model');
  assert.ok(x.stage.whenSwapped(), 'something is waiting to take its place');
  x.stands[0](); await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await applied;
  assert.deepEqual(x.errors, []);
  assert.notEqual(x.stage.body, x.old);
  assert.ok(x.stage.body && x.stage.posedBody === x.stage.body, 'posed before she is shown');
  assert.equal(x.stage.presenceTarget, 1);
  assert.equal(x.stage.whenSwapped(), null);
});

test('motions that never come: the old one leaves after 12 s and the next is shown anyway', async t => {
  const x = shown(t);
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  t.mock.timers.tick(11_000);
  assert.equal(x.stage.presenceTarget, 1, 'still the old one');
  t.mock.timers.tick(1_000);
  assert.equal(x.stage.presenceTarget, 0, 'she leaves');
  await x.faded();
  await tick(() => !x.stage.body); t.mock.timers.tick(200);
  await tick(() => x.stage.body && x.stage.body !== x.old);
  await tick(() => x.stage.presenceTarget === 1);
  assert.equal(x.stage.presenceTarget, 1);
});

test('a change made while another is prepared: the old one stays, only the latest takes her place', async t => {
  const x = shown(t);
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  const latest = x.stage.applySettings(settingsFor(URL_C));
  await tick(() => x.stands.length > 1);
  x.stands[0](); await tick(() => false);
  assert.equal(x.stage.body, x.old, 'the overtaken one never takes the place');
  assert.equal(x.stage.presenceTarget, 1, 'and does not fade the old one out');
  x.stands[1](); await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await latest;
  assert.notEqual(x.stage.body, x.old);
  assert.equal(x.stage.loaded.url, URL_C);
});

test('the capability card of the next model, arriving while the old one is still shown, goes to the next one', async t => {
  const x = shown(t), card = { closeEyes: null } as never;
  const applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  x.stage.setModelCapabilities(card);
  assert.deepEqual(x.cards, [], 'not put on the outgoing face');
  x.stands[0](); await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await applied;
  assert.equal(x.cards.at(-1), card);
});

test('the frame that uploaded the next model does not skip her fade in', t => {
  const x = shown(t);
  Object.assign(x.stage, { presence: 0, presenceTarget: 1, presenceRate: 1 / 420 });
  x.stage.stepPresence(600);
  assert.ok(x.stage.presence < 0.2, String(x.stage.presence));
});

test('a change made while the old one is already fading for the last one: she comes back and stays for the newest', async t => {
  const x = shown(t);
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  x.stands[0](); await tick(() => x.stage.presenceTarget === 0);
  assert.equal(x.stage.presenceTarget, 0, 'B is ready and she has started to leave');
  x.stage.presence = 0.5; // halfway out
  void x.stage.applySettings(settingsFor(URL_C));
  assert.equal(x.stage.presenceTarget, 1, 'C is not ready: she is not left to fade into an empty desktop');
});

test('a framing button pressed while the next model is prepared frames nothing: not the outgoing body for the incoming one', async t => {
  const x = shown(t);
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  assert.equal(x.stage.frame('portrait'), null);
});

test('the newest capability card wins, also one that arrives between the old one leaving and the next taking her place', async t => {
  const x = shown(t), early = { closeEyes: null, n: 1 } as never, late = { closeEyes: null, n: 2 } as never;
  const applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  x.stage.setModelCapabilities(early);
  x.stands[0](); await x.faded(); await tick(() => !x.stage.body);
  x.stage.setModelCapabilities(late);
  t.mock.timers.tick(200); await applied;
  assert.equal(x.cards.at(-1), late);
});

test('a busy computer (a frame every 100 ms): the old one is faded out by the time she is let go, she does not pop', t => {
  const x = shown(t);
  Object.assign(x.stage, { presence: 1, presenceTarget: 0, presenceRate: 1 / 320 });
  for (let at = 100; at <= 350; at += 100) x.stage.stepPresence(100);
  assert.ok(x.stage.presence < 0.1, String(x.stage.presence));
});
