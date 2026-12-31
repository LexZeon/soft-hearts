// DeepSeek review c594 items 2 and 3 (I-297 step 2, several on stage on separate displays; docs/claude/2026-12-14-deepseek-c594-displays.md).
// Thanks to DeepSeek: both repros (.local/deepseek/c594/repro) failed on the base exactly as described.
//  2. A report is invalidated when her host moves her to another display: coming back to an earlier display before her page reports again does
//     not make that display's old report current again. Until a new report arrives she is where her host put her.
//  3. A click that asked one out but whose bring-out then failed leaves no display behind for a later entry with no click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageWorld, flush, type StageWindow } from './helpers/stage-world';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { UNBOUND_STAGE_EVENTS, UNBOUND_STAGE_REQUESTS, type StageBody, type StageView } from '../shared/unbound/company';
import type { DisplayFacts } from '../shared/unbound/world';
import { CompanyStage, type StageInstance } from '../electron/unbound/company/stage';
import type { UnboundHost } from '../electron/unbound/host';
import type { FanoutPort } from '../electron/unbound/company/ipc-fanout';
import { StageWorld } from '../electron/unbound/company/stage-world';

const P: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 816 }, scaleFactor: 5 / 3, internal: false };
const S: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 }, workArea: { x: 1536, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, internal: false };

const body = (over: Partial<StageBody> = {}): StageBody => ({ xM: 0, depthM: 3, radiusM: 0.25, heightM: 1.6, faceM: 1.47, dipM: 0, vxM: 0, vdM: 0, pulled: false, closing: false, free: true, ...over });
const sceneOf = async (w: ReturnType<typeof stageWorld>, win: StageWindow) => await w.call(UNBOUND_REQUESTS.getScene, win) as UnboundScene;
/** A push past the edge, `later` ms on (a push within a second of the last hand-over is ignored: no bouncing). */
async function push(w: ReturnType<typeof stageWorld>, win: StageWindow, side: -1 | 1, later = 0): Promise<void> {
  const real = Date.now, at = real() + later;
  if (later) Date.now = () => at;
  try { await w.call(UNBOUND_REQUESTS.edge, win, side); await flush(); } finally { Date.now = real; }
}

test('c594 item 2: back on an earlier display before her page reports again, she is where her host put her, not at that display\'s old report', async () => {
  const w = stageWorld({ displays: [P, S], cursor: () => 1 });
  await w.enter();
  const a = await w.bringOut('vrm-a', 1.6), b = await w.bringOut('pmx-b', 1.6);
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: 5, depthM: 3 })); // A's last report from the primary: nothing like where she comes back
  await w.call(UNBOUND_STAGE_REQUESTS.body, b, body({ xM: -5, depthM: 3 }));

  await push(w, a, 1); await push(w, a, -1, 2_000); // to the second display and back, her page silent in between
  assert.deepEqual([w.stage.displayOf('vrm-a'), w.stage.displayOf('pmx-b')], [1, 1]);
  const aAt = (await sceneOf(w, a)).world.placement;
  const seen = (b.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView).others.find(o => o.id === 'vrm-a');
  assert.ok(seen, 'A is in B\'s room on the primary');
  assert.ok(Math.abs(seen.xM - aAt.xM) < 1e-9 && Math.abs(seen.depthM - aAt.depthM) < 1e-9,
    `B hears A where her host put her (xM ${aAt.xM}), not her old report from the primary (xM ${seen.xM})`);
  assert.ok(Math.abs(w.stage.world.bodies().get('vrm-a')!.xM - aAt.xM) < 1e-9, 'and the shared bodies (clearOf, window order) use the same place');

  // Her first report after the return counts again.
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: aAt.xM + 0.3, depthM: aAt.depthM }));
  const heard = (b.of(UNBOUND_STAGE_EVENTS.stage).at(-1) as StageView).others.find(o => o.id === 'vrm-a')!;
  assert.ok(Math.abs(heard.xM - (aAt.xM + 0.3)) < 1e-9, 'her new report counts');
  w.host.exit(); await flush(); w.host.quit();
});

