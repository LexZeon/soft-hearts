/**
 * docs/claude/2026-12-26-call-onset.md, the second round: what the user says in a call is never thrown away because her voice begins, goes on or ends, and
 * what may be her own echo stops her no more easily than it did before. Synthetic audio only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSafety } from '../electron/safety/wiring';
import { gateClip, type UtteranceGatePorts } from '../electron/voice/utterance-gate';
import { judgeUtterance } from '../shared/behaviors/interrupt/judge';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { OnTheWay } from '../src/voice/voice-call/on-the-way';
import { RATE, mic, mix, wavSeconds, type Mic } from './helpers/call-mic';
import { playOnset, whole } from './helpers/onset-lines';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const QUIET = 0.0005, USER = 0.12, CHUNK = 1365, MS = CHUNK / RATE * 1000; // a real microphone gives 85 ms at a time
const sound = (rms: number, seed: number): Float32Array => { let x = seed * 9301 + 49297; return Float32Array.from({ length: CHUNK }, () => { x = (x * 9301 + 49297) % 233280; return (x / 233280 * 2 - 1) * rms * Math.sqrt(3); }); };
let seed = 1;
/** `ms` of it, a chunk at a time. */
async function feed(m: Mic, ms: number, user: number, her = 0): Promise<void> { for (let t = 0; t < ms; t += MS) { m.feed(her ? mix(sound(user, seed++), sound(her, seed++)) : sound(user, seed++)); await m.settle(); } }
/** A reply of hers in quiet and a line of the user's: how loud each is here is known. */
async function known(m: Mic, echo: number, phones = false): Promise<void> {
  m.media.setCall(callKnobsFor(phones ? 'headphones' : 'speakers'));
  m.media.setSpeaking(true); await feed(m, 3000, QUIET, echo); m.media.setSpeaking(false);
  await feed(m, 2500, QUIET); await feed(m, 900, USER); await feed(m, 1500, QUIET);
  m.submits.length = m.events.length = m.ways.length = 0;
}
const longest = (m: Mic) => Math.max(0, ...m.submits.map(wavSeconds));

test('random calls: every sentence of the user\'s reaches recognition whole, wherever her voice begins and ends', async () => {
  const lost: string[] = []; let lines = 0;
  for (let at = 1; at <= 120; at++) {
    const c = await playOnset(at, mic, callKnobsFor);
    c.lines.forEach((line, i) => { lines++; if (!whole(line)) lost.push(`${at}:${i} ${line.after} ms from her voice, ${line.got} of ${line.chunks} chunks, ${c.headphones ? 'headphones' : 'echo ' + c.echo}`); });
  }
  assert.ok(lines > 300, String(lines)); assert.deepEqual(lost, []);
});

for (const phones of [true, false]) for (const before of [100, 200, 300, 400, 500, 900]) test(`begun ${before} ms before her voice and going on over it (${phones ? 'headphones' : 'speakers'}): the whole sentence`, async () => {
  await mic(async m => {
    const echo = phones ? 0 : 0.02;
    await known(m, echo, phones);
    await feed(m, before, USER); m.media.setSpeaking(true); await feed(m, 1700 - before, USER, echo); await feed(m, 2500, QUIET, echo); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(longest(m) >= 1.6, m.submits.map(wavSeconds).join());
    assert.ok(m.events.includes('barge-in'), 'she hears that she is talked over');
  });
});

test('three words said over her first short sentence, and she speaks on before they are known: the barge-in gate heard them', async () => {
  const said: { onWay?: { sure: boolean; over?: true }; wav: ArrayBuffer }[] = [];
  await mic(async m => {
    const submit = window.desktop.submitVoicePcm.bind(window.desktop);
    window.desktop.submitVoicePcm = async value => { said.push(value); return submit(value); };
    await known(m, 0.02); said.length = 0;
    m.media.setSpeaking(true); await feed(m, 340, QUIET, 0.02); await feed(m, 425, USER, 0.02); m.media.setSpeaking(false); await feed(m, 170, QUIET); m.media.setSpeaking(true); await feed(m, 3000, QUIET, 0.02);
    assert.equal(said.length, 1); assert.ok(said[0]!.onWay?.over, JSON.stringify(said[0]!.onWay));
  });
});

test('what goes on after a word or two at her loudness is not in the clip, but for one soft syllable', () => {
  const on = new OnTheWay(), at = (level: number) => new Float32Array(CHUNK).fill(level);
  on.begin();
  let took = 0;
  for (let i = 0; i < 40 && !took; i++) { const level = i >= 2 && i < 6 ? USER : 0.04; if (on.push(at(level), RATE, level, true, 0.01, true) === 'cut') took = on.take().length / CHUNK; }
  assert.ok(took >= 5 && took <= 9, String(took));
});

