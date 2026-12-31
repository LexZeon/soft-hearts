// 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): while the first output of her list needs 13 s to open, a line of hers plays on the next output of
// the same list that is ready at once; from the first line after it is up she is back on it, and never in the middle of a line.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { DeviceInfo } from '../shared/voice/call-devices';
import { HerSound } from '../src/senses/her-sound';
import { SharedAudioOutput, type AudioOutputLease } from '../src/voice/audio-output';
import { hearsHerself, heardStandIn } from '../src/voice/stand-in/place';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { MediaWake, type MediaWakeElement } from '../src/voice/media-wake';
import { chooseStandIn, listed, plugged } from '../src/voice/stand-in/choose';
import { FlacMp4 } from '../src/voice/stand-in/flac-mp4';
import { SmallContext } from '../src/voice/stand-in/small-context';
import { StandIn, type StandInElement } from '../src/voice/stand-in/stand-in';
import { startSoundInTurn } from '../src/voice/stand-in/turn';
import { manualClock } from './helpers/manual-clock';

/** The bytes of a FLAC frame inside a fragment, as samples again. */
function samplesOf(fragment: Uint8Array): number[] {
  const view = new DataView(fragment.buffer, fragment.byteOffset), at = Buffer.from(fragment).indexOf('mdat') + 4;
  assert.deepEqual([...fragment.slice(at, at + 4)], [0xff, 0xf8, 0x70, 0x08]);
  const coded = fragment[at + 4] < 0x80 ? 1 : fragment[at + 4] < 0xe0 ? 2 : 3, count = view.getUint16(at + 4 + coded) + 1;
  const from = at + 4 + coded + 2 + 1 + 1; // the length, the head's check, the kind of the block
  assert.equal(fragment[from - 1], 0x02); assert.equal(fragment.length, from + count * 2 + 2, 'nothing after the samples but the check');
  return Array.from({ length: count }, (_, i) => view.getInt16(from + i * 2) / 32767);
}

test('the sound is written as it is, frame after frame, each telling where it begins', () => {
  const track = new FlacMp4(48_000), sound = Float32Array.from({ length: 960 }, (_, i) => Math.sin(i / 9) * 0.7);
  assert.ok(Buffer.from(track.head).includes('fLaC') && Buffer.from(track.head).includes('dfLa'));
  for (let n = 0; n < 200; n++) {
    const fragment = track.next(sound), begins = Buffer.from(fragment).indexOf('tfdt') + 8;
    assert.equal(new DataView(fragment.buffer).getUint32(begins + 4), n * 960);
    if (n % 60 === 0) samplesOf(fragment).forEach((x, i) => assert.ok(Math.abs(x - sound[i]) < 1e-4));
  }
  const frame = track.next(Float32Array.from([2, -2, 0]));
  assert.deepEqual(samplesOf(frame).map(x => +x.toFixed(3)), [1, -1, 0], 'never past full scale');
});

test('the page plays a line the way an AudioContext does: at its time, at its rate, at its level, stopped where it is told to', () => {
  let heard = 0;
  const context = new SmallContext(48_000, () => heard, () => 7), gain = context.createGain();
  gain.gain.value = 0.5;
  const buffer = context.createBuffer(1, 2_400, 24_000); buffer.getChannelData(0).fill(0.8); // 0.1 s
  const source = context.createBufferSource(); let ended = 0;
  source.buffer = buffer; source.onended = () => { ended++; }; source.connect(gain); source.start(0.02);
  const out = context.render(9_600); // 0.2 s
  assert.deepEqual([out[900], +out[2_000].toFixed(3), +out[5_700].toFixed(3), out[5_800]], [0, 0.4, 0.4, 0]);
  assert.equal(context.currentTime, 0.2); assert.equal(context.outputLatency, 0.2);
  context.settle(); assert.equal(ended, 0, 'written is not heard'); heard = 0.13; context.settle(); assert.equal(ended, 1);
  const cut = context.createBufferSource(); cut.buffer = buffer; cut.connect(gain); cut.start(0, 0.05); // the second half
  gain.gain.setValueAtTime(0.5, 0.2); gain.gain.linearRampToValueAtTime(0, 0.22); cut.stop(0.24);
  const rest = context.render(4_800);
  assert.ok(Math.abs(rest[480] - 0.2) < 0.01, 'half way down the ramp'); assert.equal(rest[1_000], 0); assert.ok(rest.every((x, i) => i === 0 || Math.abs(x - rest[i - 1]) < 0.002), 'no step');
});

