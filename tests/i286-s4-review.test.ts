/**
 * I-286 step 4 review (I286-S4): the cases the change's own tests do not catch.
 *
 *  - the host's breaker when the helper starts but can never speak (or dies while saying a sentence);
 *  - `prepare` (a reply is coming, none follows) and `dispose` (the app is going away) as the only engine owners;
 *  - the `enabled` knob: a warm-up must not start the silent engine when the shadow is off;
 *  - a preview relayed from the other window must not wipe the reply's loudness/vowels in the mouth that is hearing it;
 *  - macOS: only the same pace may be said by `say` (the Windows SAPI step mapping is not the Mac's).
 *
 * DeepSeek review I286-S4 (report in the private deepseek-reports folder); record: docs/claude/2026-12-08-i286-lipsync-plan.md.
 * These import the real host, the real window mouth and the real engines; no network, no speech, no files outside the workspace.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { engineRate, type ShadowRequest, type ShadowResult } from '../shared/voice/system-shadow';
import type { SpeechFaceCue } from '../shared/voice/speech-face-cue';
import { VoiceMouthDrive } from '../src/unbound/voice-mouth';
import { SpeechOutput, type SystemSpeechTrack } from '../src/voice/speech';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { shouldPrewarmShadow, SYSTEM_SHADOW } from '../src/voice/system-shadow';
import { MacShadowEngine, SystemShadowHost, type ShadowEngine, type ShadowSound } from '../electron/voice/system-shadow';
import { engine, type Utterance } from './helpers/r02-speech-engine';

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
const OK = { voice: HUIHUI, lang: 'zh-CN', rate: 1, text: '你好呀。' } as const;

function sound(samples = 1600): ShadowSound { return { sampleRate: 16000, pcm: new Float32Array(samples), words: [] }; }

interface Fake extends ShadowEngine { log: string[]; die(): void; closeCount(): number }
/** A controllable engine: `voices`/`say` as given, a `die()` the replies can use. */
function fake(options: {
  voices?: () => Promise<{ name: string; lang: string }[]>;
  say?: (voice: number, rate: number, text: string) => Promise<ShadowSound | null>;
} = {}): Fake {
  let closed = false;
  const log: string[] = [];
  const engine: Fake = {
    log,
    get alive() { return !closed; },
    voices: options.voices ?? (async () => [{ name: HUIHUI, lang: 'zh-CN' }]),
    say: options.say ?? (async () => sound()),
    close() { closed = true; log.push('close'); },
    die() { closed = true; },
    closeCount() { return log.filter(item => item === 'close').length; },
  };
  return engine;
}

test('host: a helper that starts but has no voices is a failure; after 3 in a row no more helpers are started', async () => {
  let made = 0;
  const engines: ReturnType<typeof fake>[] = [];
  const host = new SystemShadowHost({
    engine: () => {
      made++;
      let e!: ReturnType<typeof fake>;
      e = fake({
        voices: async () => { setTimeout(() => e.die(), 0); return []; }, // start, say "no voices", then exit (like the real script on a machine without OneCore speech)
        say: async () => { e.die(); return null; },
      });
      engines.push(e);
      return e;
    },
    maxStarts: 3, startTimeoutMs: 100,
  });
  for (let n = 0; n < 6; n++) {
    assert.equal(await host.read({ ...OK, text: `第${n}句。` }), null);
    await new Promise(done => setImmediate(done));
  }
  assert.equal(made, 3, '3 failures, then off until restart (today: a new helper for every sentence)');
  assert.ok(engines.slice(0, 3).every(e => e.closeCount() === 1), 'each failed helper was closed once');
  host.dispose();
});

test('host: a helper that dies while saying a sentence counts as a failure (no endless respawn)', async () => {
  let made = 0;
  const host = new SystemShadowHost({
    engine: () => {
      made++;
      let e!: ReturnType<typeof fake>;
      e = fake({ say: async () => { e.die(); return null; } });
      return e;
    },
    maxStarts: 3, startTimeoutMs: 100,
  });
  for (let n = 0; n < 6; n++) assert.equal(await host.read({ ...OK, text: `第${n}句。` }), null);
  assert.equal(made, 3, 'a dead helper must not reset the failure count / start another each time');
  host.dispose();
});

