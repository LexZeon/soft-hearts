// While the next model is prepared, and when it cannot be made (review c632, docs/claude/2026-12-24-review-c632-swap.md): the small window's
// real applySettings, loadModel, pull and beats. The one on screen is not touched for the next one, and she stays when there is no next one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goodModel, lockedModel, over, part, settingsFor, swapStage, tick, URL_B, URL_C } from './helpers/swap-stage';

test('while the next model is prepared the outgoing one takes no pull, tap, soft press or held hair; before that she did', async t => {
  const x = swapStage(t);
  let strands = 0;
  Object.defineProperty(x.stage, 'hairPinch', { value: { ...part(), begin: () => { strands++; return {}; }, cancel() {}, clear() {} } });
  const hit = x.stage.pullHit(10, 10);
  assert.ok(hit && x.stage.tapHit(10, 10) && x.stage.hairStart(10, 10), 'she can be touched before the change');
  x.asked.length = 0; strands = 0;
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  x.asked.length = 0;
  assert.deepEqual([x.stage.pullHit(10, 10), x.stage.tapHit(10, 10), x.stage.pull.softPress(hit, 10, 10), x.stage.pull.start(hit), x.stage.hairStart(10, 10)], [null, null, false, false, null]);
  assert.equal(x.stage.pull.stillAllowed('arm'), false, 'a pull going on is let go (she eases back)');
  assert.deepEqual([x.asked, strands], [[], 0], 'her figure was not even asked');
});

test('a next model that cannot be made: she stays, told once, and she can be touched and moves her hands to her words again', async t => {
  const x = swapStage(t, lockedModel);
  await over(x.stage.applySettings(settingsFor(URL_B)), 'the failed load');
  assert.equal(x.errors.length, 1);
  assert.equal(x.stage.body, x.old, 'she is still there');
  assert.deepEqual([x.stage.presence, x.stage.presenceTarget, x.disposed()], [1, 1, 0], 'and never faded');
  assert.equal(x.stage.modelLeaving, false);
  assert.equal(x.stage.speechBeat('v'), true, 'a beat plays');
  assert.ok(x.stage.pullHit(10, 10) && x.stage.computeRegion(), 'she can be touched');
  assert.equal(x.stage.whenSwapped(), null, 'nothing is waiting to take her place');
  assert.ok(x.asked.includes('lids'), 'her own eyelid choice is followed again');
  assert.equal(x.said.at(-1)?.[1], 'ready', 'the window does not go on saying it is loading');
});

test('after the failure she is not taken for the picked model, and the next settings pass tries it again', async t => {
  let works = false;
  const x = swapStage(t, () => works ? goodModel() : lockedModel());
  await over(x.stage.applySettings(settingsFor(URL_B)), 'the failed load');
  assert.equal(x.stage.getFramingView().ready, false, 'a framing of the picked model does not measure her');
  works = true;
  const again = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0); x.stands[0]();
  await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await again;
  assert.equal(x.reads.length, 2);
  assert.equal(x.stage.loaded.url, URL_B);
  assert.equal(x.stage.presenceTarget, 1);
});

test('a failure after she had already left (12 s): she comes back', async t => {
  let late!: (answer: Response) => void;
  const x = swapStage(t, () => new Promise<Response>(resolve => { late = resolve; }));
  const applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.reads.length > 0);
  t.mock.timers.tick(12_000);
  assert.equal(x.stage.presenceTarget, 0, 'she leaves after 12 s');
  for (let i = 0; i < 20; i++) x.stage.stepPresence(50);
  assert.equal(x.stage.presence, 0);
  late(lockedModel()); await over(applied, 'the failed load');
  assert.equal(x.stage.body, x.old);
  assert.equal(x.stage.presenceTarget, 1);
});

test('a load overtaken by a third choice leaves closing to the newest: her hands follow her words once it is over, not before', async t => {
  const x = swapStage(t);
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  const latest = x.stage.applySettings(settingsFor(URL_C));
  await tick(() => x.stands.length > 1);
  x.stands[0](); await tick(() => false);
  assert.equal(x.stage.speechBeat('v'), false, 'still being prepared');
  x.stands[1](); await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await latest;
  assert.equal(x.stage.speechBeat('v'), true);
});

test('no model at all, then one that cannot be made: nothing is left half-made, and the leaving is over', async t => {
  const x = swapStage(t, lockedModel);
  Object.assign(x.stage, { presence: 0, presenceTarget: 0 }); // not on screen: nothing to keep
  const applied = x.stage.applySettings(settingsFor(URL_B));
  for (const ms of [400, 1000, 3000]) { await tick(() => false); t.mock.timers.tick(ms); } // two more tries: tests/load-again.test.ts
  await over(applied, 'the failed load');
  assert.deepEqual([x.stage.body, x.stage.modelUrl, x.stage.modelLeaving], [null, '', false]);
});

test('a slow choice she already left for (12 s), then one that cannot be made: she comes back, not an empty window', async t => {
  const x = swapStage(t, url => url === URL_B ? new Promise<Response>(() => {}) : lockedModel());
  void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.reads.length > 0);
  t.mock.timers.tick(12_000);
  for (let i = 0; i < 20; i++) x.stage.stepPresence(50);
  assert.equal(x.stage.presence, 0, 'she had left');
  const third = x.stage.applySettings(settingsFor(URL_C));
  await tick(() => false); t.mock.timers.tick(400);
  await over(third, 'the failed load');
  assert.equal(x.stage.body, x.old, 'she was never let go');
  assert.deepEqual([x.stage.presenceTarget, x.disposed()], [1, 0]);
});
