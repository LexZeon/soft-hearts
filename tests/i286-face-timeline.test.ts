/**
 * I-286 follow-up (DeepSeek review I286-S3, D4 and "a pause is not re-timed"; docs/claude/2026-12-08-i286-lipsync-plan.md "长朗读和暂停后的对时"):
 * the voice output keeps her mouth's data (levels, vowel frames) on the sound's clock (src/voice/face-timeline/) instead of sending it all at
 * once.
 *  - a 200 s reading whose PCM arrives 2.5 times faster than it plays: at 150 s her mouth (VoiceMouthDrive) and the stage's speaking layer
 *    still have this moment's loudness and vowels (before: refused over 60 s ahead, pushed out of the rings);
 *  - a 3 s feed pause mid-sentence (real VoiceOutput and StreamingVoicePlayer on the fake device): after it, the vowel her mouth reads at a
 *    moment is the one the sound plays then, not the one 3 s later; during it nothing ahead is mouthed; it is not an end;
 *  - a stop drops what the timeline still held;
 *  - the pieces: the timeline itself, the vowel feed's re-timing, the 'hold' cue's check and its way to every window on stage.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsStreamEvent } from '../shared/voice/tts';
import { sanitizeSpeechFaceCue, type SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { VowelFeed } from '../shared/voice/vowel-feed';
import { LevelTrack } from '../shared/voice/level-track';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { CueTimeline, FACE_TIMELINE, SpeechFaceSender } from '../src/voice/face-timeline';
import { VoiceVowels } from '../src/voice/voice-vowels';
import { rmsLevels } from '../src/voice/speech-face/timing';
import { SpeechFaceStage } from '../src/voice/speech-face/stage';
import { VoiceMouthDrive } from '../src/unbound/voice-mouth';
import type { VowelTrack } from '../src/unbound/voice-mouth/vowels';
import { flush, world } from './helpers/r02-audio-world';
import { RATE, saying, VOWEL_NAMES } from './helpers/synthetic-vowels';
import { stageWorld } from './helpers/stage-world';
import { UNBOUND_EVENTS } from '../shared/unbound/scene';

const LIMIT = { timeout: 120_000 };
const ALL = { smileEyes: true, browUp: true, jitome: true, blush: true, head: true };

/** The receivers' tracks (private: the tests look at what the mouth and the layer hold for a moment). */
const mouthLevels = (drive: VoiceMouthDrive) => (drive as unknown as { track: LevelTrack }).track;
const mouthVowels = (drive: VoiceMouthDrive) => (drive as unknown as { vowel: { track: VowelTrack } }).vowel.track;
const layerLevels = (layer: SpeechFaceStage) => (layer as unknown as { levels: LevelTrack }).levels;
/** The vowel of the frame covering `t` in a mouth's track (a..o, or 'shut' / null). */
function vowelAt(track: VowelTrack, t: number): string | null {
  const n = track.find(t);
  if (n < 0) return null;
  if (track.value(n, 5) > 0.6) return 'shut';
  let best = 0;
  for (let v = 1; v < 5; v++) if (track.value(n, v) > track.value(n, best)) best = v;
  return VOWEL_NAMES[best];
}
/** Vowels of `ms` each with 60 ms of silence, `rounds` times あいうえお, then the vowel spoken at a position (s), or null near an edge. */
function speech(rounds: number, ms = 350) {
  const parts: [string | null, number][] = [];
  for (let r = 0; r < rounds; r++) for (const v of VOWEL_NAMES) parts.push([v, ms], [null, 60]);
  const said = saying(parts);
  const at = (pos: number): string | null => {
    const mark = said.marks.find(m => pos * 1000 >= m.startMs && pos * 1000 < m.endMs);
    return mark && mark.vowel && pos * 1000 - mark.startMs > 90 && mark.endMs - pos * 1000 > 90 ? mark.vowel : null;
  };
  return { ...said, at };
}