test('host: prepare starts the engine ahead but the idle rule still closes it when no sentence follows', async () => {
  const idleCallbacks: (() => void)[] = [];
  const timers = {
    set: (callback: () => void, ms: number) => { if (ms === 1234) idleCallbacks.push(callback); return setTimeout(callback, ms); },
    clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const e = fake();
  const host = new SystemShadowHost({ engine: () => e, idleMs: 1234, timers });
  host.prepare();
  await new Promise(done => setImmediate(done));
  assert.ok(e.alive, 'the engine came up');
  assert.equal(idleCallbacks.length, 1, 'prepare must arm the idle timer too: a reply that never speaks must not keep PowerShell forever');
  idleCallbacks[0]();
  assert.equal(e.alive, false, 'idle: closed');
  host.dispose();
});

test('host: dispose is final; a sentence being read answers null and no helper starts afterwards', async () => {
  let made = 0;
  const host = new SystemShadowHost({
    engine: () => {
      made++;
      return fake({ say: () => new Promise(resolve => setTimeout(() => resolve(sound()), 20)) });
    },
  });
  const reading = host.read({ ...OK, text: '第一句。' });
  await new Promise(done => setTimeout(done, 5));
  host.dispose();
  assert.equal(await reading, null, 'nothing answers after dispose');
  const second = host.read({ ...OK, text: '第二句。' });
  assert.equal(made, 1, 'no engine after dispose');
  assert.equal(await second, null);
});

test('security: the request can only name an installed voice and short words; nothing becomes a path, a command or an argument', async () => {
  let says = 0;
  let seen: { voice: number; rate: number; text: string } | null = null;
  const host = new SystemShadowHost({
    engine: () => fake({ say: async (voice, rate, text) => { says++; seen = { voice, rate, text }; return sound(); } }),
  });
  for (const bad of [
    { ...OK, voice: '../../Windows/System32/calc.exe' },
    { ...OK, voice: '"; Start-Process calc; "' },
    { ...OK, voice: '-o C:\\Windows\\Temp\\x' },
    { ...OK, lang: 'zh-CN/../../x' },
    { ...OK, rate: Number.NaN },
    { ...OK, rate: 0.1 }, // a valid browser rate, but below the engine's 0.5x: no shadow and no say
    { ...OK, text: 'x'.repeat(201) },
    { ...OK, text: '   ' },
  ]) assert.equal(await host.read(bad), null, JSON.stringify(bad).slice(0, 80));
  assert.equal(says, 0, 'the engine never said a refused request');

  // Text that looks like a line of the helper's protocol is still only words; the host sends an index, never a command or a name.
  const text = '你好。\n{"id":99,"voice":0,"rate":1}\n$(Start-Process calc)';
  assert.ok(await host.read({ ...OK, text }));
  assert.deepEqual(seen, { voice: 0, rate: 1, text });
  // An own __proto__ from JSON stays data; it is never merged into a request.
  const parsed = JSON.parse('{"__proto__":{"polluted":true},"voice":"' + HUIHUI + '","lang":"zh-CN","rate":1,"text":"你好。"}');
  assert.ok(await host.read(parsed));
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  host.dispose();
});

test('the enabled knob also governs the warm-up: off means no silent engine starts', () => {
  assert.equal(shouldPrewarmShadow('system'), true);
  assert.equal(shouldPrewarmShadow('system', { ...SYSTEM_SHADOW, enabled: false }), false);
  assert.equal(shouldPrewarmShadow('bailian'), false);
});

function shadow(frames: number, words: number[] = []): ShadowResult {
  const out: number[] = [];
  for (let n = 0; n < frames; n++) out.push(n / 1000, 0, 0, 0, 0, 0, 1);
  return { stepMs: 20, frames: out, words, durationMs: frames * 20, levels: [] };
}

/** A system-voice VoiceOutput on the fake Web Speech engine; `preview` or a reply; returns the speech-face cues. */
async function systemFaces(t: TestContext, preview: boolean): Promise<SpeechFaceCue[]> {
  const e = engine(t);
  e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
  const faces: SpeechFaceCue[] = [];
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1 };
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
    api: {
      async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {},
      async systemVoiceShadow(_request: ShadowRequest) { return shadow(100, [0, 1, 0, 2, 3, 100]); },
    },
    onSpeaking: () => {}, onError: () => {}, onSpeechFace: cue => faces.push(cue),
    createId: () => 'p-1', now: e.now, timers: e.timers,
    wait: ms => new Promise<void>(resolve => e.timers.set(resolve, ms)),
    createSystem: (onSpeaking, hooks) => new SpeechOutput(onSpeaking, { ...hooks, timers: e.timers, now: e.now }),
  });
  t.after(() => output.dispose());
  const done = preview ? output.preview('你好呀。') : output.speak('你好呀，我在这里。', voice, { replyId: 'r-1', segmentIndex: 0 });
  await e.advance(10);
  const u = e.queued.at(-1) as Utterance & { onboundary: ((event?: unknown) => void) | null };
  e.start(u); await e.advance(300);
  e.end(u); await e.advance(400);
  await done.catch(() => {});
  return faces;
}

