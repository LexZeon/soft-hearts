import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeUtterance } from '../shared/behaviors/interrupt/judge';
import { isStopCall } from '../shared/behaviors/call-listen/stop-call';
import { isNod } from '../shared/behaviors/call-listen/nod';
import { shortSoundEndMs, takeUpMs } from '../shared/behaviors/call-listen/take-up';
import { CALL_LISTEN_KNOBS } from '../shared/behaviors/call-listen/knobs';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { SharedPause } from '../src/voice/shared-pause';
import { CallYield, RELEASE_AFTER_STOP_MS } from '../src/voice/voice-call/call-yield';
import { CallOverHer, mayListenOver, OVER_HER_HOLD_MS } from '../electron/voice/voice-call/over-her';
import { gateClip, type UtteranceGatePorts } from '../electron/voice/utterance-gate';
import { wireCallListen, type CallListenNeeds } from '../electron/wiring/call-listen-wiring';
import { setEarlyOn } from '../shared/foundation/early-features';
import { hearClip, type HearClipNeeds } from '../electron/voice/voice-clip';
import { InterruptionLedger } from '../electron/voice/voice-call/interruption';
import { callMoodMoments } from '../electron/voice/voice-call/mood-events';
import { encodeWav } from '../src/senses/MediaInput';
import { chunk, mic } from './helpers/call-mic';

/*
 * I-250 「打电话时更会听」 (docs/claude/2026-12-23-call-overhaul.md): in a call she falls silent the moment the user speaks over her, goes on
 * from the same place after a "嗯", and a stop word (or enough words) stops her in the middle of the user's sentence. Fake clocks and
 * voices, a synthetic microphone: no audio device, no recognizer, no Claude.
 */

const over = (text: string, attentive: boolean, herText = ''): { pass: boolean; interrupt?: string | null; held?: string } => judgeUtterance({ text, levels: null, overHer: true, continuous: true, herText, attentive });

test('judge: a stop word stops her at once, only with the switch; her own "等等" from the speakers does not', () => {
  for (const text of ['停', '等等', '等一下。', '欸等等', '别说了', '闭嘴', '安静！', '够了', '行了', 'Stop!', 'wait', 'Hold on']) {
    assert.equal(isStopCall(text), true, text);
    assert.deepEqual([over(text, true).pass, over(text, true).interrupt], [true, 'command'], text);
  }
  for (const text of ['停', '等等']) assert.equal(over(text, false).held, 'fragment', 'off: as before');
  assert.equal(over('等等', true, '等等，我还没说完呢').held, 'echo', 'her own words are not the user\'s');
  for (const text of ['好的', '是吗', '安静的下午', '够了解你', '', '停车场在哪', 'stopwatch', 'waiting']) assert.equal(isStopCall(text), false, text);
});

test('judge: filler sounds never stop her with the switch, however many; words still do', () => {
  assert.equal(over('嗯嗯嗯嗯', false).pass, true, 'off: four characters interrupt, as before');
  assert.equal(over('嗯嗯嗯嗯', true).held, 'filler');
  assert.equal(over('是吗', true).held, 'fragment'); assert.equal(over('好的', true).held, 'filler', 'you are with her: a nod, felt as one');
  assert.equal(over('我想说件事', true).interrupt, 'chars');
});

test('judge: agreement and laughter alone let her go on with the switch; a sentence behind them, or an answer to what she asks, does not', () => {
  for (const text of ['对对对', '是是是。', '哈哈哈哈', '好好好', '是的是的', '嗯，对对', 'Yeah, yeah.', 'hahaha ok', 'はいはい', 'ㅋㅋㅋㅋ']) {
    assert.equal(isNod(text), true, text); assert.equal(over(text, true, '后来我翻出一本旧相册').held, 'filler', text);
  }
  assert.equal(over('对对对', false).interrupt, 'chars', 'off: three characters interrupt, as before');
  for (const text of ['对对对我也是', '哈哈哈你好笨', '的的的', '不对不对', '好吃吗', 'yeah but wait', '']) assert.equal(isNod(text), false, text);
  assert.equal(over('哈哈哈你好笨', true).interrupt, 'chars');
  assert.equal(over('对对对', true, '那我们周末去看海，好不好？').interrupt, 'chars', 'she asked: it is the answer');
  assert.equal(over('嗯嗯嗯', true, '那我们周末去看海，好不好？').held, 'filler', 'bare sounds never stop her (user 2-10)');
});

