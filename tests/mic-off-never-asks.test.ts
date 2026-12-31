// Privacy: from the moment the microphone is turned off (or its window goes), the browser is never asked for one again, whatever was half done; what was
// asked before that is closed as it arrives, and nothing that fails afterwards is shown. Every way of opening one is walked answer by answer, and turned
// off after each. Review c632, items 1, 2 and 6 (docs/claude/2026-12-24-review-c632-mic.md). The browser is the fake one; no microphone is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { askMicrophone, NotWanted } from '../src/senses/mic-ask';
import { micDescriptor } from './helpers/busy-mic';
import { browser, DEVICES, microphone, pause, RATE, unbroken, USB } from './helpers/two-name-mic';

type World = ReturnType<typeof microphone>;
/** The default is a microphone without a second name: nothing stands in for it. */
const ONE_NAME = [DEVICES[0], { ...DEVICES[1], groupId: 'another' }], WITH_USB = [...DEVICES, USB];
const begin = (w: World) => { void w.input.apply(micDescriptor()); };
interface Way { world?: Parameters<typeof microphone>[0]; before?(w: World): unknown; go(w: World): unknown }
const WAYS: Record<string, Way> = {
  'the default microphone': { go: begin },
  'a chosen one that does not open, then the default': { world: { devices: WITH_USB }, go: w => { w.pick.device = 'usb'; w.mode.refuse = ['usb']; begin(w); } },
  'names blank until the first grant, then the chosen one': { world: { devices: WITH_USB, blank: true }, go: w => { w.pick.known = false; w.pick.device = 'usb'; begin(w); } },
  'it came without echo cancellation and is asked for again': { go: w => { w.mode.taken = true; begin(w); } },
  'the browser ended it, the stand-in goes on': { before: w => w.start(), go: w => { w.end(w.streams[1]); } },
  'the browser ended it, nothing stands in': { world: { devices: ONE_NAME }, before: w => w.start(), go: w => { w.mode.refuse = ['default']; w.end(w.streams[0]); } },
  'the browser ended it in the middle of the call': { before: async w => { await w.start(); await w.run(600, w.open()); }, go: w => { w.end(w.open()[0]); } },
  'another one is chosen while the stand-in hears': { world: { devices: WITH_USB }, before: async w => { await w.start(); await w.run(600, [w.streams[0]]); }, go: w => { w.pick.device = 'usb'; void w.input.reselect(); } },
  'the default is chosen again in the middle of the call': { world: { devices: WITH_USB }, before: async w => { w.pick.device = 'usb'; await w.start(); await w.run(600, w.open()); }, go: w => { w.pick.device = null; void w.input.reselect(); } },
};
const USB_THERE = new Set(Object.keys(WAYS).filter(name => WAYS[name].world?.devices === WITH_USB));
/** What was on its way when it was turned off comes after all, or the host refuses it (it has already taken the consent back). */
const OFFS = [['turned off, what is on its way arrives', 'off', false], ['turned off, what is on its way is refused', 'off', true], ['the window goes', 'gone', false]] as const;
/** Every answer that needs no time has come. */
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };

for (const [name, way] of Object.entries(WAYS)) for (const [what, off, deny] of OFFS) {
  test(`${name}; ${what}, after every single answer: never asked for again`, async () => {
    let walked = 0;
    for (let answers = 0; ; answers++) {
      const w = microphone(way.world), where = `after ${answers} answers`;
      try {
        await way.before?.(w);
        w.mode.step = true; way.go(w); await settle();
        let gone = 0;
        for (; gone < answers && w.waiting(); gone++) { w.letOne(); await settle(); if (!w.waiting()) await pause(12); }
        if (gone < answers || answers > 9) break; // all of it was walked (one that never opens is asked for a few times, then given up)
        walked++;
        const asked = w.asked.length;
        w.mode.deny = deny;
        const done = off === 'off' ? w.input.apply(null) : w.input.dispose();
        assert.deepEqual(w.open(), [], `${where}: closed at once`);
        w.mode.step = false; while (w.waiting()) { w.letOne(); await settle(); }
        await done; await pause(5);
        assert.deepEqual(w.asked.slice(asked), [], `${where}: the browser is asked for a microphone after it was turned off`);
        assert.deepEqual(w.open(), [], `${where}: what arrived late is closed`);
        assert.deepEqual(w.errors, [], `${where}: a failure of something that was turned off is not shown`);
        assert.notEqual(w.acks.at(-1), 'ready', where);
      } finally { await w.done(); }
    }
    assert.ok(walked >= 3, `${walked} places walked`);
  });
}

// ---------------------------------------------------------------- an answer that never comes (docs/claude/2026-12-27-voice-walk.md, 4)

