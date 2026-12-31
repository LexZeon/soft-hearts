// The computer's clock put back while 「读取音频」 is on (docs/claude/2026-12-25-night-holes.md): the pieces that follow carry earlier stamps and
// must still be taken, by the check in electron/wiring/senses-listen-wiring.ts and by the broker's overlap check behind it. A piece from before
// the switch was turned on is still refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioReadingHostBroker } from '../electron/voice/audio-reading-host-broker';
import { audioReadingPurposes, audioReadingSources } from '../shared/voice/audio-reading-toggles';
import { ListenWaits } from '../electron/senses/listen-waits';
import { anything, importStubbed } from './helpers/stubbed-wiring';

const HOUR = 3_600_000;
const pcm = () => new ArrayBuffer(32_000); // one second

test('the wiring takes a piece stamped after the clock was put back, and still refuses one from before the switch', async t => {
  const clock = { run: 1_000, wall: 1_800_000_000_000 }, taken: number[] = [], handlers = new Map<string, (sender: number, value: unknown) => any>();
  t.mock.method(performance, 'now', () => clock.run);
  t.mock.method(Date, 'now', () => clock.wall);
  const cell = () => ({ intent: false });
  const view = () => ({ scopeId: 's', sources: { 'system-audio': { music: cell(), movie: cell() }, microphone: { music: cell(), movie: cell() } } });
  const slot = { owner: 7, id: 'c', revision: 1, ambient: { epoch: 1, scopeId: 's' } };
  const wiring = await importStubbed('electron/wiring/senses-listen-wiring.ts', { with: {
    audioReadingSources, audioReadingPurposes, ownerFor: (sender: number) => sender, ListenWaits, asrTask: null, readingInputSpeech: false,
    splitSwitchedBy: (request: unknown) => ({ by: 'panel', request }), parseAudioReadingIntent: (value: unknown) => value, parseAudioReadingPcm: (value: unknown) => value,
    AmbientAsrRoute: class { blocked() { return null; } ready() { return true; } },
    AudioCaptureHost: class { getState() { return { slots: { 'system-audio': slot } }; } setDance() {} dancing() {} touch() {} },
    AudioReadingHostBroker: class {
      getView = view; changeScope() {} setPaused() {} clear() {} setIntent = async () => ({});
      submitSegment(_token: unknown, input: { startedAtMs: number }) { taken.push(input.startedAtMs); return { accepted: true }; }
    },
    ListenTogether: class { load = async () => {}; start() {} comments() { return { clear() {} }; } },
  } });
  const needs = Object.assign(anything(), { pet: {  webContents: { id: 7, send() {} }, isDestroyed: () => false }, onScreen: () => true, // no-pet-ok: the need's own name, the companion window handle
    replySpeechBusy: () => false, speechScope: () => 'here', pending: new Map() });
  wiring.keepLookForListen(anything());
  wiring.keepVoiceForListen({ busy: false, foregroundBusy: false });
  const part = wiring.wireListen(needs);
  await part.provides.initAmbientAudio();
  part.register({ host() {}, scopedHost(name: string, handler: (sender: number, value: unknown) => any) { handlers.set(name, handler); } });
  await handlers.get('setAudioReadingIntent')!(7, { source: 'system-audio', purpose: 'movie', enabled: true });
  const startedAt = clock.wall;
  const submit = (startedAtMs: number) => handlers.get('submitAudioReadingPcm')!(7, { token: { source: 'system-audio', captureId: 'c', epoch: 1, scopeId: 's' },
    captureRevision: 1, sequence: 1, startedAtMs, pcm16: pcm() });

  clock.run += 5_000; clock.wall += 5_000;
  assert.equal(submit(startedAt - 1_000).reason, 'invalid-time', 'from before the switch');
  assert.equal(submit(startedAt + 1_000).accepted, true);
  clock.run += 5_000; clock.wall += 5_000 - HOUR;
  assert.equal(submit(clock.wall - 1_000).accepted, true, 'the clock was put back an hour');
  assert.equal(submit(clock.wall - 11_000).reason, 'invalid-time', 'still from before the switch, counted on the clock as it is now');
  assert.equal(submit(clock.wall + 1_000).reason, 'invalid-time', 'from the future');
  assert.deepEqual(taken, [startedAt + 1_000, clock.wall - 1_000]);
});

test('the broker: a later piece that lies wholly before the last one is a clock put back, not an overlap', async () => {
  const broker = new AudioReadingHostBroker('scope', {
    acquire: async () => ({ captureId: 'c', release: async () => {} }), transcribe: async () => ({ text: 'words' }),
    publicationReady: ticket => { ticket.discard(); return undefined; },
  });
  await broker.setIntent('system-audio', 'movie', true);
  await new Promise(resolve => setImmediate(resolve));
  const token = broker.currentCapture('system-audio')!, at = 1_800_000_000_000;
  const submit = (sequence: number, startedAtMs: number) => broker.submitSegment(token, { sequence, startedAtMs, pcm16: pcm() });
  assert.equal(submit(1, at).accepted, true);
  assert.equal(submit(2, at + 500).reason, 'overlap');
  assert.equal(submit(3, at - 500).reason, 'overlap');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(submit(4, at - HOUR).accepted, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(submit(5, at - HOUR + 500).reason, 'overlap', 'and from there on as before');
  broker.dispose();
});
