// 2026-12-22: one output of this computer needs 13 s to open and 27 s to close, another
// 0.1 s. The app measures that itself, builds her sound on the output her list gives, and does not close a slow one while she is wanted.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { AUDIO_OUTPUT_IDLE_MS, SharedAudioOutput } from '../src/voice/audio-output';
import { MediaWake, type MediaWakeElement } from '../src/voice/media-wake';
import { KEEP_AFTER_MS } from '../src/voice/output-wake/knobs';
import { mayHold, type HoldFacts } from '../src/voice/output-hold/hold';
import { OutputPace, OUTPUT_PACE_KEY } from '../src/voice/output-hold/output-pace';
import { KnownOutputs } from '../src/voice/output-hold/known-outputs';
import { HOLD_AFTER_AWAY_MS, HOLD_ON_BATTERY_MS, HOLD_UNSEEN_MS, QUICK_AFTER_ONE_TIMES, QUICK_AGAIN_TIMES, SLOW_OUTPUT_MS } from '../src/voice/output-hold/knobs';
import { realOutput, type DeviceInfo } from '../shared/voice/call-devices';
import { manualClock } from './helpers/manual-clock';

/** Each reading a day later: starts far apart. */
const days = () => { let day = 0; return () => (day += 86_400_000); };
const store = () => { const kept: Record<string, string> = {}; return { kept, getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; } }; };

test('an output that took 13 s is slow from the first time, also after a restart; enough quick starts forget it', () => {
  const storage = store(), day = days(), pace = new OutputPace(storage, day);
  assert.equal(pace.of('speaker'), null);
  pace.opened('speaker', 13_400);
  assert.equal(pace.of('speaker'), 'slow');
  const again = new OutputPace(storage, day);
  assert.equal(again.of('speaker'), 'slow', 'kept in the profile');
  again.opened('speaker', 13_100);
  for (let i = 1; i < QUICK_AGAIN_TIMES; i++) again.opened('speaker', 120);
  assert.equal(again.of('speaker'), 'slow', 'another program may be holding it');
  again.opened('speaker', 13_000); again.opened('speaker', 120);
  assert.equal(again.of('speaker'), 'slow');
  for (let i = 0; i < QUICK_AGAIN_TIMES; i++) again.opened('speaker', 120);
  assert.equal(again.of('speaker'), 'quick', 'a new driver, say');
});

test('a quick output that was slow a single time (a busy computer) is not kept open for weeks: a few quick starts and it is quick again', () => {
  for (const others of [[], ['monitor']]) {
    const pace = new OutputPace(store(), days());
    for (const id of others) pace.opened(id, 90);
    pace.opened('headset', 90); pace.opened('headset', 4_200);
    assert.equal(pace.of('headset'), 'slow', 'nobody can tell yet');
    for (let i = 0; i < QUICK_AFTER_ONE_TIMES; i++) pace.opened('headset', 90);
    assert.equal(pace.of('headset'), 'quick');
    pace.opened('headset', 13_000); pace.opened('headset', 90); pace.opened('headset', 90); pace.opened('headset', 90);
    assert.equal(pace.of('headset'), 'slow', 'a second time: it is the device');
  }
});

test('a quick output that waited behind the slow one is not called slow for it, and the slow one held by another program is not called quick', () => {
  const pace = new OutputPace(store(), days());
  const start = (monitor: number, speaker: number) => { pace.opened('monitor', monitor); pace.opened('speaker', speaker); return [pace.of('monitor'), pace.of('speaker')]; };
  assert.deepEqual(start(115, 13_400), ['quick', 'slow']);
  assert.deepEqual(start(12_800, 90), ['quick', 'slow'], 'the real case of 12-22: another program was closing the speakers, and then held them');
  for (let i = 0; i < 6; i++) start(110, 13_100);
  assert.deepEqual(start(110, 90), ['quick', 'slow']);
  pace.opened('new', 13_000); assert.equal(pace.of('new'), 'quick', 'never measured, and a slow one is about');
  pace.opened('new', 13_000); assert.equal(pace.of('new'), 'slow');
});

test('both windows open it at the same start: that is one quick open, not two', () => {
  let now = 0; const pace = new OutputPace(store(), () => now);
  pace.opened('speaker', 13_400); now += 3_600_000; pace.opened('speaker', 13_400);
  for (let start = 0; start < QUICK_AGAIN_TIMES - 1; start++) { now += 3_600_000; pace.opened('speaker', 90); pace.opened('speaker', 60); }
  assert.equal(pace.of('speaker'), 'slow');
  pace.opened('monitor', 13_000); pace.opened('monitor', 13_000); assert.equal(pace.of('monitor'), 'quick', 'nor two slow ones');
  now += 3_600_000; pace.opened('speaker', 90); assert.equal(pace.of('speaker'), 'quick');
});