/** A tiny timer queue on the test's clock. */
function clockWorld() {
  let now = 0, ids = 0;
  const due: { id: number; at: number; run: () => void }[] = [];
  const timers = { set: (run: () => void, ms: number) => { due.push({ id: ++ids, at: now + ms, run }); return ids; }, clear: (id: unknown) => { const i = due.findIndex(d => d.id === id); if (i >= 0) due.splice(i, 1); } };
  const advanceTo = (t: number) => {
    for (;;) {
      due.sort((a, b) => a.at - b.at);
      if (!due.length || due[0].at > t) break;
      const next = due.shift()!; now = Math.max(now, next.at); next.run();
    }
    now = t;
  };
  return { now: () => now, timers, advanceTo, pending: () => due.length };
}

/**
 * A long reading through the sender: `seconds` of あいうえお, 0.5 s chunks arriving every 0.2 s (2.5 times faster than they play), scheduled
 * back to back after a 0.3 s lead. The cues go to a mouth and a stage layer on the same clock. Returns what each holds at `checkS` into the
 * sound, and how many cues the receivers' check refused.
 */
function longReading(horizonMs: number, seconds = 200, checkS = 150.2) {
  const c = clockWorld();
  const { audio, at } = speech(Math.ceil(seconds / 2.05));
  const sound = audio.subarray(0, seconds * RATE);
  const mouth = new VoiceMouthDrive(), layer = new SpeechFaceStage(() => 0.5);
  let refused = 0, sent = 0, furthest = 0;
  const sender = new SpeechFaceSender({ now: c.now, timers: () => c.timers, knobs: { ...FACE_TIMELINE, horizonMs },
    emit: cue => { sent++; if (!sanitizeSpeechFaceCue(cue)) refused++; if ('aheadMs' in cue) furthest = Math.max(furthest, cue.aheadMs); mouth.cue(cue, c.now() / 1000); layer.cue(cue); } });
  const CHUNK = RATE / 2, ARRIVE = 200, LEAD = 300;
  const startAt = LEAD; // the sound's first sample (ms on the clock); the first chunk arrives at 0
  let layerAt = 0;
  const step = (t: number) => { c.advanceTo(t); const dt = (t - layerAt) / 1000; layerAt = t; layer.frame(dt, { face: true, head: true, speaking: true, available: ALL }); };
  let scheduled = startAt, started = false;
  for (let s = 0, k = 0; s < sound.length; s += CHUNK, k++) {
    const arrive = k * ARRIVE;
    for (let t = layerAt + 20; t < arrive; t += 20) step(t);
    step(arrive);
    const pcm = sound.slice(s, s + CHUNK);
    sender.chunk('v', 'r-long#0', { aheadMs: scheduled - c.now(), stepMs: 40, levels: rmsLevels(pcm, 960), pcm });
    scheduled += (pcm.length / RATE) * 1000;
    if (!started && c.now() >= startAt - 1) { started = true; sender.send({ kind: 'start', key: 'r-long#0', text: '……', voiced: true }); }
  }
  sender.end();
  const check = startAt + checkS * 1000;
  for (let t = layerAt + 20; t <= check; t += 20) {
    step(t);
    if (!started && t >= startAt) { started = true; sender.send({ kind: 'start', key: 'r-long#0', text: '……', voiced: true }); }
  }
  const now = c.now() / 1000;
  // The mouth over the next half second, as it draws (it prunes and reads its own lead).
  let voiceFrames = 0, opened = 0, trusted = 0;
  for (let i = 0; i < 30; i++) {
    const t = c.now() + 1000 / 60; step(t);
    const open = mouth.frame(1 / 60, t / 1000, true);
    if (mouth.source === 'voice') voiceFrames++;
    if (open > 0.05) opened++;
    if (mouth.vowelTrust > 0) trusted++;
  }
  const expected = at(checkS);
  return { refused, sent, furthest, mouthLevel: mouthLevels(mouth).at(now), mouthVowel: vowelAt(mouthVowels(mouth), now), expected,
    layerLevel: layerLevels(layer).at(layer.clock - 0.5), voiceFrames, opened, trusted };
}

