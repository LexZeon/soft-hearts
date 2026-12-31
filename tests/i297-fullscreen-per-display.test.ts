// I-297 (按推荐 to 「全屏应用要不要按显示器分别判断」): another program is full screen on HER display, not on another one.
// Fake displays and a fake probe; the real host, mode and display code (electron/unbound/host.ts, fullscreen-display.ts, fullscreen-watch.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundHost, type UnboundIpcEvent, type UnboundWindowLike } from '../electron/unbound/host';
import { unboundSource } from '../electron/unbound/source';
import { FullscreenHere, fullscreenOnDisplay } from '../electron/unbound/fullscreen-display';
import { readFullscreenSample, WindowsFullscreenProbe, type FullscreenListener } from '../electron/unbound/fullscreen-watch';
import { SharedFullscreen } from '../electron/unbound/company/shared-senses';
import type { HelperProcess, HelperSpawn } from '../electron/unbound/off-main-spawn';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../shared/unbound/world';
import { until } from './helpers/until';

const A: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 }, scaleFactor: 5 / 3, internal: true };
const B: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 }, scaleFactor: 1, internal: false };
const ON_A: Rect = { ...A.bounds }, ON_B: Rect = { ...B.bounds };
const SPANNING: Rect = { x: 768, y: 0, width: 1536, height: 960 }; // half on A, half on B

test('fullscreenOnDisplay (pure): where it is decides; unknown counts as on her display; a spanning window counts on both; an edge pixel does not', () => {
  assert.equal(fullscreenOnDisplay(ON_A, A.bounds), true);
  assert.equal(fullscreenOnDisplay(ON_B, A.bounds), false, 'a program on the other display is not on hers');
  assert.equal(fullscreenOnDisplay(ON_B, B.bounds), true);
  assert.equal(fullscreenOnDisplay(undefined, A.bounds), true, 'not known: as before, it is hers');
  assert.equal(fullscreenOnDisplay(null, B.bounds), true);
  assert.equal(fullscreenOnDisplay({ x: 0, y: 0, width: 0, height: 0 }, A.bounds), true, 'an empty rectangle is not a place');
  assert.equal(fullscreenOnDisplay(SPANNING, A.bounds), true);
  assert.equal(fullscreenOnDisplay(SPANNING, B.bounds), true);
  assert.equal(fullscreenOnDisplay({ x: 1530, y: 0, width: 2560, height: 1440 }, A.bounds), false, 'six pixels over the edge is rounding, not her display');
});

test('FullscreenHere: judged on her display now; judged again when she changes display; reset forgets', () => {
  let bounds: Rect = A.bounds;
  const here = new FullscreenHere(() => bounds);
  assert.equal(here.hear('fullscreen', ON_B), false);
  bounds = B.bounds;
  assert.equal(here.recheck(), true, 'she went to the display the program is on');
  bounds = A.bounds;
  assert.equal(here.recheck(), false);
  assert.equal(here.hear('fullscreen', ON_A), true);
  assert.equal(here.hear('clear'), false);
  here.hear('fullscreen'); here.reset();
  assert.equal(here.recheck(), false, 'after a stop nothing is known');
});

test('the helper line carries the front window\'s rectangle; old lines without one still read; a bad rectangle is dropped', () => {
  assert.deepEqual(readFullscreenSample('3 1536 0 4096 1440'), { value: 'fullscreen', rect: { x: 1536, y: 0, width: 2560, height: 1440 } });
  assert.deepEqual(readFullscreenSample('3'), { value: 'fullscreen' });
  assert.deepEqual(readFullscreenSample('5 0 0 100 100'), { value: 'clear' });
  assert.deepEqual(readFullscreenSample('3 10 10 10 10'), { value: 'fullscreen' });
  assert.equal(readFullscreenSample('0 0 0 5 5'), undefined);
  assert.equal(readFullscreenSample('hello'), undefined);
});