const devices: DeviceInfo[] = [{ kind: 'audiooutput', deviceId: 'default', groupId: 'g1', label: 'Default - Alpha' }, { kind: 'audiooutput', deviceId: 'a', groupId: 'g1', label: 'Alpha' },
  { kind: 'audiooutput', deviceId: 'b', groupId: 'g2', label: 'Beta' }, { kind: 'audiooutput', deviceId: 'c', groupId: 'g3', label: 'Gamma' }];
const pace = (known: Record<string, 'slow' | 'quick'>) => (id: string) => known[id] ?? null;

test('who stands in: the next one of the user\'s own list, and nobody else ever', () => {
  const slow = pace({ a: 'slow', b: 'quick', c: 'quick' });
  assert.equal(chooseStandIn(['Alpha', 'Beta'], devices, '', slow), 'b');
  assert.equal(chooseStandIn(['Alpha'], devices, '', slow), null, 'nothing else on the list: what is plugged in besides is not used');
  assert.equal(chooseStandIn([], devices, '', slow), null);
  assert.equal(chooseStandIn(['Alpha', 'Gone', 'Gamma'], devices, '', slow), 'c', 'the first of them that is plugged in');
  assert.equal(chooseStandIn(['Alpha', 'Beta', 'Gamma'], devices, '', pace({ a: 'slow', b: 'slow' })), 'c', 'a slow one is no help');
  assert.equal(chooseStandIn(['Alpha', 'Beta'], devices, '', pace({})), 'b', 'the very first start: nothing measured yet');
  assert.equal(chooseStandIn(['Alpha', 'Beta'], devices, '', pace({ a: 'quick' })), null, 'a quick first one needs nobody');
});

test('her words meant for headphones never go to the room: only other headphones stand in for headphones, or she waits', () => {
  const at = (deviceId: string, label: string, groupId = deviceId): DeviceInfo => ({ kind: 'audiooutput', deviceId, groupId, label });
  for (const [ears, more, room] of [['Headphones (Made Up Buds)', 'Headset (Made Up)', 'Speakers (Made Up)'], ['耳机 (编的)', '蓝牙耳机 (编的)', '扬声器 (编的)'], ['Headphones (Made Up)', 'Earphone (Made Up)', 'Monitor (Made Up)']]) {
    const plugged = [at('default', `Default - ${ears}`, 'e'), at('e', ears), at('r', room), at('m', more)];
    for (const known of [pace({}), pace({ e: 'slow', r: 'quick', m: 'quick' }), pace({ e: 'slow' })]) {
      assert.equal(chooseStandIn([ears, room], plugged, '', known), null, `${ears}: she waits, as she did before there was a stand-in`);
      assert.equal(chooseStandIn([ears, room, more], plugged, '', known), 'm');
      const elsewhere = [at('default', `Default - ${room}`, 'r'), ...plugged.slice(1)]; // the headphones are the user's choice, the speaker the system's
      assert.notEqual(chooseStandIn([ears, room], elsewhere, 'e', known), 'r');
    }
    assert.equal(chooseStandIn([room, ears], [at('default', `Default - ${room}`, 'r'), ...plugged.slice(1)], '', pace({ r: 'slow' })), 'e', 'the other way round nobody hears more than before');
    assert.equal(listed([ears, room], plugged, 'r'), false, 'headphones plugged in while the speaker stood in: the next line is not said there');
    assert.equal(listed([ears, room, more], plugged, 'm'), true); assert.equal(listed([ears, room], plugged.filter(d => d.deviceId !== 'e' && d.deviceId !== 'default'), 'r'), true, 'without them the speaker is what the list says');
  }
});

test('a quick output first on the list, the slow one the system default: she is on the first at once, through the stand-in', () => {
  assert.equal(chooseStandIn(['Beta', 'Alpha'], devices, 'b', pace({ a: 'slow', b: 'quick' })), 'b');
  assert.equal(chooseStandIn(['Beta'], devices, 'b', pace({ a: 'slow', b: 'quick' })), 'b');
  assert.equal(chooseStandIn(['Beta', 'Alpha'], devices, 'b', pace({ a: 'quick', b: 'quick' })), null);
  assert.equal(chooseStandIn(['Beta', 'Alpha'], devices, 'b', pace({})), 'b', 'the very first start: nothing measured yet, and she would wait for the default');
  assert.equal(chooseStandIn(['Beta', 'Alpha'], devices, 'b', pace({ a: 'quick' })), 'a', 'not known yet, and the default is quick: that one');
  assert.equal(chooseStandIn(['Beta', 'Gamma', 'Alpha'], devices, 'b', pace({ b: 'slow' })), 'c');
});