test('mood: how soon she goes on follows her mood against her own baseline, and her nature', () => {
  const calm = { D: 50, O: 50, E: 50, N: 50, C: 50 }, plain = takeUpMs({ values: calm, baseline: calm, A: 0.2 });
  assert.equal(plain, CALL_LISTEN_KNOBS.takeUp.beatMs, 'at her baseline: the knob');
  const eager = takeUpMs({ values: { ...calm, N: 80, D: 70 }, baseline: calm, A: 0.2 }), unsure = takeUpMs({ values: { ...calm, C: 80 }, baseline: calm, A: 0.2 }), sleepy = takeUpMs({ values: calm, baseline: calm, A: 0.8 });
  assert.ok(eager <= plain - 100 && unsure >= plain + 100 && sleepy >= plain + 100, `${eager} ${plain} ${unsure} ${sleepy}`);
  const lively = { ...calm, N: 80 }, quiet = { ...calm, N: 25 };
  assert.ok(takeUpMs({ values: quiet, baseline: quiet }) - takeUpMs({ values: lively, baseline: lively }) >= 100, 'two characters at rest differ');
  assert.equal(takeUpMs(null), plain);
});

test('a short sound ends soon while she holds; a sentence waits as always', () => {
  assert.equal(shortSoundEndMs(300, 700), CALL_LISTEN_KNOBS.hold.endMs);
  assert.equal(shortSoundEndMs(1500, 700), 700);
  assert.equal(shortSoundEndMs(300, 200), 200, 'never longer than usual');
});

function world(beat: number | null = 300) {
  let now = 0, id = 0, probes = 0;
  const due: { id: number; at: number; fn: () => void }[] = [], log: string[] = [], seen: string[] = [];
  const target = { playing: true, stopped: false, pause() { this.playing = false; log.push('pause'); }, resume() { this.playing = !this.stopped; log.push(this.stopped ? 'let go' : 'go on'); } };
  const shared = new SharedPause([target]);
  const state = { beat };
  const yields = new CallYield({ pause: () => shared.as('listen'), beatMs: () => state.beat, tell: on => log.push(on ? 'hold' : 'free'), shown: state => seen.push(state), probe: async () => { probes++; }, now: () => now,
    timers: { set: (fn, ms) => { due.push({ id: ++id, at: now + ms, fn }); return id; }, clear: h => { const i = due.findIndex(d => d.id === h); if (i >= 0) due.splice(i, 1); } } });
  const advance = async (ms: number) => { const end = now + ms; for (;;) { due.sort((a, b) => a.at - b.at); const next = due[0]; if (!next || next.at > end) break; due.shift(); now = next.at; next.fn(); } now = end; await new Promise(r => setImmediate(r)); };
  return { yields, seen, log, target, shared, advance, state, probes: () => probes };
}

test('hold: silent at once; a "嗯" and she goes on after the beat; nothing said and she goes on by herself', async () => {
  const w = world();
  assert.equal(w.yields.overHer(), true);
  assert.deepEqual(w.log, ['hold', 'pause'], 'the host knows before her voice goes');
  w.yields.voiced(); w.yields.cut(); w.yields.overEnded();
  await w.advance(200); assert.equal(w.target.playing, false);
  w.yields.held(); await w.advance(290); assert.equal(w.target.playing, false, 'the beat');
  await w.advance(20); assert.equal(w.target.playing, true);
  assert.deepEqual(w.yields.counts, { holds: 1, stop: 0, resume: 1, nothing: 0 });
  w.yields.overHer(); await w.advance(CALL_LISTEN_KNOBS.hold.idleMs + 300);
  assert.equal(w.target.playing, true); assert.equal(w.yields.counts.nothing, 1);
});

test('hold: her stage is told each time: she holds still, goes on, was stopped; the end of the call lets go', async () => {
  const w = world();
  w.yields.overHer(); w.yields.voiced(); w.yields.cut(); w.yields.held(); await w.advance(400);
  w.yields.overHer(); w.yields.stopped(); await w.advance(100); w.yields.overHer(); w.yields.reset();
  assert.deepEqual(w.seen, ['hold', 'go-on', 'hold', 'stopped', 'hold', 'go-on']);
});

