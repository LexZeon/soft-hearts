/**
 * DeepSeek review c602 (2026-12-19) on Codex T-1529's audition mouth, docs/claude/2026-12-19-audition-mouth-and-stale-start.md:
 *  - stopping a cloud or system audition sent no stop to her mouth, so the lips kept moving on its stale loudness;
 *  - an audition whose `begin` came while a reply still had a short tail was never followed after the reply ended.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import type { SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { UnboundMouth } from '../src/unbound/mouth';
import { VoiceMouthDrive } from '../src/unbound/voice-mouth/index';

type Callbacks = { onSpeaking(v: boolean): void; onState(s: unknown): void; onError(m: string): void; onMark?(m: unknown): void; onLevels?(l: unknown): void };

async function cloudAudition() {
  let now = 0;
  const influences = [0, 0, 0, 0, 0];
  const mouth = new UnboundMouth(influences, 0, {}, { clock: () => now / 1000, seed: 1 });
  const cues: SpeechFaceCue[] = [];
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian', apiKey: 'k', apiHost: 'https://example.com', voice: 'v', model: 'm' } as TtsConfig;
  const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true };
  const players: FakePlayer[] = [];
  class FakePlayer {
    private finish!: () => void;
    readonly finished = new Promise<void>(resolve => { this.finish = resolve; });
    constructor(readonly callbacks: Callbacks) { players.push(this); }
    async begin(): Promise<void> {}
    async accept(): Promise<void> {}
    async acceptSamples(): Promise<void> {}
    dispose(): void { this.finish(); }
    stop(): void { this.finish(); }
  }
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: () => () => {} },
    onSpeaking: active => mouth.speaking(active), onError: () => {},
    onSpeechFace: cue => { cues.push(cue); mouth.voiceCue(cue); },
    now: () => now, createId: () => 'p-1',
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {}, dispose() {} }),
    createPlayer: callbacks => new FakePlayer(callbacks as Callbacks),
  });
  const play = output.preview('你好呀。');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(players.length, 1);
  const draw = (seconds: number) => {
    const opens: number[] = [];
    for (let i = 0; i < Math.round(seconds * 60); i++) { now += 1000 / 60; mouth.restore(); mouth.apply(1 / 60); opens.push(mouth.open); }
    return opens;
  };
  return { output, players, cues, mouth, draw, play };
}

test('a stopped cloud audition does not leave her lips moving on its stale loudness', async () => {
  const { output, players, cues, draw, play } = await cloudAudition();
  players[0]!.callbacks.onLevels?.({ tag: 0, aheadMs: 100, stepMs: 40, levels: Array.from({ length: 25 }, (_, i) => (i % 4 < 2 ? 0.8 : 0.1)) });
  players[0]!.callbacks.onSpeaking?.(true);
  assert.ok(cues.some(c => c.kind === 'begin'), 'the audition announced its beginning');
  assert.ok(Math.max(...draw(0.3)) > 0.2, 'while the audition plays its loudness opens the lips');
  output.stop();
  assert.ok(cues.some(c => c.kind === 'stop' && c.key?.startsWith('preview:')), 'the stop names the audition by its key');
  const after = draw(0.5);
  const settled = after.slice(18); // the lips ease shut within a third of a second
  assert.ok(Math.max(...settled) < 0.01, `the stopped audition's stale loudness still moves her lips: ${Math.max(...settled).toFixed(2)}`);
  await play.catch(() => {});
  output.dispose();
});

const tone = (key: string, ms: number) => ({
  kind: 'levels' as const, key, aheadMs: 0, stepMs: 40,
  levels: Array.from({ length: Math.round(ms / 40) }, (_, n) => (n % 6 < 3 ? 0.25 : 0.04)),
});
const reply = (drive: VoiceMouthDrive) => {
  drive.cue({ kind: 'start', key: 'r1#0', text: 'x', voiced: true }, 0);
  drive.cue({ kind: 'levels', key: 'r1#0', aheadMs: 0, stepMs: 40, levels: new Array(25).fill(0.5) }, 0); // ends at 1.0 s
};
const follow = (drive: VoiceMouthDrive, from: number, seconds = 1.2) => {
  let max = 0;
  for (let i = 0; i < seconds / 0.02; i++) max = Math.max(max, drive.frame(0.02, from + i * 0.02, true));
  return max;
};

test('an audition beginning 10 ms before a reply ends is followed once the reply has ended', () => {
  const drive = new VoiceMouthDrive();
  reply(drive);
  drive.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.99);
  drive.cue(tone('preview:p1#0', 1200), 0.99);
  assert.ok(follow(drive, 1.0) > 0.5, 'the lips follow the audition after the reply ended');
});

test('while the reply still sounds it stays protected: the audition waits for its end', () => {
  const drive = new VoiceMouthDrive();
  reply(drive);
  drive.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.5);
  drive.cue(tone('preview:p1#0', 1200), 0.5);
  // the reply's own loudness (a steady 0.5) still shapes the lips before 1.0 s: no syllable gaps of the audition yet
  let min = 1;
  for (let i = 0; i < 12; i++) min = Math.min(min, drive.frame(0.02, 0.6 + i * 0.02, true));
  assert.ok(min > 0.3, `the reply's lips are not taken: ${min}`);
  assert.ok(follow(drive, 1.0) > 0.5, 'then the audition takes over');
});

test('an audition rejected at begin with no loudness moves on the beat once the reply ended; zero loudness stays shut', () => {
  const beat = new VoiceMouthDrive();
  reply(beat);
  beat.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.99);
  assert.ok(follow(beat, 2.5, 0.6) > 0.2, 'the beat');
  assert.equal(beat.source, 'beat');
  const shut = new VoiceMouthDrive();
  reply(shut);
  shut.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.99);
  shut.cue({ kind: 'levels', key: 'preview:p1#0', aheadMs: 0, stepMs: 40, levels: new Array(30).fill(0) }, 0.99);
  assert.ok(follow(shut, 1.0) < 0.01, 'explicit silence stays shut');
});

test('a pending audition is dropped when its own stop comes, or a newer reply starts', () => {
  const stopped = new VoiceMouthDrive();
  reply(stopped);
  stopped.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.99);
  stopped.cue(tone('preview:p1#0', 1200), 0.99);
  stopped.cue({ kind: 'stop', key: 'preview:p1#0' }, 0.995);
  follow(stopped, 1.0, 0.1); follow(stopped, 2.5, 0.1);
  assert.equal(stopped.source, 'beat', 'a stopped audition is never taken up late');
  const drive = new VoiceMouthDrive();
  reply(drive);
  drive.cue({ kind: 'begin', key: 'preview:p1#0' }, 0.99);
  drive.cue(tone('preview:p1#0', 1200), 0.99);
  drive.cue({ kind: 'start', key: 'r2#0', text: 'y', voiced: true }, 1.05);
  drive.cue({ kind: 'levels', key: 'r2#0', aheadMs: 0, stepMs: 40, levels: new Array(10).fill(0.5) }, 1.05);
  let min = 1;
  for (let i = 0; i < 15; i++) min = Math.min(min, drive.frame(0.02, 1.1 + i * 0.02, true));
  assert.ok(min > 0.3, 'the newer reply keeps its own lips');
});

test('a late unkeyed stop of some reply still does not shut an audition', () => {
  const drive = new VoiceMouthDrive();
  drive.cue({ kind: 'begin', key: 'preview:p1#0' }, 0);
  drive.cue(tone('preview:p1#0', 1200), 0);
  drive.cue({ kind: 'stop' }, 0.1);
  assert.ok(follow(drive, 0.2, 0.6) > 0.5);
});