/** A window whose first output opens when `speakerUp()` is called, and whose stand-in opens in 100 ms unless the slow one was asked for before it (the browser's one audio thread). */
function world(t: TestContext, options: { standIn?: string | null; slow?: boolean; /** As the browser does it (measured 12-23): built on an output that is awake, a context runs at once, and no start of it is waited for. */ runsAtOnce?: boolean; asks?: 'never answered'; listed?: () => boolean; present?: () => boolean; noStand?: boolean } = {}) {
  const clock = manualClock(1_000), log: string[] = [], waiting: (() => void)[] = [], timers = clock.timers, now = clock.now;
  let up = false, broken = false, stood = -1; const contexts: any[] = []; let element: { volume: number; closed: boolean } | null = null;
  const speaker = () => new Promise<void>(resolve => { if (up) resolve(); else waiting.push(resolve); });
  const media = new MediaWake({ supported: () => true, now, timers, create: (): MediaWakeElement => { let from = -1; return { async setSinkId() {}, pause() {}, get currentTime() { return from < 0 ? 0 : (now() - from) / 1000; },
    play: () => { log.push('slow asked'); return speaker().then(() => { from = now(); }); } }; } });
  const createContext = (sinkId: string) => {
    let since = -1; const sources: any[] = [];
    const context = { sinkId, sources, state: 'suspended', destination: {}, addEventListener() {}, get currentTime() { return since < 0 ? 0 : (now() - since) / 1000; }, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
      createBuffer: (_c: number, n: number, rate: number) => { const data = new Float32Array(n); return { duration: n / rate, getChannelData: () => data }; }, createBufferSource: () => { const s = { buffer: null as any, onended: null as any, connect() {}, disconnect() {}, stop() {}, start(at: number) { sources.push(at); timers.set(() => s.onended?.(), (at - context.currentTime + s.buffer.duration) * 1000); } }; return s; },
      async setSinkId() {}, async resume() { await speaker(); context.state = 'running'; if (since < 0) since = now(); }, async suspend() { context.state = 'suspended'; }, async close() { context.state = 'closed'; } };
    if (options.runsAtOnce && up) { context.state = 'running'; since = now(); }
    contexts.push(context); log.push('built'); return context as never;
  };
  let began = -1; const sounds: number[] = []; // the element's own seconds that carry sound
  const note = (bytes: Uint8Array) => { const at = Buffer.from(bytes).indexOf('tfdt'); if (at > 0) samplesOf(bytes).forEach((x, i) => { if (Math.abs(x) > 0.001) sounds.push((new DataView(bytes.buffer, bytes.byteOffset).getUint32(at + 12) + i) / 48_000); }); };
  const create = async (id: string): Promise<StandInElement> => {
    log.push(`stand-in on ${id}`); if (options.asks === 'never answered') throw new Error('not reached');
    if (waiting.length) await speaker();
    let from = -1; const made = element = { volume: 1, closed: false as boolean };
    return { async append(bytes) { if (broken) throw new Error('gone'); note(bytes); }, play: () => new Promise(resolve => timers.set(() => { from = began = now(); resolve(); }, 100)), get currentTime() { return from < 0 ? 0 : ((stood < 0 ? now() : stood) - from) / 1000; },
      get volume() { return made.volume; }, set volume(v) { made.volume = v; }, close() { made.closed = true; } };
  };
  const stand = new StandIn({ choose: () => options.asks ? new Promise(() => {}) : Promise.resolve(options.standIn === undefined ? 'monitor' : options.standIn), listed: options.listed, present: options.present, create, now, timers });
  const audio = new SharedAudioOutput({ createContext, media, now, timers, visibility: null, standIn: options.noStand ? undefined : stand, slow: () => options.slow ?? true, sink: { choose: async () => null, timers },
    wake: { start: context => ({ startedAt: context.currentTime, stop() {} }) } });
  t.after(() => audio.dispose());
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  const pass = async (ms: number) => { await settle(); for (let left = ms; left > 0; left -= 10) { clock.advance(Math.min(10, left)); await settle(); } };
  const jump = async (ms: number) => { clock.advance(ms); await settle(); };
  return { audio, stand, log, pass, jump, now, timers, contexts, element: () => element, breaks: () => { broken = true; }, stands: () => { stood = now(); }, /** From when to when sound came out of the stand-in. */ heard: () => ({ from: began + sounds[0] * 1000, to: began + sounds.at(-1)! * 1000 }), speakerUp: async () => { up = true; for (const answer of waiting.splice(0)) answer(); await pass(500); }, speakerSleeps: () => { up = false; } };
}
const where = (lease: AudioOutputLease) => lease.context instanceof SmallContext ? 'stand-in' : 'first';