test('hold: speaking again before she goes on keeps her waiting; a verdict of the earlier sound does not free her', async () => {
  const w = world();
  w.yields.overHer(); w.yields.voiced(); w.yields.cut(); w.yields.voiced(); // "嗯" ... and on they go
  w.yields.held(); await w.advance(1000);
  assert.equal(w.target.playing, false);
  w.yields.cut(); w.yields.held(); await w.advance(200); w.yields.overHer(); await w.advance(200);
  assert.equal(w.target.playing, false, 'they began again inside the beat');
  await w.advance(2000); assert.equal(w.target.playing, true, 'never silent for good');
});

test('hold: she always goes on by herself: a lost verdict, a voice that never ends; and feeding keeps its own pause', async () => {
  const w = world();
  w.yields.overHer(); w.yields.voiced(); w.yields.cut(); await w.advance(CALL_LISTEN_KNOBS.hold.verdictMs + 310); assert.equal(w.target.playing, true);
  w.yields.overHer(); w.yields.voiced(); await w.advance(CALL_LISTEN_KNOBS.hold.quietMs + 310); assert.equal(w.target.playing, true);
  w.shared.hold('feed'); w.yields.overHer(); await w.advance(3000); assert.equal(w.target.playing, false, 'still eating'); w.shared.free('feed'); assert.equal(w.target.playing, true);
});

test('hold: a stopped reading never sounds again; the end of the call lets go at once', async () => {
  const w = world();
  w.yields.overHer(); w.yields.voiced(); w.target.stopped = true; w.yields.stopped();
  assert.ok(!w.log.includes('let go'), 'not before the reading is gone'); await w.advance(RELEASE_AFTER_STOP_MS + 1);
  assert.equal(w.shared.held, false); assert.equal(w.target.playing, false); await w.advance(10_000); assert.equal(w.target.playing, false);
  const x = world(); x.yields.overHer(); x.yields.reset(); assert.equal(x.shared.held, false);
});

test('hold: off (or no reading to hold) changes nothing; three holds for nothing in four and she stops doing it in this call', async () => {
  const off = world(null); assert.equal(off.yields.overHer(), false); assert.deepEqual(off.log, []);
  const w = world();
  for (let i = 0; i < 3; i++) { assert.equal(w.yields.overHer(), true); w.yields.voiced(); w.yields.cut(); w.yields.held(true); await w.advance(400); }
  assert.equal(w.yields.overHer(), false, 'speakers: her own echo keeps setting it off');
  w.yields.reset(); assert.equal(w.yields.overHer(), true, 'the next call starts fresh');
});

test('hold: someone else talking on and on (只认你的声音) does not keep her silent, and three times is enough for this call', async () => {
  const h = host(['一二三'], { mine: false }); await h.overHer.signal('controls', true); await h.overHer.signal('controls', wav(1));
  assert.deepEqual([h.others, h.stops, h.heard(), h.overHer.holds('controls')], [['controls'], [], 0, false]);
  const w = world();
  for (let i = 0; i < 3; i++) { w.yields.overHer(); w.yields.voiced(); w.yields.notYours(); assert.equal(w.target.playing, true, 'at once'); w.yields.voiced(); await w.advance(100); assert.equal(w.target.playing, true); }
  assert.equal(w.yields.overHer(), false);
  // The finished sentence of theirs: told only with the switch on.
  for (const attentive of [true, false]) {
    const events: unknown[] = [], capture = { owner: 'controls' } as never;
    const needs = { ports: { screen: async () => 'drop', transcribe: async () => { throw new Error('never recognized'); }, gate: { attentive: () => attentive } }, current: () => true, left: () => undefined, event: (e: unknown) => { events.push(e); }, tone() {} } as unknown as HearClipNeeds;
    assert.equal(await hearClip(needs, capture, wav(1), new AbortController().signal), ''); assert.deepEqual(events, attentive ? [{ type: 'held', other: true }] : []);
  }
});