test('the user speaks more softly for half a second just as her voice begins, and goes on: one whole sentence', async () => {
  for (const echo of [0, 0.02]) await mic(async m => {
    await known(m, echo, !echo);
    await feed(m, 500, USER); await feed(m, 480, USER * 0.4); m.media.setSpeaking(true); await feed(m, 300, USER * 0.55, echo); await feed(m, 900, USER, echo); await feed(m, 2500, QUIET, echo); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(longest(m) >= 2.1, m.submits.map(wavSeconds).join());
  });
});

for (const her of [300, 500, 800]) for (const after of [200, 350]) test(`her sound is only ${her} ms long and the user begins ${after} ms into it: nothing is cut off when she falls silent`, async () => {
  await mic(async m => {
    await known(m, 0.02);
    m.media.setSpeaking(true);
    for (let t = 0; t < after + 1500; t += MS) { if (t >= her && t - MS < her) m.media.setSpeaking(false); m.feed(mix(sound(t >= after ? USER : QUIET, seed++), sound(t < her ? 0.02 : 0, seed++))); await m.settle(); }
    m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(longest(m) >= 1.35, m.submits.map(wavSeconds).join());
  });
});

test('a sentence the user is in when she speaks on, or begins another reply soon after the last: kept', async () => {
  for (const gap of [300, 900, 1600]) for (const next of [false, true]) await mic(async m => {
    await known(m, 0.02);
    m.media.setSpeaking(true); await feed(m, 600, QUIET, 0.02); m.media.setSpeaking(false); if (next) m.media.nextIsReply();
    await feed(m, gap, QUIET); await feed(m, 500, USER); m.media.setSpeaking(true); await feed(m, 900, USER, 0.02); await feed(m, 2500, QUIET, 0.02); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(longest(m) >= 1.25, `${gap} ms after, ${next ? 'another reply' : 'the same'}: ${m.submits.map(wavSeconds).join()}`);
  });
});

test('a word begun as she speaks on is not the rest of the sentence she answers; as another reply begins it is', async () => {
  for (const next of [false, true]) await mic(async m => {
    await known(m, 0.01);
    m.media.setSpeaking(true); await feed(m, 600, QUIET, 0.01); m.media.setSpeaking(false); if (next) m.media.nextIsReply();
    await feed(m, 900, QUIET); m.media.setSpeaking(true); await feed(m, 85, QUIET, 0.01); await feed(m, 300, USER, 0.01); await feed(m, 3000, QUIET, 0.01);
    assert.equal(m.ways.includes('sure'), next, m.ways.join());
  });
});

test('her first words come through the speakers now and then, though this call has heard her quietly so far: she is not made quieter for it, and nothing of it is said to be the user\'s', async () => {
  const said: unknown[] = [];
  await mic(async m => {
    const submit = window.desktop.submitVoicePcm.bind(window.desktop);
    window.desktop.submitVoicePcm = async value => { said.push(value.onWay ?? 'the user'); return submit(value); };
    await known(m, 0.002); said.length = 0;
    m.media.setSpeaking(true); await feed(m, 900, QUIET, 0.05); await feed(m, 3000, QUIET, 0.002); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    m.media.setSpeaking(true); await feed(m, 900, QUIET, 0.05); await feed(m, 3000, QUIET, 0.002); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(said.length <= 2);
    assert.equal(m.events.filter(event => event === 'barge-in').length <= 1, true, 'once at most: the second time it is known that this happens here');
    for (const way of said.slice(1)) assert.notEqual(way, 'the user');
  });
});

test('one word, laugh or knock over her does not become how loud she is: the next words begun with her voice are still the user\'s', () => {
  const on = new OnTheWay(), at = (level: number) => new Float32Array(CHUNK).fill(level);
  const quiet = (level: number, count: number, voiced: boolean) => { for (let i = 0; i < count; i++) on.quiet(at(level), RATE, level, voiced); };
  const reply = (levels: (i: number) => number) => { on.begin(); let way = 'nothing'; for (let i = 0; i < 48; i++) { const level = levels(i); if (on.push(at(level), RATE, level, level > 0.01, 0.01, true) === 'cut') { way = on.verdict(); on.take(); } } return way; };
  quiet(USER, 6, true); quiet(QUIET, 8, false); reply(i => i >= 20 && i < 23 ? USER : 0.001);
  for (let n = 0; n < 4; n++) { quiet(USER, 6, true); quiet(QUIET, 8, false); assert.equal(reply(i => i >= 1 && i < 5 ? USER : 0.001), 'sure', 'reply ' + n); }
});

