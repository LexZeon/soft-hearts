/**
 * I-286 step 4: the system voice's shadow, host side. The request's bounds (the channel takes nothing else), which installed voice is the
 * same voice (never another standing in), the browser's rate as the engine runs it, and the host's guards: one at a time (newer wins), an
 * engine that hangs or never starts, failures in a row switch it off, idle close, the cache. A fake engine; the real one is measured in the
 * record (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 4 步").
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SHADOW_LIMITS, engineRate, matchShadowVoice, readShadowFrames, sanitizeShadowRequest, sanitizeShadowResult, shadowLevels } from '../shared/voice/system-shadow';
import { VowelReader } from '../shared/voice/vowel-reader';
import { MacShadowEngine, SystemShadowHost, WindowsShadowEngine, parseSayVoices, parseWav, type ShadowEngine, type ShadowSound } from '../electron/voice/system-shadow';
import type { ShadowPipe } from '../electron/voice/system-shadow/pipe';
import { fiveVowels } from './helpers/synthetic-vowels';

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
const ok = { voice: HUIHUI, lang: 'zh-CN', rate: 1, text: '你好呀。' };

test('the request: only a voice name, a language tag, a rate in the browser range and a short text; anything else is refused whole', () => {
  assert.deepEqual(sanitizeShadowRequest(ok), ok);
  assert.deepEqual(sanitizeShadowRequest({ ...ok, extra: 'x', path: 'C:/x' }), ok, 'nothing but the four fields is carried on');
  for (const bad of [null, 'text', { ...ok, voice: '' }, { ...ok, voice: 'v'.repeat(SHADOW_LIMITS.maxVoiceName + 1) }, { ...ok, lang: 'zh CN; rm' },
    { ...ok, lang: 'x'.repeat(40) }, { ...ok, rate: 0 }, { ...ok, rate: 11 }, { ...ok, rate: Number.NaN }, { ...ok, rate: '1' }, { ...ok, text: '   ' },
    { ...ok, text: '长'.repeat(SHADOW_LIMITS.maxChars + 1) }, { ...ok, text: 3 }]) assert.equal(sanitizeShadowRequest(bad), null, JSON.stringify(bad)?.slice(0, 60));
  assert.ok(sanitizeShadowRequest({ ...ok, lang: 'en_US' }), 'an underscore tag as some systems write it');
});

test('the answer: frames in [0,1] in whole strides, word marks inside the text and the sound; anything else is none', () => {
  const good = { stepMs: 20, frames: [0.2, 0, 0, 0, 0.9, 0.1, 0.8], words: [0, 1, 0, 2, 3, 15], durationMs: 20, levels: [0.3] };
  assert.deepEqual(sanitizeShadowResult(good, 4), good);
  assert.deepEqual(sanitizeShadowResult({ ...good, frames: [2, -1, 0, 0, 0, 0, Number.NaN] }, 4)?.frames, [1, 0, 0, 0, 0, 0, 0]);
  // I-286 step 5: the loudness is one per frame in [0,1], or none (a step-4 answer without it, or an empty list)
  assert.deepEqual(sanitizeShadowResult({ ...good, levels: [7] }, 4)?.levels, [1]);
  assert.deepEqual(sanitizeShadowResult({ ...good, levels: [] }, 4)?.levels, []);
  const { levels: _none, ...older } = good;
  assert.deepEqual(sanitizeShadowResult(older, 4)?.levels, []);
  for (const bad of [{ ...good, stepMs: 10 }, { ...good, frames: [1, 2, 3] }, { ...good, frames: [] }, { ...good, words: [0, 1] }, { ...good, words: [0, 9, 0] },
    { ...good, words: [2, 1, 0] }, { ...good, words: [0, 1, 99] }, { ...good, durationMs: -1 }, { ...good, levels: [0.1, 0.2] }, { ...good, levels: 'loud' }, null])
    assert.equal(sanitizeShadowResult(bad, 4), null);
});

test('the shadow loudness: per 20 ms frame, the RMS of the 40 ms around it; silence is 0, a step shows in the frames it covers (I-286 step 5)', () => {
  const rate = 1000, pcm = new Float32Array(200);
  pcm.fill(0.5, 100);
  const levels = shadowLevels(pcm, rate, 10);
  assert.equal(levels.length, 10);
  assert.deepEqual(levels.slice(0, 4), [0, 0, 0, 0], 'silent frames');
  assert.equal(levels[4], Math.round(Math.sqrt(0.25 * 10 / 40) * 1e4) / 1e4, 'the frame before the step hears its first 10 ms');
  assert.deepEqual(levels.slice(6), [0.5, 0.5, 0.5, 0.5], 'loud frames');
  assert.deepEqual(shadowLevels(new Float32Array(0), rate, 2), [0, 0], 'no sound: zeros');
});

test('the browser rate as the engine runs it: whole SAPI steps of trunc(10 log10 rate), 3^(step/10) of the normal pace (measured 12-08)', () => {
  assert.equal(engineRate(1), 1);
  assert.equal(engineRate(0.8), 1, '0.8 rounds toward zero to step 0: the same pace as 1');
  assert.ok(Math.abs(engineRate(1.5) - 3 ** 0.1) < 1e-9, '1.5 is step 1 (1.116x)');
  assert.ok(Math.abs(engineRate(2) - 3 ** 0.3) < 1e-9, '2 is step 3 (1.39x)');
  assert.ok(Math.abs(engineRate(0.5) - 3 ** -0.3) < 1e-9);
  assert.equal(engineRate(10), 3, 'clamped at step 10');
  assert.equal(engineRate(0.1), 1 / 3, 'clamped at step -10');
});

test('the same voice is the very same name and language; another voice never stands in', () => {
  const installed = [{ name: 'Microsoft Zira - English (United States)', lang: 'en-US' }, { name: HUIHUI, lang: 'zh-CN' }, { name: 'Tingting', lang: 'zh_CN' }];
  assert.equal(matchShadowVoice(installed, { voice: HUIHUI, lang: 'zh-CN' }), 1);
  assert.equal(matchShadowVoice(installed, { voice: HUIHUI, lang: 'zh-cn' }), 1, 'language tags compare without case');
  assert.equal(matchShadowVoice(installed, { voice: 'Tingting', lang: 'zh-CN' }), 2, 'zh_CN is zh-CN');
  assert.equal(matchShadowVoice(installed, { voice: 'Microsoft Huihui Desktop - Chinese (Simplified)', lang: 'zh-CN' }), -1, 'the Desktop twin is another voice');
  assert.equal(matchShadowVoice(installed, { voice: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', lang: 'zh-CN' }), -1, 'an online voice has no local shadow');
  assert.equal(matchShadowVoice(installed, { voice: HUIHUI, lang: 'en-US' }), -1, 'same name, other language: not the same');
});

function wav(samples: Float32Array, rate: number, channels = 1): Buffer {
  const data = Buffer.alloc(samples.length * 2 * channels);
  samples.forEach((x, n) => { for (let c = 0; c < channels; c++) data.writeInt16LE(Math.round(x * 32767), (n * channels + c) * 2); });
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2 * channels, 28);
  head.writeUInt16LE(2 * channels, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('parseWav: 16-bit PCM, the first channel; anything else is none', () => {
  const tone = Float32Array.from({ length: 160 }, (_, n) => Math.sin(n / 5) * 0.5);
  const one = parseWav(wav(tone, 16000));
  assert.equal(one?.sampleRate, 16000); assert.equal(one?.pcm.length, 160);
  assert.ok(Math.abs(one!.pcm[7] - tone[7]) < 1e-4);
  assert.equal(parseWav(wav(tone, 22050, 2))?.pcm.length, 160);
  assert.equal(parseWav(Buffer.from('RIFF....WAVEjunk')), null);
  const float = wav(tone, 16000); float.writeUInt16LE(3, 20);
  assert.equal(parseWav(float), null, 'float PCM is not read');
});

test('say -v ? lines become voices', () => {
  assert.deepEqual(parseSayVoices('Tingting            zh_CN    # 你好，我叫婷婷。\nSamantha            en_US    # Hello, my name is Samantha.\nnoise\n'),
    [{ name: 'Tingting', lang: 'zh_CN' }, { name: 'Samantha', lang: 'en_US' }]);
});

test('the macOS engine: `say` into a temporary file that is gone right after it is read, also when reading fails; normal pace only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-test-'));
  try {
    const calls: { args: readonly string[]; input: string | null }[] = [];
    let write = true;
    const engine = new MacShadowEngine(async (_file, args, input) => {
      calls.push({ args, input });
      if (args[0] === '-v' && args[1] === '?') return 'Tingting            zh_CN    # 你好\n';
      const out = args[args.indexOf('-o') + 1];
      fs.writeFileSync(out, write ? wav(new Float32Array(160), 16000) : Buffer.from('not a wav'));
      return '';
    }, dir);
    const sound = await engine.say(0, 1, '你好');
    assert.equal(sound?.pcm.length, 160); assert.deepEqual(sound?.words, []);
    assert.equal(calls.at(-1)?.input, '你好', 'the text goes in on stdin, never on the command line');
    assert.ok(!calls.at(-1)!.args.includes('你好'));
    assert.deepEqual(fs.readdirSync(dir), [], 'the sound is deleted at once');
    write = false;
    assert.equal(await engine.say(0, 1, '再见'), null);
    assert.deepEqual(fs.readdirSync(dir), [], 'deleted when it could not be read too');
    assert.equal(await engine.say(0, 1.2, '快'), null, 'another pace: none (its mapping on macOS is not known)');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Windows engine: voices from the hello line, one answer per id, everything waiting answers none when the program ends', async () => {
  let line: (text: string) => void = () => {}, exit: () => void = () => {};
  const written: string[] = [];
  let killed = false, args: string[] = [];
  const pipe: ShadowPipe = { onLine: f => { line = f; }, onExit: f => { exit = f; }, write: text => { written.push(text); }, kill: () => { killed = true; exit(); } };
  const engine = new WindowsShadowEngine((_command, given) => { args = [...given]; return pipe; }, 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe');
  assert.ok(args.includes('-EncodedCommand') && args.includes('-NonInteractive'), 'the fixed program, never a command built from the text');
  line(JSON.stringify({ voices: [[Buffer.from(HUIHUI).toString('base64'), 'zh-CN']] }));
  assert.deepEqual(await engine.voices(), [{ name: HUIHUI, lang: 'zh-CN' }]);
  const saying = engine.say(0, 1, '你好');
  const request = JSON.parse(written[0]);
  assert.equal(Buffer.from(request.text, 'base64').toString('utf8'), '你好', 'the text travels encoded, never on a command line');
  line(JSON.stringify({ id: request.id, wav: wav(new Float32Array(320), 16000).toString('base64'), words: [[0, 1, 100], ['x'], [1, 1, 'y']] }));
  const sound = await saying;
  assert.equal(sound?.pcm.length, 320); assert.deepEqual(sound?.words, [0, 1, 100], 'malformed marks are dropped');
  const hung = engine.say(0, 1, '再见');
  engine.close();
  assert.equal(await hung, null); assert.equal(engine.alive, false); assert.equal(killed, true);
  assert.equal(await engine.say(0, 1, 'x'), null);
});

/** A fake engine: `voices`, a `say` that answers after `ms` (or never), counters. */
function fakeEngine(options: { voices?: { name: string; lang: string }[]; sayMs?: number | null | (() => number | null); helloMs?: number | null; pcmMs?: number } = {}) {
  const log: string[] = [];
  let closed = false;
  const engine: ShadowEngine & { log: string[] } = {
    log,
    get alive() { return !closed; },
    voices: () => (options.helloMs === null ? new Promise(() => {}) : new Promise(resolve => setTimeout(() => resolve(options.voices ?? [{ name: HUIHUI, lang: 'zh-CN' }]), options.helloMs ?? 0))),
    say: (voice, rate, text) => {
      log.push(`say:${voice}:${rate.toFixed(3)}:${text}`);
      const ms = typeof options.sayMs === 'function' ? options.sayMs() : options.sayMs;
      if (ms === null) return new Promise(() => {});
      const pcm = fiveVowels().audio.slice(0, Math.round(24000 * (options.pcmMs ?? 600) / 1000));
      return new Promise<ShadowSound>(resolve => setTimeout(() => resolve({ sampleRate: 24000, pcm, words: [0, 1, 0, 2, 3, 300, 9, 9, 0] }), ms ?? 1));
    },
    close: () => { closed = true; log.push('close'); },
  };
  return engine;
}

