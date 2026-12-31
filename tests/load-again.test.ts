// 2026-12-30 (docs/claude/2026-12-30-slow-speaker.md, second half): her page came back on a busy computer, the model file could not be read for the
// first two seconds, and the small window stayed empty: nobody tried again. Now the file is asked for again after 1 s and 3 s. One that was read
// and is no model is broken: told at once, as before. The real applySettings and loadModel (tests/helpers/swap-stage.ts); made-up timers.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { couldNotRead } from '../src/unbound/window-mode/load-again';
import { goodModel, lockedModel, settingsFor, swapStage, tick, URL_B, URL_C } from './helpers/swap-stage';

/** A window with nobody in it, as after her page came back; `locked`: how many of the first reads fail. `at`: when each read was, in ms. */
function empty(t: TestContext, locked: number) {
  let now = 0, reads = 0; const at: number[] = [], again: string[] = [];
  const x = swapStage(t, url => { at.push(now); return url === URL_B && ++reads <= locked ? lockedModel() : goodModel(); });
  Object.assign(x.stage, { body: null, posedBody: null, loaded: null, modelUrl: '', presence: 0, presenceTarget: 0 });
  x.stage.lidFollow.loading = () => { again.push('lids'); };
  const pass = async (ms: number) => { for (let i = 0; i < ms; i += 100) { await new Promise<void>(resolve => setImmediate(resolve)); now += 100; t.mock.timers.tick(100); } await tick(() => false); };
  return { ...x, at, again, pass };
}

test('unreadable for the first two seconds: read again after 1 s and 3 s, and she stands there, posed; nothing went wrong for the user', async t => {
  const x = empty(t, 2), applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.at.length > 0); await x.pass(900); assert.equal(x.at.length, 1);
  await x.pass(200); assert.equal(x.at.length, 2); await x.pass(2700); assert.equal(x.at.length, 2);
  assert.equal(x.said.at(-1)?.[1], 'loading', 'it goes on saying that she is on her way');
  await x.pass(500); assert.equal(x.at.length, 3);
  await tick(() => x.stands.length > 0); x.stands[0]!(); await x.pass(500); await applied;
  assert.deepEqual(x.errors, []); assert.equal(x.stage.loaded.url, URL_B);
  assert.ok(x.stage.body && x.stage.posedBody === x.stage.body); assert.equal(x.stage.presenceTarget, 1);
  assert.equal(x.again.length, 3, 'each try reads the eyelid choice from the start');
});

test('not readable at all: three tries, then said once, and the next pass tries again', async t => {
  const x = empty(t, 99), applied = x.stage.applySettings(settingsFor(URL_B));
  await x.pass(4500); await applied;
  assert.equal(x.at.length, 3); assert.equal(x.errors.length, 1); assert.equal(x.said.at(-1)?.[1], 'empty'); assert.equal(x.stage.modelUrl, '');
  await x.pass(60_000); assert.equal(x.at.length, 3, 'no trying for ever');
  const once = x.stage.applySettings(settingsFor(URL_B)); await x.pass(200); assert.equal(x.at.length, 4); await x.pass(4500); await once;
});

for (const [what, change] of [
  ['another model or character', (x: ReturnType<typeof empty>) => { void x.stage.applySettings(settingsFor(URL_C)); }],
  ['the window goes', (x: ReturnType<typeof empty>) => { x.stage.disposed = true; }],
] as const) for (const at of [500, 2500]) test(`${what} ${at} ms into it: the first is not read again, and nothing is said of it`, async t => {
  const x = empty(t, 99); void x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.at.length > 0); await x.pass(at); const before = x.reads.filter(url => url === URL_B).length;
  change(x); await x.pass(6000);
  assert.equal(x.reads.filter(url => url === URL_B).length, before); assert.deepEqual(x.errors, []);
});

test('somebody on screen: a next model that cannot be read is not waited for, she simply stays', async t => {
  const x = swapStage(t, lockedModel), applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.errors.length > 0); await applied; assert.equal(x.reads.length, 1); assert.equal(x.stage.body, x.old);
});

test('a file that is read and is no model: told at once, with the words it always had, and not read again', async t => {
  let reads = 0; const x = swapStage(t, () => { reads++; return new Response('not a model at all'); });
  Object.assign(x.stage, { body: null, posedBody: null, loaded: null, modelUrl: '', presence: 0, presenceTarget: 0 });
  let told = false; void x.stage.applySettings(settingsFor(URL_B)).then(() => { told = true; });
  await tick(() => told); assert.equal(told, true, 'no clock moved, and it is over');
  assert.equal(reads, 1); assert.equal(x.errors.length, 1); assert.match(x.errors[0]!, /^模型载入失败：/); assert.equal(x.said.at(-1)?.[1], 'empty');
});

test('what counts as not read: a refused or broken-off request, never what a parser says', async () => {
  for (const error of [new TypeError('Failed to fetch'), new TypeError('fetch failed'), new TypeError('network error'), Object.assign(new Error('fetch for "x" responded with 500'), { response: new Response('', { status: 500 }) })]) assert.equal(couldNotRead(error), true, error.message);
  for (const error of [new TypeError("Cannot read properties of undefined (reading 'x')"), new RangeError('Offset is outside the bounds of the DataView'), new Error('unknown file'), 'text', null]) assert.equal(couldNotRead(error), false, String(error));
});
