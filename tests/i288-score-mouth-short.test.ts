// I-288 (docs/claude/2026-12-11-i288-score-mouth.md): her short sounds in her instrument voice move her mouth by their own score too: the
// call's "嗯" before a reply (src/voice/voice-call/call-controls.ts), the feeding "啊～" and the waiting hum (src/initiative/feed-cue-player.ts),
// and the developer test line (src/voice/instrument/test-play.ts). Each is its own turn for her mouth: an old one's end, a device that
// opened late or a hold that arrives late never touches what sounds now. The cloud voices' short sounds are as they were.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { CUE_TEXT } from '../shared/initiative/feed-cue';
import type { SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { CALL_FILLER_TEXT } from '../shared/voice/voice-call';
import { FeedCuePlayer } from '../src/initiative/feed-cue-player';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { instrumentSegments } from '../src/voice/instrument/reply-voice';
import { INSTRUMENT_TEST_LINE, InstrumentTestVoice } from '../src/voice/instrument/test-play';
import { INSTRUMENTS, type Instrument } from '../src/voice/instrument/types';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { pauseAudioWorld } from './helpers/feed-pause-audio';
import { instrumentConfig, instrumentMouthWorld, macrotask, mouthOf, readNotes, speechOf, type DrawnFrame } from './helpers/instrument-mouth-world';

const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true };

/** One sound device and her mouth on one clock, drawn 60 times a second; `deviceMs`: how long the device takes to open. */
function mouthWorld(t: TestContext, deviceMs = 0) {
  const world = pauseAudioWorld(t), opens: (() => void)[] = [];
  let slow = deviceMs;
  const createContext = () => {
    const context = world.createContext(), fake = world.contexts.at(-1)!;
    if (slow) { fake.state = 'suspended'; fake.resume = () => new Promise(done => { opens.push(() => { fake.state = 'running'; done(); }); world.timers.set(() => { fake.state = 'running'; done(); }, slow); }); }
    return context;
  };
  const audio = new SharedAudioOutput({ createContext, now: world.now, timers: world.timers, visibility: null });
  t.after(() => audio.dispose());
  const { mouth } = mouthOf(() => world.now() / 1000), cues: SpeechFaceCue[] = [], frames: DrawnFrame[] = [];
  const hear = (cue: SpeechFaceCue) => { cues.push(cue); mouth.voiceCue(cue); };
  let flagged = false;
  async function draw(ms: number, compose: ((speaking: number) => number) | null = null): Promise<void> {
    for (const end = world.now() + ms; world.now() < end;) {
      await world.advance(frames.length % 3 ? 17 : 16); await macrotask();
      mouth.restore(); mouth.apply(1 / 60, compose); flagged ||= mouth.voiced;
      frames.push({ t: world.now(), open: mouth.shownOpen, shares: { ...mouth.vowelShares }, source: mouth.lastReading.source ?? '-', morphs: [] });
    }
  }
  const starts = () => world.contexts.flatMap(context => context.sources.filter(source => source.startAt >= 0 && source.buffer && source.buffer.duration > 0.05).map(source => context.origin + source.startAt * 1000));
  return { ...world, audio, mouth, cues, frames, hear, draw, starts, get flagged() { return flagged; }, set slow(ms: number) { slow = ms; } };
}
type MouthWorld = ReturnType<typeof mouthWorld>;
const widest = (frames: readonly DrawnFrame[]) => Math.max(0, ...frames.map(frame => frame.open));
function follows(world: MouthWorld, text: string, instrument: Instrument, at: number): void {
  const reads = readNotes(world.frames, speechOf(text, instrument).notes, at);
  assert.ok(reads.length >= 1);
  assert.deepEqual(reads.map(read => read.shown), reads.map(read => read.note.vowel), `${instrument} ${text}`);
}

function feeding(world: MouthWorld, instrument: Instrument | 'bailian') {
  const config = instrument === 'bailian' ? { ...instrumentConfig('square'), provider: 'bailian' } as ReturnType<typeof instrumentConfig> : instrumentConfig(instrument);
  return new FeedCuePlayer({ api: { synthesizeFeedCue: async () => ({ pcm: Buffer.from(new Int16Array(12_000).map((_, i) => Math.round(Math.sin(i / 20) * 9000)).buffer).toString('base64') }) } as never,
    getTtsConfig: () => config, getVoiceConfig: () => voice, audio: world.audio, now: world.now, timers: world.timers, speechFace: world.hear });
}

