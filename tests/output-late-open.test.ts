// docs/claude/2026-12-23-review-c626-output.md: an output can take half a minute to open. What was wanted when it was asked for may be over by then: nothing plays on it
// and nothing holds it, unless somebody still needs it. And while it opens, the browser answers no question about the devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { MediaWake } from '../src/voice/media-wake';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { OutputWake } from '../src/voice/output-wake/wake';
import { KEEP_AFTER_MS, WAKE_LEAD_MS } from '../src/voice/output-wake/knobs';
import { SINK_GRACE_MS } from '../src/voice/output-parts';
import { clock, reading, room } from './helpers/sound-room';

/** One output that rests; it is up when the test says so (`open`). */
function sleeping() {
  const c = clock(); let up!: () => void;
  const context = { state: 'suspended', sinkId: '', destination: {}, get currentTime() { return c.now() / 1_000; }, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    resume: () => new Promise<void>(resolve => { up = () => { context.state = 'running'; resolve(); }; }), async suspend() { context.state = 'suspended'; }, async close() { context.state = 'closed'; } };
  const tones: { stopped: boolean }[] = [];
  const audio = new SharedAudioOutput({ createContext: () => context as unknown as AudioContext, now: c.now, timers: c, visibility: null, media: null, startTimeoutMs: 60_000,
    wake: { start: on => { const tone = { stopped: false }; tones.push(tone); return { startedAt: on.currentTime, stop: () => { tone.stopped = true; } }; } } });
  audio.warm();
  return { c, audio, context: context as unknown as AudioContext, tones, open: async () => { up(); await c.settle(); } };
}

test('a call hung up before its output is open: no tone starts on it afterwards', async () => {
  const s = sleeping();
  s.audio.keep(true); await s.c.advance(2_000); s.audio.keep(false);
  await s.c.advance(8_000); await s.open();
  assert.equal(s.tones.length, 0);
  s.audio.keep(true); await s.c.settle();
  assert.equal(s.tones.length, 1, 'the next call has its own');
  s.audio.dispose();
});

test('hung up, and she is about to speak all the same: her own wake stays, in whatever order the two were asked for, with its lead', async () => {
  for (const order of [['call', 'speech'], ['speech', 'call']]) {
    const s = sleeping();
    for (const who of order) if (who === 'call') s.audio.keep(true); else s.audio.wake();
    s.audio.keep(false);
    await s.c.advance(5_000); await s.open();
    assert.equal(s.tones.length, 1);
    assert.ok(Math.abs(s.audio.wakeReadyAt(s.context) - (s.c.now() + WAKE_LEAD_MS) / 1_000) < 0.01, 'her first word waits for the headset');
    s.audio.dispose();
  }
});

test('she was asked to speak long before, the call has kept the wish alive since: hung up, that old wish starts nothing', async () => {
  const c = clock(); let tones = 0;
  const wake = new OutputWake({ now: c.now, timers: c, start: () => { tones++; return { startedAt: 0, stop() {} }; } });
  wake.request(false); await c.advance(KEEP_AFTER_MS - 1_000);
  wake.keep(true); wake.request(false, false); await c.advance(10_000); wake.keep(false);
  wake.running({} as AudioContext);
  assert.equal(tones, 0);
});

test('a short sound still waits for the output of a call that was hung up: it gets the output, and leaves no tone behind', async () => {
  const s = sleeping(); let lease: { release(): void } | null = null;
  s.audio.keep(true); void s.audio.acquire().then(value => { lease = value; });
  s.audio.keep(false); await s.open();
  assert.ok(lease); assert.equal(s.tones.length, 0);
  (lease as { release(): void }).release(); s.audio.dispose();
});