function scripted(chunks: string[]): HelperSpawn {
  return () => {
    let ended = false;
    const helper: HelperProcess = { get ended() { return ended; }, onData: (cb: (chunk: string) => void) => { for (const c of chunks) setImmediate(() => cb(c)); }, onExit: () => {}, kill: () => { ended = true; } };
    return helper;
  };
}
test('the probe reports where, converted to Electron\'s coordinates; the same program moving to another display is a new reading', async () => {
  const seen: Array<[string, Rect | undefined]> = [];
  const probe = new WindowsFullscreenProbe(scripted(['3 0 0 2560 1600\n', '3 0 0 2560 1600\n', '3 2560 0 5120 1440\n', '5\n']), 'win32', r => ({ x: Math.round(r.x / 2), y: r.y, width: r.width / 2, height: r.height / 2 }));
  probe.start((value, where) => seen.push([value, where]));
  await until(() => seen.length >= 3);
  probe.stop();
  assert.deepEqual(seen, [['fullscreen', { x: 0, y: 0, width: 1280, height: 800 }], ['fullscreen', { x: 1280, y: 0, width: 1280, height: 720 }], ['clear', undefined]]);
  const without: Array<Rect | undefined> = [];
  new WindowsFullscreenProbe(scripted(['3 0 0 100 100\n']), 'win32').start((_v, where) => without.push(where));
  await until(() => without.length >= 1);
  assert.deepEqual(without, [undefined], 'no converter: no rectangle (as before this change)');
});

function world(options: { displays?: DisplayFacts[]; small?: Rect } = {}) {
  let displays = options.displays ?? [A, B];
  const handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  const windows: Win[] = [];
  const listener: { send?: FullscreenListener; started: number } = { started: 0 };
  class Win implements UnboundWindowLike {
    readonly frame = {}; visible = false; destroyed = false; raised = 0;
    readonly webContents = { id: 51, mainFrame: this.frame, send: () => {}, isDestroyed: () => this.destroyed };
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
    showInactive() { this.visible = true; } hide() { this.visible = false; } raise() { this.raised++; }
    destroy() { this.destroyed = true; this.visible = false; } setIgnoreMouseEvents() {} setBounds() {} onGone() {}
    event(): UnboundIpcEvent { return { sender: { id: this.webContents.id, mainFrame: this.frame }, senderFrame: this.frame }; }
  }
  const small = { visible: true, bounds: options.small ?? { x: 1100, y: 300, width: 400, height: 560 }, isDestroyed: () => false, isVisible() { return this.visible; }, isMinimized: () => false,
    getBounds() { return { ...this.bounds }; }, setBounds(b: Rect) { this.bounds = { ...b }; }, hide() { this.visible = false; }, showInactive() { this.visible = true; } };
  const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\models\\her.pmx', url: 'mmd-asset://t/her.pmx', name: 'her.pmx' } };
  const host = new UnboundHost({
    ipcMain: { handle: (channel, fn) => { handlers.set(channel, fn); }, removeHandler: channel => { handlers.delete(channel); } },
    pet: () => small as never, petWanted: () => true, developerMode: () => false, source: () => unboundSource(settings, null), reviewed: async () => false, // no-pet-ok: the port's existing name
    display: id => displays.find(d => d.id === id) ?? displays[0]!, displays: () => displays,
    companionDisplayId: () => displays.find(d => small.bounds.x + 200 >= d.bounds.x && small.bounds.x + 200 < d.bounds.x + d.bounds.width)?.id ?? displays[0]!.id,
    measure: async () => null, openWindow: () => { const win = new Win(); windows.push(win); return { window: win, loaded: Promise.resolve() }; },
    fullscreen: { start: send => { listener.send = send; listener.started++; }, stop: () => { listener.send = undefined; } },
    restored: () => {}, publish: () => {},
  });
  const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
  const enter = async () => {
    host.enter(); await flush();
    const win = windows.at(-1)!;
    await handlers.get(UNBOUND_REQUESTS.ready)!(win.event(), { ok: true, modelHeightM: 1.6 }); await flush();
    assert.equal(host.state, 'unbound');
    return win;
  };
  return { host, listener, enter, flush, handlers, setDisplays: (next: DisplayFacts[]) => { displays = next; } };
}