test('a start: the stand-in is opened before the slow output is asked for, her first line plays on it, and she is back from the first line after', async t => {
  const h = world(t);
  h.audio.warm(); await h.pass(700);
  assert.deepEqual(h.log, ['stand-in on monitor', 'slow asked'], 'the other way round it would wait those 13 s too');
  const one = await h.audio.acquire(); assert.equal(where(one), 'stand-in'); assert.ok(h.audio.where === 'chosen' && h.audio.clockProbe()?.running);
  await h.pass(3_000); await h.speakerUp();
  assert.equal(h.element()?.closed, false, 'the first output is up, the line stays where it is');
  one.release(); assert.equal(h.element()?.closed, true, 'and the stand-in is let go of with it');
  const two = await h.audio.acquire(); assert.equal(where(two), 'first'); two.release();
});

test('the first output is up and nobody spoke meanwhile: the stand-in is closed, not left playing silence for good', async t => {
  for (const runsAtOnce of [true, false]) {
    const h = world(t, { runsAtOnce, slow: false });
    h.audio.warm(); await h.pass(700); assert.equal(h.element()?.closed, false);
    await h.speakerUp();
    assert.equal(h.contexts[0]?.state, 'running'); assert.equal(h.element()?.closed, true, runsAtOnce ? 'runs at once' : 'started');
  }
});

test('a quick first output that rested: the next line waits those few milliseconds for it and is not on another device', async t => {
  const h = world(t, { runsAtOnce: true, slow: false });
  h.audio.warm(); await h.pass(300); await h.speakerUp();
  (await h.audio.acquire()).release();
  await h.jump(700_000); assert.equal(h.contexts[0].state, 'suspended', 'the ten minutes of rest');
  const line = await Promise.race([h.audio.acquire(), h.pass(2_000).then(() => null)]);
  assert.ok(line); assert.equal(where(line!), 'first'); assert.equal(h.stand.lines, 0); line!.release();
});

test('a replacement that was called off: the stand-in opened for it goes too', async t => {
  const h = world(t, { runsAtOnce: true });
  h.audio.warm(); await h.pass(300); await h.speakerUp(); const first = h.element(); assert.equal(first?.closed, true);
  (h.audio as unknown as { lost(): void }).lost(); await h.pass(5_000);
  assert.equal(h.contexts.length, 2); assert.notEqual(h.element(), first, 'one was opened for the wait'); assert.equal(h.element()?.closed, true);
});

test('not needed any more while it is still being opened, or forgotten by everybody: it does not stay', async t => {
  const h = world(t), opening = h.stand.open(''); await h.pass(50); h.stand.retire(); await h.pass(500);
  assert.equal(await opening, false); assert.equal(h.element()?.closed, true); assert.equal(await h.stand.take(), null);
  await Promise.all([h.stand.open(''), h.pass(500)]); assert.equal(h.element()?.closed, false);
  await h.pass(180_000); assert.equal(h.element()?.closed, false, 'the longest wait for a first output');
  await h.pass(30_000); assert.equal(h.element()?.closed, true);
});

