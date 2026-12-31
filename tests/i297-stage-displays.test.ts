// I-297 step 2:
// several on stage, each on her own display. Two fake displays like the user's (the primary at about 167%, the second at 100%, side by side),
// the real stage, the real hosts and the real place files (tests/helpers/stage-world.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stageWorld, flush, type StageWindow, type StageWorldOptions } from './helpers/stage-world';
import { MAIN_KEY } from '../electron/unbound/company/stage';
import { entryDisplayFor, findDisplay, sameDisplay } from '../electron/unbound/company/display-room';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { UNBOUND_STAGE_EVENTS, UNBOUND_STAGE_REQUESTS, asideGoal, keepApart, obstaclesFor, type StageBody, type StageView } from '../shared/unbound/company';
import { lookOfPlacement, type ScreenFrame } from '../shared/unbound/screen-terms';
import { parseSavedPlace } from '../shared/unbound/life/place-record';
import { parsePlaceBook, placeBookFile } from '../shared/unbound/company/place-book';
import { placementAcross, type DisplayFacts } from '../shared/unbound/world';

/** The primary: 2560x1440 at 167% (1536x864 DIP); the second: 1920x1080 at 100%, to its right. */
const P: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 816 }, scaleFactor: 5 / 3, internal: false };
const S: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 }, workArea: { x: 1536, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, internal: false };

const body = (over: Partial<StageBody> = {}): StageBody => ({ xM: 0, depthM: 3, radiusM: 0.25, heightM: 1.6, faceM: 1.47, dipM: 0, vxM: 0, vdM: 0, pulled: false, closing: false, free: true, ...over });
const sceneOf = async (w: ReturnType<typeof stageWorld>, win: StageWindow) => await w.call(UNBOUND_REQUESTS.getScene, win) as UnboundScene;
const viewOf = (win: StageWindow) => win.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView;
const othersOf = (win: StageWindow) => viewOf(win).others.map(o => o.id).sort();
const lookOf = (s: UnboundScene, heightM: number) => lookOfPlacement(s.world as unknown as ScreenFrame, heightM, s.world.placement)!;

function twoDisplays(over: StageWorldOptions = {}) {
  const cursor = { on: 1 as number | undefined };
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on, small: { x: 1000, y: 300, width: 400, height: 560 }, ...over });
  return { w, cursor };
}
/** One more out through the panel with the cursor on display `on`. */
const outOn = async (t: ReturnType<typeof twoDisplays>, id: string, on: number, heightM = 1.6) => { t.cursor.on = on; return t.w.bringOut(id, heightM); };
const push = async (w: ReturnType<typeof stageWorld>, win: StageWindow, side: -1 | 1) => { await w.call(UNBOUND_REQUESTS.edge, win, side); await flush(); };

test('pushing B past the edge moves only B; the others stay where they were, and then the first one moves alone too', async () => {
  const t = twoDisplays(), w = t.w;
  const main = await w.enter(), a = await outOn(t, 'vrm-a', 1, 1.7), b = await outOn(t, 'pmx-b', 1, 1.5);
  for (const win of [main, a, b]) assert.deepEqual((await sceneOf(w, win)).world.window, P.workArea, 'all three on the primary');
  const before = { main: (await sceneOf(w, main)).world, a: (await sceneOf(w, a)).world, mainSets: main.bounds.length, aSets: a.bounds.length, small: { ...w.small.bounds } };
  await push(w, b, 1);
  assert.deepEqual((await sceneOf(w, b)).world.window, S.workArea, 'B is on the second display');
  assert.deepEqual(b.bounds.at(-1), S.workArea, 'her own window went there');
  assert.deepEqual((await sceneOf(w, main)).world, before.main, 'the first one did not move');
  assert.deepEqual((await sceneOf(w, a)).world, before.a, 'A did not move');
  assert.equal(main.bounds.length, before.mainSets); assert.equal(a.bounds.length, before.aSets);
  assert.deepEqual(w.small.bounds, before.small, 'the small window stays with the first one');
  assert.deepEqual([MAIN_KEY, 'vrm-a', 'pmx-b'].map(key => w.stage.displayOf(key)), [1, 1, 2]);
  // The first one pushed: she moves with the small window; A stays, B stays.
  await push(w, main, 1);
  assert.deepEqual([MAIN_KEY, 'vrm-a', 'pmx-b'].map(key => w.stage.displayOf(key)), [2, 1, 2]);
  assert.ok(w.small.bounds.x >= S.workArea.x, 'the small window went with the first one');
  assert.deepEqual((await sceneOf(w, a)).world, before.a);
  w.host.exit(); await flush(); w.host.quit();
});