test('on her display: as before (in front, raised once); on the other display: nothing; no place known: as before', async () => {
  const w = world(); // she is on A
  const win = await w.enter();
  assert.equal(w.host.view().fullscreen, false);
  w.listener.send!('fullscreen', ON_B);
  assert.equal(w.host.view().fullscreen, false, 'a program full screen on the other display does not touch her');
  assert.equal(win.raised, 0, 'and does not raise her either');
  w.listener.send!('fullscreen', ON_A);
  assert.equal(w.host.view().fullscreen, true);
  assert.equal(win.raised, 1);
  w.listener.send!('clear');
  assert.equal(w.host.view().fullscreen, false);
  w.listener.send!('fullscreen');
  assert.equal(w.host.view().fullscreen, true, 'a reading without a place counts, exactly as before');
  w.listener.send!('clear');
  w.listener.send!('fullscreen', SPANNING);
  assert.equal(w.host.view().fullscreen, true, 'a window across both displays covers hers too');
  w.host.quit();
});

test('she is handed to the display the program is on: it counts then; handed back: it stops; an unplugged display never leaves her stuck', async () => {
  const w = world();
  const win = await w.enter();
  w.listener.send!('fullscreen', ON_B);
  assert.equal(w.host.view().fullscreen, false);
  await w.handlers.get(UNBOUND_REQUESTS.edge)!(win.event(), 1); await w.flush();
  assert.equal(w.host.displayOn, 2);
  assert.equal(w.host.view().fullscreen, true, 'now it is on her display');
  assert.equal(win.raised, 1, 'raised once on the way in, as when it arrives');
  // the display she is on is unplugged while the program on it is still in front: she is on A, the program is gone with the display
  w.setDisplays([A]); w.host.displayChanged(); await w.flush();
  assert.equal(w.host.displayOn, 1);
  assert.equal(w.host.view().fullscreen, false, 'the program belonged to the display that went away');
  w.listener.send!('fullscreen', ON_A);
  assert.equal(w.host.view().fullscreen, true, 'readings go on: nothing is stuck');
  w.listener.send!('clear');
  assert.equal(w.host.view().fullscreen, false);
  w.host.quit();
});

test('one watcher for everyone on stage; each one reads it for its own display; one who joins late gets the place too', () => {
  const probe: { send?: FullscreenListener; started: number; stopped: number } = { started: 0, stopped: 0 };
  const shared = new SharedFullscreen({ start: send => { probe.send = send; probe.started++; }, stop: () => { probe.stopped++; } });
  const first = shared.probeFor()!, second = shared.probeFor()!;
  const onA = new FullscreenHere(() => A.bounds), onB = new FullscreenHere(() => B.bounds);
  const states = { a: false, b: false };
  first.start((v, where) => { states.b = onB.hear(v, where); });
  probe.send!('fullscreen', ON_B);
  assert.deepEqual(states, { a: false, b: true });
  second.start((v, where) => { states.a = onA.hear(v, where); }); // joins late, on the other display
  return Promise.resolve().then(() => {
    assert.equal(probe.started, 1, 'one poll');
    assert.deepEqual(states, { a: false, b: true }, 'the late one is told where it is, and it is not on her display');
    probe.send!('fullscreen', ON_A);
    assert.deepEqual(states, { a: true, b: false });
    probe.send!('fullscreen', SPANNING);
    assert.deepEqual(states, { a: true, b: true });
    first.stop(); second.stop();
    assert.equal(probe.stopped, 1);
  });
});

// ---- follow-ups (Codex T-1504, 2026-12-19) ----
import { FullscreenTracker, fullscreenMomentReading } from '../shared/behaviors/moments/recognise';

test('follow-up 1: the stage puts windows back in depth order only after a reading that newly covered someone', () => {
  const probe: { send?: FullscreenListener } = {};
  const shared = new SharedFullscreen({ start: send => { probe.send = send; }, stop: () => {} });
  const onA = new FullscreenHere(() => A.bounds), onB = new FullscreenHere(() => B.bounds);
  const covered = { main: false, other: false };
  let restacks = 0;
  shared.watchRaises(() => [['main', covered.main], ['other', covered.other]], () => { restacks++; });
  shared.probeFor()!.start((v, where) => { covered.main = onA.hear(v, where); });
  shared.probeFor()!.start((v, where) => { covered.other = onB.hear(v, where); });
  probe.send!('fullscreen', ON_B);
  assert.deepEqual([covered, restacks], [{ main: false, other: true }, 1], 'the one on the other display was covered and raised');
  probe.send!('fullscreen', ON_B);
  assert.equal(restacks, 1, 'the same reading again raises nobody');
  probe.send!('clear');
  assert.equal(restacks, 1, 'the end raises nobody');
  // nobody on stage is on the display it covers, so nobody is covered or raised: the shared stage leaves the windows alone
  const lone = new SharedFullscreen({ start: send => { probe.send = send; }, stop: () => {} });
  const onlyA = new FullscreenHere(() => A.bounds); let alone = 0, hers = false;
  lone.watchRaises(() => [['main', hers]], () => { alone++; });
  lone.probeFor()!.start((v, where) => { hers = onlyA.hear(v, where); });
  probe.send!('fullscreen', ON_B); probe.send!('clear'); probe.send!('fullscreen', ON_B);
  assert.equal(alone, 0, 'a program on another display never re-sorts the windows');
  probe.send!('fullscreen', ON_A);
  assert.equal(alone, 1);
});

