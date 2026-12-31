// A speaker that takes longer than 15 s to open costs the echo-cancelling microphone: the browser ends a stream that brought no sound for so long
// (measured, docs/claude/2026-12-24-slow-speaker-mic.md). Before, the call lost its microphone there, or, when it ended before anybody watched it,
// said it was listening and heard nothing for good. Now it is asked for again; never once it was turned off, and never more than a few times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIC_AGAIN_WAITS_MS, MIC_STEADY_MS } from '../src/senses/mic-again';
import { micDescriptor } from './helpers/busy-mic';
import { browser, DEVICES, microphone, pause, RATE, unbroken, USB } from './helpers/two-name-mic';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';

/** The default is a microphone without a second name: nothing stands in for it. */
const ONE_NAME = [DEVICES[0], { ...DEVICES[1], groupId: 'another' }];
/** Longer than every wait between two tries takes here (a hundredth of the real one), with what it asks in between. */
const ALL_WAITS = 260;

test('the slow speaker: the one that brought nothing is asked for again, the stand-in goes on meanwhile, and nothing is missing or twice', async () => {
  const w = microphone();
  try {
    await w.start();
    const [stand, first] = w.streams;
    await w.run(1500, [stand]);
    w.mode.hold = true; w.end(first); await pause(20); // the browser gives it up; the next one waits behind the speaker
    assert.equal(w.asked.length, 3); assert.deepEqual([w.asked[2].echoCancellation, w.asked[2].deviceId], [true, undefined], 'the same device by the same name, with echo cancellation');
    await w.run(1500, [stand]);
    w.mode.hold = false; w.release(); await pause(20);
    const second = w.streams[2];
    assert.deepEqual(w.open(), [stand, second]);
    await w.run(1500, [second, stand]); // the speaker is open
    assert.deepEqual(w.open(), [second], 'the stand-in closed as ever');
    unbroken(w.heard); assert.ok(w.heard.length > 4 * RATE);
    assert.deepEqual([w.errors, w.acks, w.ready], [[], ['ready'], [true]], 'the host and the user hear nothing of it');
  } finally { await w.done(); }
});