test('her voice through her real player: the whole line on the stand-in, told as heard, while the speaker sleeps', async t => {
  const h = world(t), marks: string[] = [];
  h.audio.warm(); await h.pass(100);
  const player = new StreamingVoicePlayer({ output: h.audio, now: h.now, timers: h.timers, onSpeaking: (on: boolean) => { marks.push(on ? 'speaks' : 'quiet'); }, onMark: (mark: { kind: string }) => { if (mark.kind !== 'scheduled') marks.push(mark.kind); } } as never);
  void player.begin('r1'); void player.acceptSamples('r1', new Float32Array(24_000).fill(0.2), 24_000); void player.accept({ id: 'r1', type: 'done', firstAudioMs: 1, audioBytes: 1 } as never);
  await h.pass(2_500);
  assert.deepEqual(["device", "speaks", "audible", "drained"].filter(mark => !marks.includes(mark)), [], marks.join());
  assert.equal(h.contexts.length, 0, 'the first output is still asleep'); assert.equal(h.stand.lines, 1);
  player.dispose();
});

test('known slow, but awake this time (another program holds it): her first line is on the first output, not on the stand-in', async t => {
  const h = world(t); await h.speakerUp();
  const line = await Promise.race([h.audio.acquire(), h.pass(1_500).then(() => null)]);
  assert.ok(line); assert.equal(where(line!), 'first'); assert.equal(h.element()?.closed, true); line!.release();
});

test('nobody to stand in: she waits for the first output, as before', async t => {
  const h = world(t, { standIn: null });
  h.audio.warm(); let got: AudioOutputLease | null = null; void h.audio.acquire().then(lease => { got = lease; });
  await h.pass(3_000); assert.equal(got, null);
  await h.speakerUp(); assert.ok(got); assert.equal(where(got!), 'first');
});

test('after a long silence the browser has closed the slow output although the context says running: the next line does not wait for it', async t => {
  const h = world(t);
  h.audio.warm(); await h.speakerUp(); await h.pass(1_000);
  const awake = await h.audio.acquire(); assert.equal(where(awake), 'first'); awake.release();
  await h.jump(200_000); await h.jump(60_000); // the tone has stopped, and then some
  h.speakerSleeps();
  const line = await Promise.race([h.audio.acquire(), h.pass(2_000).then(() => null)]);
  assert.ok(line, 'at once'); assert.equal(where(line!), 'stand-in'); assert.equal(h.contexts[0].state, 'running');
  await h.speakerUp(); line!.release(); await h.pass(100);
  const next = await h.audio.acquire(); assert.equal(where(next), 'first'); next.release();
});

test('a line cut off on the stand-in is silent at once, and the next one on it is heard from its beginning', async t => {
  const h = world(t);
  h.audio.warm(); await h.pass(700);
  const cut = await h.audio.acquire(), context = cut.context, source = context.createBufferSource(); source.buffer = context.createBuffer(1, 48_000, 48_000); source.connect(context.createGain()); source.start(context.currentTime);
  await h.pass(300); cut.release();
  assert.equal(h.element()?.volume, 0); assert.equal(h.element()?.closed, false, 'nothing could be opened again before the slow one is up');
  await h.pass(600); assert.equal(h.element()?.volume, 1); assert.equal(where(await h.audio.acquire()), 'stand-in');
});

test('what is known of a line is written half a second ahead, never more: the page may stop that long, and her mouth still follows the sound', async t => {
  const h = world(t);
  h.audio.warm(); await h.pass(700);
  const { context } = await h.audio.acquire(), source = context.createBufferSource(); source.buffer = context.createBuffer(1, 96_000, 48_000); source.connect(context.createGain());
  assert.ok(context.outputLatency >= 0.2 && context.outputLatency < 0.32, String(context.outputLatency));
  source.start(context.currentTime); await h.pass(200);
  assert.ok(context.outputLatency > 0.44 && context.outputLatency <= 0.5, String(context.outputLatency));
});

test('the stand-in\'s own device goes: whoever speaks on it is told to go on elsewhere', async t => {
  const h = world(t);
  h.audio.warm(); await h.pass(700);
  const lease = await h.audio.acquire(), told: string[] = []; lease.interrupted = how => { told.push(how); };
  h.breaks(); await h.pass(100);
  assert.deepEqual(told, ['held', 'lost']); assert.equal(h.element()?.closed, true);
});

