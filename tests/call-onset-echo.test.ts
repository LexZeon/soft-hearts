/**
 * docs/claude/2026-12-26-call-onset.md, the third round: her own voice in the microphone, nobody speaking, never becomes a line of the user's: not her
 * last sound, not a sentence of hers further on, not misheard. And what the user said beside her stays, without her words in it. Synthetic audio only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeUtterance, type GateInput, type OnWayWords } from '../shared/behaviors/interrupt/judge';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { OnTheWay } from '../src/voice/voice-call/on-the-way';
import { RATE, mic, mix, wavSeconds, type Mic } from './helpers/call-mic';
import { callWorld, until, CALL_TEST } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const QUIET = 0.0005, USER = 0.12, CHUNK = 1365, MS = CHUNK / RATE * 1000;
const HERS = '今晚月亮很亮我们出去散步吧', BEFORE = '你把外套穿上别着凉了', USERS = '请把蓝色雨伞放在门口';
let seed = 1;
const sound = (rms: number): Float32Array => { let x = seed++ * 9301 + 49297; return Float32Array.from({ length: CHUNK }, () => { x = (x * 9301 + 49297) % 233280; return (x / 233280 * 2 - 1) * rms * Math.sqrt(3); }); };
async function feed(m: Mic, ms: number, user: number, her = 0): Promise<void> { for (let t = 0; t < ms; t += MS) { m.feed(her ? mix(sound(user), sound(her)) : sound(user)); await m.settle(); } }
interface Sent { seconds: number; onWay?: { sure: boolean; beside?: true; clear?: true; over?: true } }
/** What the window hands to recognition, with its word on each clip. */
function sent(): Sent[] {
  const out: Sent[] = [], submit = window.desktop.submitVoicePcm.bind(window.desktop);
  window.desktop.submitVoicePcm = async value => { out.push({ seconds: wavSeconds(value.wav), ...(value.onWay ? { onWay: value.onWay } : {}) }); return submit(value); };
  return out;
}
async function known(m: Mic, echo: number): Promise<void> {
  m.media.setCall(callKnobsFor('speakers'));
  m.media.setSpeaking(true); await feed(m, 3000, QUIET, echo); m.media.setSpeaking(false); await feed(m, 2500, QUIET); m.media.onWayHeld(true);
  await feed(m, 900, USER); await feed(m, 1500, QUIET);
}
const judged = (text: string, onWay: Partial<OnWayWords> = {}, more: Partial<GateInput> = {}) => judgeUtterance({ text, continuous: true, herText: HERS, levels: null, overHer: false, onWay: { sure: false, herStart: HERS, herLines: BEFORE + '。' + HERS, ...onWay }, ...more } as GateInput);

// ---------------------------------------------------------------- the words

test('her echo is told by any line she has just said, with characters misheard, not only by how she began', () => {
  for (const text of [HERS, BEFORE, '今晚月他很亮我们出去散近吧', '亮我们出去散步', '你把外套穿路别着边了'])
    for (const beside of [undefined, true] as const) for (const overHer of [false, true]) {
      const verdict = judged(text, beside ? { beside } : {}, { overHer });
      assert.equal(verdict.pass, false, `${text} ${beside} ${overHer}`);
      assert.equal(!verdict.pass && verdict.held, 'echo', text);
    }
});

test('the user\'s sentence with hers before, behind or on both sides: the user\'s part is the line', () => {
  for (const [text, say] of [[HERS + USERS, USERS], [USERS + HERS, USERS], [BEFORE + USERS + '今晚月亮很亮我们', USERS], ['今晚月他很亮我们出去散近吧' + USERS, USERS]] as const) {
    const verdict = judged(text, { beside: true });
    assert.ok(verdict.pass, text);
    assert.equal(verdict.pass && verdict.say, say);
  }
});

test('an ordinary sentence of the user\'s beside her voice is not taken apart', () => {
  for (const text of [USERS, '我今天下班有点累', '晚上我们吃什么']) { const verdict = judged(text, { beside: true }); assert.ok(verdict.pass && verdict.say === undefined, text); }
});