test('a line still in the pipe of a helper that ended is not heard: "unknown" stays the last word, nobody would take a late "full screen" back', () => {
  let exit = () => {}, say = (_: string) => {}; const seen: string[] = [];
  const probe = new WindowsFullscreenProbe(() => ({ ended: false, onData: (cb: typeof say) => { say = cb; }, onExit: (cb: () => void) => { exit = cb; }, kill: () => {} }) as unknown as HelperProcess, 'win32');
  probe.start(value => { seen.push(value); }); say('2\n'); const first = seen.length; assert.equal(first, 1);
  exit(); say('1\n2\n'); exit();
  assert.deepEqual(seen.slice(first), ['unknown']);
});

test('follow-up 2: a helper that ends on its own is told as unknown at once; stop() is not a death; a listener that throws is no trouble', async () => {
  let exit: (() => void) | undefined, killed = 0;
  const spawn: HelperSpawn = () => { let ended = false; return { get ended() { return ended; }, onData: () => {}, onExit: (cb: () => void) => { exit = cb; }, kill: () => { ended = true; killed++; } } as unknown as HelperProcess; };
  const seen: string[] = [];
  const probe = new WindowsFullscreenProbe(spawn, 'win32');
  probe.start(value => { seen.push(value); });
  exit!();
  assert.deepEqual(seen, ['unknown']);
  const again: string[] = [];
  probe.start(value => { again.push(value); });
  probe.stop(); exit!();
  assert.deepEqual(again, [], 'ended by stop(): nothing to tell');
  new WindowsFullscreenProbe(spawn, 'win32').start(() => { throw new Error('listener'); });
  assert.doesNotThrow(() => exit!());
  void killed;
});

test('follow-up 2: after the helper is gone she is not left standing "in front"; the next real reading takes over', async () => {
  const w = world(); const win = await w.enter();
  w.listener.send!('fullscreen', ON_A);
  assert.equal(w.host.view().fullscreen, true); assert.equal(win.raised, 1);
  w.listener.send!('unknown');
  const view = w.host.view();
  assert.equal(view.fullscreen, false, 'the old reading no longer stands');
  assert.equal(view.fullscreenUnsure, true, 'and it is not a program that ended');
  w.listener.send!('fullscreen', ON_A);
  assert.equal(w.host.view().fullscreen, true); assert.equal(w.host.view().fullscreenUnsure, false);
  w.host.quit();
});

test('follow-up 3: only she moved to another display: not "the program left" (the 「你从全屏程序里出来」 moment stays quiet); a real end still counts', async () => {
  const w = world(); const win = await w.enter();
  const tracker = new FullscreenTracker();
  const step = (now: number) => tracker.update(fullscreenMomentReading(w.host.view()), now);
  const MIN = 60_000;
  w.listener.send!('fullscreen', ON_A);
  assert.equal(step(0), null);
  await w.handlers.get(UNBOUND_REQUESTS.edge)!(win.event(), 1); await w.flush(); // she is handed to display B, the program stays on A
  assert.equal(w.host.view().fullscreen, false);
  assert.equal(w.host.view().fullscreenUnsure, true);
  assert.equal(step(181 * MIN), null, 'three hours later she is still just on the other display');
  w.listener.send!('clear'); // now the program really ends, while she is elsewhere
  assert.equal(w.host.view().fullscreenUnsure, false);
  assert.equal(step(182 * MIN), null, 'she did not see it end');
  // on her own display nothing changed: a long full-screen stay then its end is the moment
  const w2 = world(); await w2.enter();
  const t2 = new FullscreenTracker();
  const step2 = (now: number) => t2.update(fullscreenMomentReading(w2.host.view()), now);
  w2.listener.send!('fullscreen', ON_A); step2(0);
  w2.listener.send!('clear');
  assert.equal(step2(181 * MIN), 181, 'the end on her own display still counts');
  w.host.quit(); w2.host.quit();
});