test('two windows start: the companion asks for its sound first, the other one only once that output is up', async () => {
  const clock = manualClock(0), order: string[] = []; let output: string | null = null, held: Promise<unknown> = Promise.resolve();
  const locks = { request: (_name: string, options: { mode: string }, run: () => unknown) => { const mine = held.then(run); if (options.mode === 'exclusive') held = mine; return mine; } };
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
  const pass = async (ms: number) => { for (let i = 0; i < ms; i += 100) { clock.advance(100); await settle(); } };
  startSoundInTurn({ warm: () => { order.push('controls'); }, get output() { return null; } }, false, clock.timers, locks);
  startSoundInTurn({ warm: () => { order.push('companion'); }, get output() { return output; } }, true, clock.timers, locks);
  assert.deepEqual(order, ['companion']);
  await pass(14_000); assert.deepEqual(order, ['companion'], 'still opening');
  output = 'a'; await pass(500); assert.deepEqual(order, ['companion', 'controls']);
});

/** Her real player on the shared output, as the window has it: what it says of her speaking goes to the one record the microphone asks. */
function speaks(h: ReturnType<typeof world>) {
  const her = new HerSound<'voice'>(), said: { on: boolean; at: number }[] = [], marks: string[] = [];
  const player = new StreamingVoicePlayer({ output: h.audio, now: h.now, timers: h.timers, onSpeaking: (on: boolean) => { said.push({ on, at: h.now() }); if (on) her.begin('voice'); else her.end('voice', h.now()); }, onMark: (mark: { kind: string }) => { marks.push(mark.kind); } } as never);
  /** Raw 24 kHz PCM in pieces, as the cloud voices bring it. */
  const line = (id: string, seconds: number) => { void player.begin(id); for (let i = 0; i < seconds * 10; i++) void player.accept({ id, type: 'chunk', format: 'pcm_s16le', sampleRate: 24_000, channels: 1, data: Buffer.from(new Int16Array(2_400).fill(6_000).buffer).toString('base64') } as never); void player.accept({ id, type: 'done', firstAudioMs: 1, audioBytes: 1 } as never); };
  return { her, said, marks, player, line };
}

test('her voice on the stand-in is in the one record of her sound for exactly as long as it is heard: the microphone does not take it for the user', async t => {
  const h = world(t), her = speaks(h);
  h.audio.warm(); await h.pass(700); her.line('cloud', 1); her.said.length = 0; await h.pass(2_500);
  assert.equal(h.contexts.length, 0); assert.deepEqual(her.said.map(s => s.on), [true, false]);
  const { from, to } = h.heard(), late = her.said[0].at - from, after = her.said[1].at - to;
  assert.ok(to - from > 990 && to - from < 1_010, 'the whole line');
  assert.ok(late >= 0 && late <= 40, `said ${late.toFixed()} ms after it began`); assert.ok(after >= 0 && after <= 40, `and ${after.toFixed()} ms after it ended`);
  assert.equal(her.her.until, her.said[1].at + 200, 'and the moment after');
  her.player.dispose();
});

test('talked over, or the stop key: silent at once, the record ends, and the output says it is the first one again', async t => {
  const h = world(t), her = speaks(h);
  h.audio.warm(); await h.pass(700); assert.equal(h.audio.standsIn, false);
  her.line('one', 3); await h.pass(900);
  assert.equal(h.audio.standsIn, true, 'the echo cancelling does not know this output'); assert.equal(her.said.at(-1)?.on, true);
  h.audio.duck(0.25, 200); await h.pass(600); assert.ok(Math.abs((h.element()?.volume ?? 1) - 0.25) < 0.02, 'quieter while the user begins'); h.audio.duck(1, 200); await h.pass(600);
  her.player.stop(); assert.equal(h.element()?.volume, 0); assert.equal(her.said.at(-1)?.on, false); assert.equal(h.audio.standsIn, false);
  her.player.dispose();
});

test('the output that stands in is taken off the list: the line on it ends there, no other line begins there, and the first output is waited for', async t => {
  let mine = true; const h = world(t, { listed: () => mine });
  h.audio.warm(); await h.pass(700); const one = await h.audio.acquire(); assert.equal(where(one), 'stand-in');
  mine = false; await h.pass(300); assert.equal(h.element()?.closed, false, 'never in the middle of a line'); one.release();
  let next: AudioOutputLease | null = null; void h.audio.acquire().then(lease => { next = lease; }); await h.pass(3_000);
  assert.equal(next, null); assert.equal(h.element()?.closed, true); assert.equal(h.stand.lines, 1);
  await h.speakerUp(); assert.equal(where(next!), 'first');
});