test('hold: your "好" that also stands in what she is saying is not a hold for nothing; a stretch of her own words is', async () => {
  const told = async (text: string) => {
    const events: { echo?: true }[] = [], gate = { herVoice: () => true, herText: () => '后来就好了，我把相册收起来了', continuous: () => true, attentive: () => true };
    const needs = { ports: { transcribe: async () => text, gate }, current: () => true, left: () => undefined, event: (e: { echo?: true }) => { events.push(e); }, tone() {} } as unknown as HearClipNeeds;
    assert.equal(await hearClip(needs, { owner: 'controls' } as never, wav(0.4), new AbortController().signal), ''); assert.equal(events.length, 1); return events[0].echo === true;
  };
  assert.equal(await told('好。'), false); assert.equal(await told('后来'), true); assert.equal(await told('我把相册'), true);
});

test('hold: what was said so far goes to the host now and then, one at a time', async () => {
  const w = world(); w.yields.overHer();
  for (let i = 0; i < 20; i++) { w.yields.voiced(); await w.advance(64); }
  assert.ok(w.probes() >= 3 && w.probes() <= 5, String(w.probes()));
});

const wav = (seconds: number) => encodeWav(new Float32Array(Math.round(16_000 * seconds)).fill(0.2));
function host(words: string[], state: { on?: boolean; inCall?: boolean; localRecognition?: boolean; locked?: boolean; mine?: boolean; herText?: string } = {}) {
  let now = 1000, heard = 0; const stops: unknown[] = [], others: string[] = [], live = { on: true, inCall: true, localRecognition: true, locked: false, mine: true, herText: '今天天气很好', voice: true, call: 1, ...state };
  const overHer = new CallOverHer({ now: () => now, allowed: () => mayListenOver(live), call: () => live.call, herVoice: () => live.voice, herText: () => live.herText,
    hear: async () => { if (!live.mine) return null; heard++; return words.shift() ?? ''; }, stop: (owner, by, numbers) => { stops.push([owner, by, numbers]); live.voice = false; }, notYours: owner => { others.push(owner); } });
  return { overHer, stops, others, live, heard: () => heard, pass: (ms: number) => { now += ms; } };
}

test('host: a partial "等等" stops her once; no word of it leaves; the finished sentence is let through once, her echo still is not', async () => {
  const h = host(['嗯', '等等']);
  assert.equal(await h.overHer.signal('controls', true), true); assert.equal(h.overHer.holds('controls'), true);
  await h.overHer.signal('controls', wav(0.3)); assert.equal(h.stops.length, 0);
  assert.equal(await h.overHer.signal('controls', wav(0.6)), true);
  assert.deepEqual(h.stops, [['controls', 'command', { chars: 2, match: 0 }]], 'numbers only');
  assert.ok(!JSON.stringify(h.overHer).includes('等等'), 'the words are not kept');
  assert.equal(h.overHer.holds('controls'), false);
  assert.equal(await h.overHer.signal('controls', wav(0.9)), false, 'not recognized again');
  assert.equal(h.overHer.finished('controls', '等等我先说'), 'pass'); assert.equal(h.overHer.finished('controls', '等等我先说'), null, 'once');
  const echo = host(['等等我先说']); await echo.overHer.signal('controls', true); await echo.overHer.signal('controls', wav(0.6));
  assert.deepEqual(echo.overHer.finished('controls', '今天天气很好'), { match: 1 });
});

test('host: nothing is recognized early when it may not be: switch off, no call, a remote recognizer, someone else\'s voice, no hold', async () => {
  for (const state of [{ on: false }, { inCall: false }, { localRecognition: false }, { locked: true }, { mine: false }]) {
    const h = host(['等等'], state); await h.overHer.signal('controls', true); await h.overHer.signal('controls', wav(0.6));
    assert.equal(h.heard(), 0, JSON.stringify(state)); assert.equal(h.stops.length, 0);
  }
  const none = host(['等等']); await none.overHer.signal('controls', wav(0.6)); assert.equal(none.heard(), 0);
  const gone = host(['等等']); await gone.overHer.signal('controls', true); gone.pass(OVER_HER_HOLD_MS + 1); assert.equal(gone.overHer.holds(), false, 'a window that vanished');
  const moved = host(['等等']); await moved.overHer.signal('controls', true); moved.live.call = 2; assert.equal(moved.overHer.holds(), false, 'another call');
  const bad = host(['等等']); await bad.overHer.signal('controls', true); assert.equal(await bad.overHer.signal('controls', new ArrayBuffer(8)), false);
});