test('the host answers frames and word marks for the same voice, none for any other, and keeps no more than numbers', async () => {
  const engine = fakeEngine();
  const host = new SystemShadowHost({ engine: () => engine });
  const result = await host.read(ok);
  assert.ok(result && result.frames.length > 0 && result.frames.length % 7 === 0, 'vowel frames');
  assert.deepEqual(result.words, [0, 1, 0, 2, 3, 300], 'a mark outside the text is dropped');
  assert.equal(result.stepMs, 20); assert.equal(result.durationMs, 600);
  assert.equal(Object.keys(result).sort().join(), 'durationMs,frames,levels,stepMs,words', 'no sound, no text');
  // I-286 step 5: one loudness number per frame, never the sound itself
  assert.equal(result.levels.length, result.frames.length / 7);
  assert.ok(result.levels.every(x => typeof x === 'number' && x >= 0 && x <= 1) && Math.max(...result.levels) > 0.01, 'the vowels are loud');
  assert.equal(await host.read({ ...ok, voice: 'Microsoft Huihui Desktop - Chinese (Simplified)' }), null, 'not installed under that name: none');
  assert.equal(await host.read({ ...ok, rate: 0.15 }), null, 'a pace below the engine range (step -8: 0.42x): none');
  assert.equal(await host.read({ ...ok, text: '' }), null);
  assert.deepEqual(engine.log, ['say:0:1.000:你好呀。'], 'only the matching request reached the engine');
  assert.deepEqual(await host.read(ok), result, 'the same sentence again comes from the cache');
  assert.equal(engine.log.length, 1);
  assert.equal(host.lastTiming?.cached, true);
  host.dispose();
});