test('two or three characters beside her that are how a phrase of hers begins or ends: her echo cut at a pause, never a line of the user\'s', () => {
  const lines = { herStart: '嗯，我在呢。你慢慢说', herLines: '好呀，明天去散步吧。嗯，我在呢。你慢慢说' };
  for (const [text, clear] of [['我在呢', true], ['我在呢', false], ['散步吧', true], ['好呀', false], ['步吧', false]] as const) for (const overHer of [false, true]) {
    const verdict = judged(text, { beside: true, ...(clear ? { clear } : {}), ...lines }, { overHer, herText: lines.herStart });
    assert.equal(verdict.pass, false, `${text} ${clear} ${overHer}`);
    if (clear) assert.equal(!verdict.pass && verdict.held, 'fragment', 'louder than her echo was: the help card still reads it');
  }
  // What the user answers beside her: their own words, one of hers picked out, or a phrase of hers louder than she is.
  for (const [text, clear] of [['明天去', false], ['去散步', true], ['活了', false], ['好呀', true], ['不去', false]] as const)
    assert.equal(judged(text, { beside: true, ...(clear ? { clear } : {}), ...lines }).pass, text !== '明天去', text);
});

test('her first phrase misheard beside her, as long and with the same last character: no line of the user\'s, and always read by the help card', () => {
  for (const clear of [true, false]) for (const text of ['再问了', '不活了']) {
    const verdict = judged(text, { beside: true, ...(clear ? { clear: true as const } : {}), herStart: '怎么了？跟我说说吧', herLines: '' });
    assert.equal(!verdict.pass && verdict.held, 'fragment', text);
  }
  assert.ok(judged('我真的不想活了', { beside: true, herStart: '怎么了？跟我说说吧', herLines: '' }).pass);
});

test('a word or two that were over while she was still speaking are held as over her voice, though she pauses by the time they are known', () => {
  for (const clear of [true, false]) { const verdict = judged('门口', { beside: true, during: true, ...(clear ? { clear: true as const } : {}) }); assert.equal(!verdict.pass && verdict.held, 'fragment'); }
  assert.ok(judged('门口', { beside: true, clear: true }).pass, 'said into her last word: the answer');
  assert.ok(judged('别说了', { beside: true, during: true }, { attentive: true }).pass);
  assert.ok(judged('停', { beside: true, during: true }, { attentive: true }).pass);
  assert.ok(judged('放门口吧', { beside: true, during: true }).pass);
});

test('the window says so of what was over while she spoke, and not of what went on after her', async () => {
  for (const after of [false, true]) await mic(async m => {
    await known(m, 0.02); const out = sent();
    m.media.setSpeaking(true); await feed(m, 2000, QUIET, 0.02); await feed(m, 700, USER, 0.02);
    if (after) { m.media.setSpeaking(false); await feed(m, 700, USER); await feed(m, 2500, QUIET); } else await feed(m, 2500, QUIET, 0.02);
    assert.ok(out.length > 0); assert.equal(out.some(clip => (clip.onWay as { during?: true } | undefined)?.during === true), !after, JSON.stringify(out));
  });
});

test('not known whose, but it stands out by its sound and nothing in it is hers: a sentence of somebody else; without the sound\'s word it takes a longer one', () => {
  const short = '蓝色雨伞放门口', garbled = '你好外面穿他别那凉有了'; // (her line before, half of it misheard)
  assert.ok(judged(short, { clear: true }, { overHer: true }).pass);
  for (const text of [short, garbled]) { const plain = judged(text, {}, { overHer: true }); assert.equal(!plain.pass && plain.held, 'fragment', text); }
  assert.ok(judged(USERS, {}, { overHer: true }).pass);
  assert.ok(judged(USERS).pass);
  const inEnglish = (text: string) => judged(text, { herStart: 'I am here, take your time, I am listening to you.', herLines: '' }, { overHer: true }).pass;
  assert.deepEqual([inEnglish('I left my keys at the office again'), inEnglish('left my keys')], [true, false]);
});

test('louder than her echo was, and still word for word hers (the volume was turned up): hers; the user saying some of her words again: all of it', () => {
  for (const text of [HERS, BEFORE, '今晚月亮他亮我们出去']) { const verdict = judged(text, { beside: true, clear: true }); assert.equal(!verdict.pass && verdict.held, 'echo', text); }
  const again = judged('你刚才说今晚月亮很亮我怎么没看到呢', { beside: true, clear: true });
  assert.ok(again.pass && again.say === undefined);
});

