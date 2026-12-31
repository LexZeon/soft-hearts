import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { outputFor, suggestionFor, keywordVerdict, readCallDevices, type DeviceInfo } from '../shared/voice/call-devices';
import { describeVoiceJournalEntry } from '../shared/voice/journal-entries';
import { validateSpeechDiagnosticRecord } from '../shared/voice/speech-diagnostics';
import { SINK_GRACE_MS, SINK_STRANDED_MS } from '../src/voice/audio-output';
import { listeningContext } from '../src/senses/listening-context';
import { DeviceSlow } from '../src/voice/device-slow';
import { DEVICE_WAKE_LIMIT_MS } from '../src/voice/media-wake';
import { CallMicAdvisor, callOutputPresent, chooseCallOutput, localCallDeviceStorage } from '../src/voice/voice-call/call-mic';
import { reading, room } from './helpers/sound-room';

/*
 * 2026-12-21 (docs/claude/2026-12-21-voice-follows-headphones.md).
 * Read afterwards: the 「听」 list held the laptop speakers and the monitor, written by the card that only asked about the microphone; the
 * headphones connected later were not in it. And moving a running AudioContext to speakers that had gone to sleep froze the page for 13 s
 * and then killed it (reproduced in a blank Electron 45 page; exit code 0x80000003). Fake devices and a fake clock: no audio.
 */
const out = (label: string, groupId: string, deviceId: string): DeviceInfo => ({ kind: 'audiooutput', deviceId, groupId, label });
const mic = (label: string, groupId: string, deviceId: string): DeviceInfo => ({ kind: 'audioinput', deviceId, groupId, label });
const SPEAKERS = 'Speakers (Realtek Speaker)', MONITOR = 'ASUS PA279 (NVIDIA High Definition Audio)', ARRAY = 'Microphone Array on SoundWire Device (Realtek Microphone)';
const PODS = 'Headphones (AirPods) (Bluetooth)', PODS_MIC = 'Headset (AirPods) (Bluetooth)';
/** This computer that evening, as the browser lists it: before and after the headphones connected. */
const withoutPods = [out(`Default - ${SPEAKERS}`, 'g-spk', 'default'), out(SPEAKERS, 'g-spk', 'o-spk'), out(MONITOR, 'g-mon', 'o-mon'),
  mic(`Default - ${ARRAY}`, 'g-spk', 'default'), mic(ARRAY, 'g-spk', 'i-array')];
const withPods = [out(`Default - ${PODS}`, 'g-pods', 'default'), out(SPEAKERS, 'g-spk', 'o-spk'), out(MONITOR, 'g-mon', 'o-mon'), out(PODS, 'g-pods', 'o-pods'),
  mic(`Default - ${PODS_MIC}`, 'g-pods', 'default'), mic(PODS_MIC, 'g-pods', 'i-pods'), mic(ARRAY, 'g-spk', 'i-array')];

function pageStorage(initial?: unknown) {
  const map = new Map<string, string>(initial ? [['softhearts.callDevices.v1', JSON.stringify(initial)]] : []);
  return localCallDeviceStorage({ getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } });
}

// ---------------------------------------------------------------- the list

test('that evening: the card about the microphone never writes where her voice plays, so headphones connected later get it', async () => {
  const storage = pageStorage();
  let devices = withoutPods;
  const advisor = new CallMicAdvisor({ read: async () => devices, storage, now: () => 0, bar: { line() {}, card() {}, clear() {} } });
  const suggestion = { key: 'k', verdict: keywordVerdict(devices), text: '', inputOrder: [ARRAY], outputOrder: [SPEAKERS, MONITOR] };
  advisor.answer(suggestion, 'yes');
  assert.deepEqual(storage.load().prefs.inputOrder, [ARRAY]);
  assert.deepEqual(storage.load().prefs.outputOrder, [], 'the card asked about the microphone only');
  devices = withPods;
  assert.equal(await chooseCallOutput(async () => devices, storage), null, 'the system default: the headphones');
});