test('a body her page sent from the screen she just left, arriving after the hand-over, is nobody\'s place on the new one', async () => {
  const w = stageWorld({ displays: [P, S], cursor: () => 1 });
  await w.enter();
  const a = await w.bringOut('vrm-a', 1.6);
  await w.call(UNBOUND_REQUESTS.edge, a, 1);
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: 5, depthM: 3 })); // on its way when her window moved: the page has not stood there yet
  const at = (await sceneOf(w, a)).world.placement;
  assert.ok(Math.abs(w.stage.world.bodies().get('vrm-a')!.xM - at.xM) < 1e-9);
  await flush(); // her page stands there now
  await w.call(UNBOUND_STAGE_REQUESTS.body, a, body({ xM: at.xM + 0.2, depthM: at.depthM }));
  assert.ok(Math.abs(w.stage.world.bodies().get('vrm-a')!.xM - (at.xM + 0.2)) < 1e-9, 'and its reports count');
  w.host.exit(); await flush(); w.host.quit();
});

test('c594 item 2: the world sets a report aside when she is moved, even when no one asked in between (pure StageWorld)', () => {
  const on = new Map<string, number>([['a', 1], ['b', 1]]);
  const world = new StageWorld({ ids: () => ['a', 'b'], send: () => {}, raise: () => {}, placement: () => ({ xM: -0.1, depthM: 3 }), leaving: () => false, clock: () => 0, display: id => on.get(id) });
  world.report('a', body({ xM: 5 }));
  assert.equal(world.bodies().get('a')!.xM, 5, 'a report from the display she is on counts');
  on.set('a', 2); world.moved('a'); on.set('a', 1); world.moved('a'); // there and back, nothing reported or asked in between
  assert.equal(world.bodies().get('a')!.xM, -0.1, 'her host\'s place until she reports again');
  world.report('a', body({ xM: 0.4 }));
  assert.equal(world.bodies().get('a')!.xM, 0.4);
});

test('c594 item 2: a report from a display she is not on now is not used even before the world is told she moved (c593 item 1 kept as a second guard)', () => {
  const on = new Map<string, number>([['a', 1], ['b', 2]]);
  const world = new StageWorld({ ids: () => ['a', 'b'], send: () => {}, raise: () => {}, placement: () => ({ xM: -0.1, depthM: 3 }), leaving: () => false, clock: () => 0, display: id => on.get(id) });
  world.report('a', body({ xM: 5 }));
  on.set('a', 2); // her host has her on display 2; the stage has not called moved() yet
  assert.equal(world.bodies().get('a')!.xM, -0.1);
  assert.equal(world.view('b').others.find(o => o.id === 'a')!.xM, -0.1, 'b on display 2 hears her where her host put her');
});

test('c594 item 2: one display, company as before: a report is never set aside (no display ids, nobody moved)', () => {
  const world = new StageWorld({ ids: () => ['a', 'b'], send: () => {}, raise: () => {}, placement: () => ({ xM: -0.1, depthM: 3 }), leaving: () => false, clock: () => 0 });
  world.report('a', body({ xM: 5 }));
  assert.equal(world.bodies().get('a')!.xM, 5);
});

/** The stage alone, with fake parts: the primary on display 1, `make` as given, the cursor as the test sets it. */
function bareStage(make: (id: string) => Promise<StageInstance | null>, cursor: { on: number }, primaryOut = true) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const port = { ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => { handlers.set(channel, fn); }, removeHandler: (channel: string) => { handlers.delete(channel); } } } as unknown as FanoutPort;
  const primary = { get state() { return primaryOut ? 'unbound' : 'normal'; }, displayOn: 1, her: { placement: null } } as unknown as UnboundHost;
  return new CompanyStage({
    primary: () => primary, primaryPort: port, primaryId: () => 'gene', make,
    displays: () => [P, S], primaryDisplay: () => 1, cursorDisplay: () => cursor.on,
    clock: () => 0, setTimer: () => 0, clearTimer: () => {},
  });
}

