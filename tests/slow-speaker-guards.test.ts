// The small parts of the slow-speaker wait that nothing noticed when they were broken (independent check of 2026-12-30,
// docs/claude/2026-12-30-slow-speaker.md): the inaudible sound really stops, her voice's clock really reaches the microphone through the two files
// in between, a microphone that could not be opened ends the question, what was told of the speaker is taken back, and the talk box has its words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAudioCaptureAck } from '../shared/senses/audio-capture';
import { VOICE_CALL_TEXT } from '../shared/voice/voice-call';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { SPEAKER_ASK_MS, SPEAKER_TOLD_MS, SpeakerWait } from '../src/senses/speaker-wait';
import { askSpeaker } from '../src/voice/sound-ready';
import { busyBrowser, micDescriptor } from './helpers/busy-mic';
import { smallWindow } from './helpers/i259-small-window';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { browser, pause } from './helpers/two-name-mic';

const { callBarState } = await import('../src/wiring/window-controls-wiring');

test('the inaudible sound that asks the speaker stops when it is told to, before it plays and after: it never keeps the computer awake', async () => {
  const g = globalThis as Record<string, any>, before = g.Audio, made: { paused: boolean; playing(): void }[] = [];
  g.Audio = class { loop = false; paused = true; currentTime = 0; playing = () => {}; constructor() { made.push(this); }
    play() { this.paused = false; return new Promise<void>(resolve => { this.playing = resolve; }); } pause() { this.paused = true; } removeAttribute() {} load() {} };
  try {
    for (const wakes of [false, true]) {
      made.length = 0;
      const asked = askSpeaker(); await new Promise(resolve => setImmediate(resolve));
      assert.equal(made.length, 1); assert.equal(made[0]!.paused, false, 'it plays: that is the question');
      if (wakes) { made[0]!.playing(); await new Promise(resolve => setImmediate(resolve)); }
      asked.stop(); await new Promise(resolve => setImmediate(resolve));
      assert.ok(made.every(one => one.paused), wakes ? 'stopped while it played' : 'stopped while the speaker slept');
    }
  } finally { if (before === undefined) delete g.Audio; else g.Audio = before; }
});

test('her voice\'s clock goes from the window\'s own sound to the client that opens the microphone (and on: tests/slow-speaker-clock.test.ts)', async () => {
  let atClient: { speakerClock?(): number | null } = {};
  Object.assign(globalThis, { window: Object.assign(anything(), { desktop: anything() }), document: anything(), HTMLTextAreaElement: class {} });
  const wiring = await importStubbed('src/wiring/voice-chat-wiring.ts', { with: { windowAudio: Object.assign(anything(), { speakerClock: 7 }),
    AudioReadingClient: class { constructor(_host: unknown, options: typeof atClient) { atClient = options; } init() {} }, MediaInput: class {}, CallControls: class { advisor = null; init() {} } } });
  await wiring.startVoiceInput();
  assert.equal(atClient.speakerClock?.(), 7);
});

test('a microphone that could not be opened ends the question about the speaker by itself, whatever the host answers', async () => {
  const b = browser({ hold: 'main' }), told: string[] = []; let playing = 0;
  const input = new MicrophoneInput({ owner: 'controls', onPcm() {}, onError() {}, acknowledge: async value => { told.push(value.phase); return true; },
    askSpeaker: () => { playing++; return { awake: new Promise(() => {}), stop: () => { playing--; } }; } });
  try {
    void input.apply(micDescriptor()); await pause(SPEAKER_ASK_MS / 100 + 5); assert.equal(playing, 1);
    b.mode.deny = true; b.release(); await pause(5);
    assert.deepEqual(told, ['lost']); assert.equal(playing, 0, 'nothing inaudible goes on');
    await pause(SPEAKER_TOLD_MS / 100); assert.deepEqual(told, ['lost'], 'and nothing is said of the speaker any more');
  } finally { b.mode.hold = false; const off = input.dispose(); b.release(); await off; b.restore(); }
});

test('heard while the speaker never answered: 「没醒」 is taken back; turned off: nothing is said', async t => {
  for (const heard of [true, false]) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const told: boolean[] = [], wait = new SpeakerWait({ ask: () => ({ awake: new Promise(() => {}), stop() {} }), goes: () => null, tell: asleep => { told.push(asleep); } });
    wait.begin(); t.mock.timers.tick(SPEAKER_ASK_MS); t.mock.timers.tick(SPEAKER_TOLD_MS - SPEAKER_ASK_MS); assert.deepEqual(told, [true]);
    wait.end(heard); assert.deepEqual(told, heard ? [true, false] : [true]);
    t.mock.timers.reset();
  }
});

test('the small window\'s own talk box says what is waited for while the speaker is not awake', t => {
  const w = smallWindow(t), input = w.byId('chat-input') as unknown as { placeholder: string };
  callBarState({ inCall: true, herTurn: false, waiting: true }); assert.equal(input.placeholder, VOICE_CALL_TEXT.connecting);
  callBarState({ inCall: true, herTurn: false, waiting: true, speakerAsleep: true }); assert.equal(input.placeholder, VOICE_CALL_TEXT.speaker);
});

test('a microphone whose reader fails is read the older way, and is not timed as a silent one', async () => {
  const b = busyBrowser({ reader: 'fails' }), said: (true | undefined)[] = [];
  const input = new MicrophoneInput({ owner: 'controls', onPcm() {}, onError() {}, acknowledge: async value => { if (value.phase === 'ready') said.push(value.silent); return true; } });
  try { await input.apply(micDescriptor()); await b.settle(); assert.equal(b.stats().scripts, 1); assert.equal(said.at(-1), undefined); assert.ok(said.length > 0); } finally { await input.dispose(); b.restore(); }
});

test('「open, but silent」 goes with "ready" alone', () => {
  const ack = { id: 'a', source: 'microphone', revision: 1 };
  assert.equal(parseAudioCaptureAck({ ...ack, phase: 'ready', silent: true })?.silent, true); assert.equal('silent' in parseAudioCaptureAck({ ...ack, phase: 'ready' })!, false);
  for (const wrong of [{ phase: 'lost', silent: true }, { phase: 'ready', silent: false }, { phase: 'ready', silent: 'yes' }, { phase: 'lost', why: 'busy', silent: true }]) assert.equal(parseAudioCaptureAck({ ...ack, ...wrong }), null, JSON.stringify(wrong));
});