test('host: her own "等等" coming back through the speakers does not stop her', async () => {
  const h = host(['等等'], { herText: '等等，我还没说完' }); await h.overHer.signal('controls', true); await h.overHer.signal('controls', wav(0.6)); assert.equal(h.stops.length, 0);
});

test('wiring: only with the switch, a local recognizer and the user\'s own voice; the interruption carries no words; the window is told her beat', async () => {
  const run = async (on: boolean, engine: string, mine: boolean, locked = false) => {
    setEarlyOn(on ? ['call-listen'] : []);
    const cuts: unknown[][] = []; let recognized = 0, quiet = 0;
    const listen = wireCallListen({ voiceCall: { on: true, controller: { owner: 'controls' }, talk: '1/0', heardOverHer: (...args: unknown[]) => { cuts.push(args); return true; } }, voiceRoute: { engine, transcribe: async () => { recognized++; return '等等'; } },
      foregroundAsr: { runBackground: (signal: AbortSignal, _current: () => boolean, work: (signal: AbortSignal) => Promise<string>) => work(signal) }, localReady: () => true, locked: () => locked, mine: async () => mine, herVoice: () => true, herText: () => '', quiet: () => { quiet++; }, notYours: () => {}, mood: () => ({}) } as unknown as CallListenNeeds);
    await listen.over.signal('controls', true); await listen.over.signal('controls', wav(0.6));
    return { cuts, recognized, quiet, live: listen.live() };
  };
  try {
    assert.deepEqual(await run(true, 'local', true), { cuts: [['controls', 'command', true, { chars: 2, match: null, text: '' }]], recognized: 1, quiet: 1, live: { listen: { beatMs: CALL_LISTEN_KNOBS.takeUp.beatMs } } });
    for (const [on, engine, mine] of [[false, 'local', true], [true, 'compatible', true], [true, 'local', false]] as const) assert.deepEqual((({ cuts, recognized, quiet }) => ({ cuts, recognized, quiet }))(await run(on, engine, mine)), { cuts: [], recognized: 0, quiet: 0 }, `${on} ${engine} ${mine}`);
    assert.equal((await run(true, 'local', true, true)).recognized, 0, 'the user locked the screen');
    assert.deepEqual((await run(false, 'local', true)).live, {}, 'off: the window is told nothing');
  } finally { setEarlyOn([]); }
});

test('gate: the rest of the sentence that stopped her is her turn, not a second interruption; the note gets the whole line', () => {
  const calls: string[] = []; let cut: 'pass' | { match: number } | null = 'pass';
  const ports = { herVoice: () => true, herText: () => '', continuous: () => true, stoppedBy: () => cut, cutLine: (t: string) => { calls.push('line:' + t); }, held: (k: string) => { calls.push('held:' + k); }, interrupted: (_o: string, by: string) => { calls.push('cut:' + by); } } as unknown as UtteranceGatePorts;
  assert.equal(gateClip(ports, 'controls', '等等', wav(0.5)).pass, true); assert.deepEqual(calls, ['line:等等']);
  cut = { match: 0.9 }; assert.deepEqual(gateClip(ports, 'controls', '今天天气', wav(0.5)), { pass: false, kind: 'words', held: 'echo', chars: 4, match: 0.9 });
  cut = null; calls.length = 0; assert.equal(gateClip(ports, 'controls', '嗯嗯嗯', wav(0.5)).pass, true, 'off: today\'s rule'); assert.deepEqual(calls, ['cut:chars']);
  const ledger = new InterruptionLedger(); assert.doesNotThrow(() => ledger.line('没有打断时什么也不记'));
});

test('mood: a "嗯" over her words writes back once per hum (only with the switch); her echo and an ordinary clip do not', () => {
  const row = { event: 'held', kind: 'filler', overHer: true, call: true } as const;
  assert.deepEqual(callMoodMoments(row, false, true), ['call-nod']); assert.deepEqual(callMoodMoments(row, false), []);
  assert.deepEqual(callMoodMoments({ ...row, kind: 'echo' }, false, true), []); assert.deepEqual(callMoodMoments({ ...row, overHer: false }, false, true), []);
});

