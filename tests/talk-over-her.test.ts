// T held while she reads aloud (docs/claude/2026-12-27-voice-walk.md, 1): not a word of the user's is lost, she falls silent for it, and only a
// clear sentence or a stop word ends what she was reading. The window's real microphone code, and the host's real gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { MediaInput } = await import('../src/senses/MediaInput');
const { SharedPause } = await import('../src/voice/shared-pause');
const { TalkHeldElsewhere, TalkYield, TALK_BEAT_MS, TALK_AGAIN_MS, TALK_LOST_MS, TALK_RELEASE_MS, VERDICT_MS } = await import('../src/voice/talk-yield');
const { SharedAudioOutput } = await import('../src/voice/audio-output');
const { justSaid } = await import('../electron/voice/stage-reading');
const { HOLD_LOST_MS, TalkOver } = await import('../electron/voice/talk-over');
const { hearClip, markClip } = await import('../electron/voice/voice-clip');
const { encodeWav } = await import('../src/senses/voice-pcm');

/** Timers and a clock moved by hand. */
function clock() {
  let now = 1_000, seq = 0; const due = new Map<number, { at: number; run: () => void }>();
  return { now: () => now, set: (run: () => void, ms: number) => { due.set(++seq, { at: now + ms, run }); return seq; }, clear: (id: unknown) => { due.delete(id as number); },
    advance(ms: number) { const end = now + ms; for (;;) { const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; now = Math.max(now, next[1].at); due.delete(next[0]); next[1].run(); } now = end; } };
}
type Sent = { seconds: number; onWay?: { talk?: string; beside?: true } };
async function voiceWindow(run: (w: { media: InstanceType<typeof MediaInput>; talk: InstanceType<typeof TalkYield>; her: { silent: boolean; log: string[] }; feed(ms: number, level?: number): void; time: ReturnType<typeof clock>; sent: Sent[]; told: unknown[]; lines: string[] }) => Promise<void>, readsAloud = true, delay = 0) {
  const g = globalThis as Record<string, any>, before = g.window, realNow = performance.now, time = clock(), sent: Sent[] = [], told: unknown[] = [], lines: string[] = [];
  performance.now = time.now;
  const her = { silent: false, log: [] as string[] };
  let media!: InstanceType<typeof MediaInput>, wasOn = false;
  // Her player: paused, her sound ends (as EmotionalVoice.hold says it); resumed, it comes again.
  const pause = new SharedPause([{ pause() { her.silent = true; her.log.push('silent'); wasOn = speaking; if (speaking) { speaking = false; media.setSpeaking(false); } }, resume() { her.silent = false; her.log.push('goes on'); if (wasOn) { speaking = true; media.setSpeaking(true); } } }]);
  let speaking = false;
  const say = (on: boolean) => { if (her.silent) { wasOn = on; return; } speaking = on; media.setSpeaking(on); };
  g.window = { desktop: { openVoiceCapture: async () => ({ captureSessionId: 'one', epoch: 'e' }), noteJournalFact: async () => undefined,
    signalVoiceCapture: async (_id: string, signal: unknown) => { told.push(signal); return true; },
    submitVoicePcm: async (value: { captureSeq: number; wav: ArrayBuffer; onWay?: Sent['onWay'] }) => { sent.push({ seconds: (value.wav.byteLength - 44) / 32_000, onWay: value.onWay }); return { state: 'queued', groupId: 'g', segmentId: 's', captureSeq: value.captureSeq }; } } };
  const talk = new TalkYield({ on: () => readsAloud, pause: () => pause.as('talk'), tell: on => { void media.tellOver(on); }, others() {}, delayMs: () => delay, timers: time });
  media = new MediaInput({ windowKind: 'controls', pushToTalk: true, talkYield: talk, onTranscript() {}, onVoiceStatus: text => { lines.push(text); }, onError: (message: string) => { throw Error(message); } });
  try {
    await media.applyRuntime({ voiceInput: true, voiceOwner: 'controls', screenSharing: false, cameraSharing: false, cameraOwner: null } as never);
    media.microphoneReady(true);
    await run({ media: Object.assign(media, {}), talk, her: Object.assign(her, { say }) as never, time, sent, told, lines,
      feed: (ms, level = 0.2) => { for (let at = 0; at < ms; at += 50) { time.advance(50); media.pushVoicePcm(new Float32Array(800).fill(level), 16_000, time.now()); } } });
  } finally { media.dispose(); await settle(); performance.now = realNow; g.window = before; }
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

test('T held while she reads: every word is sent, and she is silent from the moment T goes down', async () => {
  await voiceWindow(async ({ media, her, feed, sent, told }) => {
    (her as any).say(true); feed(500, 0.05);
    assert.equal(sent.length, 0);
    media.holdToTalk(); assert.equal(her.silent, true, 'at once');
    feed(1500); media.releaseToTalk(); await settle();
    assert.equal(sent.length, 1); assert.ok(sent[0].seconds > 1.4, String(sent[0].seconds));
    assert.equal(sent[0].onWay?.talk, 'user', 'somebody spoke after her voice had gone');
    assert.deepEqual(told.filter(signal => typeof signal === 'object' && signal && 'over' in signal), [{ over: true }], 'the host knows she only holds');
  });
});

test('she begins (or ends) while T is down: nothing of what was said is thrown away', async () => {
  for (const reads of [true, false]) await voiceWindow(async ({ media, her, feed, sent }) => {
    media.holdToTalk(); feed(600); (her as any).say(true); media.setSpeaking(true); feed(100); media.setSpeaking(false); feed(600);
    media.releaseToTalk(); await settle();
    assert.equal(sent.length, 1); assert.ok(sent[0].seconds > 1.2, `${reads}: ${sent[0]?.seconds}`);
  }, reads);
});

test('only touched, or held and nothing said to the host: she goes on from there at once; nothing is sent', async () => {
  await voiceWindow(async ({ media, her, feed, sent, told, time }) => {
    (her as any).say(true); feed(200, 0.05);
    media.holdToTalk(); feed(100, 0.0005); media.releaseToTalk(false);
    assert.deepEqual(her.log, ['silent', 'goes on']); assert.equal(sent.length, 0);
    assert.deepEqual(told.filter(signal => typeof signal === 'object'), [{ over: true }, { over: false }]);
    time.advance(20_000); assert.deepEqual(her.log, ['silent', 'goes on']);
  });
});

test('a word or two, no words, her own voice: she waits for the verdict, then goes on after a beat; a sentence: she does not come back', async () => {
  await voiceWindow(async ({ media, talk, her, feed, time, sent }) => {
    (her as any).say(true); feed(200, 0.05);
    media.holdToTalk(); feed(600); media.releaseToTalk(); await settle();
    assert.equal(sent.length, 1); time.advance(2_000); assert.equal(her.silent, true, 'not before the host has said');
    talk.verdict(false); time.advance(TALK_BEAT_MS - 1); assert.equal(her.silent, true); time.advance(1); assert.equal(her.silent, false);
    // pressed again while the verdict is on its way: she stays silent, and the old verdict does not wake her
    media.holdToTalk(); feed(600); media.releaseToTalk(); await settle(); media.holdToTalk(); feed(200); talk.verdict(false); time.advance(3_000); assert.equal(her.silent, true);
    feed(400); media.releaseToTalk(); await settle();
    talk.stopped(); time.advance(TALK_RELEASE_MS - 1); assert.equal(her.silent, true, 'what was held is gone first'); time.advance(1); assert.equal(her.silent, false);
  });
});

test('no verdict ever: she goes on by herself; voice input off, or a call: at once', async () => {
  await voiceWindow(async ({ media, her, feed, time }) => {
    (her as any).say(true); media.holdToTalk(); feed(600); media.releaseToTalk(); await settle();
    time.advance(VERDICT_MS - 1); assert.equal(her.silent, true); time.advance(1); assert.equal(her.silent, false);
    media.holdToTalk(); feed(600); assert.equal(her.silent, true);
    await media.applyRuntime({ voiceInput: false, voiceOwner: null, screenSharing: false, cameraSharing: false, cameraOwner: null } as never);
    assert.equal(her.silent, false, 'voice input off while T is down');
  });
});

test('reading aloud off: nothing is held, and the clip is an ordinary one', async () => {
  await voiceWindow(async ({ media, her, feed, sent }) => {
    media.holdToTalk(); feed(600); media.releaseToTalk(); await settle();
    assert.deepEqual(her.log, []); assert.equal(sent.length, 1); assert.equal(sent[0].onWay, undefined);
  }, false);
});

test('while she reads and T is up the line says what T does; nobody is told that the microphone is off', async () => {
  await voiceWindow(async ({ her, feed, lines }) => {
    (her as any).say(true); feed(100, 0.05);
    assert.match(lines.at(-1)!, /按住 T/); assert.doesNotMatch(lines.at(-1)!, /暂停收音/);
  });
});

test('the other window reads: it holds too, and goes on by itself when that window is gone', () => {
  const time = clock(), log: string[] = [], other = new TalkHeldElsewhere(() => ({ pause: () => { log.push('silent'); }, resume: () => { log.push('goes on'); } }), time);
  const talk = new TalkYield({ on: () => true, pause: () => null, tell() {}, others: on => other.receive(on), timers: time });
  talk.begin(); time.advance(30_000); assert.deepEqual(log, ['silent'], 'told again and again, held once');
  talk.end(); assert.deepEqual(log, ['silent', 'goes on']);
  other.receive(true); time.advance(TALK_LOST_MS - 1); assert.equal(log.length, 3); time.advance(1); assert.deepEqual(log.slice(2), ['silent', 'goes on']);
});

test('host: it is told again while she holds, and lets go by itself when that window or its last word is lost; what she was reading stays known', () => {
  const time = clock(); let reading = true;
  const over = new TalkOver({ capture: () => 'one', reading: () => reading, text: () => '', now: time.now });
  const talk = new TalkYield({ on: () => true, pause: () => null, tell: on => { over.signal('one', on); }, others() {}, timers: time });
  talk.begin(); reading = false; // her sentence ended under T
  for (let i = 0; i < 30; i++) { time.advance(1_000); assert.equal(over.over(), true, `after ${i + 1} s`); }
  talk.drop(); over.signal('one', true); // the window's page is gone after its last word
  time.advance(HOLD_LOST_MS - 1); assert.equal(over.over(), false, 'she had read to her end before'); 
  reading = true; over.signal('one', true); time.advance(HOLD_LOST_MS - 1); assert.equal(over.over(), true); time.advance(1); assert.equal(over.over(), false, 'nothing more came from the window');
  assert.ok(HOLD_LOST_MS > 2 * TALK_AGAIN_MS, 'one word may be late');
});

/** One recognized clip through the host's gate, T held over what she reads. */
async function heard(text: string, o: { talk?: 'user' | 'unclear'; reading?: boolean; hers?: string; told?: boolean; paused?: boolean } = {}) {
  let open: string | null = 'one', reading = o.reading ?? true; const events: any[] = [], held: string[] = [];
  const over = new TalkOver({ capture: () => open, reading: () => reading, text: () => o.hers ?? '你今天想吃什么呀，我们去买菜吧' });
  if (o.told !== false) over.signal('one', true);
  if (o.paused) reading = false; // a paused voice makes no sound
  const ports: any = { transcribe: async () => text, gate: { herVoice: () => over.over() || reading, herText: () => over.text(), held: (kind: string) => { held.push(kind); }, interrupted: (_o: string, by: string) => { held.push('stops:' + by); } } };
  const wav = encodeWav(new Float32Array(16_000).fill(0.1)), said = { sure: false, beside: true, talk: o.talk ?? 'user' };
  const words = await hearClip({ ports, current: () => true, left: () => undefined, event: event => { events.push(event); }, tone() {} }, { owner: 'controls', binding: { captureSessionId: 'one' } } as never, wav, new AbortController().signal, markClip(ports, said));
  return { words, held, events, over, close: () => { open = null; } };
}

test('host: over her reading a sentence or 「停」 stops her; a word or two does not, although she makes no sound', async () => {
  for (const paused of [false, true]) {
    assert.deepEqual(await heard('我想吃面', { paused }).then(r => [r.words, r.held]), ['我想吃面', ['stops:chars']]);
    assert.deepEqual(await heard('停', { paused }).then(r => [r.words, r.held]), ['停', ['stops:command']]);
    const short = await heard('好的', { paused }); assert.deepEqual([short.words, short.held, short.events], ['', ['fragment'], [{ type: 'held' }]]);
  }
});

test('host: her own last words are not taken for the user\'s; the user may say the same words as she', async () => {
  assert.deepEqual(await heard('我们去买菜', { talk: 'unclear' }).then(r => [r.words, r.held]), ['', ['echo']]);
  assert.deepEqual(await heard('我们去买菜', { talk: 'user' }).then(r => [r.words, r.held]), ['我们去买菜', ['stops:chars']]);
  for (const stop of ['停', '停一下', '等一下']) for (const talk of ['unclear', 'user'] as const)
    assert.deepEqual(await heard(stop, { talk, hers: '车停下来，司机说停一下，等一下再走。' }).then(r => [r.words, r.held]), [stop, ['stops:command']], 'a stop word is always the user\'s, also when she has just said it');
  assert.equal((await heard('我们去买菜', { talk: 'unclear', hers: '' })).words, '', 'what she reads is not known: too short to be sure');
});

test('host: she reads nothing, or the hold is over: a word or two is a turn as always', async () => {
  assert.equal((await heard('好的', { reading: false })).words, '好的');
  const after = await heard('停', {}); after.over.signal('one', false); assert.equal(after.over.over(), false);
  after.over.signal('one', true); after.close(); assert.equal(after.over.over(), false, 'another capture');
  assert.equal(after.over.signal('one', true), false);
});

test('T down and nobody speaks: the last of her voice in the clip is not said to be the user\'s', async () => {
  await voiceWindow(async ({ media, her, feed, sent }) => {
    (her as any).say(true); feed(200, 0.05);
    media.holdToTalk(); feed(150, 0.2); feed(600, 0.0005); media.releaseToTalk(); await settle();
    assert.equal(sent.length, 1); assert.equal(sent[0].onWay?.talk, 'unclear');
  });
});

test('the last of her voice comes late from a slow speaker: not said to be the user\'s, whether the device tells its delay or not', async () => {
  // [delay told, her sound ends this long after she fell silent]: a headset that says 300 ms, and one that says little (Windows often) or nothing.
  for (const [told, late] of [[300, 480], [40, 400], [0, 400]] as const) await voiceWindow(async ({ media, her, feed, sent }) => {
    (her as any).say(true); feed(200, 0.05);
    media.holdToTalk(); feed(100, 0.0005); feed(late - 100, 0.2); feed(500, 0.0005); media.releaseToTalk(); await settle();
    assert.deepEqual([sent.length, sent[0]?.onWay?.talk], [1, 'unclear'], `${told} told, until ${late} ms`);
  }, true, told);
});

test('the user speaks at once with T: theirs as soon as it lasts longer than hers can; with her voice long gone, from the first sound', async () => {
  for (const [told, ms] of [[0, 450], [40, 450], [300, 700]] as const) await voiceWindow(async ({ media, her, feed, sent }) => {
    (her as any).say(true); feed(200, 0.05); media.holdToTalk(); feed(ms, 0.2); feed(200, 0.0005); media.releaseToTalk(); await settle();
    assert.equal(sent[0]?.onWay?.talk, 'user', `${told} told, ${ms} ms said`);
  }, true, told);
  await voiceWindow(async ({ media, her, feed, sent }) => {
    (her as any).say(true); feed(200, 0.05); (her as any).say(false); feed(600, 0.0005);
    media.holdToTalk(); feed(150, 0.0005); feed(100, 0.2); feed(200, 0.0005); media.releaseToTalk(); await settle();
    assert.equal(sent[0]?.onWay?.talk, 'user', 'nothing of hers is on its way');
  }, true, 300);
});

test('the host is told as a voice begins: not at T, not at a knock, again when the first was the last of hers, once for the user\'s own', async () => {
  const voiced = (told: unknown[]) => told.filter(one => !!one && typeof one === 'object' && 'voiced' in one).length;
  await voiceWindow(async ({ media, feed, told }) => {
    media.holdToTalk(); feed(300, 0.0005); feed(50, 0.2); feed(200, 0.0005); assert.equal(voiced(told), 0, 'silence and a knock');
    feed(150, 0.2); assert.equal(voiced(told), 1); assert.ok(told.indexOf('speech-start') < told.findIndex(one => typeof one === 'object' && 'voiced' in (one as object)), 'after T itself');
    feed(300, 0.0005); feed(400, 0.2); assert.equal(voiced(told), 1, 'a pause in what they say changes nothing'); media.releaseToTalk(); await settle();
  });
  await voiceWindow(async ({ media, her, feed, told }) => {
    (her as any).say(true); feed(200, 0.05); media.holdToTalk(); feed(300, 0.2); assert.equal(voiced(told), 1);
    feed(200, 0.0005); feed(400, 0.2); assert.equal(voiced(told), 2, 'the first may have been hers'); feed(200, 0.0005); feed(300, 0.2); assert.equal(voiced(told), 2);
    media.releaseToTalk(); await settle();
  });
});

test('her echo can only be what she has just said: this sentence and the one before, never what is still to come', () => {
  const text = '我去了海边。捡到一枚贝壳！明天带给你看。', at = [[0, 6], [6, 13], [13, 20]], range = (_: string, i: number) => at[i] ? { start: at[i][0]!, end: at[i][1]! } : null;
  assert.deepEqual([-1, 0, 1, 2, 3].map(heard => justSaid({ id: 'r', text, heard }, range)), ['我去了海边。', '我去了海边。', '我去了海边。捡到一枚贝壳！', '捡到一枚贝壳！明天带给你看。', text]);
  assert.equal(justSaid(null, range), ''); assert.equal(justSaid({ id: 'r', text: '还没写完', heard: -1 }, () => null), '还没写完');
});

test('a cough, a chair, keys before the sentence: the host is told anew as it begins; a short word with its sentence after it stays one', async () => {
  const signals = async (...parts: [number, number][]) => { let n: number[] = [];
    await voiceWindow(async ({ media, feed, told, time }) => { media.holdToTalk(); const from = time.now(); feed(300, 0.0005); let seen = 0;
      const look = () => { const now = told.filter(one => !!one && typeof one === 'object' && 'voiced' in one).length; if (now > seen) { seen = now; n.push(time.now() - from); } };
      for (const [ms, level] of parts) for (let at = 0; at < ms; at += 50) { feed(50, level); look(); } media.releaseToTalk(); await settle(); });
    return n; };
  assert.deepEqual(await signals([250, 0.2], [600, 0.0005], [800, 0.2]), [400, 1250], 'a cough, then the sentence');
  assert.deepEqual(await signals([250, 0.2], [450, 0.0005], [800, 0.2]), [400], '「哎，」 and the sentence after a breath');
  assert.deepEqual(await signals([250, 0.2], [600, 0.0005]), [400], 'nothing after it: the word itself is what was said');
  assert.deepEqual(await signals([450, 0.2], [900, 0.0005], [800, 0.2]), [400], 'two words are a beginning, however long they think then');
  assert.deepEqual(await signals([200, 0.2], [600, 0.0005], [200, 0.2], [600, 0.0005], [800, 0.2]), [400, 1200, 2000], 'coughed twice');
});

test('keys are 10 ms of noise each: no voice, also in the long blocks of a headset', async () => {
  await voiceWindow(async ({ media, told, time }) => {
    media.holdToTalk();
    for (let block = 0; block < 6; block++) { time.advance(256); media.pushVoicePcm(Float32Array.from({ length: 4096 }, (_, i) => i % 1920 < 160 ? 0.2 : 0), 16_000, time.now()); }
    assert.equal(told.filter(one => !!one && typeof one === 'object' && 'voiced' in one).length, 0); media.releaseToTalk(); await settle();
  });
});

test('the device\'s own delay: what the running output reports, trusted up to half a second; nothing running, or nonsense: none', async () => {
  const context = { state: 'running', currentTime: 1, baseLatency: 0.02, outputLatency: 0.28 as number | undefined, destination: {}, resume: async () => {}, close: async () => {}, addEventListener() {}, removeEventListener() {} };
  const output = new SharedAudioOutput({ createContext: () => context as never });
  assert.equal(output.delayMs, 0);
  await output.acquire(); assert.equal(Math.round(output.delayMs), 300);
  context.outputLatency = 9; assert.equal(output.delayMs, 500); context.outputLatency = Number.NaN; assert.equal(output.delayMs, 20); context.outputLatency = undefined; assert.equal(output.delayMs, 20);
  output.dispose(); assert.equal(output.delayMs, 0);
});