test('reading aloud is turned off while the output opens: nothing plays on it; a preview that waits for it is not a matter of that switch', async () => {
  const s = sleeping(); let on = true;
  s.audio.wake(true, () => on); on = false; await s.open();
  assert.equal(s.tones.length, 0); s.audio.dispose();

  const voice = { enabled: true, volume: 1 }; let still: (() => boolean) | undefined, asked = 0;
  const speaker = new VoiceOutput({ api: { onSpeechEvent: () => () => {} } as never, getVoiceConfig: () => voice as never, getTtsConfig: () => ({ provider: 'fish' }) as never, onError() {}, onSpeaking() {},
    audio: { wake: (_lead: boolean, holds: () => boolean) => { still = holds; asked++; }, prewarm() {}, warm() {} } as never, createSystem: () => ({ stop() {}, dispose() {}, voices: () => [] }) as never });
  speaker.wakeForReply();
  assert.equal(still!(), true);
  voice.volume = 0; assert.equal(still!(), false);
  voice.volume = 1; voice.enabled = false; assert.equal(still!(), false);
  speaker.wakeForReply(); speaker.prewarm(); assert.equal(asked, 1, 'off: a resting output is not even opened');
  (speaker as unknown as { active: object | null }).active = { preview: true }; assert.equal(still!(), true);
  (speaker as unknown as { active: object | null }).active = null; speaker.dispose();
});

test('the inaudible element is let go of while its device still answers setSinkId: it is not started afterwards, when nobody is left to stop it', async () => {
  const c = clock(), playing: boolean[] = [];
  const media = new MediaWake({ supported: () => true, now: c.now, timers: c, create: () => { const at = playing.push(false) - 1; const from = c.now();
    return { setSinkId: () => new Promise<void>(resolve => { c.set(resolve, 20_000); }), play: async () => { playing[at] = true; }, pause: () => { playing[at] = false; }, get currentTime() { return (c.now() - from) / 1_000 % 1; } }; } });
  media.setSink('o-spk');
  const first = media.hold(); await c.advance(3_000); media.release();
  const second = media.hold(); await c.advance(60_000); // somebody else needs it meanwhile
  assert.deepEqual(playing, [false, true]); assert.deepEqual([await first, await second], [false, true]); assert.equal(media.playing, true);
  media.release(); assert.deepEqual(playing, [false, false]);
});

test('pulled out while the wanted output opens: the clock under her stands, so she waits for the new one; it goes again: she begins there and then', async () => {
  for (const back of [false, true]) {
    let wanted = 'o-mon';
    const r = room(() => wanted, { 'o-spk': 6_000 }, id => id !== 'o-mon' || new Promise<boolean>(() => {})); // no list comes any more
    await r.open(); (await reading(r)).lease.release();
    assert.equal(r.ctx.sinkId, 'o-mon');
    wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(2_000);
    r.ctx.health = 'stands'; if (back) r.c.set(() => { r.ctx.health = 'well'; }, 1_500);
    const next = await reading(r);
    if (back) { assert.equal(r.ctx.sinkId, 'o-mon'); assert.ok(next.waited < 1_700, `${next.waited} ms`); }
    else { assert.equal(r.ctx.sinkId, 'o-spk'); assert.ok(next.waited > 3_000, `${next.waited} ms`); }
    next.lease.release(); r.audio.dispose();
  }
});

test('every sentence during a slow move starts almost at once on the output that works', async () => {
  let wanted = 'o-mon';
  const r = room(() => wanted, { 'o-spk': 20_000 });
  await r.open(); (await reading(r)).lease.release();
  wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(SINK_GRACE_MS);
  for (let i = 0; i < 3; i++) { const next = await reading(r); assert.equal(r.ctx.sinkId, 'o-mon'); assert.ok(next.waited <= 100, `${next.waited} ms`); next.lease.release(); await r.c.advance(1_000); }
  r.audio.dispose();
});

test('the browser closes the context while a reading waits for the move: the reading gets the new one, not the dead one', async () => {
  let wanted = 'o-mon';
  const r = room(() => wanted, { 'o-spk': 3_000 });
  await r.open(); (await reading(r)).lease.release();
  const first = r.ctx; wanted = 'o-spk'; r.audio.sinkChanged();
  r.c.set(() => { first.state = 'closed'; first.fire('statechange'); }, 200);
  const next = await reading(r);
  assert.notEqual((next.lease as unknown as { context: unknown }).context, first);
  assert.equal(r.ctx.state, 'running'); assert.equal(r.ctx.sinkId, 'o-spk'); assert.equal(r.frozen(), 0);
  next.lease.release(); r.audio.dispose();
});
