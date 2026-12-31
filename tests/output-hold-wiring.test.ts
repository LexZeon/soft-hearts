// 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): the two windows keep one record of how long each sound output takes to open; only one of them measures.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { SharedAudioOutput } from '../src/voice';
import { OUTPUT_PACE_KEY } from '../src/voice/output-hold/output-pace';

/** The page as the wiring sees it, with this list of outputs; `tick` runs its timer. */
function page(t: TestContext, outputs: object[]) {
  const kept: Record<string, string> = {}, before: Record<string, PropertyDescriptor | undefined> = {}, g = globalThis as Record<string, unknown>, ticks: (() => void)[] = [];
  const put = (name: string, value: unknown) => { before[name] = Object.getOwnPropertyDescriptor(g, name); Object.defineProperty(g, name, { value, configurable: true, writable: true }); };
  put('localStorage', { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; } });
  put('navigator', { mediaDevices: { enumerateDevices: async () => outputs, addEventListener() {} } });
  put('window', { desktop: { onUserActivity(listen: (view: object) => void) { listen({ enabled: true }); }, getUserActivity: async () => ({ enabled: true }) } });
  put('setInterval', (run: () => void) => { ticks.push(run); return 0; });
  t.after(() => { for (const [name, value] of Object.entries(before)) if (value) Object.defineProperty(g, name, value); else delete g[name]; });
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  return { kept, settle, tick: async () => { for (const run of ticks) run(); await settle(); } };
}
const facts = { reading: () => true, out: () => true, call: () => false };

test('an ordinary start, no microphone open and so no names: the slow default is kept open all the same', async t => {
  const h = page(t, [{ kind: 'audiooutput', deviceId: '', groupId: '', label: '' }]), kept: boolean[] = [];
  const { outputOpened, startOutputHold } = await import('../src/wiring/output-hold-wiring');
  startOutputHold({ output: '', waking: false, keep(on: boolean) { kept.push(on); } } as unknown as SharedAudioOutput, { ...facts, companion: true });
  await h.settle(); await h.tick(); assert.equal(kept.at(-1), false, 'not measured yet');
  outputOpened('', 13_400); await h.settle(); assert.equal(kept.at(-1), true);
  await h.tick(); assert.equal(kept.at(-1), true);
});

