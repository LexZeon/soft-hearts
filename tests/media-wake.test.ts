import assert from 'node:assert/strict';
import test from 'node:test';
import { MediaWake, MEDIA_WAKE_READY_LIMIT_MS, type MediaWakeElement } from '../src/voice/media-wake';
import { SharedAudioOutput } from '../src/voice/audio-output';

/*
 * 2026-12-01 (coordinator's measurements): the first AudioContext is built only once an inaudible media element is playing (a cold engine blocks the
 * build for 13 s and ends on an empty output otherwise). Fake element, fake context, fake clock: no audio, no Electron.
 */
function clock() {
  let now = 0, ids = 0;
  const due = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    set(callback: () => void, ms: number) { const id = ++ids; due.set(id, { at: now + Math.max(0, ms), callback }); return id; },
    clear(handle: unknown) { due.delete(handle as number); },
    async advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        due.delete(next[0]); now = Math.max(now, next[1].at); next[1].callback();
        for (let i = 0; i < 6; i++) await Promise.resolve();
      }
      now = target;
      for (let i = 0; i < 6; i++) await Promise.resolve();
    },
  };
}

/** A fake inaudible element: `playsAfter` ms until play() resolves and its clock goes (null: never; 'refuse': play() rejects). */
function elements(c: ReturnType<typeof clock>, playsAfter: number | null | 'refuse') {
  const made: { paused: boolean; sink: string[]; playedAt: number }[] = [];
  const supported = () => true;
  const create = (): MediaWakeElement => {
    const state = { paused: true, sink: [] as string[], playedAt: -1 };
    made.push(state);
    return {
      play: () => {
        state.paused = false;
        if (playsAfter === 'refuse') return Promise.reject(new Error('NotAllowedError'));
        if (playsAfter === null) return new Promise<void>(() => {});
        return new Promise<void>(resolve => { c.set(() => { state.playedAt = c.now(); resolve(); }, playsAfter); });
      },
      pause: () => { state.paused = true; },
      get currentTime() { return state.playedAt < 0 ? 0 : (c.now() - state.playedAt) / 1000; },
      setSinkId: async (id: string) => { state.sink.push(id); },
    };
  };
  return { made, supported, create };
}

/** `resumeMs` > 0: a context that starts suspended and takes that long to run (a device start measured in the clock's time). */
function context(c?: ReturnType<typeof clock>, resumeMs = 0): AudioContext {
  const fake = { state: resumeMs > 0 ? 'suspended' : 'running', currentTime: 0, sampleRate: 48000, destination: {}, suspend: async () => {}, close: async () => {},
    resume: () => resumeMs > 0 ? new Promise<void>(resolve => { c!.set(() => { fake.state = 'running'; resolve(); }, resumeMs); }) : Promise.resolve() };
  return fake as unknown as AudioContext;
}

function output(c: ReturnType<typeof clock>, playsAfter: number | null | 'refuse', extra: { sink?: { choose(): Promise<string | null> }; wake?: { start(context: AudioContext): { startedAt: number; stop(): void } | null } } = {}, resumeMs = 0) {
  const e = elements(c, playsAfter);
  const media = new MediaWake({ ...e, now: c.now, timers: c });
  let built = 0;
  const builtAt: number[] = [];
  const audio = new SharedAudioOutput({ createContext: () => { built++; builtAt.push(c.now()); return context(c, resumeMs); }, now: c.now, timers: c, visibility: null, media, ...extra });
  return { e, media, audio, built: () => built, builtAt };
}

test('the element loops: first seen at the end of a lap (a page busy at its start), it still counts as playing', async () => {
  for (const firstSeen of [1, 0.99, 0.5, 0]) {
    const c = clock();
    let playedAt = 0;
    // As the browser reads it: a lap that has just ended reads its full length, then the next one starts over.
    const media = new MediaWake({ supported: () => true, now: c.now, timers: c, create: () => ({
      play: async () => { playedAt = c.now() - firstSeen * 1000; }, pause: () => {},
      get currentTime() { const s = (c.now() - playedAt) / 1000; return s > 0 && s % 1 === 0 ? 1 : s % 1; } }) });
    let up: boolean | null = null; void media.hold().then(value => { up = value; });
    await c.advance(0); await c.advance(500);
    assert.equal(up, true, `first seen at ${firstSeen} s`); assert.equal(media.playing, true);
  }
  // Standing still at the end of a lap is not playing.
  const c = clock(), still = new MediaWake({ supported: () => true, now: c.now, timers: c, create: () => ({ play: async () => {}, pause: () => {}, currentTime: 1 }) });
  let up: boolean | null = null; void still.hold().then(value => { up = value; });
  await c.advance(0); await c.advance(MEDIA_WAKE_READY_LIMIT_MS - 200); assert.equal(up, null); await c.advance(400); assert.equal(up, false);
});

test('cold: the first context is built only after the element plays (13.6 s), not at start', async () => {
  const c = clock();
  const o = output(c, 13_600);
  assert.equal(o.audio.warm(), false, 'started, not waited for: nothing blocks');
  await c.advance(13_000);
  assert.equal(o.built(), 0, 'no build while the element is not playing: that is the 13 s stall');
  await c.advance(1_000);
  assert.equal(o.built(), 1, 'built once it plays');
  assert.ok(o.builtAt[0] >= 13_600 && o.builtAt[0] <= 13_900, `at ${o.builtAt[0]}`);
  assert.equal(o.e.made[0].paused, true, 'the element stops when nothing holds it');
  o.audio.dispose();
});

