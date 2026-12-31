// I-297, the second round on the user's report of 2026-12-21 (a reviewer's three findings): she also has to be whole when she comes out on another screen
// than the one she was last on, when someone already stands on the narrow one, and after another model took her place. The two real screens
// (tests/helpers/two-screens.ts); record docs/claude/2026-12-21-i297-real-two-screens.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HerPlace } from '../electron/unbound/her-place';
import { PlaceKeeper } from '../electron/unbound/place-keeper';
import { seenBoth, standBeside } from '../shared/unbound/company/side-by-side';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { HALF_WIDTH_SHARE, halfAcross, lookOfPlacement, placementOfLook, sameScreen, type ScreenFrame } from '../shared/unbound/screen-terms';
import type { SavedDisplay } from '../shared/unbound/life/place-record';
import type { DisplayFacts, Rect } from '../shared/unbound/world';
import { settleStart, startPlacement } from '../src/unbound/her-spot';
import { NOTEBOOK, PORTRAIT, flush, twoScreens, type ScreenWindow } from './helpers/two-screens';
import { stageWorld } from './helpers/stage-world';
import { geneFigure } from './helpers/unbound-gene';

const H = 1.6;
const lookOf = (s: UnboundScene) => lookOfPlacement(s.world, H, s.world.placement)!;
/** How far inside her nearer side is (px of the window; negative: cut). */
const inside = (s: UnboundScene, halfM: number) => {
  const look = lookOf(s), half = halfAcross(s.world, look.size, halfM / H)!, w = s.world.workArea.width;
  return Math.min(look.across - half, 1 - look.across - half) * w;
};
const SMALL_ON: Record<number, Rect> = { [NOTEBOOK.id!]: { x: 560, y: 300, width: 400, height: 560 }, [PORTRAIT.id!]: { x: -560, y: 200, width: 400, height: 560 } };
const stand = (w: ReturnType<typeof twoScreens>, win: ScreenWindow, across: number, size: number) => { w.host.arrived(placementOfLook(w.scene(win).world, H, { across, size })!); };

for (const [name, from, to] of [['notebook to portrait', NOTEBOOK, PORTRAIT], ['portrait to notebook', PORTRAIT, NOTEBOOK]] as [string, DisplayFacts, DisplayFacts][]) {
  test(`back to the small window, moved to the other screen, out again (${name}): whole, and as big as you saw her`, async t => {
    for (const across of [0.1, 0.2, 0.4, 0.75, 0.87]) {
      const w = twoScreens(); t.after(() => w.host.quit());
      w.small.bounds = { ...SMALL_ON[from.id!]! };
      const win = await w.enter(); stand(w, win, across, 0.6);
      w.host.exit(); await flush();
      w.small.bounds = { ...SMALL_ON[to.id!]! };
      const again = await w.enter(), s = w.scene(again), look = lookOf(s);
      assert.equal(w.host.displayOn, to.id);
      assert.ok(inside(s, 0.3) > 0, `from ${across}: ${JSON.stringify(look)}, ${inside(s, 0.3).toFixed(0)} px`);
      assert.ok(Math.abs(look.size - 0.6) < 0.01, `size ${look.size}`);
      if (across === 0.4) assert.ok(Math.abs(look.across - 0.4) < 0.01, 'whole already: the same share across');
    }
  });
}

test('out again on the same screen: exactly where she stood, even where you left her at its edge', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter(); stand(w, win, 0.95, 0.77);
  const before = w.scene(win).world.placement;
  w.host.exit(); await flush();
  assert.deepEqual(w.scene(await w.enter()).world.placement, before);
});

const frameOf = (d: DisplayFacts, widthM: number, heightM: number): ScreenFrame => ({ screen: { widthM, heightM } as never, display: d.bounds, workArea: d.workArea, viewerDistanceM: 0.55 });
const NOTE = frameOf(NOTEBOOK, 0.301, 0.188), PORT = frameOf(PORTRAIT, 0.19, 0.338);
const saved = (d: DisplayFacts): SavedDisplay => ({ id: d.id!, bounds: d.bounds });
const file = (value: unknown) => ({ value, load: async () => value, save(v: unknown) { this.value = v; }, clear() { this.value = null; } });

