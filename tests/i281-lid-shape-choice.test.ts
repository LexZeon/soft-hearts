// I-281 step 2, the 体检 switch 闭眼修整 (src/unbound/model/lid-shape-choice.ts): read from the host's record of its current model while
// a model loads, followed when the user flips it (the window loads the model again), and the 试一下 that shows her closing either way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LID_SHAPE_DEFAULT, LidShapeFollow, lidShapeChanged, lidShapeOf, lidsViewOf, readLidShape, type LidShapeChoice } from '../src/unbound/model/lid-shape-choice';
import { loadWindowModel } from '../src/unbound/window-mode/window-model';
import { WindowCapabilityPreviews, type WindowCapabilityContext } from '../src/unbound/window-mode/window-capability';
import { CapabilityPreviews } from '../src/stage/capability-preview';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { turns, watched } from './helpers/no-clock';

const KEY = 'k'.repeat(64), URL_ = 'asset://her.pmx';
const record = (lidShape?: 'on' | 'off') => ({ checkVersion: 1, checkedAt: null, choices: lidShape ? { lidShape } : {}, haiku: {}, asked: null, updatedAt: 0 });

test('the choice is the host record\'s, for the model being loaded only; any other view, junk or a failed read is on', async t => {
  assert.deepEqual(lidShapeOf({ modelKey: KEY, modelUrl: URL_, profile: null, record: record('off') }, URL_), { modelKey: KEY, on: false });
  assert.deepEqual(lidShapeOf({ modelKey: KEY, modelUrl: URL_, profile: null, record: null }, URL_), { modelKey: KEY, on: true }, 'never chosen: on');
  assert.deepEqual(lidShapeOf({ modelKey: KEY, modelUrl: 'asset://another.vrm', record: record('off') }, URL_), LID_SHAPE_DEFAULT, 'the host moved on to another model');
  for (const junk of [null, 'x', 1, { modelKey: null, modelUrl: URL_, record: record('off') }, { modelKey: '', modelUrl: URL_ }]) assert.deepEqual(lidShapeOf(junk, URL_), LID_SHAPE_DEFAULT);
  assert.deepEqual(await readLidShape(async () => ({ modelKey: KEY, modelUrl: URL_, record: record('off') }), URL_), { modelKey: KEY, on: false });
  assert.deepEqual(await readLidShape(async () => { throw new Error('host gone'); }, URL_), LID_SHAPE_DEFAULT);
  assert.deepEqual(await readLidShape(undefined, URL_), LID_SHAPE_DEFAULT);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reading = watched(readLidShape(() => new Promise(() => {}), URL_, 30));
  await turns();
  t.mock.timers.tick(29); await turns();
  assert.equal(reading.done, false, 'still inside the limit');
  t.mock.timers.tick(1); await turns();
  assert.equal(reading.done, true, 'no answer in time: the load goes on');
  assert.deepEqual(await reading.promise, LID_SHAPE_DEFAULT);
});

test('a broadcast flips the model loaded only when it names that model and asks for the other shape', () => {
  const loaded: LidShapeChoice = { modelKey: KEY, on: true };
  assert.equal(lidShapeChanged(loaded, { modelKey: KEY, record: record('off') }), true);
  assert.equal(lidShapeChanged(loaded, { modelKey: KEY, record: record() }), false, 'still on');
  assert.equal(lidShapeChanged({ modelKey: KEY, on: false }, { modelKey: KEY, record: record('on') }), true);
  assert.equal(lidShapeChanged(loaded, { modelKey: 'other', record: record('off') }), false, 'another model\'s record');
  assert.equal(lidShapeChanged(LID_SHAPE_DEFAULT, { modelKey: KEY, record: record('off') }), false, 'no key was read at load: nothing to follow');
  assert.equal(lidShapeChanged(LID_SHAPE_DEFAULT, { modelKey: null, record: record('off') }), false, 'not even a record without a key');
  for (const junk of [null, 'x', { modelKey: KEY }, { modelKey: KEY, record: null }]) assert.equal(lidShapeChanged(loaded, junk), false);
});

// DeepSeek C-472 item 5: each window loads on its own; a flip while one of them loads was dropped there (the row showed the new shape,
// that window kept the old one until its next load).
test('a flip heard while a model loads is followed once the load is in, when the load read the host before it', () => {
  const follow = new LidShapeFollow(), on: LidShapeChoice = { modelKey: KEY, on: true }, off: LidShapeChoice = { modelKey: KEY, on: false };
  follow.loading();
  assert.equal(follow.heard({ modelKey: KEY, record: record('off') }), false, 'nothing shown yet: kept, not followed');
  assert.equal(follow.loaded(on), true, 'the load read "on" before the flip: load again');
  follow.loading();
  assert.equal(follow.loaded(off), false, 'the second load read the flip');
  assert.equal(follow.heard({ modelKey: KEY, record: record('off') }), false, 'the same choice again (another window\'s echo): nothing');
  assert.equal(follow.heard({ modelKey: KEY, record: record('on') }), true, 'shown and flipped: load again now');
  assert.equal(follow.heard({ modelKey: KEY, record: record('off') }), false, 'already loading again: kept for that load');
  assert.equal(follow.loaded(on), true, 'and that load read "on" before this last flip');
});