test('an output this app itself had open a moment ago opens at once: that does not make a slow one quick', () => {
  const pace = new OutputPace(store(), days());
  pace.opened('speaker', 13_400); pace.opened('speaker', 13_400);
  for (let i = 0; i < 5; i++) pace.opened('speaker', 90, 20_000);
  assert.equal(pace.of('speaker'), 'slow');
  for (let i = 0; i < QUICK_AGAIN_TIMES; i++) pace.opened('speaker', 90, 600_000);
  assert.equal(pace.of('speaker'), 'quick');
});

test('only real devices are kept, and nothing but slow or quick and a time of each', () => {
  const storage = store(), pace = new OutputPace(storage, days());
  for (const id of ['', 'default', 'communications', null]) pace.opened(id, 13_000);
  assert.deepEqual(storage.kept, {});
  pace.opened('a', SLOW_OUTPUT_MS); assert.deepEqual(JSON.parse(storage.kept[OUTPUT_PACE_KEY]), { a: { last: 's', at: 86_400_000 } });
  assert.doesNotThrow(() => new OutputPace({ getItem: () => '{broken', setItem() {} }).of('a'));
  const list = [{ kind: 'audiooutput' as const, deviceId: 'default', groupId: 'g2', label: 'Default - B' }, { kind: 'audiooutput' as const, deviceId: 'one', groupId: 'g1', label: 'A' }, { kind: 'audiooutput' as const, deviceId: 'two', groupId: 'g2', label: 'B' }];
  assert.equal(realOutput(list, '')?.deviceId, 'two', 'the default is kept as the device it stands for'); assert.equal(realOutput(list, 'one')?.deviceId, 'one'); assert.equal(realOutput([], ''), null);
});

test('a slow output is held while she is wanted, and let go of for each reason of its own', () => {
  const wanted: HoldFacts = { slow: true, wireless: false, reading: true, out: true, call: false, user: 'here', awayMs: 0, onBattery: false, quietMs: 5 * 3_600_000 };
  assert.equal(mayHold(wanted), true, 'hours after her last word, the user still at the computer');
  const no: Partial<HoldFacts>[] = [{ slow: false }, { wireless: true }, { reading: false }, { out: false }, { user: 'gone' }, { user: 'away', awayMs: HOLD_AFTER_AWAY_MS },
    { user: 'unknown', quietMs: HOLD_UNSEEN_MS }, { onBattery: true, quietMs: HOLD_ON_BATTERY_MS }, { wireless: null, quietMs: HOLD_UNSEEN_MS }];
  for (const change of no) assert.equal(mayHold({ ...wanted, ...change }), false, JSON.stringify(change));
  const yes: Partial<HoldFacts>[] = [{ user: 'away', awayMs: HOLD_AFTER_AWAY_MS - 1 }, { user: 'unknown', quietMs: HOLD_UNSEEN_MS - 1 }, { onBattery: true, quietMs: HOLD_ON_BATTERY_MS - 1 }, { onBattery: null }, { wireless: null, quietMs: HOLD_UNSEEN_MS - 1 }];
  for (const change of yes) assert.equal(mayHold({ ...wanted, ...change }), true, JSON.stringify(change));
});

test('an open call holds any wired output, however quick it was measured and however long nobody speaks; only what ends her voice lets go', () => {
  const call: HoldFacts = { slow: false, wireless: false, reading: true, out: true, call: true, user: 'here', awayMs: 0, onBattery: false, quietMs: 3 * 3_600_000 };
  for (const change of [{}, { user: 'away', awayMs: HOLD_AFTER_AWAY_MS }, { user: 'unknown', quietMs: HOLD_UNSEEN_MS }, { onBattery: true }] as Partial<HoldFacts>[]) assert.equal(mayHold({ ...call, ...change }), true, JSON.stringify(change));
  for (const change of [{ call: false }, { wireless: true }, { reading: false }, { user: 'gone' }, { wireless: null }] as Partial<HoldFacts>[]) assert.equal(mayHold({ ...call, ...change }), false, JSON.stringify(change));
});

const speakers: DeviceInfo[] = [{ kind: 'audiooutput', deviceId: 'default', groupId: 'g', label: 'Default - Speakers' }, { kind: 'audiooutput', deviceId: 'spk', groupId: 'g', label: 'Speakers' }, { kind: 'audiooutput', deviceId: 'buds', groupId: 'h', label: 'Headphones (AirPods)' }];