test('each display is its own room: a page hears only the ones on her display; the window order is per display; present and focus stay the whole stage\'s', async () => {
  const t = twoDisplays(), w = t.w;
  const main = await w.enter(), a = await outOn(t, 'vrm-a', 1), b = await outOn(t, 'pmx-b', 2);
  await w.call(UNBOUND_STAGE_REQUESTS.body, main, body({ xM: -0.3, depthM: 3 }));
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: 0.3, depthM: 2.5 }));
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: 0.3, depthM: 2.2 }));
  assert.deepEqual(othersOf(main), ['vrm-a']); assert.deepEqual(othersOf(a), [MAIN_KEY]); assert.deepEqual(othersOf(b), []);
  for (const win of [main, a, b]) { assert.equal(viewOf(win).present, 3, 'the frame-cost guard and the idle pace still count everyone'); assert.equal(viewOf(win).focus, MAIN_KEY); }
  const stack = w.stage.world.stack;
  assert.ok(stack.indexOf(MAIN_KEY) < stack.indexOf('vrm-a'), 'A nearer than the first one on the primary: above her');
  const raisedBefore = w.raised.length;
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: 0.3, depthM: 6 })); // B walks far back and near again on her own display
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: 0.3, depthM: 1.6 }));
  assert.equal(w.raised.length, raisedBefore, 'her depth never re-sorts the windows on the other display');
  await w.call(UNBOUND_REQUESTS.touch, b, { part: 'head', side: null }); // you click B over there
  for (const win of [main, a, b]) assert.equal(viewOf(win).focus, 'pmx-b', 'who you are with is one for the whole stage');
  // A pushed over to B: now they share a room, and the first one is alone in hers.
  await push(w, a, 1);
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: -1.2, depthM: 2.5 }));
  assert.deepEqual(othersOf(main), []); assert.deepEqual(othersOf(a), ['pmx-b']); assert.deepEqual(othersOf(b), ['vrm-a']);
  w.host.exit(); await flush(); w.host.quit();
});

test('a newcomer you ask out comes out on the display under the cursor (read at the click)', async () => {
  const t = twoDisplays(), w = t.w;
  await w.enter();
  t.cursor.on = 2;
  await w.host.company.set('vrm-a', true);
  t.cursor.on = 1; // the mouse moved on before her page loaded: she still comes where you clicked
  const a = await w.ready(1.7);
  assert.deepEqual((await sceneOf(w, a)).world.window, S.workArea);
  const b = await outOn(t, 'pmx-b', 1, 1.5);
  assert.deepEqual((await sceneOf(w, b)).world.window, P.workArea);
  assert.deepEqual([MAIN_KEY, 'vrm-a', 'pmx-b'].map(key => w.stage.displayOf(key)), [1, 2, 1]);
  w.host.exit(); await flush(); w.host.quit();
});

