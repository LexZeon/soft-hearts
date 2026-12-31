// I-298: a busy window gets the microphone's sound late (src/senses/mic-reader.ts). What it counts for is asked of when it was made: what was
// said before T went down, or before a call began, is thrown away however late it comes. The window's real path: reader, client, MediaInput.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { busyBrowser, micDescriptor } from './helpers/busy-mic';
import { MediaInput } from '../src/senses/MediaInput';
import { wirePushToTalk } from '../src/voice/push-to-talk';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { AudioReadingClient } = await import('../src/voice/AudioReadingClient');

const BEFORE = 0.2, COUNTED = 0.4;
/** Voice input on in the control window with its microphone open; `sent`: every clip handed in, as its samples. */
async function voiceWindow(run: (w: { media: InstanceType<typeof MediaInput>; browser: ReturnType<typeof busyBrowser>; sent: Float32Array[]; key(type: string, at: number): void }) => Promise<void>, quiet = true) {
  const browser = busyBrowser(), g = globalThis as Record<string, any>, windowBefore = g.window, sent: Float32Array[] = [];
  g.window = { desktop: { openVoiceCapture: async () => ({ captureSessionId: 'one', epoch: 'e' }), noteJournalFact: async () => undefined, signalVoiceCapture: async () => true,
    submitVoicePcm: async (value: { captureSeq: number; wav: ArrayBuffer }) => { sent.push(Float32Array.from(new Int16Array(value.wav.slice(44)), v => v / 32768)); return { state: 'queued', groupId: 'g', segmentId: 's', captureSeq: value.captureSeq }; } } };
  const media = new MediaInput({ windowKind: 'controls', pushToTalk: true, onTranscript() {}, onError: (message: string) => { throw Error(message); } });
  const nothing = () => () => {}, slots = { slots: { microphone: micDescriptor() }, revision: 1 };
  const client = new AudioReadingClient(null, { owner: 'controls', media, system: null, onMusicEnabled() {}, onError: (message: string) => { throw Error(message); },
    api: { onAudioReadingView: nothing, onAudioCaptureState: nothing, onAmbientAudioState: nothing, onAudioDanceSample: nothing, getAudioReadingView: () => new Promise(() => {}), getAudioCaptureState: async () => slots,
      ackAudioCapture: async () => true, submitAudioReadingPcm: async () => ({ accepted: false, reason: 'inactive' }) } } as never);
  const view = new EventTarget(), undo = wirePushToTalk(view as never, () => media);
  try {
    (client as unknown as { applyCapture(state: unknown): void }).applyCapture(slots);
    await media.applyRuntime({ voiceInput: true, voiceOwner: 'controls', screenSharing: false, cameraSharing: false, cameraOwner: null } as never);
    await browser.settle(); if (quiet) for (let i = 0; i < 6; i++) { browser.say(1, 0); await browser.settle(); } // read at once: the browser's clock is known
    await run({ media, browser, sent, key: (type, at) => { const event = Object.assign(new Event(type), { code: 'KeyT', key: 't' }); Object.defineProperty(event, 'timeStamp', { value: at }); view.dispatchEvent(event); } });
  } finally { undo(); media.dispose(); client.dispose(); await browser.settle(); browser.restore(); g.window = windowBefore; }
}
const seconds = (clip: Float32Array) => clip.length / 16000;
/** More than a few milliseconds of this level (how exactly the browser's clock is known). */
const has = (clip: Float32Array, level: number) => clip.filter(sample => Math.abs(sample - level) < 0.02).length > 160;

test('T: what was said while the window was busy, before T went down, is never sent', async () => {
  await voiceWindow(async ({ media, browser, sent }) => {
    browser.say(150, BEFORE); media.holdToTalk(); // a second and a half was said and not read yet
    await browser.settle(); browser.say(100, COUNTED); await browser.settle();
    media.releaseToTalk(); await browser.settle();
    assert.equal(sent.length, 1);
    assert.ok(!has(sent[0], BEFORE), 'said before T'); assert.ok(has(sent[0], COUNTED));
    assert.ok(Math.abs(seconds(sent[0]) - 1) < 0.26, String(seconds(sent[0])));
  });
});

test('the same when the window was busy from the microphone\'s very first sound on (nothing arrived in time yet to tell its clock by)', async () => {
  await voiceWindow(async ({ media, browser, sent }) => {
    for (let i = 0; i < 6; i++) await browser.settle(); // it has been on for a while
    browser.say(150, BEFORE); media.holdToTalk(performance.now()); browser.say(20, COUNTED); // T went down, and the window was busy a little longer
    await browser.settle(); browser.say(100, COUNTED); await browser.settle();
    media.releaseToTalk(); await browser.settle();
    assert.equal(sent.length, 1); assert.ok(!has(sent[0], BEFORE), 'said before T'); assert.ok(seconds(sent[0]) > 0.7, String(seconds(sent[0])));
  }, false);
});

test('T went down while the window was busy: it counts from the moment it went down, not from when the window heard of it', async () => {
  await voiceWindow(async ({ browser, sent, key }) => {
    browser.say(100, BEFORE); const down = performance.now(); browser.say(100, COUNTED);
    key('keydown', down); await browser.settle(); browser.say(30, COUNTED); await browser.settle(); key('keyup', performance.now()); await browser.settle();
    assert.equal(sent.length, 1);
    assert.ok(!has(sent[0], BEFORE)); assert.ok(seconds(sent[0]) > 0.9, String(seconds(sent[0])));
  });
});

test('a call that begins with voice input already on hears nothing from before it; hanging up leaves nothing for the next T', async () => {
  await voiceWindow(async ({ media, browser, sent }) => {
    browser.say(150, BEFORE); media.setCall(VOICE_CALL_KNOBS); browser.say(200, 0);
    await browser.settle(); assert.equal(sent.length, 0, 'said before the call');
    browser.say(100, COUNTED); browser.say(200, 0); await browser.settle();
    assert.equal(sent.length, 1); assert.ok(has(sent[0], COUNTED) && !has(sent[0], BEFORE));
    browser.say(100, COUNTED); media.setCall(null); await browser.settle(); browser.say(10, 0); await browser.settle();
    assert.equal(sent.length, 1);
  });
});