test('a clip handed in with the window\'s word goes by her words at the host\'s own door, whoever hands it in', CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say('今天好累');
    const reply = await (async () => { await until(() => w.starts().length === 1 && w.text(w.starts()[0]!).length > 0, 'her text'); return w.starts()[0]!; })();
    w.voiced(reply); w.quiet();
    const rows = w.rows().length, held = w.held.length;
    w.onWay('unsure', HERS); await w.say(HERS, { expectHeld: true });
    w.onWay('unsure', HERS); await w.say(BEFORE, { expectHeld: true }); // her sentence before this one, a second late
    assert.equal(w.held.length, held + 2); assert.equal(w.held.at(-1)!.kind, 'echo'); assert.equal(w.rows().length, rows);
  }, { herText: () => HERS, herLines: () => BEFORE + '。' + HERS });
});

// ---------------------------------------------------------------- the sound

test('the last of her voice comes late, and she goes on: that sound is not the user having begun first', async () => {
  for (const echo of [0.02, 0.05]) for (const tail of [330, 500, 600, 700]) await mic(async m => {
    await known(m, echo);
    const out = sent(); m.ways.length = 0;
    m.media.setSpeaking(true); await feed(m, 900, QUIET, echo); m.media.setSpeaking(false);
    await feed(m, tail, QUIET, echo); // it is still in the room, or in the speaker's own buffer
    m.media.setSpeaking(true); await feed(m, 2500, QUIET, echo); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.ok(!m.ways.includes('sure') && !m.events.includes('barge-in'), JSON.stringify(m.ways));
    for (const clip of out) assert.ok(clip.onWay && !clip.onWay.sure, JSON.stringify(out));
  });
});

test('how loud she is here is not known: a long sound beside her is not thrown away, its words tell; told that it was her, it is known', async () => {
  await mic(async m => {
    m.media.setCall(callKnobsFor('speakers')); const out = sent();
    m.media.setSpeaking(true); await feed(m, 3400, QUIET, 0.03); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.equal(out.length, 1); assert.equal(out[0]!.onWay?.sure, false); assert.ok(out[0]!.seconds > 2.5);
    m.media.onWayHeld(true); out.length = 0; m.media.nextIsReply(); await feed(m, 1500, QUIET);
    m.media.setSpeaking(true); await feed(m, 3400, QUIET, 0.03); m.media.setSpeaking(false); await feed(m, 1500, QUIET);
    assert.deepEqual(out, [], 'from then on her own voice goes nowhere');
  });
});

test('the volume is turned up in the middle of a call: her voice over what was known of it is still told by its words', async () => {
  await mic(async m => {
    await known(m, 0.02); const out = sent();
    m.media.setSpeaking(true); await feed(m, 600, QUIET, 0.02); await feed(m, 2500, QUIET, 0.2); m.media.setSpeaking(false); await feed(m, 2000, QUIET);
    assert.ok(out.length > 0 && out.every(clip => clip.onWay && !clip.onWay.sure), JSON.stringify(out));
  });
});

test('the volume stays up: a clip whose words were hers tells how loud she is now, and her next replies are not sent at all; one that was not hers teaches nothing', async () => {
  for (const hers of [true, false]) await mic(async m => {
    await known(m, 0.02); const out = sent(), reply = async () => { m.media.setSpeaking(true); await feed(m, 3000, QUIET, USER); m.media.setSpeaking(false); await feed(m, 1500, QUIET); };
    await reply(); assert.ok(out.length > 0); m.media.onWayHeld(hers); await feed(m, 1500, QUIET); out.length = 0;
    await reply(); assert.equal(out.length === 0, hers, JSON.stringify(out));
    assert.ok(out.every(clip => clip.onWay && !clip.onWay.beside), 'nobody knows whose it is: not an ordinary clip');
  });
});

test('what one clip teaches weighs no more than the same time of her voice', () => {
  const on = new OnTheWay(), level = (rms: number) => new Float32Array(CHUNK).fill(rms);
  for (let i = 0; i < 47; i++) on.push(level(0.02), RATE, 0.02, true, 0.01, true); // four seconds
  on.sent(new Float32Array(RATE).fill(USER), RATE); on.wasHers(true); // one second
  assert.ok((on.known ?? 1) < 0.03, String(on.known));
  for (let i = 0; i < 3; i++) { on.sent(new Float32Array(RATE).fill(USER), RATE); on.wasHers(true); }
  assert.ok((on.known ?? 0) > 0.1, 'again and again: she is that loud now');
});