test('a list such a card already wrote is read as no choice; a list made on the settings page wins, also over new headphones', async () => {
  const seen = { 'k1': { inputs: [ARRAY], outputs: [SPEAKERS, MONITOR] } };
  const card = pageStorage({ prefs: { inputOrder: [ARRAY], outputOrder: [SPEAKERS, MONITOR], hintOff: false }, seen, verdicts: {} });
  assert.deepEqual(card.load().prefs.outputOrder, []);
  assert.deepEqual(card.load().prefs.inputOrder, [ARRAY], 'the microphone the user did choose stays');
  assert.equal(await chooseCallOutput(async () => withPods, card), null);
  const claude = pageStorage({ prefs: { inputOrder: [], outputOrder: [PODS, SPEAKERS], hintOff: false }, seen: {}, verdicts: { k: { outputOrder: [PODS, SPEAKERS], inputOrder: [] } } });
  assert.deepEqual(claude.load().prefs.outputOrder, [], 'the same from a verdict');
  const own = pageStorage({ prefs: { inputOrder: [], outputOrder: [MONITOR], hintOff: false }, seen, verdicts: {} });
  assert.deepEqual(own.load().prefs.outputOrder, [MONITOR], 'not what a card writes: a choice, as before');

  const advisor = new CallMicAdvisor({ read: async () => withoutPods, storage: card, now: () => 0, bar: { line() {}, card() {}, clear() {} } });
  advisor.setOrders([ARRAY], [SPEAKERS, MONITOR]); // the same names, chosen by the user this time
  assert.deepEqual(card.load().prefs.outputOrder, [SPEAKERS, MONITOR]);
  assert.equal(await chooseCallOutput(async () => withPods, card), 'o-spk', 'a chosen device still wins');
  advisor.setOrders([ARRAY], []);
  assert.equal(card.load().prefs.outputBy, undefined);
});

test('the card keeps microphones that are not here today, and is not shown when the list already picks the suggested one', () => {
  const storage = pageStorage({ prefs: { inputOrder: [ARRAY, PODS_MIC], outputOrder: [], hintOff: false } });
  const advisor = new CallMicAdvisor({ read: async () => withoutPods, storage, now: () => 0, bar: { line() {}, card() {}, clear() {} } });
  advisor.answer({ key: 'k', verdict: keywordVerdict(withoutPods), text: '', inputOrder: [ARRAY], outputOrder: [] }, 'yes');
  assert.deepEqual(storage.load().prefs.inputOrder, [ARRAY, PODS_MIC]);
  assert.equal(suggestionFor('k', keywordVerdict(withPods), readCallDevices(withPods), [ARRAY]), null);
  assert.ok(suggestionFor('k', keywordVerdict(withPods), readCallDevices(withPods), []), 'nobody chose yet: asked, as before');
});

test('an entry of the list that is the system default counts as the default (no move at all); it is picked again once another device is the default', () => {
  assert.equal(outputFor([PODS, SPEAKERS], withPods), null);
  assert.equal(outputFor([SPEAKERS], withoutPods), null);
  assert.equal(outputFor([SPEAKERS], withPods), 'o-spk');
});

test('a call on the headset\'s own microphone: where Windows lists the call side apart, she plays there; one merged device, another microphone or no call: nothing changes', () => {
  const A2DP = 'Headphones (Buds Pro Stereo)', HFP = 'Headset (Buds Pro Hands-Free AG Audio)';
  const old = [out(`Default - ${A2DP}`, 'g1', 'default'), out(A2DP, 'g1', 'o-a2dp'), out(HFP, 'g2', 'o-hfp'), out(SPEAKERS, 'g3', 'o-spk'),
    mic(`Default - ${HFP}`, 'g2', 'default'), mic(HFP, 'g2', 'i-hfp'), mic(ARRAY, 'g3', 'i-array')];
  assert.equal(outputFor([], old, { inputOrder: [] }), 'o-hfp', 'the default microphone is the headset: its headphones side goes quiet');
  assert.equal(outputFor([A2DP], old, { inputOrder: [] }), 'o-hfp', 'also when the headphones were chosen');
  assert.equal(outputFor([], old, { inputOrder: [ARRAY] }), null, 'the computer\'s microphone: the headphones stay as they are');
  assert.equal(outputFor([SPEAKERS], old, { inputOrder: [] }), 'o-spk', 'she plays on the speakers: not the headset\'s matter');
  assert.equal(outputFor([], old, null), null);
  assert.equal(outputFor([], withPods, { inputOrder: [] }), null, 'one device for both sides (this computer)');
  const wired = [out('Default - Headphones (Realtek(R) Audio)', 'r', 'default'), out('Headphones (Realtek(R) Audio)', 'r', 'o'), out('Headset (Realtek(R) Audio)', 'r', 'o2'), mic('Default - Microphone (Realtek(R) Audio)', 'r', 'default'), mic('Microphone (Realtek(R) Audio)', 'r', 'i')];
  assert.equal(outputFor([], wired, { inputOrder: [] }), null, 'a cable has no profiles');
});

