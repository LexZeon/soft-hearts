// 2026-12-22: after a start the sound device sleeps for 13 s and more. One rule for
// all she says: the newest line is read from its beginning as soon as the device wakes, unless its words have been up for half a minute; then only the
// words stay. Whatever was not heard says why.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { validateSpeechDiagnosticRecord, type SpeechDiagnosticRecord } from '../shared/voice';
import { READING_LOST_BYS } from '../shared/voice/journal-entries';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { recentProblems } from '../shared/safety/diagnostics';
import { LastReplyReading } from '../electron/voice/last-reply-reading';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { DeviceSlow } from '../src/voice/device-slow';
import { ReadingStops } from '../src/voice/reading-stops';
import { LATE_VOICE_LIMIT_MS } from '../src/voice/output-wake/knobs';
import { flush, pcm, world } from './helpers/r02-audio-world';

const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };

/** A window at its start: its voice, the watch of its sound device and its stops, wired as src/wiring/voice-wiring.ts does. The device answers when `wake()` is called. */
function start(t: TestContext) {
  const w = world(t, {});
  const records: SpeechDiagnosticRecord[] = [], slow: string[] = [];
  let listener: ((event: any) => void) | null = null, answers: (() => void)[] = [], elements = 0, held = 0;
  const media = { supported: true, setSink() {}, reset() {}, hold: async () => true, release() {}, wakeDevice: () => new Promise<never>(() => {}),
    wakeForBuild: () => { elements++; held++; return new Promise<{ awake: boolean; release(): void }>(resolve => { answers.push(() => resolve({ awake: true, release: () => { held--; } })); }); } };
  const audio = new SharedAudioOutput({ createContext: w.createContext, media: media as never, wake: false, visibility: null, now: w.now, timers: w.timers });
  const config: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'bailian', apiHost: 'https://synthetic.invalid', region: 'x', apiKey: 'k' };
  let ids = 0, stops!: ReadingStops;
  const device = new DeviceSlow({ now: w.now, timers: w.timers, probe: () => audio.clockProbe(), cloud: () => true, slow: id => { slow.push(id); }, asleep: id => stops.asleep(id), wake() {} });
  const output = new VoiceOutput({ annotate: (record, id) => device.annotate(record, id), getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech(id: string) {
        listener?.({ id, type: 'audio', data: pcm(), format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 30 }); listener?.({ id, type: 'done', firstAudioMs: 30, audioBytes: 9600 }); },
      async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent(cb: any) { listener = cb; return () => { listener = null; }; }, async recordSpeechDiagnostic(record: SpeechDiagnosticRecord) { records.push(record); } } as never,
    onSpeaking: () => {}, onError: () => {}, onState: () => {}, onWholeHeard: id => device.over(id), createId: () => `id-${++ids}`, audio, now: w.now,
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }) });
  stops = new ReadingStops({ queue: { replyId: null, last: null, cancel() {}, hostEnded() {} }, output, waiting: () => null, endPause() {}, cancelCues() {}, tellHost() {} });
  t.after(() => { output.dispose(); audio.dispose(); });
  const speak = (id: string) => { const done = output.speak('早呀。', voice, { replyId: id }); void stops.readWhole(id, device.whole(id, done)).catch(() => {}); };
  return { w, audio, speak, stops, records, slow, wake: () => { for (const answer of answers.splice(0)) answer(); }, elements: () => elements, held: () => held,
    started: () => w.contexts.flatMap(context => context.sources).filter(source => source.startAt >= 0).length };
}

test('her greeting waits for a device that needs 13 s and is read from its beginning; nothing is held once it is up', async t => {
  const h = start(t);
  assert.equal(h.audio.warm(), false, 'the wake at the start waits for nothing here');
  assert.deepEqual([h.elements(), h.w.contexts.length], [1, 0], 'no graph before the device answers: building it would hold the page');
  await h.w.advance(2_000);
  h.speak('greeting-1'); await h.w.advance(11_000);
  assert.deepEqual([h.started(), h.records.length], [0, 0], 'still waiting: neither read nor given up');
  assert.deepEqual(h.slow, ['greeting-1'], 'and her words were told to go on without it');
  h.wake(); await h.w.advance(1_500);
  assert.equal(h.held(), 0, 'no element keeps the device');
  const [record] = h.records;
  assert.deepEqual([record?.outcome, record?.cancelBy, record?.textFirst, h.started()], ['ended', undefined, 'device', 1]);
});