test('the list changed between two waits: the old stand-in is not taken for the new one', async t => {
  let mine = true; const h = world(t, { listed: () => mine });
  await Promise.all([h.stand.open(''), h.pass(500)]); const old = h.element(); mine = false;
  const again = h.stand.open(''); mine = true; await h.pass(500); assert.equal(await again, true);
  assert.equal(old?.closed, true); assert.notEqual(h.element(), old); assert.equal(h.element()?.closed, false);
});

test('pulled out without a word from the browser: its clock stands, and after a second she goes on elsewhere; a page that stopped is no such thing', async t => {
  const h = world(t); h.audio.warm(); await h.pass(700);
  const lease = await h.audio.acquire(), told: string[] = []; lease.interrupted = how => { told.push(how); };
  await h.jump(8_000); await h.pass(100); assert.deepEqual(told, [], 'the page stood still, not the device');
  h.stands(); await h.pass(700); assert.deepEqual(told, []); await h.pass(1_500); assert.deepEqual(told, ['held', 'lost']); assert.equal(h.element()?.closed, true);
});

test('the browser does not say which outputs there are: after two seconds nobody stands in, and the first output is asked for', async t => {
  const h = world(t, { asks: 'never answered' }); let got: AudioOutputLease | null = null;
  h.audio.warm(); void h.audio.acquire().then(lease => { got = lease; }); await h.pass(1_500); assert.deepEqual(h.log, []);
  await h.pass(1_000); assert.deepEqual([...new Set(h.log)], ['slow asked']); await h.speakerUp(); assert.equal(where(got!), 'first');
});

test('on the list or not, from what is known', () => {
  assert.equal(listed(['Alpha', 'Beta'], devices, 'b'), true); assert.equal(listed(['Alpha'], devices, 'b'), false); assert.equal(listed(['Beta'], [], 'b'), false); assert.equal(listed([], devices, 'b'), false);
});

test('how long she waited for her device is told the same with a stand-in there as without one', async t => {
  for (const standIn of [null, undefined] as const) { // nobody to stand in; one that would, but the first output is only resting
    const h = world(t, { standIn, slow: false });
    h.audio.warm(); await h.pass(300); await h.speakerUp();
    (await h.audio.acquire()).release();
    await h.jump(700_000); h.speakerSleeps();
    let got: AudioOutputLease | null = null; void h.audio.acquire().then(lease => { got = lease; });
    await h.pass(3_000); await h.speakerUp();
    const held = got as unknown as AudioOutputLease; assert.ok(held); assert.ok(held.startMs >= 3_000, `${standIn}: ${held.startMs} ms`); held.release();
  }
});

test('an output that never comes up fails after the same time with a stand-in there as without one', async t => {
  const failedAfter = async (noStand: boolean) => {
    const h = world(t, { slow: false, noStand, standIn: null });
    h.audio.warm(); await h.pass(300); await h.speakerUp();
    (await h.audio.acquire()).release();
    await h.jump(700_000); h.speakerSleeps();
    const from = h.now(); let at = 0;
    void h.audio.acquire().catch(() => { at = h.now() - from; });
    for (let i = 0; i < 200 && !at; i++) await h.pass(1_000);
    return at;
  };
  const without = await failedAfter(true), with_ = await failedAfter(false);
  assert.ok(without > 0 && with_ > 0); assert.ok(with_ <= without + 1_000, `${with_} ms against ${without} ms`);
});

test('the list changes while a line is on the stand-in and another stand-in is asked for: the line is not cut off', async t => {
  let listed = true;
  const h = world(t, { listed: () => listed });
  await Promise.all([h.stand.open(''), h.pass(500)]);
  const first = h.element(), line = await h.stand.take(); assert.ok(line);
  listed = false;
  await Promise.all([h.stand.open(''), h.pass(500)]);
  assert.equal(first?.closed, false, 'the sentence that plays ends where it began');
  line!.release();
});

test('in the other window her line plays on the stand-in: the window with the microphone does not take it for the user', () => {
  const own = { standsIn: false }, not = () => false;
  assert.equal(hearsHerself(own, not), false);
  heardStandIn(true); assert.equal(hearsHerself(own, not), true);
  heardStandIn(false); assert.equal(hearsHerself(own, not), false);
});

