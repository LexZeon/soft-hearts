import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { AUDIO_OUTPUT_START_TIMEOUT_MS } from '../src/voice/audio-output';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { RECOVER_AWAKE_MS, RECOVER_LIMIT_MS } from '../src/voice/output-recovery';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { pcm } from './helpers/r02-audio-world';
import { reading, room, type Room } from './helpers/sound-room';

/*
 * 2026-12-21, the review of "her voice follows the headphones": when the device fails in the middle of a sentence the browser stops the context and
 * raises `error`, before, between or after the `devicechange` that takes the device off the list, once or twice. Only one of these orders was
 * rescued and the system default never: she stood with her mouth open, silent, until the user spoke. Fake devices and a fake clock: no audio.
 */

/** A 3-second reply being read by the real player, 1 s into it. */
async function speaking(r: Room, t: TestContext) {
  const mouth: { open: boolean; at: number }[] = [], errors: string[] = [], told: boolean[] = [];
  const player = new StreamingVoicePlayer({ output: r.audio, now: r.c.now, timers: r.c, onSpeaking: open => { mouth.push({ open, at: r.c.now() }); }, onError: error => { errors.push(error); }, onInterrupted: stopped => { told.push(stopped); } });
  t.after(() => { player.dispose(); r.audio.dispose(); });
  let ended = false;
  void player.begin('r');
  void player.finished.then(() => { ended = true; }, () => {});
  for (let part = 0; part < 3; part++) void player.accept({ id: 'r', type: 'audio', data: pcm(24_000), format: 'pcm_s16le', sampleRate: 24_000, channels: 1 });
  void player.accept({ id: 'r', type: 'done', firstAudioMs: 100, audioBytes: 144_000 });
  await r.c.advance(1_500);
  assert.equal(mouth.at(-1)?.open, true, 'she is speaking');
  return { player, mouth, errors, told, began: r.c.now(), ended: () => ended };
}

/** The reply went on where it stood: all of it sounded, once, and the mouth is shut at its end. */
async function goesOn(r: Room, she: Awaited<ReturnType<typeof speaking>>, within: number) {
  while (!she.ended() && r.c.now() - she.began < within + 3_000) await r.c.advance(50);
  assert.ok(she.ended(), `the reply is read to its end (state ${r.ctx.state}, clock ${r.ctx.currentTime})`);
  assert.deepEqual(she.errors, []);
  assert.ok(Math.abs(r.sounded() - 3) < 0.06, `nothing left out, nothing twice: ${r.sounded()} of 3 s`);
  assert.equal(she.mouth.at(-1)?.open, false);
}

test('the system default fails once while she speaks: the same context goes on within a second, and her mouth waited with it', async t => {
  const r = room(() => null);
  await r.open();
  const she = await speaking(r, t);
  r.fail();
  assert.equal(she.mouth.at(-1)?.open, false, 'no mouth without sound');
  assert.equal(r.audio.where, 'silent');
  await r.c.advance(800);
  assert.equal(r.ctx.state, 'running'); assert.equal(she.mouth.at(-1)?.open, true, 'she goes on');
  assert.deepEqual(she.told, [true, false], 'her face is told of the stop and of the way on');
  assert.equal(r.audio.where, 'default');
  await goesOn(r, she, 1_000);
  assert.equal(r.built(), 1, 'nothing is built');
});

test('a chosen device goes: whatever order the error, a second error and the new list come in, the sentence goes on, on the default', async t => {
  // ms after the loss: the error(s), and the moment the list no longer has the device (devicechange with it).
  const orders: [string, number[], number][] = [['the error 200 ms before the list', [0, 200], 200], ['the list first, the error with it', [0], 0], ['the list first, the error 50 ms later', [50], 0],
    ['the list first, the error 400 ms later', [400], 0], ['two errors 60 ms apart', [0, 60], 0], ['only the error, the list long after', [0], 3_000]];
  for (const [name, errors, listAt] of orders) await t.test(name, async t => {
    let gone = false; // off the list
    const wakes: Record<string, number | 'gone'> = {};
    const r = room(() => gone ? null : 'o-pods', wakes, id => !(gone && id === 'o-pods'));
    await r.open(); (await reading(r)).lease.release();
    assert.equal(r.ctx.sinkId, 'o-pods');
    const she = await speaking(r, t);
    wakes['o-pods'] = 'gone'; r.awake.delete('o-pods'); // it is really away, whatever the list says
    r.c.set(() => { gone = true; r.audio.sinkChanged(); }, listAt);
    for (const at of errors) r.c.set(() => r.fail(), at);
    await goesOn(r, she, listAt + 1_500);
    assert.deepEqual(r.log.filter(line => line.includes('slept')), [], 'nothing is asked of a device that is not there');
    await r.c.advance(3_000);
    assert.equal(r.ctx.sinkId, ''); assert.equal(r.audio.where, 'default', 'the record says where it came out');
    assert.equal(r.built(), 1, 'the healthy context is kept');
    assert.equal(r.dead(), false);
  });
});