// 2026-12-24 (docs/claude/2026-12-24-speaker-permission.md): the outputs have their names from the start now, although no microphone was opened.
test('an ordinary start with the outputs\' names: written down for the real device at once, held for as long as the user is here; a wireless one is let go of, no half hour for it', async t => {
  const blankMic = { kind: 'audioinput', deviceId: '', groupId: '', label: '' };
  for (const [label, held] of [['Speakers (Made Up)', true], ['Headphones (Made Up Buds)', false]] as const) {
    const h = page(t, [{ kind: 'audiooutput', deviceId: 'default', groupId: 'g', label: `Default - ${label}` }, { kind: 'audiooutput', deviceId: 'a', groupId: 'g', label }, blankMic]), kept: boolean[] = [];
    const { outputOpened, outputUsed, startOutputHold } = await import('../src/wiring/output-hold-wiring');
    startOutputHold({ output: '', waking: false, keep(on: boolean) { kept.push(on); } } as unknown as SharedAudioOutput, { ...facts, companion: true });
    outputUsed(); outputOpened('', 13_400); await h.settle();
    assert.match(h.kept[OUTPUT_PACE_KEY], /"a":\{"last":"s"/, 'the default is a device with a name'); assert.equal(kept.at(-1), held, label);
    const now = performance.now(), clock = t.mock.method(performance, 'now', () => now + 45 * 60_000);
    await h.tick(); assert.equal(kept.at(-1), held, `${label}, 45 minutes after her last word`);
    clock.mock.restore();
  }
});

test('a call: the output is never closed in it, although it opened in 0.1 s at the start (the same one needs 9 s an hour later)', async t => {
  const { settle, tick } = page(t, [{ kind: 'audiooutput', deviceId: 'a', groupId: 'g', label: 'Alpha' }]), kept: boolean[] = []; let call = false;
  const { outputOpened, startOutputHold } = await import('../src/wiring/output-hold-wiring');
  startOutputHold({ output: 'a', waking: false, keep(on: boolean) { kept.push(on); } } as unknown as SharedAudioOutput, { ...facts, out: () => false, call: () => call, companion: true });
  outputOpened('a', 100); await settle(); await tick(); assert.equal(kept.at(-1), false);
  call = true; await tick(); assert.equal(kept.at(-1), true, 'also when she is not on the desktop');
  call = false; await tick(); assert.equal(kept.at(-1), false, 'hung up: today\'s rule');
});

// 2026-12-24 (docs/claude/2026-12-24-slow-speaker-mic.md): the page used to ask the control window's own full-screen view here and was refused each time.
test('out on the full screen, also for a page that came back meanwhile: held by what the host says of her window, and nothing is asked that this window may not', async t => {
  const h = page(t, [{ kind: 'audiooutput', deviceId: 'a', groupId: 'g', label: 'Alpha' }]), kept: boolean[] = []; let asked = 0, shown = true;
  Object.assign((globalThis as unknown as { window: { desktop: object } }).window.desktop, { onUnbound() {}, getUnbound: async () => { asked++; throw new Error('请求来源未授权。'); } });
  const { outputOpened, startOutputHold } = await import('../src/wiring/output-hold-wiring');
  startOutputHold({ output: 'a', waking: false, keep(on: boolean) { kept.push(on); } } as unknown as SharedAudioOutput, { ...facts, out: () => shown, companion: true });
  outputOpened('a', 13_000); await h.settle(); await h.tick();
  assert.equal(kept.at(-1), true); assert.equal(asked, 0);
  shown = false; await h.tick(); assert.equal(kept.at(-1), false, 'put away: let go');
});

test('only the companion window measures: for the other one an output that is open already always looks quick', async t => {
  const { kept, settle } = page(t, [{ kind: 'audiooutput', deviceId: 'a', groupId: 'g', label: 'Alpha' }]);
  const { outputOpened, startOutputHold } = await import('../src/wiring/output-hold-wiring');
  const audio = { output: null, waking: false, keep() {} } as unknown as SharedAudioOutput;
  startOutputHold(audio, { ...facts, companion: false }); outputOpened('a', 40); await settle();
  assert.deepEqual(kept, {});
  startOutputHold(audio, { ...facts, companion: true }); outputOpened('a', 13_000); await settle();
  assert.match(kept[OUTPUT_PACE_KEY], /"a":\{"last":"s"/);
});

// 2026-12-25 (review c645, 1): the control window reads her too, and its stand-in asks this list whether its output is still there.
test('the control window hears of a pulled-out output too: its stand-in is no longer told that the output is there', async t => {
  const list = [{ kind: 'audiooutput', deviceId: 'a', groupId: 'g', label: 'Alpha' }, { kind: 'audiooutput', deviceId: 'b', groupId: 'h', label: 'Beta' }];
  const h = page(t, list), changes: (() => void)[] = [];
  h.kept['softhearts.callDevices.v1'] = JSON.stringify({ prefs: { inputOrder: [], outputOrder: ['Alpha', 'Beta'], hintOff: false, outputBy: 'you' } });
  Object.defineProperty((globalThis as unknown as { navigator: { mediaDevices: object } }).navigator.mediaDevices, 'addEventListener', { value: (type: string, run: () => void) => { if (type === 'devicechange') changes.push(run); } });
  const { startOutputHold, standInListed, standInOutput, standInPresent } = await import('../src/wiring/output-hold-wiring');
  startOutputHold({ output: '', waking: false, keep() {} } as unknown as SharedAudioOutput, { ...facts, companion: false });
  await standInOutput('');
  assert.deepEqual([standInPresent('a'), standInListed('a')], [true, true]);
  list.shift();
  for (const run of changes) run();
  await h.settle();
  assert.deepEqual([standInPresent('a'), standInListed('a')], [false, false]);
});
