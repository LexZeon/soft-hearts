// Full screen while her model changes, and when the next one cannot be made (review c632, docs/claude/2026-12-24-review-c632-swap.md): the
// page's own rules (src/unbound/figure-swap.ts, figure-scene.ts, old-stays.ts, figure-next.ts), driven as src/unbound/main.ts applyScene does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import { keyOfFigure, keyOfMotion, refreshLoadedFigure } from '../src/unbound/figure-scene';
import { FigureSwap } from '../src/unbound/figure-swap';
import { prepareFigure } from '../src/unbound/figure-next';
import { UnboundFigure } from '../src/unbound/figure';
import { OLD_STAYS_AT_MOST_MS, whileOldStays } from '../src/unbound/old-stays';
import { LID_SHAPE_DEFAULT, LidShapeFollow } from '../src/unbound/model/lid-shape-choice';
import { prepareSwap } from '../src/unbound/window-mode/window-handover';
import { placeholderWorld } from '../src/unbound/camera';
import { over, settingsFor, swapStage } from './helpers/swap-stage';
import { flush, twoScreens } from './helpers/two-screens';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';

const scene = (model: string, xM: number, more: Partial<UnboundScene> = {}): UnboundScene => ({
  revision: 1, modelUrl: `mmd-asset://test/${model}.pmx`, reviewed: true, debug: false, breath: 0.5, characterId: `card-${model}`,
  motion: { pose: null, gesture: null, expression: null, legacy: false }, body: { ...UNBOUND_BODY_DEFAULTS },
  world: { ...placeholderWorld(1600, 900), placement: { xM, depthM: 3 } }, physics: null, ...more,
});

/** The page around the rules: what reached the figure on screen, and which models were asked for. */
function page(first: UnboundScene) {
  const swap = new FigureSwap(), calls: string[] = [], asked: string[] = [], released: number[] = [];
  const figure = { place(at: { xM: number }) { calls.push(`place ${at.xM}`); }, setBreath(v: number) { calls.push(`breath ${v}`); }, setGait() { calls.push('gait'); }, setStance() { calls.push('stance'); }, faceToward() { calls.push('toward'); } };
  let current: UnboundScene | null = null, motionKey = '';
  const apply = (s: UnboundScene) => {
    current = swap.take(s, current);
    refreshLoadedFigure(figure as never, swap.standsIn ? current : s, { placementHeld: false, figureKey: swap.asked, shownKey: swap.shown, motionKey, characterId: swap.characterId,
      held: { pulls: { cancel() { released.push(1); } }, fog: { clear() {} }, nearReturn: { cancel() {} } }, loadModel: s => { asked.push(s.modelUrl!); swap.asked = keyOfFigure(s); swap.changing = true; },
      loadMotion: () => { calls.push('motion'); }, physics: { differs: () => false }, syncPhysics: () => {} });
    swap.characterId = current.characterId ?? swap.characterId;
  };
  const arrive = (s: UnboundScene) => { swap.changing = false; swap.arrived(s); motionKey = keyOfMotion(s); current = s; apply(swap.newest ?? s); };
  const fail = () => { swap.changing = false; swap.gaveUp(); apply(swap.newest!); };
  swap.newest = first; arrive(first); calls.length = 0;
  return { swap, calls, asked, released, apply, arrive, fail, get current() { return current!; } };
}

test('a scene that names another model asks for it and leaves the one on screen as she is; the hand on the old character is let go', () => {
  const p = page(scene('a', 0.2));
  p.apply(scene('b', -0.7, { breath: 0.9, debug: true, body: { ...UNBOUND_BODY_DEFAULTS, walkSpeedMps: 1.2 } }));
  p.apply(scene('b', -0.8, { breath: 0.9, debug: true })); // another scene while it is prepared
  assert.deepEqual(p.calls, [], 'not moved, not re-posed');
  assert.deepEqual(p.asked, ['mmd-asset://test/b.pmx'], 'asked for once');
  assert.ok(p.released.length > 0);
  assert.deepEqual([p.current.world.placement.xM, p.current.breath, p.current.characterId, p.current.modelUrl], [0.2, 0.5, 'card-a', 'mmd-asset://test/a.pmx'], 'she goes by her own scene');
  assert.equal(p.current.debug, true, 'the room is the new one');
});

test('the next one gets what came while she was prepared', () => {
  const p = page(scene('a', 0.2)), b = scene('b', -0.7);
  p.apply(b); p.apply(scene('b', -0.8, { breath: 0.9 }));
  p.arrive(b);
  assert.deepEqual(p.calls.slice(0, 2), ['place -0.8', 'breath 0.9']);
  assert.equal(p.swap.characterId, 'card-b');
});

test('another screen meanwhile: the one on screen goes by that screen\'s metres', () => {
  const p = page(scene('a', 0.2)), b = scene('b', -0.7);
  p.apply({ ...b, world: { ...b.world, floor: 1 } });
  assert.equal(p.current.world.placement.xM, -0.7);
});