test('only flips heard after the load started count, the newest of them, and only for the model it loaded', () => {
  const follow = new LidShapeFollow(), on: LidShapeChoice = { modelKey: KEY, on: true };
  follow.heard({ modelKey: KEY, record: record('off') }); // heard with nothing shown, before the load: already in what the load reads
  follow.loading();
  assert.equal(follow.loaded(on), false, 'a host whose record says on although it once broadcast off (forgotten, re-checked) loads once, no loop');
  follow.loading();
  follow.heard({ modelKey: KEY, record: record('off') }); follow.heard({ modelKey: KEY, record: record('on') });
  assert.equal(follow.loaded(on), false, 'off then on again while it loaded: the newest is what it read');
  follow.loading();
  follow.heard({ modelKey: 'other', record: record('off') }); follow.heard({ modelKey: null, record: record('off') }); follow.heard('junk');
  assert.equal(follow.loaded(on), false, 'another model\'s flip, or one without a key');
  follow.loading();
  follow.heard({ modelKey: KEY, record: record('off') });
  assert.equal(follow.loaded(LID_SHAPE_DEFAULT), false, 'no key was read at load (no answer in time): nothing to follow');
  assert.equal(follow.heard({ modelKey: KEY, record: record('off') }), false);
  follow.loading(); follow.loaded(on); follow.forget();
  assert.equal(follow.heard({ modelKey: KEY, record: record('off') }), false, 'her model let go (preview paused): no reload');
});

const refuse = async (): Promise<never> => { throw new Error('not in this test'); };
async function loadWith(getModelCapabilities?: () => Promise<unknown>) {
  const host = { isBehaviorModelSupported: async () => false, getModelProfile: async () => ({ modelKey: KEY, modelUrl: URL_, profile: null }), saveModelProfile: async () => false,
    getModelCapabilities, resolveChatGesture: refuse, resolveHerAction: refuse, reportHerAction: async () => {}, getBehaviorBodyPlan: refuse, resolveBehaviorBody: refuse,
    resolveBehaviorMotion: refuse, resolveHerLifeMotion: refuse, getRestStand: async () => null };
  const { mesh } = await loadPublicGeneForTargets();
  const loaded = await loadWindowModel(URL_, { host: host as never, current: () => true, idle: Promise.resolve(null), random: () => 0.5, breath: 0.5,
    loadMmd: async () => ({ mesh, textures: Promise.resolve() }), log: () => {} } as never);
  assert.ok(loaded); await loaded.profileSaved;
  return loaded;
}

test('a window load reads the switch from the host while the file loads and hands the row what it did (the shapes: tests/i281-lid-closing.test.ts)', async () => {
  const off = await loadWith(async () => ({ modelKey: KEY, modelUrl: URL_, profile: null, record: record('off') }));
  assert.deepEqual(off.lidShape, { modelKey: KEY, on: false });
  assert.deepEqual(lidsViewOf(off.lids, off.lidShape), { modelKey: KEY, on: false, blinks: true, reshaped: false, point: null, shutsAtOne: true }, 'Gene already just closes');
  const on = await loadWith(async () => ({ modelKey: KEY, modelUrl: URL_, profile: null, record: null }));
  assert.deepEqual(on.lidShape, { modelKey: KEY, on: true });
  const old = await loadWith(undefined); // a port without the read (an older host): on, and no key to follow a flip by
  assert.deepEqual(old.lidShape, LID_SHAPE_DEFAULT);
});

test('the row\'s view of a load: a model with winks only still blinks; reshaped when any lid was redrawn', () => {
  const read = (reshaped: boolean, point: number | null, why = 'read') => ({ point, eyes: [], why, reshaped }) as never;
  assert.deepEqual(lidsViewOf({ blink: read(false, null, 'no-blink'), blinkLeft: read(true, 0.8), blinkRight: read(false, 0.8) }, { modelKey: KEY, on: true }),
    { modelKey: KEY, on: true, blinks: true, reshaped: true, point: 0.8, shutsAtOne: false });
  const none = read(false, null, 'no-blink');
  assert.deepEqual(lidsViewOf({ blink: none, blinkLeft: none, blinkRight: none }, LID_SHAPE_DEFAULT), { modelKey: null, on: true, blinks: false, reshaped: false, point: null, shutsAtOne: false });
});

test('试一下 on 闭眼修整 closes her eyes like 能闭眼, with the switch on or off, and only on a model that blinks', () => {
  const blinks = deriveModelCapabilities({ morphs: { blink: { index: 0 } }, bones: { map: {} } }, { lidShape: 'off' });
  assert.deepEqual([blinks.lidShape.detected, blinks.lidShape.enabled], [true, false]);
  const ctx = (card: typeof blinks | null): WindowCapabilityContext => ({ ready: true, card, faceBlocked: false, mouthBlocked: false, lids: true, mouth: false, mood: false,
    blush: false, head: false, headOwned: false, drowsy: false, tears: false, free: false });
  const owner = {}, previews = new WindowCapabilityPreviews();
  assert.equal(previews.start('lidShape', owner, ctx(blinks)), true, 'off: still shown, to look at the author\'s shape');
  let closure = 0; for (let i = 0; i < 6; i++) closure = previews.frame(0.1, owner).closure; // the stage's own clock, a frame at a time
  assert.ok(closure > 0.99, `her lids close as for 能闭眼 (${closure})`);
  const none = deriveModelCapabilities({ morphs: {}, bones: { map: {} } });
  assert.equal(new WindowCapabilityPreviews().start('lidShape', owner, ctx(none)), false, 'a model without a blink');
  const raw = new CapabilityPreviews(); raw.start('lidShape', 0, owner);
  assert.equal(raw.frame(0.6, owner).closure, 1);
});