for (const [name, way] of Object.entries(WAYS)) {
  test(`${name}; one answer never comes: off is off at once, the next time opens as usual, and what comes after all is closed`, async () => {
    let walked = 0;
    for (let answers = 0; ; answers++) {
      const w = microphone(way.world), where = `the answer after ${answers}`;
      try {
        await way.before?.(w);
        w.mode.step = true; way.go(w); await settle();
        let gone = 0;
        for (; gone < answers && w.waiting(); gone++) { w.letOne(); await settle(); if (!w.waiting()) await pause(12); }
        if (gone < answers || !w.waiting() || answers > 9) break;
        walked++;
        const told = w.acks.length;
        void w.input.apply(null); await pause(5);
        assert.deepEqual(w.open(), [], `${where}: nothing is open`);
        assert.ok(w.acks.slice(told).includes('released'), `${where}: the host is told it is off, whatever is still out`);
        const stuck = w.waiting();
        w.mode.step = false; w.mode.refuse = []; w.pick.device = null; w.ready.length = 0;
        void w.input.apply(micDescriptor({ id: 'next' })); await pause(20);
        assert.equal(w.acks.at(-1), 'ready', `${where}: the next one opens`);
        if (USB_THERE.has(name)) { w.pick.device = 'usb'; assert.equal(await w.input.reselect(), true, `${where}: another microphone can be chosen`); }
        const mine = w.open(), heard = w.heard.length; assert.ok(mine.length > 0, where);
        for (let i = 0; i < stuck; i++) { w.letOne(); await settle(); }
        assert.deepEqual(w.open(), mine, `${where}: what came late is closed, and what is on stays`);
        await w.run(600, w.open()); assert.ok(w.heard.length > heard, `${where}: she hears`); assert.equal(w.ready.at(-1), true, where);
        assert.deepEqual(w.errors, [], where);
      } finally { await w.done(); }
    }
    assert.ok(walked >= 2, `${walked} places walked`);
  });
}

test('the whole way: the browser never answers; after the wait the switch reads off, and the next call hears', async () => {
  const w = microphone(), lost: unknown[] = [], timers: (() => void)[] = []; let n = 0;
  const host: AudioCaptureHost = new AudioCaptureHost({ available: () => true, id: () => `c${++n}`, lost: (_source, _owner, _token, why) => { lost.push(why); },
    later: run => { timers.push(run); return () => { timers.splice(timers.indexOf(run), 1); }; }, publish: state => { void input.apply(state.slots.microphone); } });
  const input = new MicrophoneInput({ owner: 'controls', acknowledge: async value => host.ack('controls', value), onError() {}, onPcm() {} });
  try {
    w.mode.step = true; host.setChat('controls'); await settle(); while (w.waiting() && !w.asked.length) { w.letOne(); await settle(); }
    assert.equal(w.asked.length, 1); assert.ok(host.opening('microphone'), 'connecting');
    timers.shift()!(); await settle(); assert.deepEqual(lost, ['timeout']);
    w.mode.step = false; host.setChat('controls'); await pause(20);
    assert.equal(host.opening('microphone'), false, 'the next one is open'); assert.ok(host.getState().slots.microphone?.chat);
    const mine = w.open(); while (w.waiting()) { w.letOne(); await settle(); } assert.deepEqual(w.open(), mine);
    host.setChat(null); await pause(5); assert.deepEqual(w.open(), []);
  } finally { w.mode.step = false; while (w.waiting()) { w.letOne(); await settle(); } await input.dispose(); await w.done(); }
});

test('the asking itself: not wanted is not asked for; what comes when it is not wanted any more is closed there, and nobody gets it', async () => {
  const b = browser(); let wanted = false;
  try {
    await assert.rejects(askMicrophone(() => wanted, null), NotWanted); assert.deepEqual(b.asked, []);
    wanted = true; b.mode.step = true;
    const late = askMicrophone(() => wanted, null); await settle(); wanted = false; b.letOne();
    await assert.rejects(late, NotWanted); assert.deepEqual([b.asked.length, b.open().length], [1, 0]);
  } finally { b.restore(); }
});

test('only rhythm is wanted by the time the device list is there: no stand-in, which is only for listening, is asked for', async () => {
  const w = microphone();
  try {
    w.mode.step = true; begin(w); await settle(); w.letOne(); await settle(); // the choice; the list is still out
    void w.input.apply(micDescriptor({ chat: false, dance: true, revision: 2 }));
    w.mode.step = false; w.letOne(); await pause(20);
    assert.deepEqual(w.asked.map(audio => audio.echoCancellation), [true]);
  } finally { await w.done(); }
});

