/**
 * 知道你别的程序的窗口在哪, the reading and the switch. The four promises, each
 * with a test that fails when it is broken (scripts/dev/mutations/senses.json WIN*): no title, program or picture is ever asked for; off, nothing
 * runs and nothing is held; nothing but her looking gets a place; nothing but the switch is written. A made-up helper: no real window is read here.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { MOST_PLACES, placesHelperScript, readPlacesLine, REST_MS, STALE_MS, WindowPlaces, WindowsPlacesReader, windowPlacesUse, type PlacesHelper, type PlacesReader } from '../electron/senses/window-places';
import type { WindowPlacesReading, WindowPlacesView } from '../shared/senses/window-places';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAppTools, type AgentAppBridge } from '../electron/safety/agent-channel/app-tools';

const READING: WindowPlacesReading = { front: 1, windows: [{ id: 1, rect: { x: 10, y: 20, width: 300, height: 200 } }] };

// ---- what is read -----------------------------------------------------------------------------------------------------------------
/** Every Windows call the helper may make: places, the order, seen or not, whose (ours or not). A new one needs the owner's word. */
const ALLOWED = ['DwmGetWindowAttribute', 'EnumWindows', 'GetAncestor', 'GetForegroundWindow', 'GetShellWindow', 'GetWindow', 'GetWindowLong', 'GetWindowRect', 'GetWindowThreadProcessId',
  'IsIconic', 'IsWindowVisible', 'OpenProcess', 'SetThreadDpiAwarenessContext', 'WaitForSingleObject'];