test('its device fails while it is being opened: it is not handed to a line, which would never be heard and never end', async t => {
  const clock = manualClock(0); let appends = 0, playing = false, closed = false;
  // It starts (10 ms of it are heard), its device goes before anyone would call it open, and a closed element keeps the time it had.
  const element: StandInElement = { async append() { if (++appends > 2) throw new Error('gone'); }, async play() { playing = true; }, get currentTime() { return closed ? 0.5 : playing ? 0.01 : 0; }, volume: 1, close() { closed = true; } };
  const stand = new StandIn({ choose: async () => 'monitor', create: async () => element, now: clock.now, timers: clock.timers });
  t.after(() => stand.dispose());
  const opened = stand.open('');
  for (let i = 0; i < 20; i++) { await new Promise<void>(resolve => setImmediate(resolve)); clock.advance(10); }
  assert.equal(await opened, false); assert.equal(await stand.take(), null);
});

// The browser may move an element whose device went to the system default without an error: that output need not be on the user's list.
test('its device is unplugged while a line is on it: the element is closed, even when the browser reports no error', async t => {
  let there = true;
  const h = world(t, { present: () => there });
  await Promise.all([h.stand.open(''), h.pass(500)]);
  const line = await h.stand.take(); assert.ok(line);
  const told: string[] = []; line!.interrupted = how => { told.push(how); };
  await h.pass(100); assert.deepEqual(told, []);
  there = false; await h.pass(100);
  assert.deepEqual(told, ['held', 'lost']); assert.equal(h.element()?.closed, true);
});

test('still plugged in, from what is known: a list the page may not read says nothing', () => {
  assert.equal(plugged(devices, 'b'), true); assert.equal(plugged(devices, 'gone'), false);
  assert.equal(plugged([], 'b'), true); assert.equal(plugged([{ kind: 'audiooutput', deviceId: '', groupId: '', label: '' }], 'b'), true);
});

// 2026-12-25 (review c645, 9): the list holds names, and two outputs can carry one.
test('two outputs with one name: both are on the list, under whatever ids; the twin of the first output does not stand in for it', () => {
  const at = (deviceId: string, label: string): DeviceInfo => ({ kind: 'audiooutput', deviceId, groupId: deviceId, label });
  const two = [at('a', 'Alpha'), at('b2', 'Beta'), at('b', 'Beta')];
  assert.equal(listed(['Alpha', 'Beta'], two, 'b'), true, 'another of the same name came before it: still listed');
  assert.equal(listed(['Alpha', 'Beta'], two, 'b2'), true);
  assert.equal(listed(['Alpha', 'Beta'], [at('a', 'Alpha'), at('new', 'Beta')], 'b'), false, 'its id is gone, although the name is there');
  assert.equal(chooseStandIn(['Alpha', 'Beta'], two, 'a', id => id === 'b2' ? 'slow' : id === 'b' ? 'quick' : 'slow'), 'b', 'the slow one of the two does not hide the other');
  const twins = [at('a', 'Alpha'), at('a2', 'Alpha'), at('b', 'Beta')];
  for (const wanted of ['a', 'a2']) assert.equal(chooseStandIn(['Alpha', 'Beta'], twins, wanted, id => id === wanted ? 'slow' : null), 'b', 'the other one of that name may be anywhere');
  assert.equal(chooseStandIn(['Alpha'], twins, 'a', () => null), null);
});

// 2026-12-25 (review c645, 4): an opening that was given up is still timed (that is how a slow stand-in is learnt), but it is not kept for good.
test('a stand-in that never starts playing: its element is closed after the measuring limit, and it is written down as slow', async t => {
  for (const hangs of ['play', 'append'] as const) {
    const clock = manualClock(0), times: number[] = []; let closed = false;
    const never = () => new Promise<void>(() => {});
    const element: StandInElement = { append: hangs === 'append' ? never : async () => {}, play: hangs === 'play' ? never : async () => {}, get currentTime() { return 0; }, volume: 1, close() { closed = true; } };
    const stand = new StandIn({ choose: async () => 'monitor', create: async () => element, now: clock.now, timers: clock.timers, opened: (_, ms) => { times.push(ms); } });
    t.after(() => stand.dispose());
    const settle = async () => { for (let i = 0; i < 10; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
    const opened = stand.open(''); await settle();
    clock.advance(2_500); await settle();
    assert.equal(await opened, false, hangs); assert.equal(closed, false, `${hangs}: still being timed`);
    clock.advance(60_000); await settle();
    assert.equal(closed, true, hangs); assert.equal(times.length, 1); assert.ok(times[0] >= 60_000, `${hangs}: ${times[0]}`);
  }
});