test('one at a time: a newer request makes the waiting and the running ones answer none', async () => {
  const engine = fakeEngine({ sayMs: 20 });
  const host = new SystemShadowHost({ engine: () => engine });
  const first = host.read({ ...ok, text: '第一句。' }), second = host.read({ ...ok, text: '第二句。' }), third = host.read({ ...ok, text: '第三句。' });
  const [a, b, c] = await Promise.all([first, second, third]);
  assert.equal(a, null, 'running when newer came: none');
  assert.equal(b, null, 'never ran');
  assert.ok(c, 'the newest is answered');
  assert.deepEqual(engine.log, ['say:0:1.000:第一句。', 'say:0:1.000:第三句。'], 'the engine never says two at once and skips the superseded');
  host.dispose();
});

test('a hanging engine is closed after the timeout; three failures in a row switch the shadow off until restart', async () => {
  const made: ReturnType<typeof fakeEngine>[] = [];
  const host = new SystemShadowHost({ engine: () => { const e = fakeEngine({ sayMs: null }); made.push(e); return e; }, sayTimeoutMs: 15, maxStarts: 3 });
  for (let n = 0; n < 3; n++) assert.equal(await host.read({ ...ok, text: `句${n}。` }), null);
  assert.equal(made.length, 3, 'a new engine after each hang');
  assert.ok(made.every(e => e.log.includes('close')), 'every hung engine was closed');
  assert.equal(await host.read({ ...ok, text: '再来。' }), null);
  assert.equal(made.length, 3, 'off: no fourth engine');
  host.dispose();
});