test('a 200 s reading arriving 2.5 times faster than it plays: at 150 s her mouth and the stage still have this moment\'s loudness and vowels', LIMIT, t => {
  const now = longReading(FACE_TIMELINE.horizonMs);
  assert.equal(now.refused, 0, 'no cue is refused by the receivers\' check');
  assert.ok(now.furthest <= FACE_TIMELINE.horizonMs + FACE_TIMELINE.batchMs + 1, `nothing goes out further ahead than the horizon (${Math.round(now.furthest)} ms)`);
  assert.notEqual(now.mouthLevel, null, 'the mouth has the loudness of this moment');
  assert.ok(now.mouthLevel! > 0.05, 'the loudness of a vowel being said');
  assert.ok(now.expected !== null && now.mouthVowel === now.expected, `and the vowel frame of the vowel being said (${now.mouthVowel}, said ${now.expected})`);
  assert.notEqual(now.layerLevel, null, 'the stage layer has the loudness too');
  assert.equal(now.voiceFrames, 30, 'the mouth follows the voice, not the beat');
  assert.ok(now.opened > 5 && now.trusted > 5, `it opens and takes the vowels (${now.opened} open, ${now.trusted} trusted of 30)`);
  // Before (everything sent at once): the same reading loses all of it.
  const before = longReading(1e12);
  t.diagnostic(`after: refused ${now.refused} of ${now.sent}, furthest ${Math.round(now.furthest)} ms, level ${now.mouthLevel?.toFixed(3)}, vowel ${now.mouthVowel} (said ${now.expected}), voice frames ${now.voiceFrames}/30; `
    + `before: refused ${before.refused} of ${before.sent}, furthest ${Math.round(before.furthest)} ms, level ${before.mouthLevel}, vowel ${before.mouthVowel}, voice frames ${before.voiceFrames}/30`);
  assert.ok(before.refused > 0, 'before: cues over 60 s ahead were refused');
  assert.equal(before.mouthLevel, null, 'before: no loudness at 150 s');
  assert.equal(before.mouthVowel, null, 'before: no vowel at 150 s');
});

// ---------------------------------------------------------------- a feed pause through the real output and player

const bailian: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'bailian', apiHost: 'https://synthetic.invalid', region: 'synthetic', apiKey: 'k' };
const wire = (samples: Float32Array) => { const bytes = Buffer.alloc(samples.length * 2); samples.forEach((x, n) => bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), n * 2)); return bytes.toString('base64'); };

