/**
 * 2026-12-24 (review c629, findings 6, 10, 12, 14, and the call's device list beside 10): answers about devices that come in another order than they were asked, a device change that changes
 * nothing, and another character's entry leaving the bin. Fake devices, contexts and pages: no sound. docs/claude/2026-12-24-review-c629-devices-pages.md.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { OutputSink } from '../src/voice/output-sink';
import { KnownOutputs } from '../src/voice/output-hold/known-outputs';
import { OutputPace } from '../src/voice/output-hold/output-pace';
import { RecentlyDeleted, type RecycleApi, type RecycleRestoreResult } from '../src/foundation/recently-deleted';
import type { RecycleBinView, RecycleSummary } from '../shared/foundation/recycle-bin';
import { CallMicAdvisor, localCallDeviceStorage } from '../src/voice/voice-call/call-mic';
import type { DeviceInfo } from '../shared/voice/call-devices';

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

test('a device change while the context switches: asked again at once, although the align that follows finds nothing to move', async () => {
  let done!: () => void, asks = 0;
  const context = { sinkId: 'old', setSinkId: (next: string) => new Promise<void>(resolve => { done = () => { context.sinkId = next; resolve(); }; }) };
  const sink = new OutputSink({ choose: async () => 'new', prepare: async () => ({ awake: true, release() {} }), present: async () => { asks++; return true; }, timers: { set: () => 0, clear() {} } });
  const audio = context as unknown as AudioContext;
  const first = sink.align(audio);
  await flush();
  sink.changed();
  const second = sink.align(audio);
  done();
  assert.deepEqual([await first, await second], ['moved', 'same']);
  await flush();
  assert.equal(asks, 2);
  assert.equal(sink.proves(audio, false), true);
});

const outputs = (id: string): DeviceInfo[] => [{ kind: 'audiooutput', deviceId: 'default', groupId: id, label: `Default - ${id}` }, { kind: 'audiooutput', deviceId: id, groupId: id, label: id }];
/** What a page reads in a call: its microphone is open, so that has a name too (with output names alone the call judges nothing, tests/speaker-permission.test.ts). */
const inCall = (id: string): DeviceInfo[] => [...outputs(id), { kind: 'audioinput', deviceId: 'mic', groupId: 'mic', label: 'Microphone' }];

/** A window that has had its default open once, so it has read the list; every later list waits for `answer`. */
async function listened() {
  const kept: Record<string, string> = {};
  let now = 1_000_000, device = 'spk', hold = false;
  const pace = new OutputPace({ getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } }, () => now);
  const asked: Array<{ answer(): void; fail(): void }> = [];
  const known = new KnownOutputs(pace, () => {
    const list = outputs(device);
    return hold ? new Promise<DeviceInfo[]>((resolve, reject) => asked.push({ answer: () => resolve(list), fail: () => reject(Error('no list')) })) : Promise.resolve(list);
  }, () => now);
  await known.opened('', 100);
  now += 700_000; hold = true;
  return { known, pace, asked, later: (ms: number) => { now += ms; }, plug: (id: string) => { device = id; } };
}

test('a list asked before a later change does not overwrite the one asked after it, in either order of arrival', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const w = await listened();
    const first = w.known.changed();
    w.plug('airpods');
    const second = w.known.changed();
    for (const i of order) { w.asked[i]!.answer(); await flush(); }
    await first; await second;
    assert.equal(w.known.wireless(''), true, `answered ${order.join(' then ')}`);
  }
});

test('a device reports a change while it opens and nothing came or went: the opening is still measured', async () => {
  const w = await listened();
  const event = w.known.changed();
  w.asked[0]!.answer(); await event;
  w.later(13_000);
  const opened = w.known.opened('', 13_400);
  w.asked[1]!.answer(); await opened;
  assert.equal(w.pace.of('spk'), 'slow');
});

test('the same report arriving while the opening time is being written down: it waits for that list', async () => {
  const w = await listened();
  w.later(13_000);
  const opened = w.known.opened('', 13_400);
  const event = w.known.changed();
  w.asked[0]!.answer(); await flush();
  w.asked[1]!.answer(); await opened; await event;
  assert.equal(w.pace.of('spk'), 'slow');
});