test('two errors while the next device takes 5 s to wake: one recovery, and she goes on when it is up', async t => {
  let gone = false;
  const r = room(() => gone ? 'o-mon' : 'o-pods', { 'o-mon': 5_000 }, id => !(gone && id === 'o-pods'));
  await r.open(); (await reading(r)).lease.release();
  const she = await speaking(r, t);
  gone = true; r.audio.sinkChanged(); r.fail();
  await r.c.advance(300); r.fail();
  await r.c.advance(4_000);
  assert.equal(r.ctx.state, 'suspended', 'not on a device that sleeps'); assert.equal(she.mouth.at(-1)?.open, false);
  await goesOn(r, she, 6_500);
  assert.equal(r.ctx.sinkId, 'o-mon'); assert.equal(r.built(), 1); assert.equal(r.dead(), false);
  assert.deepEqual(she.told, [true, false], 'one recovery: one stop, one way on');
});

test('headphones off, the default is now speakers that sleep: she waits for them (13 s), nothing is asked of them before they are up, and she goes on', async t => {
  const r = room(() => null, { '': 13_400 });
  await r.open();
  const she = await speaking(r, t);
  r.awake.delete(''); r.fail(); r.audio.sinkChanged();
  await goesOn(r, she, 15_000);
  assert.deepEqual(r.log, []); assert.equal(r.built(), 1); assert.equal(r.audio.where, 'default');
});

test('the device is fine and the context never runs again: the reply moves to a new context and goes on where it stood', async t => {
  const r = room(() => null);
  await r.open();
  const she = await speaking(r, t), first = r.ctx;
  first.health = 'wedged'; r.fail();
  await goesOn(r, she, RECOVER_AWAKE_MS + 3_000);
  assert.equal(r.built(), 2); assert.equal(first.state, 'closed'); assert.equal(r.audio.where, 'default');
  assert.deepEqual(she.told, [true, false]);
});

test('the context says running and its clock stands: that is not "back"', async t => {
  const r = room(() => null);
  await r.open();
  const she = await speaking(r, t);
  r.fail(); r.ctx.health = 'stands';
  await r.c.advance(2_000);
  assert.equal(r.ctx.state, 'running'); assert.equal(she.mouth.at(-1)?.open, false, 'nobody is told she speaks');
  assert.equal(r.audio.where, 'silent');
  await goesOn(r, she, RECOVER_AWAKE_MS + 3_000);
  assert.equal(r.built(), 2);
});

test('the browser closes the context in the middle of a sentence: the same', async t => {
  const r = room(() => null);
  await r.open();
  const she = await speaking(r, t);
  r.ctx.state = 'closed'; r.contexts[0].fire('statechange');
  await goesOn(r, she, 2_000);
  assert.equal(r.built(), 2);
});

test('a snack while her device is away: she waits for both, and goes on once', async t => {
  for (const lost of [false, true]) await t.test(lost ? 'on a new context' : 'on the same one', async t => {
    const r = room(() => null);
    await r.open();
    const she = await speaking(r, t);
    if (lost) r.ctx.health = 'wedged';
    r.fail(); she.player.pause();
    await r.c.advance(10_000);
    assert.equal(r.audio.where, 'default', 'her device is back'); assert.equal(she.mouth.at(-1)?.open, false, 'she still eats');
    assert.deepEqual(she.told, [true], 'her face waits for the snack too');
    assert.equal(typeof she.player.resume(), 'number');
    await goesOn(r, she, 13_000);
  });
  await t.test('two bites close together: the second cut starts from where the first one did, nothing is said twice', async t => {
    const r = room(() => null);
    await r.open();
    const she = await speaking(r, t);
    for (let bite = 0; bite < 2; bite++) { she.player.pause(); await r.c.advance(300); she.player.resume(); await r.c.advance(100); }
    await goesOn(r, she, 1_500);
  });
  await t.test('the snack ends first', async t => {
    const r = room(() => null);
    await r.open();
    const she = await speaking(r, t);
    r.ctx.health = 'wedged'; r.fail(); she.player.pause(); await r.c.advance(500);
    assert.equal(she.player.resume(), null, 'not yet: her device is away');
    await goesOn(r, she, RECOVER_AWAKE_MS + 3_000);
  });
});