/** The real VoiceOutput and StreamingVoicePlayer on the fake device; the device's sources say which part of the sound plays when. */
function pausedReading(t: TestContext) {
  const w = world(t, { deviceStartMs: 0 });
  type Source = { buffer: { duration: number } | null; startAt: number; stopped: number; offset?: number };
  const buffers: unknown[] = [];
  let ctx: { currentTime: number; sources: Source[] } | null = null;
  const createContext = () => {
    const c = w.createContext() as unknown as { currentTime: number; sources: Source[]; createBuffer: (...a: number[]) => unknown; createBufferSource: () => Source & { start: (at: number, offset?: number) => void } };
    const buffer = c.createBuffer.bind(c), source = c.createBufferSource.bind(c);
    c.createBuffer = (...a: number[]) => { const b = buffer(...a); buffers.push(b); return b; };
    c.createBufferSource = () => { const s = source(); const start = s.start.bind(s); s.start = (at: number, offset = 0) => { s.offset = offset; start(at); }; return s; };
    ctx = c; return c as unknown as AudioContext;
  };
  const audio = new SharedAudioOutput({ createContext, now: w.now, timers: w.timers, visibility: null });
  audio.warm();
  let listener: ((event: VoiceOutputEvent) => void) | null = null, ids = 0;
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  const requests: string[] = [], faces: { cue: SpeechFaceCue; at: number }[] = [];
  const mouth = new VoiceMouthDrive(), layer = new SpeechFaceStage(() => 0.5);
  let layerAt = w.now();
  const output = new VoiceOutput({
    getTtsConfig: () => bailian, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech(id) { requests.push(id); }, async cancelSpeech() {}, async releaseSpeech() {},
      async beginSpeechPlaybackActivity() { return 'lease'; }, async endSpeechPlaybackActivity() {},
      onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; }, async recordSpeechDiagnostic() {} },
    onSpeaking: () => {}, onError: () => {},
    onSpeechFace: cue => { faces.push({ cue, at: w.now() }); syncLayer(); mouth.cue(cue, w.now() / 1000); layer.cue(cue); },
    createId: () => `v-${++ids}`, audio, now: w.now, timers: w.timers,
    wait: ms => new Promise<void>(resolve => w.timers.set(resolve, ms)),
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }),
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  /** The stage layer's clock follows the test's (it is advanced by frames). */
  function syncLayer() { const dt = (w.now() - layerAt) / 1000; layerAt = w.now(); if (dt > 0) layer.frame(dt, { face: true, head: true, speaking: true, available: ALL }); }
  /** Where in the sound (s) the device plays now, or null between sources: the newest unstopped source covering this moment. */
  function playing(): number | null {
    if (!ctx) return null;
    const now = ctx.currentTime;
    for (let i = ctx.sources.length - 1; i >= 0; i--) {
      const s = ctx.sources[i];
      if (s.stopped || s.startAt < 0 || !s.buffer) continue;
      const length = s.buffer.duration - (s.offset ?? 0);
      if (now >= s.startAt && now < s.startAt + length) return buffers.indexOf(s.buffer) * 0.2 + (s.offset ?? 0) + (now - s.startAt);
    }
    return null;
  }
  async function synthesize(sound: Float32Array) {
    await flush();
    const id = requests.at(-1)!;
    await w.advance(300);
    for (let s = 0, n = 0; s < sound.length; s += 4800, n++) listener?.({ id, type: 'audio', data: wire(sound.subarray(s, s + 4800)), format: 'pcm_s16le', sampleRate: 24000, channels: 1, ...(n === 0 ? { firstAudioMs: 300 } : {}) } as VoiceOutputEvent);
    await w.advance(1);
    listener?.({ id, type: 'done', firstAudioMs: 300, audioBytes: sound.length * 2 } as TtsStreamEvent & { id: string } as VoiceOutputEvent);
    await w.advance(1);
  }
  return { w, output, voice, faces, mouth, layer, synthesize, playing, syncLayer };
}

test('a 3 s feed pause mid-sentence: after it her mouth reads the vowel the sound plays then; during it nothing ahead is mouthed; it is no end', LIMIT, async t => {
  const h = pausedReading(t);
  const { audio, at } = speech(3);
  void h.output.speak('一。', h.voice, { replyId: 'r-1', segmentIndex: 0 });
  await h.synthesize(audio);
  // Play until 1.5 s of the sound has been heard, then a snack.
  while ((h.playing() ?? 0) < 1.5) await h.w.advance(10);
  h.output.pause();
  const pausedAt = h.w.now();
  const holds = h.faces.filter(f => f.cue.kind === 'hold');
  assert.equal(holds.length, 1, 'the pause tells her mouth and face once');
  // During the pause: nothing of the rest of the sentence is in the mouth's or the layer's tracks, and the mouth stays shut.
  let ahead = 0, opened = 0, samples = 0;
  for (let n = 0; n < 28; n++) {
    await h.w.advance(100); h.syncLayer();
    const now = h.w.now() / 1000;
    samples++;
    if (mouthLevels(h.mouth).at(now) !== null || mouthVowels(h.mouth).find(now) >= 0 || layerLevels(h.layer).at(h.layer.clock) !== null) ahead++;
    if (h.mouth.frame(0.1, now, false) > 0.01) opened++;
  }
  t.diagnostic(`during the pause: ${ahead} of ${samples} moments had later data waiting; mouth open in ${opened}`);
  assert.equal(ahead, 0, `during the pause no later part of the sentence is waiting to be mouthed (${ahead} of ${samples} moments)`);
  assert.equal(opened, 0, 'her mouth stays shut while she eats');
  await h.w.advance(3000 - (h.w.now() - pausedAt));
  h.output.resume();
  assert.equal(h.faces.some(f => f.cue.kind === 'stop'), false, 'the sentence was never ended');
  assert.equal(h.layer.getState().turn, 'r-1', 'the stage layer still has the turn');
  // After it: every 30 ms while the sound plays, the vowel the mouth holds for this moment is the one being played.
  let compared = 0, same = 0, levelled = 0, levelChecked = 0;
  const levels = rmsLevels(audio, 960);
  for (let n = 0; n < 120; n++) {
    await h.w.advance(30);
    const pos = h.playing(), now = h.w.now() / 1000;
    if (pos === null || pos < 1.7) continue;
    const said = at(pos);
    if (said) { compared++; if (vowelAt(mouthVowels(h.mouth), now) === said) same++; }
    const level = mouthLevels(h.mouth).at(now);
    levelChecked++; if (level !== null && Math.abs(level - levels[Math.floor(pos / 0.04)]) < 0.02) levelled++;
  }
  t.diagnostic(`after the pause: vowel right ${same} of ${compared}, loudness right ${levelled} of ${levelChecked}`);
  assert.ok(compared >= 40, `enough moments compared (${compared})`);
  assert.ok(same / compared >= 0.75, `the mouth's vowel is the one being played (${same} of ${compared})`);
  assert.ok(levelled / levelChecked >= 0.9, `the mouth's loudness is the one being played (${levelled} of ${levelChecked})`);
});