test('no microphone open: the browser tells the page neither ids nor names, and the slow default is known all the same', async () => {
  const storage = store(), pace = new OutputPace(storage, days()); let now = 1_000_000, list: DeviceInfo[] = [{ kind: 'audiooutput', deviceId: '', groupId: '', label: '' }];
  const known = new KnownOutputs(pace, async () => list, () => now);
  assert.equal(known.paceOf(''), null);
  await known.opened('', 13_400);
  assert.deepEqual([known.paceOf(''), known.wireless('')], ['slow', null]); assert.deepEqual(storage.kept, {}, 'nothing is kept without knowing which device it was');
  now += 20_000; await known.opened('', 90); assert.equal(known.paceOf(''), 'slow', 'open a moment ago');
  now += 600_000; await known.opened('', 90); assert.equal(known.paceOf(''), 'quick');
  now += 600_000; await known.opened('', 13_000); await known.look(); assert.equal(known.paceOf(''), 'slow');
  list = speakers; now += 600_000; assert.equal(await known.look(), true, 'a microphone was opened since: the names can be read');
  assert.deepEqual([known.paceOf(''), known.wireless(''), pace.of('spk')], ['slow', false, 'slow'], 'kept with the device it was');
  assert.equal(await known.look(), false); assert.equal(known.wireless('buds'), true);
  assert.equal(known.paceOf('spk'), 'slow', 'one that was chosen has its own id');
  list = []; await known.opened('', 13_000); assert.equal(known.paceOf(''), 'slow');
  await known.changed(); assert.equal(known.paceOf(''), null, 'a device came or went: the default may be another one now'); assert.equal(known.paceOf('spk'), 'slow');
});

/**
 * Review c630 item 6, red on purpose (docs/claude/2026-12-24-review-c630.md). The browser would have to say devicechange because the names became
 * readable: in 18 of 18 openings in the app it said nothing. Forgetting is right when a device did come or go, and the two cannot be told apart from here.
 */
test('a slow default without a name is kept when devicechange comes with nothing but the names', { todo: 'left as it is: never seen in the app' }, async () => {
  let now = 1_000_000, list: DeviceInfo[] = [{ kind: 'audiooutput', deviceId: '', groupId: '', label: '' }];
  const known = new KnownOutputs(new OutputPace(store(), days()), async () => list, () => now);
  await known.opened('', 9_000); now += 700_000; list = speakers;
  await known.changed();
  assert.equal(known.paceOf(''), 'slow');
});

/** Fakes with a clock that jumps from timer to timer: these tests cross many minutes. */
function world() {
  const clock = manualClock(1_000), contexts: { state: string; suspends: number }[] = [];
  const createContext = () => {
    let since = -1;
    const context = { state: 'suspended', suspends: 0, destination: {}, get currentTime() { return since < 0 ? 0 : (clock.now() - since) / 1000; }, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
      async resume() { context.state = 'running'; since = clock.now(); }, async suspend() { context.suspends++; context.state = 'suspended'; since = -1; }, async close() { context.state = 'closed'; } };
    contexts.push(context); return context;
  };
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  const advance = async (ms: number) => { await settle(); for (let left = ms; left > 0; left -= 50) { if (left > 30_000) { clock.advance(20_000); left -= 19_950; } else clock.advance(Math.min(50, left)); await settle(); } };
  return { now: clock.now, timers: clock.timers, contexts, createContext, advance };
}

/** A window's output with real MediaWake elements on fake devices: `opens` gives how long each output takes. */
function output(t: TestContext, options: { opens?: Record<string, number>; choose?: () => string | null } = {}) {
  const w = world(), log: string[] = [], opened: [string, number][] = [];
  let tones = 0;
  const media = new MediaWake({ supported: () => true, now: w.now, timers: w.timers, opened: (id, ms) => { opened.push([id, ms]); }, create: (): MediaWakeElement => {
    let sink = '', from = -1;
    return { setSinkId: async id => { sink = id; }, pause() {}, get currentTime() { return from < 0 ? 0 : (w.now() - from) / 1000; },
      play: () => { log.push(`wake ${sink || 'default'}`); return new Promise(resolve => w.timers.set(() => { from = w.now(); resolve(); }, options.opens?.[sink] ?? 100)); } };
  } });
  const audio = new SharedAudioOutput({ now: w.now, timers: w.timers, visibility: null, media,
    createContext: sinkId => { log.push(`built on ${sinkId || 'default'}`); const context = w.createContext(); return Object.assign(context, { sinkId, setSinkId: async (id: string) => { log.push(`moved to ${id || 'default'}`); (context as unknown as { sinkId: string }).sinkId = id; } }) as never; },
    wake: { start: context => { tones++; return { startedAt: context.currentTime, stop: () => { tones--; } }; } },
    sink: { choose: async () => options.choose?.() ?? null, timers: w.timers } });
  t.after(() => audio.dispose());
  return { w, audio, log, opened, tones: () => tones };
}