test('a place kept in the file: the last one comes out whole; the default one exactly as you set it on a screen of that shape, whole on another', async () => {
  const first = () => ({ across: 0.78, size: 0.5 }), place = { version: 2, across: 0.82, size: 0.77 };
  const last = new PlaceKeeper(() => ({ last: file(place) })); await last.load();
  assert.deepEqual(last.startAt(PORT, null, first), { look: { across: 0.82, size: 0.77, whole: true } });
  assert.deepEqual(new PlaceKeeper(() => ({})).startAt(PORT, null, first), { look: { across: 0.78, size: 0.5, whole: true } }, 'the first appearance too');
  // Set on the notebook while it was the only screen: its record names no display, so it was the primary one's.
  let on: DisplayFacts = NOTEBOOK, frame = NOTE;
  const at = () => ({ frame, at: placementOfLook(frame, H, { across: 0.93, size: 0.7 })!, heightM: H });
  const old = new PlaceKeeper(() => ({ fixed: file(place) }), () => null, () => null, () => saved(PORTRAIT), () => NOTEBOOK.bounds); await old.load();
  assert.deepEqual(old.startAt(NOTE, null, first), { look: { across: 0.82, size: 0.77 } });
  assert.deepEqual(old.startAt(PORT, null, first), { look: { across: 0.82, size: 0.77, whole: true } });
  // Set on the portrait screen now: that is where it is exact, whichever screen is the primary.
  const kept = file(null), keeper = new PlaceKeeper(() => ({ fixed: kept }), at, () => 'gene', () => saved(on), () => NOTEBOOK.bounds); await keeper.load();
  on = PORTRAIT; frame = PORT;
  assert.equal(keeper.keepHere(), 'kept');
  const again = new PlaceKeeper(() => ({ fixed: file(JSON.parse(JSON.stringify(kept.value))) }), () => null, () => 'gene', () => saved(NOTEBOOK), () => NOTEBOOK.bounds); await again.load();
  assert.equal(again.startAt(PORT, null, first).look?.whole, undefined);
  assert.equal(again.startAt(NOTE, null, first).look?.whole, true);
});

test('which metres mean the same picture: another place on the desk does not matter, another size or usable area does', () => {
  const moved = { x: 3000, y: -200, width: 1536, height: 960 };
  assert.equal(sameScreen(NOTE, { ...NOTE, display: moved, workArea: { ...moved, height: 912 } }), true);
  assert.equal(sameScreen(NOTE, PORT), false);
  assert.equal(sameScreen(NOTE, { ...NOTE, workArea: { x: 60, y: 0, width: 1476, height: 960 } }), false);
});

test('someone already stands on the portrait screen: the one pushed over is whole too, beside her or a row behind', async () => {
  for (const size of [0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.77]) {
    const w = stageWorld({ displays: [NOTEBOOK, PORTRAIT], cursor: () => PORTRAIT.id, small: { x: 1000, y: 300, width: 400, height: 560 } });
    const main = await w.enter(), other = await w.bringOut('vrm-a', H);
    const sceneOf = async (win: typeof main) => await w.call(UNBOUND_REQUESTS.getScene, win) as UnboundScene;
    w.stage.hostOf('vrm-a')!.arrived(placementOfLook((await sceneOf(other)).world, H, { across: 0.5, size })!);
    w.host.arrived(placementOfLook((await sceneOf(main)).world, H, { across: 0.3, size })!);
    await w.call(UNBOUND_REQUESTS.edge, main, -1); await flush();
    const a = await sceneOf(main), b = await sceneOf(other);
    assert.deepEqual(a.world.window, PORTRAIT.workArea);
    for (const s of [a, b]) assert.ok(inside(s, HALF_WIDTH_SHARE * H) >= 0, `size ${size}: cut by ${(-inside(s, HALF_WIDTH_SHARE * H)).toFixed(0)} px`);
    assert.ok(Math.hypot(a.world.placement.xM - b.world.placement.xM, a.world.placement.depthM - b.world.placement.depthM) >= 0.6, `size ${size}: inside each other`);
    w.host.exit(); await flush(); w.host.quit();
  }
});

