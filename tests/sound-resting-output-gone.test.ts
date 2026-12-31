// Review c620 finding 9 (docs/claude/2026-12-22-review-voice.md): her graph rests on an output that sleeps and cannot be woken because it is gone.
// The line must move to an output that is still there; an output that is only slow is never left for that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { manualClock } from './helpers/manual-clock';

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

/**
 * A shared output whose graph rested on 'buds'. resume() answers only on a device that is up. Every wake of a device waits for the test's `answer`.
 * `list` is what her 「听」 list gives now; `plugged` what `present` sees.
 */
async function resting(presentAnswers = true) {
  const clock = manualClock(0);
  const up = new Set(['buds']), plugged = new Set(['buds', 'speakers', '']), wakes: { id: string; answer(awake: boolean): void }[] = [], moves: string[] = [], made: any[] = [];
  let list = 'buds';
  const make = () => {
    const listeners: ((event: { type: string }) => void)[] = [];
    const context = { state: 'suspended', get currentTime() { return context.state === 'running' ? clock.now() / 1_000 : 0; }, sinkId: made.length ? '' : 'buds', destination: {}, async suspend() {}, async close() {},
      addEventListener: (_: string, run: (event: { type: string }) => void) => { listeners.push(run); }, createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }),
      resume: () => new Promise<void>(resolve => { if (up.has(context.sinkId)) { context.state = 'running'; resolve(); } }),
      async setSinkId(id: string) { moves.push(id); context.sinkId = id; },
      breaks: () => { context.state = 'closed'; for (const run of listeners) run({ type: 'statechange' }); } };
    made.push(context); return context;
  };
  const media = { supported: false, wakeForBuild: () => null, setSink() {}, reset() {}, hold: async () => true, release() {},
    wakeDevice: (id: string) => new Promise<{ awake: boolean; release(): void }>(resolve => { wakes.push({ id, answer: awake => { if (awake) up.add(id); resolve({ awake, release() {} }); } }); }) };
  const present = (id: string) => presentAnswers ? Promise.resolve(plugged.has(id)) : new Promise<boolean>(() => {});
  const sinkProto = (globalThis as any).AudioContext;
  (globalThis as any).AudioContext = class { setSinkId() {} };
  const output = new SharedAudioOutput({ createContext: () => make() as never, media: media as never, wake: false, visibility: null, now: clock.now, timers: clock.timers,
    sink: { choose: async () => list, present } });
  const first = output.acquire(); await flush(); (await first).release();
  up.delete('buds'); made[0].state = 'suspended'; // a long quiet: the graph rests and its device sleeps
  const line: { got: any; failed: unknown } = { got: null, failed: null };
  void output.acquire().then(lease => { line.got = lease; }, error => { line.failed = error; });
  await flush();
  assert.deepEqual(wakes.map(wake => wake.id), ['buds'], 'the resting device is asked');
  return { clock, output, up, plugged, wakes, moves, made, line, prefer: (id: string) => { list = id; },
    pass: async (ms: number) => { for (let left = ms; left > 0; left -= 500) { clock.advance(Math.min(500, left)); await flush(); } },
    done: () => { output.dispose(); (globalThis as any).AudioContext = sinkProto; } };
}

test('the resting output is gone: the line moves to the next one of her list and sounds, on the same graph', async t => {
  const it = await resting(); t.after(it.done);
  it.plugged.delete('buds'); it.prefer('speakers');
  it.wakes[0]!.answer(false); await flush();
  assert.deepEqual(it.wakes.map(wake => wake.id), ['buds', 'speakers'], 'the other one is woken before the graph moves there');
  assert.deepEqual(it.moves, []);
  it.wakes[1]!.answer(true); await flush();
  assert.deepEqual(it.moves, ['speakers']);
  assert.equal(it.line.got?.context, it.made[0]);
  assert.equal(it.made.length, 1);
});

test('the old device answers only at its limit and the other one is slow too: the move has its own time', async t => {
  const it = await resting(); t.after(it.done);
  it.plugged.delete('buds'); it.prefer('speakers');
  await it.pass(60_000); it.wakes[0]!.answer(false); await flush();
  await it.pass(30_000);
  assert.equal(it.line.failed, null, 'the other device is still waking');
  it.wakes[1]!.answer(true); await flush();
  assert.equal(it.line.got?.context.sinkId, 'speakers');
});

test('nothing answers on the other one either: the line is still given up in the end', async t => {
  const it = await resting(); t.after(it.done);
  it.plugged.delete('buds'); it.prefer('speakers');
  it.wakes[0]!.answer(false); await flush();
  await it.pass(71_000);
  assert.ok(it.line.failed);
});

test('a device that is there but only slow is not left, whatever the list would now give', async t => {
  const it = await resting(); t.after(it.done);
  it.prefer('speakers'); // and no event said so: only the failed wake
  it.wakes[0]!.answer(false); await flush();
  assert.deepEqual(it.moves, []);
  assert.deepEqual(it.wakes.map(wake => wake.id), ['buds'], 'no other device is touched');
  await it.pass(11_000);
  assert.ok(it.line.failed, 'the usual budget after the answer');
});

test('the device list does not answer: the line still asks its own device again', async t => {
  const it = await resting(false); t.after(it.done);
  it.up.add('buds'); // up by now, though the wake said no
  it.wakes[0]!.answer(false); await flush();
  assert.equal(it.line.got?.context.sinkId, 'buds');
});

test('the list changed while the old device was asked: the line sounds on the new one', async t => {
  const it = await resting(); t.after(it.done);
  it.prefer('speakers'); it.output.sinkChanged(); await flush();
  it.wakes[1]!.answer(true); await flush();
  it.wakes[0]!.answer(false); await flush();
  assert.equal(it.line.got?.context.sinkId, 'speakers');
});

test('the graph breaks while the other device wakes: a new one is built and the line sounds there', async t => {
  const it = await resting(); t.after(it.done);
  it.plugged.delete('buds'); it.prefer('speakers'); it.up.add('');
  it.wakes[0]!.answer(false); await flush();
  it.made[0].breaks(); await flush();
  await it.pass(3_000); // the usual short wait for the move
  assert.equal(it.made.length, 2);
  assert.equal(it.line.got?.context, it.made[1]);
  it.wakes[1]!.answer(true); await flush();
  assert.equal(it.made.length, 2);
  assert.deepEqual(it.moves.filter(id => id !== 'speakers'), []);
});

test('closed while the other device wakes: the line ends once and nothing moves afterwards', async t => {
  const it = await resting(); t.after(it.done);
  it.plugged.delete('buds'); it.prefer('speakers');
  it.wakes[0]!.answer(false); await flush();
  it.output.dispose(); await flush();
  assert.ok(it.line.failed);
  it.wakes[1]!.answer(true); await flush();
  assert.equal(it.line.got, null);
  assert.equal(it.made.length, 1);
});