test('the user says her words again, loudly, once: that does not become how loud she is', async () => {
  await mic(async m => {
    await known(m, 0.02); const out = sent();
    m.media.setSpeaking(true); await feed(m, 4000, QUIET, 0.02); await feed(m, 900, USER, 0.02); await feed(m, 2500, QUIET, 0.02); m.media.setSpeaking(false); await feed(m, 800, QUIET);
    m.media.onWayHeld(true); await feed(m, 1500, QUIET); out.length = 0;
    m.media.setSpeaking(true); await feed(m, 170, QUIET, 0.02); await feed(m, 600, USER, 0.02); await feed(m, 2500, QUIET, 0.02);
    assert.ok(out.length > 0, 'the user is still heard as she begins');
  });
});

test('twice as loud as her echo is not surely the user, however often the user was heard', () => {
  const on = new OnTheWay(), at = (level: number) => new Float32Array(CHUNK).fill(level);
  for (let i = 0; i < 40; i++) on.push(at(0.06), RATE, 0.06, true, 0.01, true);
  for (let i = 0; i < 20; i++) on.quiet(at(USER), RATE, i > 8 ? USER : QUIET, i > 8);
  on.begin();
  for (let i = 0; i < 30; i++) { const level = i < 5 ? USER : 0.03; if (on.push(at(level), RATE, level, i < 5, 0.05, true) === 'cut') break; }
  assert.equal(on.verdict(), 'unsure');
});

test('the quiet after she stopped is not how loud she is', () => {
  const on = new OnTheWay(), at = (level: number) => new Float32Array(CHUNK).fill(level);
  on.begin();
  for (let i = 0; i < 8; i++) on.push(at(0.05), RATE, 0.05, true, 0.01, true);
  for (let i = 0; i < 4; i++) on.push(at(QUIET), RATE, QUIET, false, 0.01, true); // her last sentence is read, and is over a moment before she is said to be silent
  for (let i = 0; i < 20; i++) if (on.push(at(QUIET), RATE, QUIET, false, 0.01, false) === 'cut') break;
  on.verdict();
  assert.equal(on.usual, null);
});

test('her voice is turned down, or she speaks more softly: how loud she is follows', () => {
  const on = new OnTheWay(), reply = (level: number) => { on.begin(); for (let i = 0; i < 70 && on.open; i++) if (on.push(new Float32Array(CHUNK).fill(level), RATE, level, true, 0.01, true) === 'cut') { on.verdict(); on.take(); on.wasHers(true); } };
  reply(0.08); reply(0.08); const loud = on.known ?? 0;
  for (let i = 0; i < 6; i++) reply(0.03);
  assert.ok(loud > 0.07 && (on.known ?? 1) < 0.04, loud + ' ' + on.known);
});

test('she fell silent before the user began: their whole sentence is an ordinary one, or told apart by its words alone', async () => {
  for (const echo of [0, 0.02]) for (const short of [250, 600, 1200]) for (const gap of [50, 150, 250, 350, 450, 600, 900]) await mic(async m => {
    await known(m, echo); const out = sent();
    m.media.setSpeaking(true); await feed(m, short, QUIET, echo); m.media.setSpeaking(false); await feed(m, gap, QUIET); await feed(m, 1000, USER); await feed(m, 2500, QUIET);
    assert.ok(out.some(clip => clip.seconds >= 1 && (!clip.onWay || clip.onWay.beside)), `${echo} ${short} ${gap}: ${JSON.stringify(out)}`);
  });
});

// ---------------------------------------------------------------- the other window

test('the microphone is heard just as the call moves to another character: refused for the old capture, said again for the new one', async () => {
  await mic(async m => {
    m.media.setCall(callKnobsFor('speakers'));
    let open = 'next'; const told: string[] = []; // the host has moved already; this window hears of it a moment later
    window.desktop.signalVoiceCapture = (async (id: string, signal: unknown) => { if (typeof signal === 'object' && signal && 'hearing' in signal) { if (id === open) told.push(id); return id === open; } return true; }) as typeof window.desktop.signalVoiceCapture;
    m.media.tellHearing(true); await m.settle();
    assert.deepEqual(told, []);
    m.media.receiveVoiceMove({ type: 'revoked', epoch: 'epoch', owner: 'controls', next: { captureSessionId: 'next', epoch: 'epoch-2' } } as never); await m.settle();
    assert.deepEqual(told, ['next']);
  });
});