test('her sound is built on the output her list gives, not on the default with a move after; the default only has to be awake', async t => {
  const h = output(t, { opens: { '': 13_000, monitor: 120 }, choose: () => 'monitor' });
  h.audio.warm(); await h.w.advance(16_000);
  assert.deepEqual(h.log.slice(0, 3), ['wake monitor', 'wake default', 'built on monitor']);
  (await h.audio.acquire()).release(); await h.w.advance(100);
  assert.ok(!h.log.some(line => line.startsWith('moved')), 'and nothing moves it');
  assert.equal(h.audio.output, 'monitor');
  assert.deepEqual(h.opened.slice(0, 2).map(([id, ms]) => [id, ms > SLOW_OUTPUT_MS]), [['monitor', false], ['', true]], 'each measured by itself');
});

test('a listed output that does not come up: she is built on the default instead', async t => {
  const h = output(t, { opens: { gone: 10 ** 9 }, choose: () => 'gone' });
  h.audio.warm(); await h.w.advance(62_000);
  assert.deepEqual(h.log.slice(0, 3), ['wake gone', 'wake default', 'built on default']);
});

test('two outputs asked for together: each is charged with its own time, not with the wait behind the other', async t => {
  const h = output(t, { opens: { a: 13_000, b: 13_050 } }), media = (h.audio as unknown as { media: MediaWake }).media;
  void media.wakeDevice('a'); void media.wakeDevice('b'); await h.w.advance(14_000);
  assert.deepEqual(h.opened.map(([id, ms]) => [id, ms > SLOW_OUTPUT_MS]), [['a', true], ['b', false]]);
});

test('the monitor is asked for twice while the slow default opens: the slow one is measured all the same (12-22: it was not, and was forgotten after four starts)', async t => {
  const h = output(t, { opens: { monitor: 100, '': 13_000 } }), media = (h.audio as unknown as { media: MediaWake }).media;
  void media.wakeForBuild('monitor'); void media.wakeForBuild('monitor'); void media.wakeDevice(''); await h.w.advance(14_000);
  const slow = h.opened.filter(([, ms]) => ms > SLOW_OUTPUT_MS); assert.deepEqual(slow.map(([id]) => id), ['']);
  assert.ok(h.opened.every(([id, ms]) => id === '' || ms < SLOW_OUTPUT_MS));
});

test('kept: the inaudible tone goes on and nothing is suspended for as long as she is wanted; let go of, today\'s rule counts from her last word', async t => {
  const h = output(t), settle = 1_000;
  h.audio.keep(true); // known slow from before, there is no context yet
  h.audio.warm(); await h.w.advance(settle);
  assert.equal(h.tones(), 1, 'on as soon as it is built: 30 s of silence would close the device');
  (await h.audio.acquire()).release();
  await h.w.advance(AUDIO_OUTPUT_IDLE_MS + 60_000);
  assert.deepEqual([h.tones(), h.w.contexts[0].suspends], [1, 0], 'eleven minutes of quiet');
  h.audio.keep(false); await h.w.advance(settle);
  assert.equal(h.tones(), 0, 'her last word is long ago');
  await h.w.advance(AUDIO_OUTPUT_IDLE_MS);
  assert.equal(h.w.contexts[0].suspends, 1);
  h.audio.keep(true); await h.w.advance(settle);
  assert.deepEqual([h.tones(), h.w.contexts[0].state], [1, 'running'], 'back at the computer: up before she is needed');
});

test('not kept: as before, the tone stops three minutes after her last word and the device rests after ten', async t => {
  const h = output(t);
  h.audio.warm(); await h.w.advance(1_000); h.audio.wake(); await h.w.advance(100);
  (await h.audio.acquire()).release();
  await h.w.advance(KEEP_AFTER_MS + 1_000); assert.equal(h.tones(), 0);
  await h.w.advance(AUDIO_OUTPUT_IDLE_MS); assert.equal(h.w.contexts[0].suspends, 1);
});