test('a feeding "啊～" and "嗯～" in her instrument voice move her lips by the score, and nothing else about her says she is speaking', async t => {
  for (const instrument of INSTRUMENTS) for (const kind of ['ah', 'mm'] as const) {
    const world = mouthWorld(t), player = feeding(world, instrument);
    const started = await player.play(kind, 1_000);
    assert.ok(started);
    await world.draw(1_200);
    follows(world, CUE_TEXT[kind], instrument, world.starts().at(-1)!);
    assert.ok(widest(world.frames) > 0.15 && widest(world.frames) < 0.5, `a small opening (${widest(world.frames).toFixed(2)})`);
    assert.equal(world.frames.at(-1)!.open, 0, 'shut when it is over');
    assert.equal(world.flagged, false, 'she is not "speaking": her thinking look, her motions and her chewing go on');
    player.dispose();
  }
});

test('a snack at her mouth comes first: the feeding mouth decides what shows while the cue sounds', async t => {
  const world = mouthWorld(t), player = feeding(world, 'ocarina');
  await player.play('ah', 1_000);
  const heard: number[] = [];
  await world.draw(300, speaking => { heard.push(speaking); return 0.35; });
  assert.ok(Math.max(...heard) > 0.1, 'the cue is offered to the feeding mouth');
  assert.ok(world.frames.every(frame => frame.open === 0.35), 'which decides');
  player.dispose();
});

test('a cue that was replaced or stopped takes only its own score along; a cloud cue sends nothing, as before', async t => {
  const world = mouthWorld(t), player = feeding(world, 'hum');
  await player.play('ah', 1_000);
  await world.draw(100);
  await player.play('mm', 1_000); // the first one is stopped by the second
  const second = world.starts().at(-1)!;
  const keys = world.cues.map(cue => 'key' in cue ? cue.key : undefined);
  assert.equal(new Set(keys).size, 2, 'two sounds, two turns');
  world.hear({ kind: 'stop', key: keys[0]! }); // the first one's end again, late (the other window's copy)
  world.hear({ kind: 'hold', aheadMs: 0 }); // the reading's hold from the other window, late: this sound is heard because of it
  await world.draw(1_000);
  follows(world, CUE_TEXT.mm, 'hum', second);
  await player.play('ah', 1_000);
  await world.draw(120);
  assert.ok(widest(world.frames.slice(-3)) > 0.05);
  player.stop();
  const cut = world.frames.length;
  await world.draw(800);
  assert.ok(widest(world.frames.slice(cut + 15)) < 0.01);
  const cloud = mouthWorld(t), paid = feeding(cloud, 'bailian');
  paid.prepare('ah');
  await cloud.draw(100);
  assert.ok(await paid.play('ah', 1_000));
  await cloud.draw(300);
  assert.deepEqual(cloud.cues, []);
});

async function call(t: TestContext, world: MouthWorld, provider: 'instrument' | 'bailian', instrument: Instrument = 'hum') {
  const view = { on: true, owner: 'controls', since: 1, ended: null, fillers: { paid: false, ready: true, provider, voiceKey: 'v', missing: 0 } };
  let changed: (next: unknown) => void = () => {};
  const api = new Proxy({}, { get: (_t, name) => (listener: never) => { if (name === 'onVoiceCall') { changed = listener; return () => {}; } return Promise.resolve(name === 'getVoiceCall' ? view : null); } });
  t.after(() => changed({ ...view, on: false })); // hang up: no timer of the call outlives the test
  const controls = new CallControls({ windowKind: 'controls', api: api as never, audio: world.audio, voice: () => voice, media: () => ({ setCall() {}, setEchoGuard() {} }) as never,
    replyBusy: () => true, notify() {}, speechFace: world.hear, instrumentVoice: () => ({ instrument, pitch: 0 }) } as never);
  await controls.init(null);
  for (let i = 0; i < 20; i++) await macrotask();
  const player = (controls as unknown as { player: { provider: string; clips: Map<string, Float32Array>; play(id: string): Promise<{ ended: Promise<void> } | null>; stop(): void } }).player;
  player.provider = provider;
  return player;
}