test('the helper calls only what tells places: no title, no program, no picture, no file, no network', () => {
  const script = placesHelperScript(4242, 1000);
  const called = [...new Set([...script.matchAll(/\bstatic extern\s+\S+\s+(\w+)\s*\(/g)].map(m => m[1]!))].sort();
  assert.deepEqual(called, ALLOWED);
  assert.equal((script.match(/DllImport/g) ?? []).length, (script.match(/static extern/g) ?? []).length, 'every import is seen by the check above');
  assert.doesNotMatch(script, /GetWindowText|GetClassName|ModuleFileName|ProcessImageName|ProcessName|MainWindowTitle|GetProcess(?!Id)|Get-Process|Win32_Process|BitBlt|PrintWindow|CopyFromScreen|Bitmap|Automation|SendMessage|Clipboard|System\.Net|WebRequest|Out-File|Set-Content|File\.|StreamWriter/i);
  // Another program is opened only to wait for our own to end (SYNCHRONIZE), and its number is ours.
  assert.match(script, /OpenProcess\(0x0*100000\b/i); assert.match(script, /4242/);
});

test('a line is numbers or it is nothing: anything else in it, and the whole line is not used', () => {
  assert.deepEqual(readPlacesLine('w 1 1,10,20,310,220;2,-1920,0,0,1080'), { front: 1, windows: [{ id: 1, left: 10, top: 20, right: 310, bottom: 220 }, { id: 2, left: -1920, top: 0, right: 0, bottom: 1080 }] });
  assert.deepEqual(readPlacesLine('w o 3,0,0,5,5\r'), { front: 'ours', windows: [{ id: 3, left: 0, top: 0, right: 5, bottom: 5 }] }); assert.deepEqual(readPlacesLine('w - '), { front: null, windows: [] });
  assert.equal(readPlacesLine('='), 'same'); assert.equal(readPlacesLine('  '), undefined);
  for (const bad of ['?', 'w 1 1,10,20,310,220,Bank', 'w 1 1,10,20,310,220 Bank', 'w Bank 1,1,1,2,2', 'w 9 1,10,20,310,220', 'w 1 1,10,20,10,220', 'w 1 1,1,1,2,2;1,1,1,2,2', 'title', `w - ${Array.from({ length: MOST_PLACES + 1 }, (_, k) => `${k + 1},0,0,9,9`).join(';')}`]) assert.equal(readPlacesLine(bad), 'unknown', bad.slice(0, 40));
});

// ---- the reader --------------------------------------------------------------------------------------------------------------------
function fakeSpawn() {
  const made: { args: readonly string[]; say(text: string): void; end(): void; killed: number; helper: PlacesHelper }[] = [];
  const spawn = (_command: string, args: readonly string[]): PlacesHelper => {
    let data = (_: string) => {}, exit = () => {}; const row = { args, say: (t: string) => data(t), end: () => exit(), killed: 0, helper: null as unknown as PlacesHelper };
    row.helper = { onData: l => { data = l; }, onExit: l => { exit = l; }, kill: () => { row.killed++; }, get ended() { return false; } }; made.push(row); return row.helper;
  };
  return { made, spawn };
}

test('the reader: pixels become Electron\'s coordinates by each display\'s own scale; "=" repeats, "?" is not known, a stopped helper is not heard', () => {
  const { made, spawn } = fakeSpawn(), heard: (WindowPlacesReading | null)[] = []; let ended = 0;
  // Two displays: 100 % at the left, 150 % at the right (its DIP origin is not its pixel origin / 1.5).
  const reader = new WindowsPlacesReader(spawn, r => r.x < 1920 ? r : { x: 1920 + (r.x - 1920) / 1.5, y: r.y / 1.5, width: r.width / 1.5, height: r.height / 1.5 }, 77);
  reader.start(r => heard.push(r), () => { ended++; });
  assert.match(Buffer.from(made[0]!.args.at(-1)!, 'base64').toString('utf16le'), /\b77\b/);
  made[0]!.say('w 1 1,0,0,960,1080;2,1920,'); made[0]!.say('300,3420,1200\n=\n?\n=\n');
  const both = { run: 1, front: 1, windows: [{ id: 1, rect: { x: 0, y: 0, width: 960, height: 1080 } }, { id: 2, rect: { x: 1920, y: 200, width: 1000, height: 600 } }] };
  assert.deepEqual(heard as unknown, [both, both, null, null]);
  made[0]!.say('x'.repeat(5000)); assert.equal(heard.at(-1), null, 'a line without an end is dropped');
  reader.stop(); assert.equal(made[0]!.killed, 1); const n = heard.length; made[0]!.say('w - \n'); made[0]!.end(); assert.equal(heard.length, n); assert.equal(ended, 0);
  reader.start(r => heard.push(r), () => { ended++; }); made[1]!.end(); assert.equal(ended, 1);
});

// ---- the switch --------------------------------------------------------------------------------------------------------------------
function rig(dir: string | null = null, over: { supported?: boolean } = {}) {
  const w = { now: 0, use: 'yes' as 'yes' | 'no-use' | 'wait', starts: 0, stops: 0, told: [] as WindowPlacesView[], hear: (() => {}) as (r: WindowPlacesReading | null) => void, end: () => {} };
  const reader: PlacesReader = { start: (heard, ended) => { w.starts++; w.hear = heard; w.end = ended; }, stop: () => { w.stops++; } };
  const host = new WindowPlaces({ directory: () => dir, reader: over.supported === false ? null : reader, use: () => w.use, clock: () => w.now, broadcast: v => { w.told.push(v); } });
  return { w, host };
}

test('as shipped it is off; off, however long: no helper is started and nothing is held', async () => {
  const { w, host } = rig(); await host.load();
  for (let k = 0; k < 600; k++) { w.now += 1000; host.tick(); assert.equal(host.read(), null); }
  assert.equal(w.starts, 0); assert.deepEqual(host.view(), { enabled: false, state: 'off' });
});

test('on: read while it has a use; off, locked, asleep, not shown or 「她真的看过去」 off: stopped and forgotten at once', () => {
  const { w, host } = rig(); host.set(true); assert.equal(w.starts, 1); w.hear(READING); assert.deepEqual(host.read(), READING); assert.equal(host.view().state, 'reading');
  for (const use of ['wait', 'no-use'] as const) {
    const stops = w.stops; w.use = use; assert.equal(host.read(), null, 'the very next question'); assert.equal(w.stops, stops + 1, 'and the helper is gone'); w.hear(READING);
    w.use = 'yes'; assert.equal(host.read(), null, 'what was known before is gone'); w.now += REST_MS; host.tick(); assert.equal(host.read(), null); w.hear(READING); assert.deepEqual(host.read(), READING);
  }
  const { starts } = w; host.set(false); w.hear(READING); assert.equal(host.read(), null); host.tick(); assert.equal(w.starts, starts); assert.equal(host.view().state, 'off');
  w.now += REST_MS; host.set(true); w.hear(READING); const { stops } = w; host.dispose(); assert.equal(w.stops, stops + 1, 'the helper goes with the app');
});

test('when it may be read: only while you are there, she is awake and shown, the screen is unlocked and her looking is on; what is not known counts as no', () => {
  const yes = { looking: true, locked: false, shown: true, asleep: false, userAway: false }; assert.equal(windowPlacesUse(yes), 'yes');
  assert.equal(windowPlacesUse({ ...yes, looking: false }), 'no-use');
  for (const no of [{ locked: true }, { shown: false }, { asleep: true }, { locked: undefined }, { shown: undefined }, { asleep: undefined }, { userAway: true }, { userAway: undefined }]) assert.equal(windowPlacesUse({ ...yes, ...no } as never), 'wait', JSON.stringify(no));
});

test('not known or too old is not known: she never looks where a window was', () => {
  const { w, host } = rig(); host.set(true); assert.equal(host.read(), null, 'nothing heard yet'); w.hear(READING); w.hear(null); assert.equal(host.read(), null, 'it could not tell');
  w.hear(READING); w.now += STALE_MS; assert.ok(host.read()); w.now += 1; assert.equal(host.read(), null, 'quiet for too long');
});

test('a helper that ends is started again later and later, never in a rush', () => {
  const { w, host } = rig(); host.set(true); const at: number[] = [];
  for (let k = 0; k < 3600; k++) { const n = w.starts; host.tick(); if (w.starts > n) at.push(k); if (k === 0 || w.starts > n) { w.hear(null); w.end(); assert.equal(host.read(), null); } w.now += 1000; }
  assert.ok(at.length < 20 && at[1]! - at[0]! > 5, at.join(' '));
});

test('a system without a reader says so and cannot be turned on', async () => {
  const { w, host } = rig(null, { supported: false }); await host.load(); assert.deepEqual(host.view(), { enabled: false, state: 'unsupported' });
  assert.throws(() => host.set(true), /还不支持/); assert.equal(w.starts, 0); assert.deepEqual(host.set(false), { enabled: false, state: 'unsupported' });
});

// ---- where it goes ------------------------------------------------------------------------------------------------------------------
test('only the switch is written, and only a clear "on" turns it on again; what a page or an agent gets has no place in it', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'window-places-'));
  try {
    const a = rig(dir); await a.host.load(); assert.deepEqual(await readdir(dir), [], 'off and never touched: no file');
    a.host.set(true); a.w.hear(READING); a.host.tick(); await a.host.flush();
    assert.deepEqual(await readdir(dir), ['window-places.json']); assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'window-places.json'), 'utf8')), { version: 1, enabled: true });
    const handlers = new Map<string, { run: (sender: number, ...args: any[]) => unknown; controlOnly?: boolean }>(); a.host.register((method, run, controlOnly) => { handlers.set(method, { run: run as never, controlOnly }); });
    assert.deepEqual([...handlers.keys()], ['getWindowPlaces', 'setWindowPlaces']); assert.ok([...handlers.values()].every(h => h.controlOnly), 'the settings window only');
    for (const seen of [handlers.get('getWindowPlaces')!.run(1), handlers.get('setWindowPlaces')!.run(1, true), ...a.w.told]) assert.deepEqual(Object.keys(seen as object).sort(), ['enabled', 'state']);
    assert.throws(() => handlers.get('setWindowPlaces')!.run(1, 'yes'));
    await a.host.flush(); const b = rig(dir); await b.host.load(); assert.equal(b.host.view().enabled, true, 'kept over a restart');
    for (const bad of ['', '{"version":1,"enabled":"true"}', '{"version":2,"enabled":true}', '{"enabled":true}', 'null', '{']) { await writeFile(path.join(dir, 'window-places.json'), bad); const c = rig(dir); await c.host.load(); assert.equal(c.host.view().enabled, false, bad); assert.equal(c.w.starts, 0); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('one place in the app asks for the windows: her looking. No journal, log, diagnostics, memory or prompt does', () => {
  const root = path.resolve(import.meta.dirname, '..'), all = (dir: string): string[] => readdirSync(path.join(root, dir)).flatMap(name => { const at = `${dir}/${name}`; return statSync(path.join(root, at)).isDirectory() ? all(at) : /\.(ts|mts|mjs)$/.test(name) ? [at] : []; });
  const files = ['electron', 'shared', 'src'].flatMap(all), using = (what: RegExp) => files.filter(f => what.test(readFileSync(path.join(root, f), 'utf8'))).sort();
  assert.deepEqual(using(/\botherWindowsNow\b/), ['electron/wiring/real-looking-wiring.ts', 'electron/wiring/window-places-wiring.ts']);
  assert.deepEqual(using(/\bWindowPlacesReading\b/), ['electron/senses/window-places/host.ts', 'electron/senses/window-places/reader.ts', 'electron/stage/real-looking.ts', 'electron/wiring/window-places-wiring.ts',
    'shared/behaviors/real-looking/windows.ts', 'shared/senses/index.ts', 'shared/senses/window-places.ts']);
  assert.deepEqual(using(/\bplacesHelperScript\b/), ['electron/senses/window-places/helper.ts', 'electron/senses/window-places/index.ts', 'electron/senses/window-places/reader.ts']);
  for (const f of files.filter(f => f.includes('window-places'))) assert.doesNotMatch(readFileSync(path.join(root, f), 'utf8'), /console\.|appJournal|diagnostic(?!s)|appendFile/, f);
});

test('turned on from an agent: only through the same switch, with a dialog that says plainly what is read and what is not; it hears on or off and never a place', async () => {
  const set: boolean[] = [], asked: string[] = []; let on: boolean | null = false;
  const bridge = { settings: () => structuredClone(DEFAULT_SETTINGS), interconnected: () => true, windows: () => ({ companion: null, controls: null }), characters: () => ({ activeId: '', revision: 1, cards: [] }),
    hostState: () => ({ windowPlaces: on }), setWindowPlaces: async (value: boolean) => { set.push(value); on = value; } } as unknown as AgentAppBridge;
  const registry = new AgentToolRegistry(createAppTools(bridge).filter(t => t.name === 'set_setting'), { enabled: () => true, interconnect: () => true, confirmTimeoutMs: 60_000, confirm: async (request: { detail?: string }) => { asked.push(request.detail ?? ''); return true; }, wordsUsed: () => {} } as never);
  const bare = await registry.call('set_setting', { id: 'window_places', value: true }); assert.equal(bare.ok, false); assert.deepEqual([set, asked], [[], []], 'no words of the user: nothing');
  const said = await registry.call('set_setting', { id: 'window_places', value: true, userWords: '打开吧' }); assert.equal(said.ok, true, JSON.stringify(said));
  assert.match(asked[0]!, /不读标题、不读是什么程序、不读里面的内容，也不截图/); assert.match(asked[0]!, /打开吧/); assert.deepEqual(set, [true]);
  assert.equal((await registry.call('set_setting', { id: 'window_places', value: false })).ok, true); assert.deepEqual(set, [true, false]); assert.equal(asked.length, 1, 'off needs no dialog');
});