test('speakers in deep sleep (58 s, measured 2026-12-21): the window never builds on them before they are up', async () => {
  const c = clock();
  const o = output(c, 58_000);
  o.audio.warm();
  await c.advance(57_000);
  assert.equal(o.built(), 0, 'that build held the window for 28 s');
  await c.advance(1_500);
  assert.equal(o.built(), 1);
  o.audio.dispose();
});

test('warm engine: the element plays at once and the build follows within a poll; hot output is unchanged', async () => {
  const c = clock();
  const o = output(c, 50);
  o.audio.warm();
  await c.advance(400);
  assert.equal(o.built(), 1);
  assert.ok(o.builtAt[0] <= 400);
  o.audio.dispose();
});

test('never playing: after the limit the old direct build happens (she is never left without a voice)', async () => {
  const c = clock();
  const o = output(c, null);
  o.audio.warm();
  assert.ok(MEDIA_WAKE_READY_LIMIT_MS <= 180_000, 'minutes, not for good');
  await c.advance(MEDIA_WAKE_READY_LIMIT_MS - 100);
  assert.equal(o.built(), 0);
  await c.advance(300);
  assert.equal(o.built(), 1);
  o.audio.dispose();
});

test('play() refused: the old way at once', async () => {
  const c = clock();
  const o = output(c, 'refuse');
  o.audio.warm();
  await c.advance(50);
  assert.equal(o.built(), 1);
  assert.equal(o.media.gaveUp, 1);
  o.audio.dispose();
});

test('her first words before warm() finished: the start waits for the element inside an extended budget, then sounds', async () => {
  const c = clock();
  const o = output(c, 13_600, {}, 200);
  let lease: Awaited<ReturnType<SharedAudioOutput['acquire']>> | null = null, failed: unknown = null;
  void o.audio.acquire().then(l => { lease = l; }, error => { failed = error; });
  await c.advance(12_000);
  assert.equal(o.built(), 0);
  assert.equal(failed, null, 'the 10 s start budget does not run while it waits for the element');
  await c.advance(3_000);
  assert.equal(failed, null);
  assert.ok(lease, 'her voice is handed out once the context is built');
  assert.equal(o.built(), 1);
  (lease as unknown as { release(): void }).release();
  o.audio.dispose();
});

test('the wake tone holds the element for as long as it plays and lets go with it; a second wake does not start a second element', async () => {
  const c = clock();
  const o = output(c, 50, { wake: { start: () => ({ startedAt: 0, stop() {} }) } });
  const built = o.audio;
  built.warm();
  await c.advance(500);
  built.wake();
  await c.advance(500);
  assert.equal(o.e.made.length >= 2, true, 'a fresh element for the wake');
  const wakeElement = o.e.made.at(-1)!;
  assert.equal(wakeElement.paused, false, 'playing while the tone plays');
  await c.advance(179_000);
  assert.equal(wakeElement.paused, false, 'still held within the 3 minutes');
  await c.advance(3_000);
  assert.equal(wakeElement.paused, true, 'let go with the tone after KEEP_AFTER');
  built.dispose();
});

test('the element follows the output device and stops when the window closes', async () => {
  const c = clock();
  const media = new MediaWake({ ...elements(c, 10), now: c.now, timers: c });
  const e = elements(c, 10);
  const m = new MediaWake({ ...e, now: c.now, timers: c });
  m.setSink('device-2');
  const up = m.hold();
  await c.advance(0); await c.advance(300); // on its device first, then it plays (2026-12-21)
  assert.equal(await up, true);
  assert.deepEqual(e.made[0].sink, ['device-2'], 'asked to play on the device from the list');
  m.setSink('device-3');
  assert.deepEqual(e.made[0].sink, ['device-2', 'device-3']);
  m.hold(); m.reset();
  assert.equal(e.made[0].paused, true);
  assert.equal(m.playing, false);
  void media;
});

test('a shell without media (tests, an old shell): everything is the old way, synchronous', () => {
  const media = new MediaWake({ supported: () => false, create: () => null, now: () => 0, timers: { set: () => 1, clear() {} } });
  let built = 0;
  const audio = new SharedAudioOutput({ createContext: () => { built++; return context(); }, visibility: null, media });
  assert.equal(media.supported, false);
  assert.equal(audio.warm(), true);
  assert.equal(built, 1);
  audio.dispose();
});

test('a probably silent context is replaced only when the inaudible element really plays; refused, the current context stays', async () => {
  for (const refused of [true, false]) {
    const c = clock();
    let built = 0, allowed = true;
    const make = (): MediaWakeElement => { let began: number | null = null; return { play: async () => { if (!allowed) throw new Error('NotAllowedError'); began = c.now(); }, pause() {}, get currentTime() { return began === null ? 0 : (c.now() - began) / 1000; } }; };
    const media = new MediaWake({ supported: () => true, create: make, now: c.now, timers: c });
    const audio = new SharedAudioOutput({ createContext: () => { built++; c.advance(built === 1 ? 13_000 : 50); return { state: 'running', currentTime: 0, destination: {}, resume: async () => {}, suspend: async () => {}, close: async () => {} } as unknown as AudioContext; },
      now: c.now, timers: c, visibility: null, wake: false, media });
    audio.warm();
    for (let i = 0; i < 10; i++) { c.advance(100); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    assert.equal(built, 1, 'the first context, built while the element plays');
    assert.equal(audio.suspectedMute, true);
    allowed = !refused;
    for (let i = 0; i < 60; i++) { c.advance(1_000); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    assert.equal(built, refused ? 1 : 2, refused ? 'no blind rebuild' : 'replaced');
    assert.equal(audio.suspectedMute, false);
    audio.dispose();
  }
});