test('the list after a change cannot be had: the time is not written down', async () => {
  const w = await listened();
  w.later(13_000);
  const event = w.known.changed();
  w.asked[0]!.fail(); await event;
  const opened = w.known.opened('', 13_400);
  w.asked[1]!.fail(); await opened;
  assert.deepEqual([w.pace.of('spk'), w.known.paceOf('')], ['quick', 'quick']); // only the first opening, a quick one
});

test('two device changes in a call, the older list answered last: only the newer one says what her voice plays on', async () => {
  const answers: Array<(list: DeviceInfo[]) => void> = [], stored = new Map<string, string>();
  const advisor = new CallMicAdvisor({ read: () => new Promise<DeviceInfo[]>(resolve => answers.push(resolve)), now: () => 0, bar: { line() {}, card() {}, clear() {} },
    storage: localCallDeviceStorage({ getItem: key => stored.get(key) ?? null, setItem: (key, value) => { stored.set(key, value); } }) });
  const older = advisor.devicesChanged(), newer = advisor.devicesChanged();
  answers[1]!(inCall('Speakers'));
  assert.equal((await newer)!.output, 'speakers');
  answers[0]!(inCall('Headphones'));
  assert.equal(await older, null);
});

class El {
  children: El[] = []; className = ''; textContent = ''; disabled = false; hidden = false; type = ''; dataset: Record<string, string> = {}; onclick?: () => void;
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const entry = (id: string, characterId: string): RecycleSummary => ({ id, characterId, characterName: characterId, part: 'her-note', count: 1, label: '', deletedAt: 1, expiresAt: Date.now() + 86_400_000 });

for (const waiting of [true, false]) test(`another character's entry comes back while the first one is shown (${waiting ? 'a button waiting' : 'nothing pressed'}): her page reads when she is on stage`, async () => {
  let view: RecycleBinView = { days: 7, ready: true, entries: [entry('a1', 'a'), entry('b1', 'b')] };
  let heard: (v: RecycleBinView) => void = () => {}, cards: (state: { activeId: string }) => void = () => {}, refuse: (why: Error) => void = () => {};
  const api = { getRecycleBin: async () => view, onRecycleBin: (listener: typeof heard) => { heard = listener; return () => {}; },
    onCharacterCards: (listener: typeof cards) => { cards = listener; return () => {}; },
    restoreRecycleEntry: () => new Promise<RecycleRestoreResult>((_resolve, reject) => { refuse = reject; }) } as unknown as RecycleApi;
  const log: string[] = [], root = new El();
  let shown = 'a';
  const list = new RecentlyDeleted(root as unknown as HTMLElement, { api, kinds: ['her-note'], characterId: () => shown, doc: { createElement: () => new El() } as unknown as Document,
    onReturned: () => { log.push(shown); }, onError: () => {} });
  await list.init();
  if (waiting) { root.all().find(node => node.dataset.recycle === 'restore')!.onclick!(); await flush(); }
  view = { ...view, entries: [entry('a1', 'a')] }; heard(view);
  if (waiting) { refuse(Error('disk')); await flush(); }
  assert.deepEqual(log, []);
  shown = 'b'; cards({ activeId: 'b' });
  assert.deepEqual(log, ['b']);
  shown = 'a'; cards({ activeId: 'a' }); shown = 'b'; cards({ activeId: 'b' });
  assert.deepEqual(log, ['b'], 'once');
  list.dispose();
});

test('a device comes while the call that just started is still asking, and the older list is answered last: the call goes by the newer one', async () => {
  const asked: Array<{ list: DeviceInfo[]; answer(): void }> = [], stored = new Map<string, string>();
  let device = 'Speakers';
  const advisor = new CallMicAdvisor({ read: () => { const list = inCall(device); return new Promise<DeviceInfo[]>(resolve => asked.push({ list, answer: () => resolve(list) })); }, now: () => 0, bar: { line() {}, card() {}, clear() {} },
    storage: localCallDeviceStorage({ getItem: key => stored.get(key) ?? null, setItem: (key, value) => { stored.set(key, value); } }) });
  const call = advisor.callStarted();
  device = 'Headphones';
  const change = advisor.devicesChanged();
  asked[1]!.answer(); await change;
  asked[0]!.answer(); await flush();
  asked[2]?.answer();
  assert.equal((await call)!.output, 'headphones');
});