// ---------------------------------------------------------------- the move

test('a sleeping device never gets the context: she speaks at once where she is, and moves when the device is up', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 13_400 });
  await r.open();
  wanted = 'o-spk';
  const first = await reading(r);
  assert.ok(first.waited <= SINK_GRACE_MS + 100, `her sentence waited ${first.waited} ms`);
  assert.equal(r.ctx.sinkId, '', 'on the device that plays now');
  assert.equal(r.audio.where, 'moving', 'and the record says so');
  const second = await reading(r);
  assert.ok(second.waited <= 100, `the short wait is once per move, not once per sentence: ${second.waited} ms`);
  second.lease.release();
  await r.c.advance(14_000); // still reading: the speakers are up now
  assert.deepEqual(r.log.length, 1); assert.match(r.log[0], /^moved to o-spk/);
  assert.equal(r.dead(), false, r.log.join());
  assert.equal(r.audio.where, 'chosen');
  first.lease.release();
  assert.ok((await reading(r)).waited < 50, 'the next one does not wait');
  assert.equal(r.elements.filter(e => e.playing).length, 0, 'nothing is left playing');
  r.audio.dispose();
});

test('a device that is awake: the very next sentence is on it', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 40 });
  await r.open();
  wanted = 'o-spk';
  const next = await reading(r);
  assert.equal(r.ctx.sinkId, 'o-spk'); assert.ok(next.waited < SINK_GRACE_MS, `${next.waited} ms`);
  next.lease.release(); r.audio.dispose();
});

test('a device that never wakes, is refused or gone: her voice stays where it can be heard, the page is never risked', async () => {
  for (const how of ['never', 'gone'] as const) {
    let wanted: string | null = null;
    const r = room(() => wanted, { 'o-spk': how });
    await r.open();
    wanted = 'o-spk'; r.audio.sinkChanged();
    await r.c.advance(DEVICE_WAKE_LIMIT_MS + 1_000);
    assert.deepEqual(r.log, [], how); assert.equal(r.ctx.sinkId, '');
    (await reading(r)).lease.release();
    assert.equal(r.dead(), false); r.audio.dispose();
  }
});

test('her device is gone (headphones off): the reading waits for the next one instead of playing into nothing', async () => {
  let wanted: string | null = 'o-pods', gone = false;
  const r = room(() => wanted, { '': 0 }, id => !(gone && id === 'o-pods'));
  await r.open();
  (await reading(r)).lease.release();
  assert.equal(r.ctx.sinkId, 'o-pods');
  gone = true; wanted = null; r.awake.delete(''); // the speakers slept meanwhile
  const wakes = reading(r);
  await r.c.advance(100);
  r.awake.add('');
  const next = await wakes;
  assert.equal(r.ctx.sinkId, '', 'the system default'); assert.ok(next.waited < SINK_STRANDED_MS);
  next.lease.release(); r.audio.dispose();
});

test('gone and the next device sleeps: longer than a short wait, never longer than the limit', async () => {
  let wanted: string | null = 'o-pods', gone = false;
  const r = room(() => wanted, { 'o-mon': 13_400 }, id => !(gone && id === 'o-pods'));
  await r.open();
  (await reading(r)).lease.release();
  gone = true; wanted = 'o-mon';
  const next = await reading(r);
  assert.equal(r.ctx.sinkId, 'o-mon'); assert.ok(next.waited > 13_000 && next.waited < SINK_STRANDED_MS, `${next.waited} ms`);
  next.lease.release(); r.audio.dispose();
});