test('anything that needs touching happens only on one display: across displays nobody steps aside, holds short or comes out clear of the other; on one display all of it still works', async () => {
  const t = twoDisplays(), w = t.w;
  await w.enter();
  const a = await outOn(t, 'vrm-a', 1), b = await outOn(t, 'pmx-b', 1);
  const bounds = { minX: -3, maxX: 3, minDepthM: 1.5, maxDepthM: 20 };
  // A walks straight at B (her goal is past B, she is close and coming nearer).
  const bAt = body({ xM: 0.6, depthM: 3 }), aComing = body({ xM: 0, depthM: 3, vxM: 0.8, free: false, goal: { xM: 1.4, depthM: 3 } });
  const report = async () => { await w.call(UNBOUND_STAGE_REQUESTS.body, b, bAt); await w.call(UNBOUND_STAGE_REQUESTS.body, a, aComing); };
  const reactions = () => ({
    bStepsAside: asideGoal(bAt, viewOf(b).others, bounds) !== null,
    aHeldShort: keepApart({ x: aComing.xM, z: -aComing.depthM }, { x: 1.4, z: -3 }, obstaclesFor(0.25, viewOf(a).others, 0)).x < 1.4 - 1e-6,
    clearOfMoves: w.stage.clearOf('pmx-b', { xM: 1.4, depthM: 3 }, w.host.standsIn!, { heightM: 1.6, halfM: 0.2, whole: false }).xM !== 1.4, // where A is going (2026-12-25)
  });
  await report();
  assert.deepEqual(reactions(), { bStepsAside: true, aHeldShort: true, clearOfMoves: true }, 'one display: as before');
  await push(w, b, 1);
  await report(); // the same numbers, now on B's own floor over there
  assert.deepEqual(reactions(), { bStepsAside: false, aHeldShort: false, clearOfMoves: false }, 'another display: none of it starts');
  w.host.exit(); await flush(); w.host.quit();
});

test('pushed over to where someone stands: she arrives clear of her, not inside her', async () => {
  const t = twoDisplays(), w = t.w;
  const main = await w.enter(), a = await outOn(t, 'vrm-a', 2);
  const arrival = (await (async () => { await push(w, main, 1); return sceneOf(w, main); })()).world.placement; // where the first one steps in on the second display
  await push(w, a, -1); // A goes to the primary and back after the gap, to stand exactly where the first one will arrive
  const later = Date.now() + 5_000, real = Date.now; Date.now = () => later;
  try {
    await w.call(UNBOUND_STAGE_REQUESTS.body, main, body({ xM: -2, depthM: arrival.depthM }));
    await push(w, main, -1); // the first one back to the primary, then A to the second display at the first one's old arrival spot
    await push(w, a, 1);
    await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: arrival.xM, depthM: arrival.depthM }));
    Date.now = () => later + 5_000;
    await push(w, main, 1);
  } finally { Date.now = real; }
  const landed = (await sceneOf(w, main)).world.placement;
  assert.equal(w.stage.displayOf(MAIN_KEY), 2);
  assert.ok(Math.hypot(landed.xM - arrival.xM, landed.depthM - arrival.depthM) >= 0.5, `clear of A (${JSON.stringify(landed)} vs ${JSON.stringify(arrival)})`);
  w.host.exit(); await flush(); w.host.quit();
});

test('across displays they still talk: her words and mouth on her own display, one voice, the floor passes, your box opens beside the one you click', async () => {
  const owners = new Map([['r-a', 'vrm-a'], ['r-g', 'gene']]);
  const t = twoDisplays({ replyOwner: owners }), w = t.w;
  const main = await w.enter(), a = await outOn(t, 'vrm-a', 2);
  assert.equal(w.stage.displayOf('vrm-a'), 2);
  w.host.stream({ id: 'r-a', kind: 'chat', type: 'delta', text: '我在这边' });
  w.host.speaking(true);
  assert.equal(a.of(UNBOUND_EVENTS.bubble).length, 1, 'her bubble on her own display'); assert.equal(main.of(UNBOUND_EVENTS.bubble).length, 0);
  assert.deepEqual(a.of(UNBOUND_EVENTS.speaking), [true]); assert.deepEqual(main.of(UNBOUND_EVENTS.speaking), [], 'one mouth');
  w.host.stream({ id: 'r-g', kind: 'chat', type: 'delta', text: '听到了' });
  w.host.speaking(true);
  assert.deepEqual(main.of(UNBOUND_EVENTS.speaking), [], 'the first one waits for the floor though she is on another display');
  w.host.stream({ id: 'r-a', kind: 'chat', type: 'done', text: '' }); w.host.speaking(false);
  assert.equal(w.stage.floor.holder!.replyId, 'r-g', 'the floor passed across the displays');
  w.host.speaking(true);
  assert.deepEqual(main.of(UNBOUND_EVENTS.speaking), [true]);
  assert.deepEqual(w.stage.ids().sort(), ['gene', 'vrm-a'], 'both are on stage for the brain: they hear each other and take turns');
  await w.call(UNBOUND_REQUESTS.touch, a, { part: 'head', side: null });
  assert.equal(w.stage.addresseeId(), 'vrm-a');
  assert.deepEqual(w.stage.addressedHost().windowRect(), S.workArea, 'your box opens beside her, on her display');
  w.host.exit(); await flush(); w.host.quit();
});

