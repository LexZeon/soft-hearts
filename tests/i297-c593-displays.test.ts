// DeepSeek review c593 items 1 and 2 (I-297 step 2, several on stage on separate displays; docs/claude/2026-12-14-deepseek-c593-displays.md).
// Thanks to DeepSeek: both repros (.local/deepseek/c593/repro) failed on the base exactly as described and led straight to the cause.
//  1. A body's metres mean something only on the display it was reported on. One pushed (or unplugged) onto another display is where her host
//     put her until her page reports from there, not her old display's last body: the next one to arrive there keeps clear of her.
//  2. The display a newcomer comes out on is the one the cursor was on at the click, read before the card read waits on anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageWorld, flush, type StageWindow } from './helpers/stage-world';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { UNBOUND_STAGE_EVENTS, UNBOUND_STAGE_REQUESTS, type StageBody, type StageView } from '../shared/unbound/company';
import { placementAcross, type DisplayFacts } from '../shared/unbound/world';

/** The primary: 2560x1440 at 167% (1536x864 DIP); the second: 1920x1080 at 100%, to its right (as in i297-stage-displays.test.ts). */
const P: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 816 }, scaleFactor: 5 / 3, internal: false };
const S: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 }, workArea: { x: 1536, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, internal: false };

const body = (over: Partial<StageBody> = {}): StageBody => ({ xM: 0, depthM: 3, radiusM: 0.25, heightM: 1.6, faceM: 1.47, dipM: 0, vxM: 0, vdM: 0, pulled: false, closing: false, free: true, ...over });
const sceneOf = async (w: ReturnType<typeof stageWorld>, win: StageWindow) => await w.call(UNBOUND_REQUESTS.getScene, win) as UnboundScene;
const push = async (w: ReturnType<typeof stageWorld>, win: StageWindow, side: -1 | 1) => { await w.call(UNBOUND_REQUESTS.edge, win, side); await flush(); };
const apart = (a: { xM: number; depthM: number }, b: { xM: number; depthM: number }) => Math.hypot(a.xM - b.xM, a.depthM - b.depthM);

test('c593 item 1: two pushed to the same display one after the other: the second arrives clear of the first, who has not reported from there yet', async () => {
  const cursor = { on: 1 };
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on });
  await w.enter();
  const a = await w.bringOut('vrm-a', 1.6), b = await w.bringOut('pmx-b', 1.6);
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: 5, depthM: 3 })); // both report from the primary, far from where they will arrive
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: -5, depthM: 3 }));

  await push(w, a, 1);
  const aAt = (await sceneOf(w, a)).world.placement;
  await push(w, b, 1); // before A's page reports from the second display
  const bAt = (await sceneOf(w, b)).world.placement;

  assert.deepEqual([w.stage.displayOf('vrm-a'), w.stage.displayOf('pmx-b')], [2, 2]);
  assert.ok(apart(aAt, bAt) >= 0.5, `B clear of A: A=${JSON.stringify(aAt)} B=${JSON.stringify(bAt)} apart ${apart(aAt, bAt)}`);
  // and B's page hears A where she is on the second display, not at her old display's body
  const seen = (b.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView).others.find(o => o.id === 'vrm-a');
  assert.ok(seen, 'A is in B\'s room');
  assert.ok(apart(seen, aAt) < 1e-9, `A where her host put her: ${JSON.stringify(seen)}`);
  // once A reports from the second display, that report is used again
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: aAt.xM + 0.2, depthM: aAt.depthM }));
  const heard = (b.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView).others.find(o => o.id === 'vrm-a')!;
  assert.ok(Math.abs(heard.xM - (aAt.xM + 0.2)) < 1e-9, 'her new report counts');
  w.host.exit(); await flush(); w.host.quit();
});

test('c593 item 1: the display two stand on is unplugged: they come to the primary apart, not one inside the other', async () => {
  const cursor = { on: 2 };
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on, small: { x: 1000, y: 300, width: 400, height: 560 } });
  await w.enter();
  const a = await w.bringOut('vrm-a', 1.6), b = await w.bringOut('pmx-b', 1.6);
  const onS = (await sceneOf(w, a)).world;
  // Both stand at the same place on the second display's screen, as the user sees them (test data: only where each will land matters).
  const spot = placementAcross(onS, 0.5, 4);
  for (const win of [a, b]) await w.call(UNBOUND_STAGE_REQUESTS.body, win, { ...body({ xM: spot.xM, depthM: spot.depthM }), arrived: true });
  w.setDisplays([P]); await flush();
  assert.deepEqual([w.stage.displayOf('vrm-a'), w.stage.displayOf('pmx-b')], [1, 1]);
  const aAt = (await sceneOf(w, a)).world.placement, bAt = (await sceneOf(w, b)).world.placement;
  assert.ok(apart(aAt, bAt) >= 0.5, `apart on the primary: A=${JSON.stringify(aAt)} B=${JSON.stringify(bAt)} apart ${apart(aAt, bAt)}`);
  w.host.exit(); await flush(); w.host.quit();
});

test('c593 item 2: the cursor moves while the ask-out is still being answered: she comes out on the display clicked on', async () => {
  const cursor = { on: 1 };
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on });
  await w.enter();
  cursor.on = 2; // clicked on the second display
  const asked = w.host.company.set('vrm-a', true);
  cursor.on = 1; // the mouse moves on while the cards are read (the real read waits on a file)
  await asked;
  const a = await w.ready(1.7);
  assert.deepEqual((await sceneOf(w, a)).world.window, S.workArea, 'on the display under the cursor at the click');
  w.host.exit(); await flush(); w.host.quit();
});

test('c593 item 2: a click that does not ask anyone out leaves no display behind for a later entry', async () => {
  const cursor = { on: 2 };
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on });
  await w.enter();
  await w.host.company.set('vrm-a', false); // a send-back click for one not out: nothing is asked
  await w.host.company.set('nobody', true); // no such card: nothing is asked
  cursor.on = 1;
  const a = await w.bringOut('vrm-a', 1.7); // asked out now, with the cursor on the primary
  assert.deepEqual((await sceneOf(w, a)).world.window, P.workArea);
  w.host.exit(); await flush(); w.host.quit();
});