test('a call\'s short sound in her instrument voice: the score on her lips, and an old one\'s end leaves the new one alone', async t => {
  for (const instrument of INSTRUMENTS) {
    const world = mouthWorld(t), player = await call(t, world, 'instrument', instrument);
    world.mouth.fillerSound(0.8);
    assert.ok(await player.play('ahmm'));
    await world.draw(900);
    follows(world, CALL_FILLER_TEXT.ahmm, instrument, world.starts().at(-1)!);
    player.stop();
    assert.ok(await player.play('mmmm'));
    const first = world.cues.map(cue => 'key' in cue ? cue.key : '')[0]!;
    world.hear({ kind: 'stop', key: first });
    const at = world.starts().at(-1)!;
    await world.draw(600);
    follows(world, CALL_FILLER_TEXT.mmmm, instrument, at);
  }
});

test('a call\'s short sound whose device opened only after it was stopped: it never sounds and never touches her mouth', async t => {
  const world = mouthWorld(t, 500), player = await call(t, world, 'instrument');
  const late = player.play('mm');
  await world.draw(100);
  player.stop();
  await world.draw(800);
  assert.equal(await late, null);
  assert.equal(world.starts().length, 0);
  assert.deepEqual(world.cues.filter(cue => cue.kind !== 'stop'), []);
});

test('a cloud voice\'s short sound is read by the vowel reader under its old key, and stopping it sends nothing', async t => {
  const world = mouthWorld(t), player = await call(t, world, 'bailian');
  player.clips.set('mm', Float32Array.from({ length: 14_400 }, (_, i) => Math.sin(i / 17) * 0.3 + Math.sin(i / 5) * 0.1));
  assert.ok(await player.play('mm'));
  player.stop();
  assert.ok(world.cues.length > 0);
  assert.ok(world.cues.every(cue => cue.kind !== 'stop' && 'key' in cue && cue.key === 'filler#mm'));
  assert.ok(world.cues.every(cue => cue.kind !== 'vowels' || cue.stepMs === 20));
});

test('the developer test line follows its score, and stopping it lets a reply be heard on its own', async t => {
  const world = mouthWorld(t), errors: string[] = [];
  const tester = new InstrumentTestVoice({ audio: world.audio, setSpeaking: on => world.mouth.speaking(on), speechFace: world.hear, stopOthers() {}, volume: () => 1, error: message => errors.push(message), now: world.now, timers: world.timers });
  for (const instrument of INSTRUMENTS) {
    const done = tester.play(instrument);
    await world.draw(4_500);
    await done;
    follows(world, INSTRUMENT_TEST_LINE, instrument, world.starts().at(-1)!);
  }
  void tester.play('hum');
  await world.draw(700);
  tester.stop();
  const cut = world.frames.length;
  await world.draw(1_500);
  assert.ok(widest(world.frames.slice(cut + 15)) < 0.01);
  assert.deepEqual(errors, []);
});

test('a feeding sound during a held reading: its own score while it sounds, then the rest of the reading on its new time', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'ocarina' });
  const cuePlayer = new FeedCuePlayer({ api: {} as never, getTtsConfig: () => world.config, getVoiceConfig: () => voice, audio: world.audio, now: world.now, timers: world.timers, speechFace: world.hear });
  const parts = instrumentSegments('早上好呀，昨天晚上睡得好不好？');
  let done = false; void world.reply('r1', parts).then(() => { done = true; });
  await world.draw(900);
  world.output.pause();
  await world.draw(60);
  const before = world.sounds().length;
  assert.ok(await cuePlayer.play('ah', 1_000));
  const cueAt = world.sounds()[before].at;
  await world.draw(1_200);
  assert.deepEqual(readNotes(world.frames, speechOf(CUE_TEXT.ah, 'ocarina').notes, cueAt).filter(read => !read.match), []);
  world.output.resume();
  for (let i = 0; i < 12 && !done; i++) await world.draw(500);
  const first = world.sounds()[0], again = world.sounds().find(sound => sound.offset > 0)!, moved = again.at - (first.at + again.offset * 1000);
  const later = speechOf(parts[0], 'ocarina').notes.filter(note => note.startSec > again.offset + 0.05);
  assert.ok(later.length >= 4);
  assert.deepEqual(readNotes(world.frames, later, first.at + moved).filter(read => !read.match), []);
  cuePlayer.dispose();
});