test('nothing in the windows asks the browser for a microphone but the one file that looks first', () => {
  const files = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap(one => one.isDirectory() ? files(`${dir}${one.name}/`) : one.name.endsWith('.ts') ? [dir + one.name] : []);
  const asking = files('../src/').filter(file => readFileSync(new URL(file, import.meta.url), 'utf8').split('\n').some(line => !/^\s*(\/\/|\*|\/\*)/.test(line) && /getUserMedia\(/.test(line) && !/audio: false/.test(line)));
  assert.deepEqual(asking, ['../src/senses/mic-ask.ts']);
});

// ---------------------------------------------------------------- a stream that was already over when it came (item 2)

test('a stream that is over as it arrives: unplugged is said at once and everything closes; otherwise it is asked for again', async () => {
  for (const [which, gone] of [['main', true], ['main', false], ['stand-in', false]] as const) {
    const w = microphone(), get = navigator.mediaDevices.getUserMedia; let once = true;
    navigator.mediaDevices.getUserMedia = async wanted => {
      const stream = await get(wanted), one = w.streams.at(-1)!;
      if (once && one.echo === (which === 'main')) { once = false; if (gone) w.unplug(); else w.end(one); } // before anybody could listen for it
      return stream;
    };
    try {
      await w.start(); await pause(30);
      if (gone) { assert.deepEqual([w.open().length, w.acks.at(-1), w.errors.length, w.ready.at(-1)], [0, 'lost', 1, false], 'unplugged'); continue; }
      assert.deepEqual(w.errors, [], which); assert.ok(w.open().some(one => one.echo), `${which}: one with echo cancellation is open`);
      await w.run(600, w.open());
      assert.ok(w.heard.length > 0, which); assert.equal(w.ready.at(-1), true, which); assert.deepEqual(w.open().map(one => one.echo), [true], which);
    } finally { await w.done(); }
  }
});

// ---------------------------------------------------------------- another microphone while the stand-in is the only one that hears (item 6)

for (const [what, set] of [['does not open', (w: World) => { w.mode.refuse = ['usb']; }], ['is not there', (w: World) => { w.pick.device = 'pulled-out'; }]] as const) {
  test(`the chosen microphone ${what} while the speaker still sleeps: she goes on hearing by the stand-in`, async () => {
    const w = microphone({ devices: WITH_USB });
    try {
      await w.start(); const [stand, main] = w.streams;
      await w.run(600, [stand]);
      w.pick.device = 'usb'; set(w);
      assert.equal(await w.input.reselect(), false);
      await w.run(600, [stand]);
      assert.deepEqual(w.open(), [stand, main]); assert.deepEqual(w.ready, [true], 'she was listening all along');
      await w.run(1100, [main, stand]);
      assert.deepEqual(w.open(), [main]); unbroken(w.heard); assert.ok(w.heard.length > 2 * RATE);
    } finally { await w.done(); }
  });
}

test('the chosen microphone waits for the speaker: the stand-in hears until the chosen one does, then only that one is open', async () => {
  const w = microphone({ devices: WITH_USB });
  try {
    await w.start(); const [stand, main] = w.streams;
    await w.run(600, [stand]);
    w.mode.hold = true; w.pick.device = 'usb'; const swap = w.input.reselect(); await pause(20);
    await w.run(600, [stand]);
    w.mode.hold = false; w.release(); assert.equal(await swap, true);
    const usb = w.streams[2];
    assert.deepEqual([usb.device, usb.echo, main.stopped], ['usb', true, true]);
    await w.run(600, [stand]); await w.run(1100, [usb, stand]);
    assert.deepEqual(w.open(), [usb]); unbroken(w.heard); assert.deepEqual(w.ready, [true]); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('the chosen microphone is the very one that stands in: nothing changes until the first is heard, then it is opened with echo cancellation', async () => {
  const w = microphone();
  try {
    await w.start(); const [stand, main] = w.streams;
    await w.run(600, [stand]);
    w.pick.device = 'mic-1';
    assert.equal(await w.input.reselect(), false);
    await w.run(600, [stand]);
    assert.deepEqual(w.open(), [stand, main]); assert.deepEqual(w.ready, [true]);
    await w.run(1100, [main, stand]); await pause(20); // the speaker is open
    assert.deepEqual(w.open().map(one => [one.device, one.echo]), [['mic-1', true]], 'the choice is taken now');
    const count = w.heard.length; await w.run(600, w.open()); assert.ok(w.heard.length > count);
    assert.deepEqual(w.errors, []);
    await w.input.apply(null); assert.ok(w.streams.every(one => one.stopped), 'and off closes every one of them');
  } finally { await w.done(); }
});