test('a stop drops what the timeline still held: nothing of a long cut reading comes out later', LIMIT, () => {
  const c = clockWorld();
  const out: SpeechFaceCue[] = [];
  const sender = new SpeechFaceSender({ now: c.now, timers: () => c.timers, emit: cue => out.push(cue) });
  // 60 s of levels scheduled at once (a fast network): only the first 20 s go out now.
  for (let k = 0; k < 60; k++) sender.chunk('v', 'r-9#0', { aheadMs: 300 + k * 1000, stepMs: 40, levels: new Array(25).fill(0.2) });
  const first = out.length;
  assert.ok(first > 15 && first < 25, `only what plays within the horizon goes out (${first} of 60)`);
  c.advanceTo(5_000);
  assert.ok(out.length > first, 'more comes out as the reading plays');
  sender.cut();
  const atStop = out.length;
  c.advanceTo(120_000);
  assert.equal(out.length, atStop, 'after the stop nothing that was held comes out');
  assert.equal(c.pending(), 0, 'and no timer is left');
});

test('a stop through the voice output drops the held data of a long reading', LIMIT, async t => {
  const h = pausedReading(t);
  const sound = new Float32Array(RATE * 40).map((_, i) => 0.2 * Math.sin(i / 7));
  void h.output.speak('一。', h.voice, { replyId: 'r-2', segmentIndex: 0 });
  await h.synthesize(sound);
  await h.w.advance(1000);
  const levelsNow = () => h.faces.filter(f => f.cue.kind === 'levels').length;
  const before = levelsNow();
  assert.ok(before < 200, `the reading's levels are not all out yet (${before} of 200 chunks)`);
  h.output.stop();
  const stopAt = h.faces.length;
  await h.w.advance(25_000);
  assert.deepEqual(h.faces.slice(stopAt).filter(f => f.cue.kind !== 'stop').map(f => f.cue.kind), [], 'nothing of the cut reading after its stop');
});

// ---------------------------------------------------------------- the pieces

test('CueTimeline: a short reading goes out cue for cue as before; a far one waits for its time', () => {
  const tl = new CueTimeline();
  const cue = { kind: 'levels' as const, key: 'r#0', aheadMs: 120, stepMs: 40, levels: [0.1, 0.2] };
  assert.deepEqual(tl.add(cue, 1000), [cue]);
  const frames = { kind: 'vowels' as const, key: 'r#0', aheadMs: 140, stepMs: 20, frames: [1, 0, 0, 0, 0, 0, 1] };
  assert.deepEqual(tl.add(frames, 1000), [frames]);
  const far = { ...cue, aheadMs: 30_000 };
  assert.deepEqual(tl.add(far, 1000), [], 'over the horizon: kept');
  assert.equal(tl.nextAt, 1000 + 30_000 - FACE_TIMELINE.horizonMs);
  const out = tl.due(11_000);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind === 'levels' && out[0].aheadMs, 20_000);
});