test('someone is asked out onto the portrait screen where you two already are: whole (as wide as the screen: in its middle), never half over the edge', async () => {
  const w = stageWorld({ displays: [NOTEBOOK, PORTRAIT], cursor: () => PORTRAIT.id, small: { ...SMALL_ON[PORTRAIT.id!]! } });
  const main = await w.enter(), other = await w.bringOut('vrm-a', H);
  const [a, b] = [await w.call(UNBOUND_REQUESTS.getScene, main), await w.call(UNBOUND_REQUESTS.getScene, other)] as UnboundScene[];
  for (const s of [a!, b!]) {
    assert.deepEqual(s.world.window, PORTRAIT.workArea);
    const look = lookOf(s), half = halfAcross(s.world, look.size)!;
    assert.ok(half > 0.48 ? Math.abs(look.across - 0.5) < 0.01 : inside(s, HALF_WIDTH_SHARE * H) >= 0, `${JSON.stringify(look)} ±${half}`);
  }
  assert.ok(Math.hypot(a!.world.placement.xM - b!.world.placement.xM, a!.world.placement.depthM - b!.world.placement.depthM) >= 0.6);
  w.host.exit(); await flush(); w.host.quit();
});

test('her kept place on the portrait screen is taken: she comes out clear of whoever stands there, and whole', async () => {
  for (const size of [0.45, 0.5, 0.55, 0.65, 0.77]) {
    const keeper = new PlaceKeeper(() => ({ last: file({ version: 2, across: 0.5, size }) })); await keeper.load();
    const her = new HerPlace(keeper, () => ({ ...PORT }) as never), there = placementOfLook(PORT, H, { across: 0.5, size })!;
    her.clearStart = (at, frame, body) => standBeside(frame, { ...at, heightM: body.heightM, halfM: body.halfM }, [{ ...there, heightM: H }], { whole: body.whole });
    her.place(PORT, true);
    assert.equal(her.ready(H), true);
    const at = her.placement!, look = lookOfPlacement(PORT, H, at)!, half = halfAcross(PORT, look.size)!;
    assert.ok(look.across - half >= 0 && look.across + half <= 1, `size ${size}: ${JSON.stringify(look)} ±${half}`);
    assert.ok(Math.hypot(at.xM - there.xM, at.depthM - there.depthM) >= 0.53 - 1e-9 && seenBoth(PORT, { ...at, heightM: H }, { ...there, heightM: H }), `size ${size}: beside her, not before or behind her`);
  }
});

test('another, wider model took her place while she was out: pushed over, the one that stands there now is whole', async t => {
  for (const [enter, now] of [[0.25, 0.45], [0.3, 0.55]] as const) {
    const w = twoScreens({ halfWidthM: enter }); t.after(() => w.host.quit());
    const win = await w.enter(); stand(w, win, 0.3, 0.55);
    const before = w.scene(win).world;
    await w.call(UNBOUND_REQUESTS.ready, win, { ok: true, modelHeightM: H, halfWidthM: now });
    assert.deepEqual(w.scene(win).world, before, 'hearing it moves nothing');
    await w.call(UNBOUND_REQUESTS.ready, win, { ok: false, error: 'x' }); // a page's failure is not a body
    await w.call(UNBOUND_REQUESTS.edge, win, -1);
    assert.ok(inside(w.scene(win), now) > 0, `${enter} -> ${now}: cut by ${(-inside(w.scene(win), now)).toFixed(0)} px`);
  }
});

test('the first frame: with her own width the page puts her where the host then says, before anything is drawn; the host\'s answer moves nothing', async t => {
  for (const halfM of [0.2, 0.3, 0.5]) {
    const w = twoScreens(); t.after(() => w.host.quit());
    const win = await w.enter(); stand(w, win, 0.87, 0.6);
    w.host.exit(); await flush();
    w.small.bounds = { ...SMALL_ON[PORTRAIT.id!]! };
    w.host.enter(); await flush();
    const page = w.windows.at(-1)!, scene = w.scene(page);
    const { figure, fixture } = await geneFigure(scene.world.placement); t.after(() => { figure.dispose(); fixture.close(); });
    figure.place(startPlacement(scene, figure.mesh)); figure.frame(0);
    const body = settleStart(figure, scene, halfM), stands = figure.placement;
    await w.call(UNBOUND_REQUESTS.ready, page, { ok: true, ...body }); await flush();
    const at = w.scene(page).world.placement;
    assert.ok(Math.hypot(at.xM - stands.xM, at.depthM - stands.depthM) < 1e-6, `${JSON.stringify(stands)} against ${JSON.stringify(at)}`);
    const look = lookOfPlacement(w.scene(page).world, body.modelHeightM, at)!, half = halfAcross(w.scene(page).world, look.size, halfM / body.modelHeightM)!;
    assert.ok(look.across + half < 1 && look.across - half > 0);
  }
});
