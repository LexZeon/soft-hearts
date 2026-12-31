import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { FatigueActivityBridge } from '../electron/mood/fatigue-activity';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { ForegroundAsr } from '../electron/senses/foreground-asr';
import { CompanionService } from '../electron/brain/companion';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { encodeWav } from '../src/senses/MediaInput';

// Saying the wake word aloud while she is falling asleep, drowsy-held-back or asleep wakes her through the ordinary voice path.
// No devices or replies. Synthetic audio, clock, wiring, storage and recognition.
for (const initial of ['falling-asleep', 'asleep'] as const) test('spoken wake from ' + initial, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wake-fall-'));
  const characterId = 'demo', origin = 1800000000000;
  let ms = 0, speech = false, pending = false, row = '', gate = '', accepted = false;
  const clock = () => origin + ms, noop = () => {};
  const views: [number, string, number][] = [];
  const mood = new MoodHost(dir, v => { if (v.fatigue) views.push([ms, v.fatigue.phase, v.fatigue.W]); }, clock, {
    fatigueClock: { wallMs: clock, monotonicMs: () => ms, localMinute: () => 720 },
  });
  const activity = new FatigueActivityBridge(b => mood.setFatigueActivity(b), async () => false);
  // senses-voice-input-wiring.ts + mood-wiring.ts: speech-start, foreground ASR and a reserved chat.
  function sync() { activity.setActivity({ initialized: true, chat: speech || pending || asr.foregroundBusy, tts: false }); }
  const asr = new ForegroundAsr({ entered: sync, exited: sync, pauseAndDrain: () => undefined,
    transcribe: async () => { ms += 80; return '醒醒'; } });
  const wake = mood.wakeByWords.bind(mood);
  mood.wakeByWords = (who, id) => { gate = views.at(-1)![1]; accepted = wake(who, id); return accepted; };
  const seat = { mood, activeTurns: new Set(), recalling: new Map(), isOpenTurn: () => true,
    turnSeat: () => ({ scope: { characterId, providerScope: 'offline' }, conversationId: 'c', current: () => true }),
    serialize: (f: () => unknown) => f(), relationship: { prepare: async () => {}, askSpoken: noop, spoken: () => undefined }, herNeeds: { interact: noop }, herLife: { interact: noop },
    memory: { hasTurn: () => false, beginTurn: async () => ({ recordId: 'r' }), noteUserRecall: async () => {}, finishTurn: async () => {} } };
  const host: VoiceChatHost = new VoiceChatHost({
    ambient: () => null, prepareSpeech: noop, languageProfile: () => null, chatDirectory: () => dir, tempDirectory: () => dir,
    claude: { stream: () => { throw Error('unexpected provider request'); } },
    settings: () => DEFAULT_SETTINGS, media: () => ({ voiceOwner: 'pet', voiceInput: true }) /* no-pet-ok: the window name */, windowVisible: () => true,
    speechScope: () => 'offline', turnOffVoiceInput: noop, stopReading: noop, cancelProactive: noop, memoryChanged: noop,
    broadcast: e => { if (e.type === 'row') row = e.groupId; }, gate: { continuous: () => true },
    transcribe: (owner, wav, signal, current) => asr.run(owner, wav, signal, current),
    reserveChat: () => pending = true, userTurn: sync, releaseChat: () => { pending = false; }, activityChanged: sync,
    companion: () => ({ beginVoiceGroup: async (...args: Parameters<CompanionService['beginVoiceGroup']>) => {
      const group = await CompanionService.prototype.beginVoiceGroup.call(seat as unknown as CompanionService, ...args);
      host.revoke('teardown'); // stop immediately after acceptance, before any provider leg
      return group;
    } }),
  });
  try {
    await writeFile(join(dir, 'fatigue-state.json'), JSON.stringify({ version: 1, profiles: [
      { characterId, A: .9, F: .86, W: 0, phase: initial, wallMs: origin },
    ] }));
    await mood.load(); activity.setSelection({ motion: null }); sync(); mood.activate(characterId);
    const { captureSessionId } = host.open(1, 'pet'); // no-pet-ok: the window name
    assert.equal(mood.get().fatigue!.phase, initial);
    ms = 100;
    speech = host.pipeline.speechStarted(1, captureSessionId);
    assert.ok(speech); sync();
    ms = 700;
    const receipt = host.pipeline.submit(1, { captureSessionId, captureSeq: 1, wav: encodeWav(new Float32Array(9600).fill(.1)) });
    assert.equal(receipt.state, 'queued');
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(row, receipt.groupId);
    assert.ok(gate, 'voice reached the real wakeByWords gate');
    const { phase, W } = mood.get().fatigue!;
    
    assert.deepEqual({ accepted, phase, W }, { accepted: true, phase: 'awake', W: .15 });
    assert.equal(views.filter(v => v[1] === 'awake').length > 0 && views.every(v => v[0] < 780 || v[1] === 'awake'), true, 'no flicker back after the wake: ' + JSON.stringify(views));
  } finally {
    host.revoke('teardown');
    try { await mood.flush(); } finally { await rm(dir, { recursive: true, force: true }); }
  }
});

import { wakeWordsApply } from '../shared/mood/sleep-wake-words';
test('which phases the wake words apply to', () => {
  for (const phase of ['asleep', 'micro-awake', 'falling-asleep']) assert.equal(wakeWordsApply(phase, false), true, phase);
  assert.equal(wakeWordsApply('drowsy', true), true, 'drowsy because the voice held her back');
  for (const phase of ['drowsy', 'light-drowsy', 'awake', undefined]) assert.equal(wakeWordsApply(phase, false), false, String(phase));
  for (const phase of ['light-drowsy', 'awake', undefined]) assert.equal(wakeWordsApply(phase, true), false, String(phase));
});