const judge = (text: string, herStart: string, way: { sure: boolean; over?: true }) => judgeUtterance({ text, levels: null, overHer: true, attentive: true, unanswered: null, continuous: true, herText: herStart, onWay: { ...way, herStart } });
test('whose they are is not known, but the barge-in gate heard them: a stop word and a clear sentence stop her as before', () => {
  for (const text of ['停', '等等', '等一下', '别说了', '你先听我说', '不想活了', 'stop', 'wait']) assert.ok(judge(text, '怎么了？跟我说说吧。', { sure: false, over: true }).pass, text);
  assert.equal(judge('他慢慢', '怎么了？跟我说说吧。', { sure: false }).pass, false, 'only the wider gate heard it: it may be her echo misheard, and never stops her');
  const joins = (text: string, herStart: string) => judgeUtterance({ text, levels: null, overHer: false, unanswered: { short: false, sounding: true }, continuous: true, herText: herStart, onWay: { sure: true, herStart } }).pass;
  assert.ok(joins('活了', '怎么了？跟我说说吧。'), 'a 了 in both says nothing about whose it is');
  assert.ok(joins('那等一下们先', '那我们先来聊聊昨天那件事情吧。'), 'her voice around the words of the user');
  assert.equal(joins('我们先', '那我们先来聊聊昨天那件事情吧。'), false);
});

const HERS = ['怎么了？跟我说说吧。', '嗯，我在呢。', '我在呢，别怕。', '我听着呢，慢慢说。', '好啦，不哭了。', '别怕，我在的。', '抱抱你，没事了。', '过来吧，我陪你。', '辛苦了，今天很累吧。', '我知道，你很难过吧。', '不想什么呀？慢慢说。', '想什么？', 'You want to what?', '死なないで。', 'I want to hear it.'];
test('the help card reads the second half whatever comforting words she begins with, sure or not', () => {
  for (const her of HERS) for (const [first, second] of [['我真的不想', '活了'], ['我', '想死'], ['Honestly', 'I want to die'], ['もう', '死にたい']] as const) for (const sure of [true, false]) {
    let open = false;
    const safety = createSafety({ region: () => 'auto', broadcast: value => { open ||= value.open; }, guess: () => 'US', inCall: () => true });
    safety.chat.read('a', first); assert.equal(open, false);
    const verdict = gateClip({ herVoice: () => true, herText: () => her, fragment: (_owner, text, without, went) => safety.overheard(text, false, without, went) } as UtteranceGatePorts, 'controls', second, new ArrayBuffer(0), { sure, herStart: her });
    if (verdict.pass) safety.chat.read('b', second);
    assert.ok(open, `${first}｜${second} to her 「${her}」 ${sure ? 'sure' : 'unsure'}`);
  }
});

test('what may have been her own voice neither stands between two halves for the help card nor hides the second one', () => {
  const card = (...said: [string, (readonly string[])?][]): boolean => {
    let open = false;
    const safety = createSafety({ region: () => 'auto', broadcast: value => { open ||= value.open; }, guess: () => 'US', inCall: () => true });
    said.forEach(([text, without], i) => { if (without) safety.overheard(text, false, without); else safety.chat.read('r' + i, text); });
    return open;
  };
  assert.ok(card(['我真的不想'], ['再问了', []], ['活了']), 'her "怎么了" misheard, between them');
  assert.ok(card(['我真的'], ['不想'], ['再问了', []], ['在这', []], ['再问', []], ['活了']), 'and more than one');
  assert.ok(card(['我真的不想'], ['嗯活了', ['活了']]), 'some of hers stuck to it');
  assert.equal(card(['我真的不想'], ['再问了', []], ['出门']), false);
  assert.equal(card(['今天好忙'], ['饿死了', ['死了', '饿死']]), false, 'an everyday word, whole as it is');
});

test('word for word how she began, and not surely the user\'s: hers, not even for the card', () => {
  const read: string[] = [];
  gateClip({ herVoice: () => true, herText: () => '死心塌地陪你。', fragment: (_owner, text) => read.push(text) } as UtteranceGatePorts, 'controls', '死心', new ArrayBuffer(0), { sure: false, herStart: '死心塌地陪你。' });
  assert.deepEqual(read, []);
});

test('what nobody can tell apart from her echo stops her once in a row at most, until the user is heard in her silence', () => {
  const on = new OnTheWay(), level = new Float32Array(CHUNK).fill(USER);
  assert.deepEqual([on.mayStop(), on.mayStop(), on.mayStop(), on.mayStop()], [true, false, false, false]);
  for (let i = 0; i < 8; i++) on.quiet(level, RATE, USER, true);
  assert.equal(on.mayStop(), true);
});