test('each one\'s display is remembered in her own place record: she comes back on it; gone: on the primary, fully inside; a new id for the same screen still finds it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i297-step2-'));
  try {
    const t = twoDisplays({ placeDir: dir }), w = t.w;
    await w.enter();
    const a = await outOn(t, 'vrm-a', 1, 1.7);
    await push(w, a, 1); // over to the second display: her arrival is her last place, with that display
    const record = (await sceneOf(w, a)).world;
    assert.deepEqual(record.window, S.workArea);
    const walkTo = placementAcross(record, 0.3, 6); // then she walks over there (a place that may be kept): her record keeps that display too
    await w.call(UNBOUND_STAGE_REQUESTS.body, a, { ...body({ xM: walkTo.xM, depthM: walkTo.depthM, heightM: 1.7 }), arrived: true });
    const read = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'unbound-place.json'), 'utf8')) as { places: Record<string, { across: number; display?: { id: number } }> }; } catch { return null; } };
    for (let i = 0; i < 6_000 && !(Math.abs((read()?.places['vrm-a']?.across ?? 0) - 0.3) < 0.01); i++) await new Promise(resolve => setTimeout(resolve, 10)); // the write is atomic and queued
    const file = read()!;
    assert.equal(file.places['vrm-a']!.display?.id, 2, 'kept in her own record');
    assert.ok(Math.abs(file.places['vrm-a']!.across - 0.3) < 0.01, 'the walk wrote it');
    w.host.exit(); await flush();
    t.cursor.on = 1;
    await w.enter(); // the standing choice brings her back: not where the mouse is, where she was
    let again = await w.ready(1.7);
    assert.deepEqual((await sceneOf(w, again)).world.window, S.workArea);
    w.host.exit(); await flush();
    w.setDisplays([P, { ...S, id: 9 }]); // after a restart the same screen has another id
    await w.enter(); again = await w.ready(1.7);
    assert.deepEqual((await sceneOf(w, again)).world.window, S.workArea, 'found by its rectangle');
    w.host.exit(); await flush();
    w.setDisplays([P]); // the second display is gone
    await w.enter(); again = await w.ready(1.7);
    const back = await sceneOf(w, again);
    assert.deepEqual(back.world.window, P.workArea, 'on the primary');
    const look = lookOf(back, 1.7);
    assert.ok(look.across >= 0.05 && look.across <= 0.95, `fully inside: ${look.across}`);
    w.host.exit(); await flush(); w.host.quit();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a display unplugged during the session: only the ones on it come to the primary, fully inside; the first one does not move', async () => {
  const t = twoDisplays(), w = t.w;
  const main = await w.enter(), a = await outOn(t, 'vrm-a', 2, 1.7), b = await outOn(t, 'pmx-b', 2, 1.5);
  const mainBefore = (await sceneOf(w, main)).world;
  for (const [win, h] of [[main, 1.6], [a, 1.7], [b, 1.5]] as const) await w.call(UNBOUND_REQUESTS.ready, win, { ok: true, modelHeightM: h, outlineM: h * 0.12 }); // measured
  const onS = (await sceneOf(w, b)).world, far = placementAcross(onS, 0.35, 6); // far back, seen past the two standing near the glass
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, { ...body({ xM: far.xM, depthM: far.depthM, heightM: 1.5 }), arrived: true }); // B stands far back on the second display
  assert.ok(Math.abs(lookOf(await sceneOf(w, b), 1.5).across - 0.35) < 0.01);
  w.setDisplays([P]); await flush();
  assert.deepEqual([MAIN_KEY, 'vrm-a', 'pmx-b'].map(key => w.stage.displayOf(key)), [1, 1, 1]);
  assert.deepEqual((await sceneOf(w, main)).world.placement, mainBefore.placement, 'the first one stays where she stood');
  { const l = lookOf(await sceneOf(w, b), 1.5); assert.ok(Math.abs(l.across - 0.35) < 0.02, 'B as the user saw her: ' + JSON.stringify(l) + ' ' + JSON.stringify((await sceneOf(w, b)).world.placement)); }
  for (const [win, h] of [[a, 1.7], [b, 1.5]] as const) {
    const s = await sceneOf(w, win);
    assert.deepEqual(s.world.window, P.workArea); assert.deepEqual(win.bounds.at(-1), P.workArea);
    const look = lookOf(s, h);
    assert.ok(look.across >= 0.05 && look.across <= 0.95, `fully inside: ${look.across}`);
  }
  assert.deepEqual(othersOf(main), ['pmx-b', 'vrm-a'], 'one room again');
  w.host.exit(); await flush(); w.host.quit();
});