test('c594 item 3: a click whose bring-out failed (no model: make answers null) leaves no display for a later entry with no click', async () => {
  const cursor = { on: 2 };
  const entries: (number | undefined)[] = [];
  const stage: CompanyStage = bareStage(async id => { entries.push(stage.entryDisplay(id, null)); return null; }, cursor);
  const mark = stage.invite(); // the panel's click, on display 2
  cursor.on = 1;
  mark('vrm-a');               // the choice was accepted (DeepSeek's repro: the panel's end-of-publish call is not made here)
  stage.sync(['vrm-a']);       // and published; her bring-out fails
  await flush();
  assert.equal(stage.entryDisplay('vrm-a', null), 1, 'the first one\'s display, not the failed click\'s');
  stage.sync([]); stage.sync(['vrm-a']); await flush(); // later she is brought out again with no new click
  assert.deepEqual(entries, [2, 1], 'the failed bring-out took the mark with it; the next one has none');
});

test('c594 item 3: a click whose publish never reached the stage (her model could not be read) leaves no display either (the real panel)', async () => {
  const cursor = { on: 2 };
  const unreadable = new Set(['C:\\m\\a.vrm']);
  const w = stageWorld({ displays: [P, S], cursor: () => cursor.on, unreadable });
  await w.enter();
  await w.host.company.set('vrm-a', true); await flush(); // the click on display 2 is accepted, but her model cannot be read: she is not published
  assert.equal(w.stage.present, 1, 'she did not come out');
  cursor.on = 1; unreadable.clear();
  w.host.company.refresh(); await flush();                // later her model can be read: she comes out with the standing choice, no new click
  const a = await w.ready(1.6);
  assert.equal(w.stage.displayOf('vrm-a'), 1, 'the first one\'s display, not the failed click\'s');
  assert.ok(a);
  w.host.exit(); await flush(); w.host.quit();
});

test('c594 item 3: the stage alone: a mark whose click\'s publish ended without bringing her out is dropped', async () => {
  const cursor = { on: 2 };
  const entries: (number | undefined)[] = [];
  const stage: CompanyStage = bareStage(async id => { entries.push(stage.entryDisplay(id, null)); return null; }, cursor);
  const done = stage.invite()('vrm-a'); // accepted
  done?.();                             // its publish ended without her (no sync with her)
  cursor.on = 1;
  stage.sync(['vrm-a']); await flush(); // a later publish brings her out with no click
  assert.deepEqual(entries, [1]);
});

test('c594 item 3: a click whose make() threw leaves no display, and a click that did bring her out still puts her on the clicked display', async () => {
  const cursor = { on: 2 };
  let fail = true;
  const entries: (number | undefined)[] = [];
  const stage: CompanyStage = bareStage(async id => {
    if (fail) throw new Error('model unreadable');
    entries.push(stage.entryDisplay(id, null)); // her host reads her entry display once her places are read (her-display.ts placesRead)
    const host = { enter: () => {}, exit: () => {}, quit: () => {}, displayOn: undefined, her: { placement: null } } as unknown as UnboundHost;
    return { host, port: { ipcMain: { handle: () => {}, removeHandler: () => {} } } as unknown as FanoutPort };
  }, cursor);
  const real = console.error; console.error = () => {};
  try { stage.invite()('vrm-a'); stage.sync(['vrm-a']); await flush(); } finally { console.error = real; }
  assert.equal(stage.entryDisplay('vrm-a', null), 1, 'the thrown bring-out left nothing');
  stage.sync([]); await flush();
  fail = false;
  stage.invite()('vrm-a'); stage.sync(['vrm-a']); await flush(); // a click on display 2 that works
  assert.deepEqual(entries, [2], 'the clicked display');
});