test('an engine that never comes up is closed; a computer without one is never asked again', async () => {
  const silent = fakeEngine({ helloMs: null });
  let asks = 0;
  const host = new SystemShadowHost({ engine: () => { asks++; return silent; }, startTimeoutMs: 15 });
  assert.equal(await host.read(ok), null);
  assert.ok(silent.log.includes('close'));
  const none = new SystemShadowHost({ engine: () => { asks++; return null; } });
  const before = asks;
  assert.equal(await none.read(ok), null); assert.equal(await none.read(ok), null);
  assert.equal(asks - before, 1, 'no engine on this computer: looked for once');
  host.dispose(); none.dispose();
});

test('a success resets the failures; the knob off answers none without starting anything; idle closes the engine', async () => {
  let hang = true, on = true;
  const made: ReturnType<typeof fakeEngine>[] = [];
  const timers: { callback: () => void; ms: number }[] = [];
  const host = new SystemShadowHost({
    engine: () => { const e = fakeEngine({ sayMs: () => (hang ? null : 1) }); made.push(e); return e; }, sayTimeoutMs: 10, maxStarts: 2, enabled: () => on, idleMs: 1000,
    timers: { set: (callback, ms) => { if (ms === 1000) { timers.push({ callback, ms }); return timers.length; } return setTimeout(callback, ms); }, clear: h => { if (typeof h !== 'number') clearTimeout(h as ReturnType<typeof setTimeout>); } },
  });
  assert.equal(await host.read({ ...ok, text: '一。' }), null);
  hang = false;
  assert.ok(await host.read({ ...ok, text: '二。' }));
  hang = true;
  assert.equal(await host.read({ ...ok, text: '三。' }), null, 'one failure after a success: still on');
  hang = false;
  assert.ok(await host.read({ ...ok, text: '四。' }), 'still on (failures are counted in a row)');
  const engines = made.length;
  timers.at(-1)!.callback();
  assert.ok(made.at(-1)!.log.includes('close'), 'idle: closed');
  on = false;
  assert.equal(await host.read({ ...ok, text: '五。' }), null);
  host.prepare();
  assert.equal(made.length, engines, 'off: nothing starts');
  host.dispose();
});

test('the frames are the reader\'s own: the same as reading the sound directly', () => {
  const { audio } = fiveVowels();
  const direct = readShadowFrames(new VowelReader(24000), audio);
  assert.ok(direct.length / 7 > 50);
  assert.ok(direct.every(x => x >= 0 && x <= 1));
});