test('「三人同框」 off with two displays: the first one alone, pushed over exactly as in step 1; nothing is sent to the stage', async () => {
  const t = twoDisplays({ enabled: () => false }), w = t.w;
  const main = await w.enter();
  await w.host.company.set('vrm-a', true); await flush();
  assert.equal(w.stage.present, 1, 'nobody else comes out');
  const views = main.of(UNBOUND_STAGE_EVENTS.stage).length, before = lookOf(await sceneOf(w, main), 1.6);
  await push(w, main, 1);
  const after = await sceneOf(w, main);
  assert.deepEqual(after.world.window, S.workArea);
  assert.ok(Math.abs(lookOf(after, 1.6).size - before.size) < 0.02);
  assert.ok(lookOf(after, 1.6).across < 0.2, 'in from the left edge');
  assert.equal(main.of(UNBOUND_STAGE_EVENTS.stage).length, views, 'alone: no view for a move');
  w.host.exit(); await flush(); w.host.quit();
});

test('where another one comes out (pure): invited → the cursor\'s display; coming back → her remembered one, gone → the primary; nothing kept → the first one\'s; one display → nothing to choose', () => {
  const displays = [P, S];
  const remembered = { id: 2, bounds: { ...S.bounds } };
  assert.equal(entryDisplayFor({ displays, invitedOn: 2, remembered: { id: 1, bounds: { ...P.bounds } }, first: 1, primary: 1 }), 2);
  assert.equal(entryDisplayFor({ displays, remembered, first: 1, primary: 1 }), 2);
  assert.equal(entryDisplayFor({ displays: [P], remembered, first: 1, primary: 1 }), 1);
  assert.equal(entryDisplayFor({ displays, invitedOn: 7, remembered: null, first: 2, primary: 1 }), 2, 'a cursor display that is gone: as if not invited');
  assert.equal(entryDisplayFor({ displays: [{ bounds: P.bounds }], invitedOn: 1, remembered, first: 1, primary: 1 }), undefined);
  assert.equal(findDisplay([P, { ...S, id: 9 }], remembered), 9, 'same rectangle, new id');
  assert.equal(findDisplay([P, { ...S, bounds: { ...S.bounds, width: 2560 } }], remembered), null, 'same id, another screen: not hers');
  assert.equal(sameDisplay(undefined, 2), true); assert.equal(sameDisplay(1, 2), false); assert.equal(sameDisplay(2, 2), true);
});

test('the place record carries her display; a malformed display is left out, never the place; a record without one reads as before', () => {
  const kept = parseSavedPlace({ version: 2, across: 0.4, size: 0.5, display: { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 } } });
  assert.deepEqual(kept, { version: 2, across: 0.4, size: 0.5, display: { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 } } });
  for (const bad of [{ id: 1.5, bounds: S.bounds }, { id: 2, bounds: { x: 0, y: 0, width: 0, height: 10 } }, { id: 2 }, 'x', [1]]) {
    assert.deepEqual(parseSavedPlace({ version: 2, across: 0.4, size: 0.5, display: bad }), { version: 2, across: 0.4, size: 0.5 }, JSON.stringify(bad));
  }
  assert.deepEqual(parseSavedPlace({ version: 2, across: 0.4, size: 0.5 }), { version: 2, across: 0.4, size: 0.5 });
  const book = placeBookFile(parsePlaceBook({ version: 2, places: { a: kept, b: { version: 2, across: 0.6, size: 0.5 } } }).places);
  assert.equal(book.places.a!.version === 2 && book.places.a!.display?.id, 2);
  assert.equal('display' in book.places.b!, false);
});