test('the next one cannot be made: the one on screen stands in for her, with her own model, and scenes reach her again', () => {
  const p = page(scene('a', 0.2));
  p.apply(scene('b', -0.7, { breath: 0.9 })); p.fail();
  assert.equal(p.swap.standsIn, true);
  assert.deepEqual([p.current.modelUrl, p.current.characterId], ['mmd-asset://test/a.pmx', 'card-b']);
  assert.deepEqual(p.calls.slice(0, 2), ['place -0.7', 'breath 0.9'], 'she follows the scene (she walks there)');
  p.calls.length = 0;
  p.apply(scene('b', -0.6, { breath: 0.9, revision: 2 }));
  assert.equal(p.calls[0], 'place -0.6', 'her own walk');
  assert.equal(p.asked.length, 1, 'and does not ask for the broken model again');
});

test('the model that failed is tried again when the host says the scene again, and when another was picked in between', () => {
  const p = page(scene('a', 0.2)), b = scene('b', -0.7);
  p.apply(b); p.fail();
  p.apply({ ...b, revision: 2 });
  assert.equal(p.asked.length, 2, 'said again');
  p.fail(); p.apply(scene('c', 0)); p.fail(); p.apply({ ...b, revision: 3 });
  assert.deepEqual(p.asked.map(url => url.slice(-5, -4)), ['b', 'b', 'c', 'b']);
  p.fail(); p.apply(scene('a', 0.2, { revision: 4 }));
  assert.equal(p.swap.standsIn, false, 'her own again: nothing to load');
  assert.equal(p.asked.length, 4);
});

test('she fades only for a next one that is ready; a failure leaves her shown', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const steps: string[] = [], fade = () => { steps.push('fade'); };
  assert.match(String(await over(whileOldStays(fade, 100, () => true, async () => { throw new Error('no such file'); }), 'the failure')), /no such file/);
  t.mock.timers.tick(OLD_STAYS_AT_MOST_MS + 1);
  assert.equal(steps.length, 0);
  const done = whileOldStays(fade, 100, () => true, async () => 'next').then(next => { steps.push(next); });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual(steps, ['fade'], 'not handed over before she has faded');
  t.mock.timers.tick(100); await done;
  assert.deepEqual(steps, ['fade', 'next']);
});

test('a built model that cannot be completed is let go (both windows)', async t => {
  let disposed = 0;
  const mesh = { morphTargetInfluences: [], morphTargetDictionary: {}, geometry: null, skeleton: null, name: 'mesh' }, figure = { mesh, head: null };
  const model = { mesh, figure, body: { figure, dispose() { disposed++; } }, standard: null, profile: null, reviewed: false, textures: Promise.reject(new Error('textures')) };
  await assert.rejects(prepareSwap(model as never, settingsFor('http://model.invalid/a.pmx') as never, {} as never, (async () => false) as never), /textures/);
  assert.equal(disposed, 1);

  swapStage(t); // the synthetic model over fetch
  const good = globalThis.fetch, dispose = UnboundFigure.prototype.dispose;
  let let_go = 0;
  UnboundFigure.prototype.dispose = function (this: UnboundFigure) { let_go++; return dispose.call(this); };
  t.after(() => { UnboundFigure.prototype.dispose = dispose; });
  globalThis.fetch = async input => { const url = String((input as Request)?.url ?? input); return url.endsWith('.vmd') ? new Response('gone', { status: 404 }) : good(input); };
  const next = scene('b', 0, { modelUrl: 'http://model.invalid/b.vrm', reviewed: false, motion: { pose: null, gesture: 'http://model.invalid/wave.vmd', expression: null, legacy: false } });
  await assert.rejects(prepareFigure(next, { lidShape: Promise.resolve(LID_SHAPE_DEFAULT), current: () => true, step() {} }), /wave\.vmd|404/);
  assert.equal(let_go, 1);
  await assert.rejects(prepareFigure({ ...next, modelUrl: null }, { lidShape: Promise.resolve(LID_SHAPE_DEFAULT), current: () => true, step() {} }), /还没有选模型/);
});

test('the eyelid switch: when the next model could not be made, flips for the one still shown are followed again', () => {
  const follow = new LidShapeFollow(), flip = (key: string, lidShape: string) => ({ modelKey: key, record: { choices: { lidShape } } });
  follow.loading(); follow.loaded({ modelKey: 'a', on: true });
  follow.loading(); follow.stays();
  assert.equal(follow.heard(flip('a', 'off')), true);
  follow.loading(); follow.stays(); // that reload failed too: still made with the first choice
  assert.equal(follow.heard(flip('a', 'off')), true);
});

test('the host: a scene is not sent twice, except after the page said its model could not be made (then it may be tried again)', async () => {
  const x = twoScreens(), win = await x.enter();
  x.host.refresh(); await flush();
  const sent = win.scenes.length;
  x.host.refresh(); await flush();
  assert.equal(win.scenes.length, sent, 'nothing changed: nothing sent');
  await x.call(UNBOUND_REQUESTS.ready, win, { ok: false, error: 'cannot be read' }); await flush();
  assert.equal(win.scenes.length, sent, 'the failure itself asks for nothing');
  x.host.refresh(); await flush();
  assert.equal(win.scenes.length, sent + 1);
});
