// The full-screen page after a graphics reset (src/unbound/main.ts; canvas-keep.ts is checked in unbound-stage-out-audit.test.ts): what the
// page itself hands over. The real page entry runs with its imports stood in; the context is lost and comes back on a stand-in canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anything, importStubbed } from './helpers/stubbed-wiring';

test('the page: a lost context lets the pointer go and nothing can be touched; back, the old pixel buffer is dropped; stuck, she is said', async () => {
  const seen: string[] = [], listeners = new Map<string, (event: unknown) => void>(), timers: { run: () => void; ms: number }[] = [];
  const canvas = Object.assign(anything(), { addEventListener: (type: string, heard: (event: unknown) => void) => { listeners.set(type, heard); }, removeEventListener() {} });
  const renderer = anything();
  renderer.domElement = canvas;
  let canTouch: (() => boolean) | null = null;
  const realTimeout = globalThis.setTimeout, realInterval = globalThis.setInterval;
  Object.assign(globalThis, { window: anything(), document: anything(), location: { search: '' }, addEventListener() {}, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1, requestAnimationFrame: () => 0,
    setInterval: () => 0, setTimeout: (run: () => void, ms: number) => { timers.push({ run, ms }); return timers.length; } });

  await importStubbed('src/unbound/main.ts', { real: ['./canvas-keep'], with: {
    WebGLRenderer: class { constructor() { return renderer; } },
    fileOrderRenderer: (value: unknown) => value,
    wholeRenderer: (value: unknown) => value,
    FigureCatch: class { reset() { seen.push('let go'); } move() {} refresh() {} },
    StagePixelProbe: class { forgetContext() { seen.push('old buffer dropped'); } request() {} afterRender() {} },
    SaidLine: class { shown = false; showNotice(text: string) { seen.push(`said ${text}`); } },
    FigureSwap: class { changing = false; },
    herTouchable: (state: { changing: boolean }) => !state.changing,
    HerOut: class { constructor(_root: unknown, _api: unknown, ports: { canTouch: () => boolean }) { canTouch = ports.canTouch; return anything(); } },
  } }).finally(() => Object.assign(globalThis, { setInterval: realInterval }));
  const fire = (type: string) => listeners.get(type)!({ preventDefault: () => seen.push('asked back') });

  assert.ok(canTouch, 'the page hands over whether she can be touched');
  const touch = canTouch as () => boolean;
  assert.equal(touch(), true);
  seen.length = 0; timers.length = 0;
  fire('webglcontextlost');
  assert.deepEqual(seen, ['asked back', 'let go']);
  assert.equal(touch(), false, 'she is not drawn: no hand is on her');
  fire('webglcontextrestored');
  assert.equal(touch(), true);
  assert.deepEqual(seen, ['asked back', 'let go', 'old buffer dropped']);

  timers.length = 0;
  fire('webglcontextlost');
  timers.at(-1)!.run();
  assert.match(seen.at(-1)!, /^said .+/);
  globalThis.setTimeout = realTimeout;
});