test('CueTimeline: a hold keeps back everything from the cut (a run across it from the sample holding it); a resume moves it by the shift', () => {
  const tl = new CueTimeline();
  tl.add({ kind: 'levels', key: 'r#0', aheadMs: 0, stepMs: 40, levels: [1, 2, 3, 4, 5].map(x => x / 10) }, 0); // 0..200 ms
  tl.add({ kind: 'levels', key: 'r#0', aheadMs: 200, stepMs: 40, levels: [0.6, 0.7] }, 0); // 200..280 ms
  const hold = tl.hold(90, 10); // cut at 100 ms
  assert.deepEqual(hold, { kind: 'hold', aheadMs: 90 });
  assert.equal(tl.hold(10, 20), null, 'one hold at a time');
  assert.deepEqual(tl.due(50), [], 'nothing goes out while held');
  const back = tl.resume(3_000, 50)!;
  assert.equal(back.cut, 100);
  assert.equal(back.shift, 2_950, 'the cut is heard 50 ms after the resume');
  assert.deepEqual(back.cues.map(c => c.kind === 'levels' ? [c.aheadMs, c.levels] : null), [
    [80 + 2_950 - 3_000 + 0, [0.3, 0.4, 0.5]], // the sample holding the cut (80..120 ms) again, then the rest of that run
    [200 + 2_950 - 3_000, [0.6, 0.7]],
  ]);
  assert.equal(tl.resume(4_000), null, 'nothing to resume twice');
  // Without the player's word the pause's length is the shift.
  const t2 = new CueTimeline();
  t2.add({ kind: 'levels', key: 'r#0', aheadMs: 500, stepMs: 40, levels: [0.5] }, 0);
  t2.hold(0, 100);
  assert.equal(t2.resume(1_100)!.shift, 1_000);
});

test('VowelFeed.retime / VoiceVowels: frames still held by the reader come out at their moved time, and a pause does not make them stale', () => {
  let clock = 0;
  const { audio } = speech(1);
  const plain = new VowelFeed({ now: () => clock });
  plain.use('v', RATE);
  const moved = new VowelFeed({ now: () => clock });
  moved.use('v', RATE);
  const first = audio.subarray(0, RATE * 0.6), rest = audio.subarray(RATE * 0.6, RATE * 1.2);
  plain.push('k#0', first, 100); moved.push('k#0', first, 100);
  plain.push('k#0', rest, 700); moved.push('k#0', rest, 700);
  moved.retime(400, 2_000); // from 400 ms on the sound plays 2 s later
  const a = plain.end(), b = moved.end();
  const timesA = a.flatMap(run => Array.from({ length: run.frames.length / 7 }, (_, i) => run.aheadMs + i * 20));
  const timesB = b.flatMap(run => Array.from({ length: run.frames.length / 7 }, (_, i) => run.aheadMs + i * 20));
  assert.equal(timesA.length, timesB.length);
  timesA.forEach((time, i) => assert.ok(Math.abs(timesB[i] - (time >= 400 ? time + 2_000 : time)) < 1e-6, `frame ${i}: ${time} -> ${timesB[i]}`));
  // VoiceVowels: frozen during a pause, its tail is timed as of the pause, then retimed.
  clock = 0;
  const vowels = new VoiceVowels(() => clock);
  vowels.chunk('v', 'k#1', first, 100);
  vowels.chunk('v', 'k#1', rest, 700);
  clock = 300; vowels.freeze();
  clock = 3_300; // three seconds into the pause the sentence's synthesis completes
  const tail = vowels.end();
  const frames = tail.reduce((n, cue) => n + (cue.kind === 'vowels' ? cue.frames.length / 7 : 0), 0);
  assert.ok(frames >= 8, `the held-back tail is not dropped as stale (${frames} frames)`);
  const firstAt = tail[0].kind === 'vowels' ? clock + tail[0].aheadMs : NaN;
  assert.ok(Math.abs(firstAt - (100 + 1200 - frames * 20)) < 25, `timed on the old schedule, for the timeline to move (${firstAt})`);
});