test('microphone: while she holds still a soft voice is heard and "嗯" ends soon; without the hold the same sound stays below the echo gate', async () => {
  const run = async (hold: boolean) => {
    let result = { submitted: 0, chunks: 0 };
    await mic(async m => {
      const options = (m.media as unknown as { options: { herHold?: () => 'quiet' | null; holdEndMs?: typeof shortSoundEndMs } }).options; options.holdEndMs = (voicedMs, usual) => options.herHold?.() ? shortSoundEndMs(voicedMs, usual) : usual;
      options.herHold = () => hold && m.events.includes('barge-in') ? 'quiet' : null;
      m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true);
      for (let i = 0; i < 12; i++) m.feed(chunk(0.004, i));
      for (let i = 0; i < 40 && !m.events.includes('barge-in'); i++) m.feed(chunk(0.12, i + 50));
      assert.ok(m.events.includes('barge-in'));
      for (let i = 0; i < 2; i++) m.feed(chunk(0.03, i + 200));
      while (!m.submits.length && result.chunks < 40) { m.feed(chunk(0.0005, result.chunks + 300)); result.chunks++; await m.settle(); }
      result.submitted = m.submits.length;
    });
    return result;
  };
  const held = await run(true), plain = await run(false);
  assert.equal(held.submitted, 1); assert.ok(held.chunks * 64 <= 450, `after ${held.chunks * 64} ms of quiet`);
  assert.ok(plain.submitted === 0 || plain.chunks >= held.chunks + 3, `without the hold: ${JSON.stringify([held, plain])}`);
});

test('microphone: a short word that falls on the start of her next sentence is heard with the switch; off, as before', async () => {
  const heard = async (listens: boolean) => {
    let result = false;
    await mic(async m => {
      (m.media as unknown as { options: { listensOver?: () => boolean } }).options.listensOver = () => listens;
      m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true);
      for (let i = 0; i < 12; i++) m.feed(chunk(0.004, i));
      for (let i = 0; i < 2; i++) m.feed(chunk(0.12, i + 50)); // 128 ms of the word, then her next sentence begins, then the rest of it
      m.media.setSpeaking(false); m.media.setSpeaking(true);
      for (let i = 0; i < 4; i++) m.feed(chunk(0.12, i + 60));
      for (let i = 0; i < 6; i++) m.feed(chunk(0.004, i + 90));
      await m.settle(); result = m.events.includes('barge-in');
    });
    return result;
  };
  assert.equal(await heard(true), true); assert.equal(await heard(false), false, 'off: exactly today\'s behaviour');
});

test('microphone: a word lying across the breath between her two sentences is heard as she goes on, not in the breath itself', async () => {
  const heard = async (listens: boolean) => {
    const seen: boolean[] = [];
    await mic(async m => {
      (m.media as unknown as { options: { listensOver?: () => boolean } }).options.listensOver = () => listens;
      m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true);
      for (let i = 0; i < 12; i++) m.feed(chunk(0.004, i));
      m.feed(chunk(0.12, 50)); m.media.setSpeaking(false); // the word begins, her sentence ends in it
      for (let i = 0; i < 3; i++) m.feed(chunk(0.12, i + 60)); // the rest of it, in the breath
      await m.settle(); seen.push(m.events.includes('barge-in'));
      m.media.setSpeaking(true); m.feed(chunk(0.004, 80));
      await m.settle(); seen.push(m.events.includes('barge-in'));
    });
    return seen;
  };
  assert.deepEqual(await heard(true), [false, true]); assert.deepEqual(await heard(false), [false, false], 'off: exactly today\'s behaviour');
});

test('microphone: a new reading after a real silence still learns her echo first, with the switch too', async () => {
  await mic(async m => {
    (m.media as unknown as { options: { listensOver?: () => boolean } }).options.listensOver = () => true;
    m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true);
    for (let i = 0; i < 12; i++) m.feed(chunk(0.004, i));
    m.media.setSpeaking(false); m.feed(0.0005, 20); m.media.setSpeaking(true);
    for (let i = 0; i < 3; i++) m.feed(chunk(0.05, i)); // her own first sounds, louder than before
    await m.settle(); assert.ok(!m.events.includes('barge-in'));
  });
});