test('stopped while her device is away: nothing of it comes back', async t => {
  const r = room(() => null);
  await r.open();
  const she = await speaking(r, t);
  r.ctx.health = 'wedged'; r.fail(); await r.c.advance(500);
  she.player.stop(); const before = r.sounded();
  await r.c.advance(30_000);
  assert.equal(r.sounded(), before); assert.equal(she.mouth.at(-1)?.open, false);
  (await reading(r)).lease.release();
  assert.equal(r.audio.where, 'default', 'and the next one is heard');
});

test('a sentence asked for during a recovery waits for it, also past the start\'s own budget, instead of failing', async t => {
  const r = room(() => null, { '': 13_400 });
  t.after(() => r.audio.dispose());
  await r.open(); (await reading(r)).lease.release();
  r.awake.delete(''); r.fail();
  const next = await reading(r);
  assert.ok(next.waited > AUDIO_OUTPUT_START_TIMEOUT_MS && next.waited < RECOVER_LIMIT_MS, `${next.waited} ms`);
  assert.equal(r.ctx.state, 'running'); assert.equal(r.built(), 1); assert.deepEqual(r.log, []);
});

test('a new context opens the default: that is the device woken before it is built, whichever one she was on', async t => {
  for (const spoken of [true, false]) await t.test(spoken ? 'while she speaks' : 'while nothing plays', async t => {
    const r = room(() => 'o-pods', { '': 13_400 });
    await r.open(); (await reading(r)).lease.release();
    assert.equal(r.ctx.sinkId, 'o-pods');
    void r.media.hold(); await r.c.advance(300); // the wake tone's element, on the chosen device
    const tone = r.elements.at(-1)!; assert.equal(tone.sink, 'o-pods');
    const she = spoken ? await speaking(r, t) : null;
    r.awake.delete(''); // the speakers went to sleep while she was on the headphones
    r.ctx.health = 'wedged'; r.fail();
    if (she) await goesOn(r, she, 25_000); else { await r.c.advance(25_000); t.after(() => r.audio.dispose()); }
    assert.equal(r.built(), 2);
    assert.equal(tone.sink, r.ctx.sinkId, 'the wake tone\'s element is where her voice is');
    assert.equal(r.frozen(), 0, 'the window never stood still');
    assert.equal(r.dead(), false);
    (await reading(r)).lease.release();
    assert.equal(r.ctx.sinkId, 'o-pods', 'and back to the chosen one');
  });
});

test('through the voice output: her mouth\'s data stops with the sound and comes again when it does; it is no end', async t => {
  const r = room(() => null);
  await r.open();
  const faces: { cue: SpeechFaceCue; at: number }[] = [], requests: string[] = [];
  let send: ((event: VoiceOutputEvent) => void) | null = null, ids = 0;
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'bailian', apiHost: 'https://synthetic.invalid', region: 'synthetic', apiKey: 'k' }), getVoiceConfig: () => ({ ...DEFAULT_SETTINGS.voice, enabled: true }),
    api: { async synthesizeSpeech(id) { requests.push(id); }, async cancelSpeech() {}, async releaseSpeech() {}, async beginSpeechPlaybackActivity() { return 'lease'; }, async endSpeechPlaybackActivity() {},
      onSpeechEvent(callback) { send = callback; return () => { send = null; }; }, async recordSpeechDiagnostic() {} },
    onSpeaking: () => {}, onError: () => {}, onSpeechFace: cue => { faces.push({ cue, at: r.c.now() }); }, createId: () => `v-${++ids}`, audio: r.audio, now: r.c.now, timers: r.c, wait: ms => new Promise<void>(resolve => { r.c.set(resolve, ms); }),
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: r.c.now, timers: r.c }), createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {} }),
  });
  t.after(() => { output.dispose(); r.audio.dispose(); });
  void output.speak('一。', { ...DEFAULT_SETTINGS.voice, enabled: true }, { replyId: 'r-1', segmentIndex: 0 });
  await r.c.advance(300);
  for (let part = 0; part < 3; part++) send!({ id: requests[0], type: 'audio', data: pcm(24_000), format: 'pcm_s16le', sampleRate: 24_000, channels: 1, firstAudioMs: 100 } as VoiceOutputEvent);
  await r.c.advance(1_000);
  const levels = () => faces.filter(face => face.cue.kind === 'levels').length;
  const before = levels();
  assert.ok(before > 0);
  r.fail(); await r.c.advance(20);
  assert.deepEqual(faces.filter(face => face.cue.kind === 'hold').length, 1, 'what has not sounded is not mouthed');
  output.pause(); output.resume(); // a bite meanwhile: her device is still away, so is the data
  assert.equal(levels(), before);
  await r.c.advance(800);
  assert.ok(levels() > before, 'the rest comes again, re-timed');
  assert.equal(faces.some(face => face.cue.kind === 'stop'), false);
});