test('the hold cue: checked like the others; on stage it reaches every window', async () => {
  assert.deepEqual(sanitizeSpeechFaceCue({ kind: 'hold', aheadMs: 80 }), { kind: 'hold', aheadMs: 80 });
  assert.equal(sanitizeSpeechFaceCue({ kind: 'hold', aheadMs: 1e9 }), null);
  assert.equal(sanitizeSpeechFaceCue({ kind: 'hold', aheadMs: 'soon' }), null);
  assert.equal(sanitizeSpeechFaceCue({ kind: 'hold', aheadMs: -5000 }), null);
  const w = stageWorld({ replyOwner: new Map([['r-a', 'vrm-a']]) });
  const main = await w.enter(), a = await w.bringOut('vrm-a'), b = await w.bringOut('pmx-b');
  assert.equal(w.stage.speechFace({ kind: 'hold', aheadMs: 60 }), true);
  for (const win of [main, a, b]) assert.deepEqual((win.of(UNBOUND_EVENTS.speechFace) as { kind: string }[]).map(c => c.kind), ['hold'], 'every window\'s mouth forgets what was ahead');
  w.host.exit(); w.host.quit();
});

test('LevelTrack.dropFrom / the stage layer: a hold forgets the levels from the cut and the voiced accents planned on them, and keeps the turn', () => {
  const track = new LevelTrack(16);
  track.add('r#0', 0, 0.04, [0.1, 0.2, 0.3, 0.4]);
  track.add('r#1', 0.16, 0.04, [0.5, 0.6]);
  track.dropFrom(0.08);
  assert.equal(track.length, 2);
  assert.ok(Math.abs(track.lastAt - 0.08) < 1e-9);
  assert.equal(track.at(0.1), null);
  assert.ok(Math.abs(track.at(0.05)! - 0.2) < 1e-6);
  const layer = new SpeechFaceStage(() => 0.01);
  layer.setContext({ values: { D: 80, N: 85, O: 70, E: 50, C: 50 }, baseline: { D: 50, N: 50, O: 50, E: 50, C: 50 },
    dispositions: { lively: 100, restrained: 0, volatile: 100, shy: 100, clingy: 100 } }); // she accents as often as she ever would
  layer.cue({ kind: 'levels', key: 'r-5#0', aheadMs: 0, stepMs: 40, levels: new Array(150).fill(0).map((_, i) => 0.15 + 0.55 * Math.abs(Math.sin(Math.PI * 4.6 * i * 0.04))) });
  layer.cue({ kind: 'start', key: 'r-5#0', text: '真的吗？太好了！我真的好开心呀！', voiced: true });
  for (let i = 0; i < 5; i++) layer.frame(0.02, { face: true, head: true, speaking: true, available: ALL });
  const pending = () => (layer as unknown as { pending: { startAt: number; voiced: boolean }[] }).pending;
  const cut = layer.clock + 0.1;
  const planned = pending().filter(p => p.voiced && p.startAt >= cut).length;
  assert.ok(planned > 0, `an accent was planned on a later loud point (${planned})`);
  layer.cue({ kind: 'hold', aheadMs: 100 });
  assert.equal(layerLevels(layer).at(layer.clock + 0.2), null, 'nothing after the cut');
  assert.notEqual(layerLevels(layer).at(layer.clock), null, 'what plays before it stays');
  assert.equal(layer.getState().turn, 'r-5', 'the turn stays');
  assert.equal(pending().some(p => p.voiced && p.startAt >= cut - 1e-9), false, 'no voiced accent waits on the old time');
  assert.equal(layer.ledger.filter(r => r.reason === 'hold').length, planned, 'each is recorded as dropped by the hold');
});