test('unplugged while it was waking: the one wanted now is used, not the one asked for first', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 5_000, 'o-mon': 1_000 });
  await r.open();
  wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(2_000);
  wanted = 'o-mon'; await r.c.advance(6_000);
  assert.equal(r.log.length, 1); assert.match(r.log[0], /^moved to o-mon/);
  r.audio.dispose();
});

test('a device came or went while the wanted one opens, the list does not answer, and nothing plays that would show that hers is still there: she waits (2026-12-23)', async () => {
  let wanted: string | null = 'o-mon', answers = true;
  const r = room(() => wanted, { 'o-spk': 5_000 }, () => answers || new Promise<boolean>(() => {}));
  await r.open(); (await reading(r)).lease.release();
  wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(10);
  answers = false; r.audio.sinkChanged(false);
  const known = await reading(r); // the list was asked again, no device came or went: she begins where she is
  assert.equal(r.ctx.sinkId, 'o-mon'); assert.ok(known.waited < SINK_GRACE_MS + 100, `${known.waited} ms`); known.lease.release();
  r.audio.sinkChanged();
  const next = await reading(r);
  assert.equal(r.ctx.sinkId, 'o-spk'); assert.ok(next.waited > 4_000 && next.waited < SINK_STRANDED_MS, `${next.waited} ms`);
  next.lease.release(); r.audio.dispose();
});

test('a resting output follows too, so it does not wake on the old device', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 40 });
  await r.open();
  await r.ctx.suspend();
  wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(1_000);
  assert.equal(r.ctx.sinkId, 'o-spk'); assert.equal(r.ctx.state, 'suspended', 'still resting');
  r.audio.dispose();
});

test('the browser reports the chosen device lost in the middle of a sentence: the same context goes on, on the default', async () => {
  let wanted: string | null = 'o-pods';
  const r = room(() => wanted);
  await r.open();
  const speaking = await reading(r);
  wanted = null; r.fail(); await r.c.advance(1_000);
  assert.equal(r.ctx.sinkId, ''); assert.equal(r.ctx.state, 'running', 'she goes on');
  assert.equal(r.audio.where, 'default'); assert.equal(r.built(), 1, 'no new context');
  speaking.lease.release(); r.audio.dispose();
});

test('is her device still there: a list the page may not read says nothing', async () => {
  assert.equal(await callOutputPresent('o-pods', async () => withPods), true);
  assert.equal(await callOutputPresent('o-pods', async () => withoutPods), false);
  assert.equal(await callOutputPresent('', async () => withPods), true);
  assert.equal(await callOutputPresent('o-pods', async () => [out('', '', '')]), true, 'blank ids: no answer');
});

// ---------------------------------------------------------------- the record

test('"played" also says where: a clock that stands still is not called heard', async () => {
  const r = room(() => null);
  await r.open();
  assert.equal(r.audio.where, 'default');
  await r.ctx.suspend();
  assert.equal(r.audio.where, 'silent');
  const slow = new DeviceSlow({ now: () => 0, timers: { set: () => 1, clear() {} }, probe: () => null, cloud: () => true, slow() {}, wake() {}, where: () => r.audio.where });
  slow.asked('a');
  const record = { v: 1, provider: 'fish', voice: 'v', kind: 'reply', segmentIndex: 0, textLength: 3, outcome: 'ended', errorCode: null, t: { queued: 0 }, hostFirstAudioMs: null, baseLatencyMs: null,
    outputLatencyMs: null, clockLagMs: null, startLeadMs: null, deviceColdStartMs: null, sendToFirstAudioMs: null, interSegmentGapMs: null, stalls: 0, quickEnd: false } as const;
  const noted = validateSpeechDiagnosticRecord(slow.annotate(record, 'a'));
  assert.equal(noted?.output, 'silent');
  assert.equal(validateSpeechDiagnosticRecord({ ...record, output: 'AirPods' }), null, 'closed words only, never a device name');
  const row = (output: 'silent' | 'default') => describeVoiceJournalEntry({ type: 'reading-time', characterId: null, firstAudioMs: 300, waitMs: 1, chars: 3, provider: 'fish', result: 'played', why: null, firstSinceStart: false, output }, '', (text, ...values) => text.replace(/\{(\d)\}/g, (_m, i) => String(values[Number(i)])));
  assert.match(row('silent'), /没有声音设备在响/); assert.doesNotMatch(row('default'), /设备/);
  r.audio.dispose();
});