test('a device still asleep half a minute after the line was due: it is not read any more, also not when the device wakes later, and the record says so', async t => {
  const h = start(t);
  h.speak('greeting-1'); await h.w.advance(LATE_VOICE_LIMIT_MS - 200);
  assert.equal(h.records.length, 0);
  await h.w.advance(400);
  const [record] = h.records;
  assert.deepEqual([record?.outcome, record?.cancelBy, record?.textFirst, record?.deviceMs], ['cancelled', 'device-asleep', 'device', undefined]);
  assert.deepEqual(validateSpeechDiagnosticRecord(JSON.parse(JSON.stringify(record))), record, 'the host accepts it');
  h.wake(); await h.w.advance(3_000);
  assert.equal(h.started(), 0, 'a voice out of nowhere, long after the words, is worse than none');
  assert.equal(h.records.length, 1);
});

test('the slowest start measured (28 s) is still read; a line that gave way to a newer one takes nothing from that one', async t => {
  assert.ok(LATE_VOICE_LIMIT_MS > 28_000 && LATE_VOICE_LIMIT_MS <= 40_000);
  const h = start(t);
  h.speak('greeting-1'); await h.w.advance(15_000);
  h.speak('greeting-2'); await h.w.advance(16_000);
  assert.deepEqual(h.records.map(record => record.cancelBy), ['superseded'], 'half a minute counts from her newest line');
  h.stops.asleep('greeting-1'); assert.equal(h.records.length, 1, 'word about the old one ends nothing');
  await h.w.advance(12_000); h.wake(); await h.w.advance(1_500);
  assert.deepEqual(h.records.map(record => record.outcome), ['cancelled', 'ended']); assert.equal(h.started(), 1, 'the newest only');
});

test('a reply of the queue is ended with that reason too, only while it is the one being read', () => {
  const log: string[] = [], queue = { replyId: 'r' as string | null, last: 'r', cancel: (by: string) => { log.push(by); }, hostEnded() {} };
  const stops = new ReadingStops({ queue, output: { noteStop() {}, stop() { log.push('silent'); } }, waiting: () => null, endPause() {}, cancelCues() {}, tellHost() {} });
  stops.asleep('older'); assert.deepEqual(log, []);
  stops.asleep('r'); assert.deepEqual(log, ['device-asleep', 'silent']);
  assert.ok(!(READING_LOST_BYS as readonly string[]).includes('device-asleep'), 'it is not read late: that is what the limit is for');
});

test('the journal says why nothing was heard: the device never woke, or your next message came before it did', () => {
  const tr = (text: string, ...args: unknown[]) => text.replace(/\{(\d)\}/g, (_, index: string) => String(args[Number(index)]));
  const row = (extra: object) => buildJournalEntry({ type: 'reading-time', characterId: 'c', firstAudioMs: null, waitMs: 0, chars: 9, provider: 'instrument', result: 'unread', why: 'cancelled', firstSinceStart: true, ...extra } as never, 1_700_000_000_000)!;
  const line = (extra: object) => describeJournalEntry(row(extra), tr);
  const never = line({ cancelBy: 'device-asleep', textFirst: 'device' }), cut = line({ cancelBy: 'new-reply', textFirst: 'device' });
  assert.match(never, /声音设备一直没醒，字出来太久了，没再念/); assert.doesNotMatch(never, /没来得及出声|还没开好/);
  assert.match(cut, /声音设备还没醒，这条没来得及出声/);
  assert.doesNotMatch(line({ cancelBy: 'new-reply', textFirst: 'device', deviceMs: 4_000 }), /没来得及出声/, 'it had woken: cut for another reason');
  assert.doesNotMatch(line({ cancelBy: 'new-reply', textFirst: 'none' }), /设备/);
  assert.deepEqual(recentProblems([row({ cancelBy: 'device-asleep' }), row({ cancelBy: 'new-reply', textFirst: 'device' })]).map(problem => problem.label), ['reading: lost (device-asleep)']);
});

test('and she knows it herself: a line her device kept silent counts as not heard; one you cut does not', () => {
  const cancelled = (cancelBy: string) => { const reading = new LastReplyReading(); reading.segment('c', { kind: 'reply', segmentIndex: 0, outcome: 'cancelled', cancelBy, t: {} }); return reading.take('c'); };
  assert.equal(cancelled('device-asleep'), 'failed'); assert.equal(cancelled('stop'), null); assert.equal(cancelled('new-reply'), null);
});