test('without a stand-in it says it is not ready until sound comes, at the first opening and at the next', async () => {
  const w = microphone({ devices: ONE_NAME });
  try {
    await w.start();
    assert.deepEqual(w.ready, [false], 'open is not heard');
    await w.run(600, [w.streams[0]]); assert.deepEqual(w.ready, [false, true]);
    await w.run(600, [w.streams[0]], true); // read late: what it brought before it ended is not a sign of life
    w.mode.hold = true; w.end(w.streams[0]); await pause(100);
    assert.deepEqual(w.ready, [false, true, false]);
    w.mode.hold = false; w.release(); await pause(20);
    assert.deepEqual(w.ready, [false, true, false]); assert.equal(w.open().length, 1);
    const count = w.heard.length;
    await w.run(600, [w.streams[1]]);
    assert.deepEqual(w.ready, [false, true, false, true]); assert.ok(w.heard.length > count); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('it ended before anybody watched it (the device list came back late): asked for again, not deaf for good', async () => {
  const w = microphone({ devices: ONE_NAME });
  try {
    // The names are blank until the first grant; the second look at the list waits behind the speaker, and the stream ends meanwhile.
    let go = () => {}; const get = navigator.mediaDevices.getUserMedia;
    w.pick.known = false;
    navigator.mediaDevices.getUserMedia = async wanted => { const stream = await get(wanted); if (!w.pick.known) { w.pick.known = true; w.pick.gate = new Promise(resolve => { go = resolve; }); } return stream; };
    void w.input.apply(micDescriptor()); await pause(20);
    w.end(w.streams[0]); go(); await pause(40);
    assert.equal(w.open().length, 1, 'another one is open');
    await w.run(600, w.open()); assert.ok(w.heard.length > 0);
    assert.equal(w.ready.at(-1), true); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('it never comes back: a few tries, further and further apart, then it says so once and nothing is open', async () => {
  for (const devices of [DEVICES, ONE_NAME]) {
    const w = microphone({ devices });
    try {
      await w.start(); w.mode.fail = true;
      const asked = w.asked.filter(one => one.echoCancellation).length;
      w.end(w.streams.find(one => one.echo)!); await pause(ALL_WAITS);
      assert.equal(w.asked.filter(one => one.echoCancellation).length - asked, MIC_AGAIN_WAITS_MS.length);
      assert.deepEqual(w.waits, MIC_AGAIN_WAITS_MS.filter(Boolean));
      assert.deepEqual([w.acks, w.errors.length, w.open().length, w.ready.at(-1)], [['ready', 'lost'], 1, 0, false]);
      const total = w.asked.length; await pause(ALL_WAITS); assert.equal(w.asked.length, total, 'and it stays so');
    } finally { await w.done(); }
  }
});

test('one that comes back and ends again and again has the same few tries; one heard for a minute has them all again', async () => {
  for (const [ms, more] of [[2_000, 0], [MIC_STEADY_MS + 1_000, 1]] as const) {
    const w = microphone({ devices: ONE_NAME });
    try {
      await w.start();
      for (const _ of MIC_AGAIN_WAITS_MS) { w.end(w.open()[0]); await pause(120); await w.run(600, w.open()); }
      assert.equal(w.asked.length, 1 + MIC_AGAIN_WAITS_MS.length);
      w.later(ms); w.end(w.open()[0]); await pause(120);
      assert.equal(w.asked.length, 1 + MIC_AGAIN_WAITS_MS.length + more); assert.equal(w.errors.length, 1 - more);
    } finally { await w.done(); }
  }
});

test('unplugged: nothing is asked for again, not even another microphone that is there', async () => {
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    await w.start(); await w.run(600, w.streams);
    const asked = w.asked.length;
    w.unplug(); await pause(ALL_WAITS);
    assert.deepEqual([w.asked.length, w.open().length, w.acks, w.errors.length], [asked, 0, ['ready', 'lost'], 1]);
  } finally { await w.done(); }
});

test('the next one came without echo cancellation: the stand-in goes, and it is asked for once more', async () => {
  const w = microphone();
  try {
    await w.start(); await w.run(600, [w.streams[0]]);
    w.mode.taken = true; w.end(w.streams[1]); await pause(5); w.mode.taken = false; await pause(60);
    assert.deepEqual(w.open().map(one => [one.device, one.echo]), [['mic-1', false], ['default', true]]);
    await w.run(600, w.open()); assert.deepEqual(w.open().map(one => one.echo), [true]);
  } finally { await w.done(); }
});

test('another microphone chosen while the first is asked for again: the chosen one, alone', async () => {
  for (const held of [true, false]) {
    const w = microphone({ devices: [...DEVICES, USB] });
    try {
      await w.start(); await w.run(600, [w.streams[0]]);
      w.mode.hold = held; w.mode.fail = !held; w.end(w.streams[1]); await pause(5);
      w.pick.device = 'usb'; w.mode.fail = false; void w.input.reselect(); await pause(20);
      w.mode.hold = false; w.release(); await pause(ALL_WAITS);
      await w.run(1100, w.open()); // the stand-in hears until the chosen one does
      assert.deepEqual(w.open().map(one => [one.device, one.echo]), [['usb', true]]); assert.deepEqual(w.errors, []);
    } finally { await w.done(); }
  }
});

test('the stand-in ends while the other has brought nothing: it does not say it is listening', async () => {
  const w = microphone();
  try {
    await w.start(); await w.run(600, [w.streams[0]]);
    w.end(w.streams[0]); await pause(20);
    assert.equal(w.ready.at(-1), false);
    await w.run(600, [w.streams[1]]);
    assert.equal(w.ready.at(-1), true); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('turned off and on while one is still being asked for again: the new one is looked after too', async () => {
  const w = microphone({ devices: ONE_NAME });
  try {
    await w.start();
    w.mode.hold = true; w.end(w.streams[0]); await pause(30); // asked again, waiting
    w.mode.hold = false; await w.input.apply(null); await w.input.apply(micDescriptor({ id: 'microphone-2' })); await pause(20);
    const now = w.open()[0]; w.end(now); await pause(30); // the new one ends while the old request is still out
    w.release(); await pause(ALL_WAITS);
    assert.equal(w.open().length, 1, 'another one for the new capture'); assert.notEqual(w.open()[0], now);
    await w.run(600, w.open()); assert.equal(w.ready.at(-1), true); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('the next one is over before it is put in: asked for once more, nothing breaks', async () => {
  const w = microphone({ devices: ONE_NAME });
  try {
    await w.start();
    const get = navigator.mediaDevices.getUserMedia; let once = true;
    navigator.mediaDevices.getUserMedia = async wanted => { const stream = await get(wanted); if (once) { once = false; w.end(w.streams.at(-1)!); } return stream; };
    const failed: unknown[] = [], note = (error: unknown) => { failed.push(error); }; process.on('unhandledRejection', note);
    try { w.end(w.streams[0]); await pause(ALL_WAITS); } finally { process.off('unhandledRejection', note); }
    assert.deepEqual(failed, []); assert.equal(w.asked.length, 3); assert.equal(w.open().length, 1);
    await w.run(600, w.open()); assert.equal(w.ready.at(-1), true); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

// The whole way of a slow speaker, step by step. After every step the microphone is turned off (the user, a hang-up, another character, asleep: the
// host takes the capture away), the window goes, or a newer capture comes: from that moment nothing that listens is open and nothing is asked for.
type World = ReturnType<typeof microphone>;
const WAY: readonly [string, (w: World) => unknown][] = [
  ['asked for, the speaker opens', w => { w.mode.hold = true; void w.input.apply(micDescriptor()); }],
  ['open', w => { w.mode.hold = false; w.release(); }],
  ['the stand-in is heard', w => w.run(600, w.open().filter(one => !one.echo))],
  ['ended by the browser, the device list waits', w => { w.mode.holdList = true; w.end(w.open().find(one => one.echo)!); }],
  ['the list is there, asked for again', w => { w.mode.holdList = false; w.mode.hold = true; w.release(); }],
  ['the next one is open', w => { w.mode.hold = false; w.release(); }],
  ['and ended too, waiting to ask', w => { w.end(w.open().find(one => one.echo)!); }],
  ['the third is open and heard', async w => { await pause(40); await w.run(1100, w.open()); }],
  ['ended in the middle of the call, asked for with a new stand-in', async w => { w.mode.hold = true; w.end(w.open()[0]); await pause(60); }],
  ['another microphone is chosen meanwhile', async w => { w.pick.device = 'mic-1'; void w.input.reselect(); }],
  ['it is open', async w => { w.mode.hold = false; w.release(); await pause(60); }],
];
for (const off of ['turned off', 'the window goes', 'a newer capture'] as const) {
  test(`${off} at any step: nothing listens from then on, whatever still arrives`, async () => {
    for (let steps = 1; steps <= WAY.length; steps++) {
      const w = microphone(), where = `${off} after: ${WAY[steps - 1][0]}`;
      try {
        for (const [, step] of WAY.slice(0, steps)) { await step(w); await pause(15); }
        assert.deepEqual(w.errors, [], where);
        const old = [...w.streams], asked = w.asked.length, held = w.heard.length;
        w.mode.holdList = false;
        const done = off === 'the window goes' ? w.input.dispose() : w.input.apply(off === 'turned off' ? null : micDescriptor({ id: 'microphone-2' }));
        assert.deepEqual(old.filter(one => !one.stopped && !one.over), [], `${where}: closed at once`);
        w.mode.hold = false; w.release(); await done; await pause(ALL_WAITS);
        if (off === 'a newer capture') { assert.deepEqual(w.open().map(one => one.echo).sort(), [false, true], where); continue; }
        assert.deepEqual(w.open(), [], `${where}: what arrived later is closed`);
        assert.equal(w.asked.length, asked, `${where}: nothing is asked for any more`);
        await w.run(600, w.streams); assert.equal(w.heard.length, held, `${where}: nothing is heard`);
        assert.equal(w.ready.at(-1) ?? false, false, where);
      } finally { await w.done(); }
    }
  });
}

/** Rhythm alone reads nothing, so nothing had been heard when listening is turned on for the same microphone (review c634, 1). */
test('listening turned on for a microphone that was open for the rhythm only: it says it is listening once it hears', async () => {
  const w = microphone();
  try {
    await w.input.apply(micDescriptor({ chat: false, dance: true })); await pause(20);
    assert.equal(w.ready.at(-1), true);
    await w.input.apply(micDescriptor({ dance: true, revision: 2 })); await pause(20); // the speaker is not open yet
    assert.equal(w.ready.at(-1), false, 'nothing is heard yet');
    await w.run(600, w.open());
    assert.equal(w.ready.at(-1), true); assert.ok(w.heard.length > 0);
    const said = w.ready.length;
    await w.input.apply(micDescriptor({ revision: 3 })); assert.equal(w.ready.length, said, 'the rhythm off: it goes on listening, nothing to say');
  } finally { await w.done(); }
});

/** The window joined to the real capture host. The host opens nothing before it was told that the last one is closed; the telling can fail (review c634, 17). */
for (const [fails, what] of [[1, 'once'], [99, 'for good']] as const) test(`the host cannot be told that the microphone is closed, ${what}: ${fails === 1 ? 'told again, and it opens again' : 'said once, nothing is left open, and a later one still opens'}`, async () => {
  const b = browser(), errors: string[] = [], told: string[] = []; let failing: number = fails, ids = 0, input: MicrophoneInput | null = null; const late: unknown[] = [];
  const host = new AudioCaptureHost({ later: () => () => {}, available: () => true, lost() {}, id: () => `mic-${++ids}`, publish: state => { void input?.apply(state.slots.microphone).catch(error => late.push(error)); } });
  input = new MicrophoneInput({ owner: 'controls', onPcm() {}, onError: message => { errors.push(message); },
    acknowledge: async value => { if (value.phase !== 'ready' && failing-- > 0) throw Error('not told'); told.push(value.phase); return host.ack('controls', value) || value.id === 'after'; } });
  try {
    host.setChat('controls'); await pause(20); assert.equal(b.open().length, 2);
    host.setChat(null); assert.deepEqual(b.open(), [], 'closed at once, whoever knows of it');
    host.setChat('controls'); await pause(150);
    if (fails === 1) { assert.equal(b.open().length, 2, 'on again'); assert.deepEqual([told, errors], [['ready', 'released', 'ready'], []]); }
    else {
      assert.deepEqual(b.open(), []); assert.equal(errors.length, 1); assert.deepEqual(b.waits.length, 2, 'a few times, then no more'); failing = 0;
      await input.apply(micDescriptor({ id: 'after' })); assert.equal(b.open().length, 2, 'what failed once does not stand in the way of every later one');
    }
    assert.deepEqual(late, []);
  } finally { failing = 0; await input.dispose().catch(() => {}); b.restore(); }
});

/** Asked for and taken back before this window got to it (it was still busy with the one before): only it can say there is nothing open. */
test('a capture that was taken back before it was ever opened is told as closed: the host opens the next one', async () => {
  const b = browser(); let ids = 0, input: MicrophoneInput | null = null; const late: unknown[] = [];
  const host = new AudioCaptureHost({ later: () => () => {}, available: () => true, lost() {}, id: () => `mic-${++ids}`, publish: state => { void input?.apply(state.slots.microphone).catch(error => late.push(error)); } });
  input = new MicrophoneInput({ owner: 'controls', onPcm() {}, onError: message => { late.push(message); }, acknowledge: async value => host.ack('controls', value) });
  try {
    host.setChat('controls'); host.setChat(null); await pause(30);
    assert.deepEqual([b.asked.length, b.open()], [0, []], 'nothing was ever asked for');
    host.setChat('controls'); await pause(60);
    assert.equal(b.open().length, 2, 'on');
    assert.deepEqual(late, []);
  } finally { await input.dispose().catch(() => {}); b.restore(); }
});

test('C-816 #1: unplug while the default is being reacquired closes even the newly returned USB stream', async () => {
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    await w.start();
    w.mode.hold = true;
    w.end(w.streams.find(one => one.echo)!);
    await pause(20);
    assert.equal(w.asked.filter(one => one.echoCancellation).length, 2);
    w.unplug();
    w.mode.hold = false; w.release();
    await pause(ALL_WAITS);
    const wrong = w.streams.at(-1)!;
    assert.equal(wrong.device, 'usb');
    assert.ok(wrong.stopped);
    assert.deepEqual([w.open(), w.acks, w.errors.length], [[], ['ready', 'lost'], 1]);
  } finally { await w.done(); }
});

for (const change of ['unknown', 'id', 'group', 'label', 'stand'] as const) {
  test('C-816 #1: reject a different or unknown returned microphone before the reader: ' + change, async () => {
    const w = microphone();
    try {
      await w.start();
      await w.run(800, w.streams);
      const [main] = w.open();
      assert.ok(main.echo, 'the first stand-in is finished');
      main.track.label = 'Original';
      const get = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = async request => {
        const stream = await get(request), track = stream.getAudioTracks()[0], before = track.getSettings();
        Object.defineProperty(track, 'label', { value: change === 'label' ? 'Changed' : 'Original' });
        track.getSettings = () => ({
          ...before,
          deviceId: before.echoCancellation && change === 'id' ? 'other' : before.deviceId,
          groupId: before.echoCancellation ? change === 'unknown' ? '' : change === 'group' ? 'other' : before.groupId
            : change === 'stand' ? 'other' : before.groupId,
        });
        return stream;
      };
      w.end(main); await pause(ALL_WAITS);
      assert.deepEqual([w.open(), w.acks, w.errors.length], [[], ['ready', 'lost'], 1]);
      assert.equal(w.asked.filter(one => one.echoCancellation).length, 2, 'identity drift ends the first retry');
      assert.ok(w.streams.slice(2).every(one => one.stopped), 'neither returned track may leak');
    } finally { await w.done(); }
  });
}