// ---------------------------------------------------------------- her ears

test('what only listens (the microphone, the computer\'s sound) opens no output device: headphones coming or going never reach it', async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  t.after(() => { if (before) Object.defineProperty(globalThis, 'AudioContext', before); else delete (globalThis as { AudioContext?: unknown }).AudioContext; });
  const asked: unknown[] = [];
  let old = false;
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: class { constructor(options?: unknown) { if (old && options) throw new TypeError('unknown option'); asked.push(options); } } });
  await listeningContext();
  assert.deepEqual(asked, [{ sinkId: { type: 'none' } }]);
  old = true; await listeningContext();
  assert.deepEqual(asked[1], undefined, 'an older shell: the plain context');
  for (const file of ['MicrophoneInput', 'SystemAudio']) assert.doesNotMatch(readFileSync(new URL(`../src/senses/${file}.ts`, import.meta.url), 'utf8'), /new AudioContext\(/, file);
});

test('a move begun outside a reading (a device appeared) is waited for too: the next sentence starts on the new, awake device (2026-12-22)', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 200 });
  await r.open();
  wanted = 'o-spk';
  r.audio.sinkChanged(); // nothing plays
  await r.c.advance(20);
  const next = await reading(r);
  assert.equal(r.ctx.sinkId, 'o-spk');
  assert.ok(next.waited <= SINK_GRACE_MS, `${next.waited} ms`);
  next.lease.release();
  r.audio.dispose();
});

test('another output chosen while a sleeping one is still waking is taken at once, not after that wake (2026-12-22)', async () => {
  for (const chosen of ['o-mon', null]) { // another device, or back to the system default
    let wanted: string | null = null;
    const r = room(() => wanted, { 'o-spk': 5_000, 'o-mon': 100 });
    await r.open();
    wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(200);
    wanted = chosen; r.audio.sinkChanged();
    await r.c.advance(2_000);
    assert.equal(r.ctx.sinkId, chosen ?? '');
    await r.c.advance(10_000); // the old one is up by now: it is let go of and she does not go there
    assert.equal(r.ctx.sinkId, chosen ?? '');
    assert.ok(r.elements.every(element => !element.playing), 'no inaudible element is left playing');
    assert.equal(r.dead(), false);
    r.audio.dispose();
  }
});

test('asking again for the same sleeping output keeps waiting for it (2026-12-22)', async () => {
  let wanted: string | null = null;
  const r = room(() => wanted, { 'o-spk': 5_000 });
  await r.open();
  wanted = 'o-spk'; r.audio.sinkChanged(); await r.c.advance(200);
  r.audio.sinkChanged(); r.audio.sinkChanged();
  await r.c.advance(6_000);
  assert.equal(r.ctx.sinkId, 'o-spk');
  assert.equal(r.log.filter(line => line.startsWith('moved to')).length, 1);
  assert.ok(r.elements.every(element => !element.playing));
  r.audio.dispose();
});

test('another output chosen while the very first build waits for a sleeping one: she ends up on the one wanted now (2026-12-22)', async () => {
  let wanted: string | null = 'o-spk';
  const r = room(() => wanted, { 'o-spk': 5_000, 'o-mon': 100 });
  r.audio.warm(); await r.c.advance(300);
  assert.equal(r.built(), 0, 'it is built on the wanted output, not first on the default');
  wanted = 'o-mon'; r.audio.sinkChanged();
  await r.c.advance(8_000);
  assert.equal(r.ctx.sinkId, 'o-mon'); assert.equal(r.built(), 1); assert.equal(r.dead(), false); assert.equal(r.frozen(), 0);
  r.audio.dispose();
});