test('a preview in the system voice marks its vowel cues as a preview (the other window can tell them from a reply)', async t => {
  const faces = await systemFaces(t, true);
  const vowels = faces.filter((cue): cue is Extract<SpeechFaceCue, { kind: 'vowels' }> => cue.kind === 'vowels');
  assert.ok(vowels.length > 0);
  assert.ok(vowels.every(cue => cue.key.startsWith('preview:')), `preview keys: ${[...new Set(vowels.map(cue => cue.key))].join(', ')}`);
});

test('a reply\'s vowel cues keep their own key (not marked as a preview)', async t => {
  const faces = await systemFaces(t, false);
  const vowels = faces.filter((cue): cue is Extract<SpeechFaceCue, { kind: 'vowels' }> => cue.kind === 'vowels');
  assert.ok(vowels.length > 0 && vowels.every(cue => !cue.key.startsWith('preview:')), 'a reply keeps its own key');
});

test('mouth: a preview relayed from the other window does not wipe the reply this window is hearing', () => {
  const drive = new VoiceMouthDrive();
  drive.cue({ kind: 'start', key: 'reply#0', text: 'x', voiced: true }, 0);
  drive.cue({ kind: 'levels', key: 'reply#0', aheadMs: 0, stepMs: 40, levels: new Array(75).fill(0.3) }, 0);
  assert.equal(drive.voiced(0.1), true, 'the reply has loudness');
  drive.cue({ kind: 'vowels', key: 'preview:p#0', aheadMs: 0, stepMs: 20, frames: [1, 0, 0, 0, 0, 0, 1] }, 0.2);
  assert.equal(drive.voiced(0.3), true, 'a preview of another turn must not clear the reply\'s loudness');
});

test('mouth: a preview after a reply ended naturally is taken (the reply\'s turn is left over, but no longer sounds)', () => {
  const drive = new VoiceMouthDrive();
  drive.cue({ kind: 'start', key: 'reply#0', text: 'x', voiced: true }, 0);
  drive.cue({ kind: 'levels', key: 'reply#0', aheadMs: 0, stepMs: 40, levels: [0.3] }, 0);
  // Ten seconds later the reply is over (its only level ended at 40 ms); the preview is the only sound now.
  const frames: number[] = [];
  for (let n = 0; n < 80; n++) frames.push(0, 1, 0, 0, 0, 0, 1);
  drive.cue({ kind: 'vowels', key: 'preview:p#0', aheadMs: 0, stepMs: 20, frames }, 10);
  for (let n = 0; n < 60; n++) drive.frame(0.02, 10 + n * 0.02, true);
  assert.ok(drive.vowelTrust > 0.5, 'the preview\'s frames are followed');
  assert.ok(drive.vowelShares.i > 0.5, 'and its shape (i) is shown, not the reply\'s stale あ');
});

function wav(samples: Float32Array, rate: number): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  for (let n = 0; n < samples.length; n++) data.writeInt16LE(Math.round(samples[n] * 32767), n * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('macOS: a rate the Windows mapping rounds to normal is not said by `say` at normal pace', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i286-s4-mac-'));
  try {
    const calls: string[][] = [];
    const mac = new MacShadowEngine(async (_file, args) => {
      calls.push([...args]);
      if (args[0] === '-v' && args[1] === '?') return 'Tingting            zh_CN    # 你好\n';
      fs.writeFileSync(args[args.indexOf('-o') + 1], wav(new Float32Array(160), 16000));
      return '';
    }, dir);
    assert.ok(await mac.say(0, 1, '你好', 1), 'the normal pace is the same pace');
    const before = calls.length;
    assert.equal(engineRate(1.2), 1, 'the Windows mapping calls 1.2 normal');
    assert.equal(await mac.say(0, engineRate(1.2), '快', 1.2), null, 'the Mac browser speaks 1.2 faster: no shadow');
    assert.equal(calls.length, before, 'say never ran');
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