test('fullscreenMomentReading: unbound, fullscreen and unsure from the view; nothing without one', () => {
  assert.equal(fullscreenMomentReading(null), null);
  assert.deepEqual(fullscreenMomentReading({ state: 'unbound', fullscreen: false, fullscreenUnsure: true }), { unbound: true, fullscreen: false, unsure: true });
  assert.deepEqual(fullscreenMomentReading({ state: 'inside', fullscreen: true }), { unbound: false, fullscreen: true, unsure: false });
});

test('follow-up 3b: the program moving off her display is the program leaving (counts); only she moving is not', async () => {
  const MIN = 60_000;
  const w = await (async () => { const x = world(); await x.enter(); return x; })();
  const t = new FullscreenTracker(); const step = (now: number) => t.update(fullscreenMomentReading(w.host.view()), now);
  w.listener.send!('fullscreen', ON_A); step(0);
  w.listener.send!('fullscreen', ON_B); // the program went to the other display while she stayed
  assert.equal(w.host.view().fullscreenUnsure, false);
  assert.equal(step(5 * MIN), 5, 'it left her display: she greets');
  w.host.quit();
  let bounds = A.bounds; const here = new FullscreenHere(() => bounds);
  here.hear('fullscreen', ON_A); assert.equal(here.unsure(), false);
  bounds = B.bounds; here.recheck(); assert.equal(here.unsure(), true, 'she moved');
  here.hear('fullscreen', ON_A); assert.equal(here.unsure(), true, 'the same program still on the display she left: only she moved (T-1539: a reading on that display does not clear it)');
  here.hear('clear'); assert.equal(here.unsure(), false, 'it ended: news about the program');
});

test('follow-up 3c: a pixel of change in the rectangle she left behind does not make "she moved" forgotten; the program covering her again, or ending, does', () => {
  let bounds = A.bounds; const here = new FullscreenHere(() => bounds);
  here.hear('fullscreen', ON_A); bounds = B.bounds; here.recheck();
  assert.equal(here.unsure(), true, 'she moved');
  here.hear('fullscreen', { ...ON_A, x: 1, width: ON_A.width - 1 });
  assert.equal(here.unsure(), true, 'the program on the display she left shifts a pixel: still only she who moved');
  here.hear('fullscreen', ON_A);
  assert.equal(here.unsure(), true, 'the same program, again');
  here.hear('clear');
  here.hear('fullscreen', ON_A);
  assert.equal(here.unsure(), false, 'it ended (a clear reading) and a new one came: news about the program');
  bounds = A.bounds; here.recheck(); bounds = B.bounds; here.recheck();
  assert.equal(here.unsure(), true);
  here.hear('fullscreen', ON_B);
  assert.equal(here.unsure(), false, 'it now covers her display');
});

test('follow-up 1b: she moved onto a covered display between two readings (she raised her own window): the next reading does not re-sort the windows for it', () => {
  const probe: { send?: FullscreenListener } = {};
  const shared = new SharedFullscreen({ start: send => { probe.send = send; }, stop: () => {} });
  const here = { main: false, other: false }; let restacks = 0;
  const settle = shared.watchRaises(() => [['main', here.main], ['other', here.other]], () => { restacks++; });
  shared.probeFor()!.start(() => {});
  probe.send!('fullscreen', ON_A);
  here.main = true; settle(); // she moved over to where the program is, between two readings
  probe.send!('fullscreen', { ...ON_A, x: 1 });
  assert.equal(restacks, 0, 'her own raise was already seen');
  here.other = true; // someone else on stage is newly covered by a reading
  probe.send!('fullscreen', ON_A);
  assert.equal(restacks, 1, 'a newly covered character still re-sorts the windows');
});
