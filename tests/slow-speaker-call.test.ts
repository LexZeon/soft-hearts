// 2026-12-30 (docs/claude/2026-12-30-slow-speaker.md): behind a speaker that takes 46-58 s to wake no microphone opens, and the 45 s an opening
// nobody answers is given ended the call. The window now tells the host that the speaker is what is waited for: up to 120 s then, and every window says
// so. A microphone that does not answer beside a speaker that is awake is given up as before. A longer wait must never open a microphone that was
// turned off meanwhile. The window's real MicrophoneInput on the real capture host; one made-up clock, no real waiting.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MIC_AFTER_SPEAKER_MS, OPENING_WAIT_MS, OpeningWaits, SPEAKER_WAIT_MS } from '../electron/senses/opening-wait';
import { senseLostOf } from '../electron/senses/switch-hand';
import { micHeard } from '../electron/voice/voice-call/window-signals';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { parseAudioCaptureAck } from '../shared/senses/audio-capture';
import { describeVoiceCallEntry } from '../shared/voice/voice-call-journal';
import { CALL_SAYS_TEXT, VOICE_CALL_TEXT, callSaysOf, isCallSays, micEndReason, type VoiceCallView } from '../shared/voice/voice-call';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { SPEAKER_TOLD_MS } from '../src/senses/speaker-wait';
import { mountBottomBar } from '../src/stage/window-controls/bottom-bar';
import { SHORTER_BAR_WORDS } from '../src/stage/window-controls/texts';
import { MEDIA_WAKE_READY_LIMIT_MS } from '../src/voice/media-wake';
import { SharedAudioOutput } from '../src/voice';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { setUiLanguage, uiText } from '../src/foundation/ui-language';
import { smallWindow } from './helpers/i259-small-window';
import { browser, pause } from './helpers/two-name-mic';

const HERS = 'controls' as const;

/**
 * `speaker`: the second it wakes at (0: awake). `mic`: seconds the microphone takes after that (null: it never answers). `her`: her voice's clock on
 * that speaker goes. `element`: what the inaudible element does: with the speaker, never (the microphone holds the audio thread), or refused.
 * `opens`: the microphone opens at once, speaker or not, and only its sound waits (as echo cancellation does; no stand-in here).
 */
function call(o: { speaker?: number; mic?: number | null; her?: boolean; element?: 'speaker' | 'never' | 'refused'; opens?: boolean } = {}) {
  const b = browser(o.opens ? { plain: 'fails' } : { hold: 'main' }), { speaker = 0, mic = 0, element = 'speaker' } = o;
  b.mode.holdList = speaker > 0 && !o.opens;
  let now = 0, ids = 0, asks = 0, playing = 0;
  const lost: [number, unknown][] = [], heard: number[] = [], told: string[] = [], errors: string[] = [], wake: (() => void)[] = [], limits = new Set<{ at: number; run(): void }>();
  let input: MicrophoneInput | undefined;
  const host: AudioCaptureHost = new AudioCaptureHost({ now: () => now, later: (run, ms) => { const one = { at: now + ms, run }; limits.add(one); return () => { limits.delete(one); }; }, available: () => true,
    lost: (_source, _owner, _token, how) => { lost.push([now / 1000, how]); }, id: () => `mic-${++ids}`,
    publish: state => { void input?.apply(state.slots.microphone).catch(error => { errors.push(String(error)); }); } });
  input = new MicrophoneInput({ owner: HERS, onPcm() {}, onError: message => { errors.push(message); }, onReady: on => { if (on) heard.push(now / 1000); },
    acknowledge: async value => { told.push(value.phase); return host.ack(HERS, value); }, speakerClock: () => o.her ? now / 1000 : null,
    askSpeaker: () => { asks++; playing++; let on = true; return { stop: () => { if (on) { on = false; playing--; } },
      awake: element === 'refused' ? Promise.resolve(false) : element === 'never' ? new Promise(() => {}) : now >= speaker * 1000 ? Promise.resolve(true) : new Promise(resolve => { wake.push(() => resolve(true)); }) }; } });
  const secs = async (until: number) => {
    while (now < until * 1000) {
      now += 1000; b.later(1000); await pause(10);
      for (const one of [...limits]) if (one.at <= now && limits.delete(one)) one.run();
      if (now === speaker * 1000) { b.mode.holdList = false; for (const go of wake.splice(0)) go(); await pause(0); }
      if (mic !== null && now >= (speaker + mic) * 1000 && b.mode.hold) { b.mode.hold = false; b.release(); await pause(20); }
      if (!b.mode.hold && b.open().length && (!o.opens || mic !== null && now >= (speaker + mic) * 1000)) await b.run(o.opens ? 300 : 20, b.open());
    }
  };
  return { b, host, input, lost, heard, told, errors, secs, asks: () => asks, playing: () => playing,
    done: async () => { b.mode.hold = b.mode.holdList = false; const off = input!.dispose(); b.release(); await off; b.restore(); } };
}

test('the limits: a speaker gets what her voice gives it, and the user is told well before the shorter one is over', () => {
  assert.equal(SPEAKER_WAIT_MS, MEDIA_WAKE_READY_LIMIT_MS);
  assert.ok(SPEAKER_TOLD_MS <= 20_000 && SPEAKER_TOLD_MS + 15_000 < OPENING_WAIT_MS);
});

for (const [wakes, says] of [[20, 'heard'], [40, 'heard'], [50, 'heard'], [70, 'heard'], [118, 'heard'], [130, 'speaker-asleep']] as const) {
  test(`a speaker that wakes after ${wakes} s: ${says === 'heard' ? 'she hears a moment later' : 'given up at 120 s, and it is the speaker that is named'}`, async () => {
    const w = call({ speaker: wakes });
    try {
      w.host.setChat(HERS); await w.secs(140);
      if (says === 'heard') { assert.deepEqual(w.lost, []); assert.ok(w.heard[0]! >= wakes && w.heard[0]! <= wakes + 1, `heard at ${w.heard[0]}`); assert.equal(w.b.open().length > 0, true); }
      else {
        assert.deepEqual(w.lost, [[SPEAKER_WAIT_MS / 1000, says]]); assert.deepEqual(w.heard, []);
        assert.deepEqual(w.b.open(), [], 'woken after all: nothing opens any more'); assert.equal(w.playing(), 0);
      }
    } finally { await w.done(); }
  });
}

for (const [what, o] of [['the speaker is awake', {}], ['the element cannot play: nothing is known of the speaker', { element: 'refused' }],
  ['it holds the audio thread, so the element cannot play either, but her voice goes on on that speaker', { element: 'never', her: true }]] as const) {
  test(`a microphone that never answers is given up at 45 s as before, as the microphone: ${what}`, async () => {
    const w = call({ mic: null, ...o });
    try {
      w.host.setChat(HERS); await w.secs(130);
      assert.deepEqual(w.lost, [[OPENING_WAIT_MS / 1000, 'timeout']]);
      assert.ok(!w.told.includes('speaker-asleep')); assert.equal(w.playing(), 0, 'nothing inaudible is left playing');
    } finally { await w.done(); }
  });
}

test('the speaker wakes and the microphone does not: it has 45 s in all, or a little after the speaker, and it is the microphone that is named', async () => {
  for (const [wakes, ends] of [[25, 45], [60, 60 + MIC_AFTER_SPEAKER_MS / 1000], [118, 120]] as const) {
    const w = call({ speaker: wakes, mic: null });
    try { w.host.setChat(HERS); await w.secs(140); assert.deepEqual(w.lost, [[ends, 'timeout']], `woke at ${wakes}`); } finally { await w.done(); }
  }
});

test('the usual opening asks nothing of the speaker; one that is heard before it is time takes the question back', async () => {
  const w = call({ speaker: 13 });
  try { w.host.setChat(HERS); await w.secs(60); assert.equal(w.asks(), 0); assert.ok(w.told.every(one => one === 'ready')); assert.equal(w.host.speakerAsleep('microphone'), false); } finally { await w.done(); }
  const slow = call({ speaker: 30 });
  try {
    slow.host.setChat(HERS); await slow.secs(19); assert.equal(slow.host.speakerAsleep('microphone'), false); assert.equal(slow.playing(), 1);
    await slow.secs(21); assert.equal(slow.host.speakerAsleep('microphone'), true);
    await slow.secs(32); assert.equal(slow.host.speakerAsleep('microphone'), false); assert.equal(slow.playing(), 0);
  } finally { await slow.done(); }
});

// ---- the microphone opens at once and brings nothing: open is not heard

for (const [wakes, mic, at, says] of [[118, 0, 118, 'heard'], [70, 0, 70, 'heard'], [130, 0, 120, 'speaker-asleep'], [70, null, 70 + MIC_AFTER_SPEAKER_MS / 1000, 'timeout'], [0, null, 45, 'timeout']] as const) {
  test(`open at once behind a speaker that wakes at ${wakes} s${mic === null ? ', and it never brings a sound' : ''}: ${says} at ${at} s`, async () => {
    const w = call({ speaker: wakes, mic, opens: true });
    try {
      w.host.setChat(HERS); await w.secs(5); assert.equal(w.host.opening('microphone'), false, 'it is open'); assert.deepEqual(w.heard, []);
      await w.secs(140);
      if (says === 'heard') { assert.deepEqual(w.lost, []); assert.ok(w.heard[0]! >= at && w.heard[0]! <= at + 1, `heard at ${w.heard[0]}`); await w.secs(300); assert.deepEqual(w.lost, [], 'heard once, it is not timed any more'); assert.equal(w.b.open().length, 1); }
      else { assert.deepEqual(w.lost, [[at, says]]); assert.deepEqual(w.heard, []); assert.deepEqual(w.b.open(), [], 'closed'); }
      assert.equal(w.host.speakerAsleep('microphone'), false, 'nothing goes on saying that the speaker is not awake'); assert.equal(w.playing(), 0); assert.deepEqual(w.errors, []);
    } finally { await w.done(); }
  });
}

test('the user says nothing for five minutes: a microphone that brings silence is heard, and the call goes on', async () => {
  const w = call({ opens: true });
  try {
    w.b.mode.quiet = true;
    w.host.setChat(HERS); await w.secs(300);
    assert.equal(w.heard.length, 1); assert.ok(w.heard[0]! <= 2, `heard at ${w.heard[0]}`);
    assert.deepEqual(w.lost, [], 'a quiet user is no broken microphone'); assert.equal(w.b.open().length, 1); assert.deepEqual(w.errors, []);
  } finally { await w.done(); }
});

test('the browser takes the silent one back every 15 s: it is asked for again for as long as the speaker is waited for, and then heard, or given up as the speaker', async () => {
  for (const [wakes, says] of [[110, 'heard'], [130, 'speaker-asleep']] as const) {
    const w = call({ speaker: wakes, opens: true }), born = new Map<unknown, number>();
    try {
      w.host.setChat(HERS);
      for (let s = 1; s <= 140; s++) {
        await w.secs(s);
        for (const one of w.b.open()) { if (!born.has(one)) born.set(one, s); if (s < wakes && s - born.get(one)! >= 15) w.b.end(one); }
        await pause(80); // the waits before it is asked for again
      }
      assert.ok(born.size > 6, `asked for ${born.size} times`); assert.deepEqual(w.errors, []);
      if (says === 'heard') { assert.deepEqual(w.lost, []); assert.ok(w.heard[0]! <= wakes + 1); assert.equal(w.b.open().length, 1); }
      else { assert.deepEqual(w.lost, [[120, says]]); assert.deepEqual(w.b.open(), []); }
    } finally { await w.done(); }
  }
});

test('only the rhythm is left of a call whose microphone had brought nothing: nobody listens for its sound any more, and it stays on', async () => {
  const w = call({ mic: null, opens: true });
  try {
    w.host.setChat(HERS); w.host.setDance(true, 'microphone'); await w.secs(10);
    w.host.setChat(null); await w.secs(200);
    assert.deepEqual(w.lost, []); assert.equal(w.host.getState().slots.microphone?.dance, true); assert.equal(w.b.open().length, 1); assert.equal(w.playing(), 0);
  } finally { await w.done(); }
});

// ---- privacy: the longer wait ends with every way of turning it off, at once and for good

const ways: Record<string, (w: ReturnType<typeof call>) => void> = {
  'hung up or switched off': w => { w.host.setChat(null); },
  'the screen is locked': w => { w.host.rest(true); },
  'the window leaves': w => { w.host.revokeOwner(HERS); },
  'everything ends (quit)': w => { w.host.clear(); },
};
for (const opens of [false, true]) for (const [way, off] of Object.entries(ways)) {
  test(`${way} at any moment of the wait${opens ? ' for the sound of an open one' : ''}: nothing opens later, and nothing is said to have gone wrong`, async () => {
    for (const at of [3, 18, 21, 44, 47, 69, 70]) {
      const w = call({ speaker: 70, mic: 2, opens });
      try {
        w.host.setChat(HERS); await w.secs(at);
        const asked = w.b.asked.length;
        off(w); assert.equal(w.playing(), 0, `${at} s: the speaker is not asked any more, at once`);
        await pause(1);
        assert.equal(w.host.getState().slots.microphone, null, `${at} s: the host holds nothing`);
        assert.equal(w.host.opening('microphone'), false); assert.equal(w.host.speakerAsleep('microphone'), false); 
        await w.secs(140); // the speaker wakes, and the microphone that was asked for is answered
        assert.deepEqual(w.b.open(), [], `${at} s: no microphone is open`); assert.equal(w.b.asked.length, asked, `${at} s: none was asked for`);
        assert.deepEqual(w.heard, []); assert.deepEqual(w.errors, []);
        assert.deepEqual(w.lost.filter(([, how]) => how), [], `${at} s: no device is said to be lost`);
      } finally { await w.done(); }
    }
  });
}

test('hung up in the wait and called again: the old one stays closed, and the new one has its own whole wait', async () => {
  const w = call({ speaker: 100 });
  try {
    w.host.setChat(HERS); await w.secs(30); w.host.setChat(null); await w.secs(32); w.host.setChat(HERS);
    await w.secs(99); assert.deepEqual(w.lost, []); assert.equal(w.host.speakerAsleep('microphone'), true);
    await w.secs(105); assert.deepEqual(w.lost, []); assert.ok(w.heard.length > 0);
    assert.ok(w.b.open().length <= 2, 'one microphone, at most its stand-in beside it');
  } finally { await w.done(); }
});

test('a word about the speaker is only taken for the capture that is wanted, and never as "it is closed"', () => {
  let ids = 0; const lost: unknown[] = [], host = new AudioCaptureHost({ available: () => true, publish() {}, lost: (_s, _o, _t, how) => { lost.push(how); }, id: () => `mic-${++ids}`, later: () => () => {} });
  host.setChat(HERS);
  const old = host.getState().slots.microphone!, word = (phase: 'speaker-asleep' | 'speaker-awake' | 'released', of = old, owner: 'controls' | 'pet' = HERS) => host.ack(owner, { id: of.id, source: of.source, revision: phase === 'released' ? of.revision + 1 : of.revision, phase }); // no-pet-ok: the window ids of a capture
  assert.equal(word('speaker-asleep', old, 'pet'), false, 'the other window has nothing to say'); // no-pet-ok: the same
  assert.equal(word('speaker-asleep'), true);
  host.setChat(null); host.setChat(HERS);
  assert.equal(host.getState().slots.microphone, null, 'the next one waits until the first is closed');
  for (const phase of ['speaker-asleep', 'speaker-awake'] as const) assert.equal(word(phase), false);
  assert.equal(host.getState().slots.microphone, null, 'it is not closed by that word');
  assert.equal(word('released'), true); assert.notEqual(host.getState().slots.microphone?.id, old.id); assert.equal(host.speakerAsleep('microphone'), false);
  assert.equal(parseAudioCaptureAck({ id: 'a', source: 'microphone', revision: 1, phase: 'speaker-asleep', why: 'busy' }), null);
});

test('a window that says it again and again moves the end nowhere', () => {
  let now = 0; const timers = new Set<{ at: number; run(): void }>(), over: unknown[][] = [];
  const waits = new OpeningWaits<'m'>({ now: () => now, later: (run, ms) => { const one = { at: now + ms, run }; timers.add(one); return () => timers.delete(one); }, over: (...why) => { over.push([now, ...why]); } });
  waits.follow('m', 'a');
  while (now < 300_000) { now += 1000; for (const one of [...timers]) if (one.at <= now) { timers.delete(one); one.run(); } if (!over.length) waits.speaker('m', now % 2000 === 0); }
  assert.equal(over.length, 1); assert.ok((over[0]![0] as number) <= SPEAKER_WAIT_MS, String(over[0])); assert.equal(timers.size, 0);
});

test('her voice\'s clock counts for the speaker only while it really runs on the system\'s own', () => {
  const clock = (over: object) => Object.getOwnPropertyDescriptor(SharedAudioOutput.prototype, 'speakerClock')!.get!.call({ where: 'default', waker: { resting: false }, context: { currentTime: 7 }, ...over });
  assert.equal(clock({}), 7);
  for (const over of [{ where: 'chosen' }, { where: 'silent' }, { where: 'moving' }, { waker: { resting: true } }, { waker: null }]) assert.equal(clock(over), null, JSON.stringify(over));
});

// ---- what every place says

const CALL: VoiceCallView = { on: true, owner: 'pet', since: 1, ended: null, fillers: null }; // no-pet-ok: the call host's name for her window

test('the view carries it only while nothing is heard, and the full screen says the same words', () => {
  assert.deepEqual(micHeard({ hears: false }, {}, true), { micWaiting: true, speakerAsleep: true });
  assert.deepEqual(micHeard({ hears: false }, {}, false), { micWaiting: true }); assert.deepEqual(micHeard({ hears: true }, {}, true), {});
  assert.equal(callSaysOf({ ...CALL, micWaiting: true, speakerAsleep: true }), 'speaker'); assert.equal(isCallSays('speaker'), true);
  assert.equal(callSaysOf({ ...CALL, speakerAsleep: true }), 'listening'); assert.equal(callSaysOf({ ...CALL, micWaiting: true, speakerAsleep: true, locked: true }), 'locked');
  assert.equal(CALL_SAYS_TEXT.speaker, VOICE_CALL_TEXT.speaker);
});

for (const kind of ['pet', 'controls'] as const) test(`${kind === 'controls' ? 'the other window' : 'the call\'s window and its talk box'} change from 「在接通」 to the speaker, and back`, async t => { // no-pet-ok: the window kinds
  const w = smallWindow(t), states: { waiting: boolean; speakerAsleep?: true }[] = []; let push!: (view: VoiceCallView) => void;
  const controls = new CallControls({ windowKind: kind, voice: () => DEFAULT_SETTINGS.voice, audio: { duck() {}, sinkChanged() {} } as never, replyBusy: () => false, notify() {}, onBarState: state => { states.push(state as never); },
    api: { getVoiceCall: async () => ({ on: false, owner: null, since: null, ended: null, fillers: null }), onVoiceCall: (fn: typeof push) => { push = fn; } } as never, media: () => ({ setCall() {}, setEchoGuard() {}, tellHearing() {} }) });
  await controls.init(w.byId('voice-action-slot') as unknown as HTMLElement); controls.advisor = null;
  const says = () => (controls as unknown as { mark: HTMLElement }).mark.textContent;
  push({ ...CALL, micWaiting: true }); assert.equal(says(), VOICE_CALL_TEXT.connecting);
  push({ ...CALL, micWaiting: true, speakerAsleep: true }); assert.equal(says(), VOICE_CALL_TEXT.speaker);
  if (kind === 'pet') assert.equal(states.at(-1)!.speakerAsleep, true); // no-pet-ok: the window kind
  push({ ...CALL, micWaiting: true }); assert.equal(says(), VOICE_CALL_TEXT.connecting); assert.equal(states.at(-1)!.speakerAsleep, undefined);
});

test('the talk box says it, shorter in a narrow one; without its own words it says it is connecting', () => {
  const input = { placeholder: '', value: '', addEventListener() {} }, bar = { classList: { add() {}, toggle() {} }, ownerDocument: { createElement: () => ({ setAttribute() {} }) }, prepend() {} };
  const words = { base: 'b', first: 'f', waiting: 'w', listening: 'l', her: 'h' }, waiting = { inCall: true, herTurn: false, waiting: true, speakerAsleep: true } as const;
  const box = mountBottomBar({ bar, input, form: { addEventListener() {} } } as never, () => ({ ...words, speaker: VOICE_CALL_TEXT.speaker }), null);
  box.call(waiting); assert.equal(input.placeholder, VOICE_CALL_TEXT.speaker); box.call({ ...waiting, waiting: false }); assert.equal(input.placeholder, 'l');
  mountBottomBar({ bar, input, form: { addEventListener() {} } } as never, () => words, null).call(waiting); assert.equal(input.placeholder, 'w');
  const lengths = [VOICE_CALL_TEXT.speaker, ...SHORTER_BAR_WORDS.speaker].map(one => one.length); assert.deepEqual(lengths, [...lengths].sort((a, b) => b - a));
});

test('the last line names the speaker or the microphone, never one for the other, in both languages and in the record', () => {
  assert.equal(micEndReason('speaker-asleep'), 'speaker-asleep'); assert.equal(micEndReason('timeout'), 'mic-silent');
  assert.match(VOICE_CALL_TEXT.ended['speaker-asleep'], /喇叭一直没醒/); assert.doesNotMatch(VOICE_CALL_TEXT.ended['mic-silent'], /喇叭/);
  assert.equal(senseLostOf('speaker-asleep'), 'failed', 'the panel: it did not open, not "the device is gone"');
  for (const line of [VOICE_CALL_TEXT.speaker, VOICE_CALL_TEXT.ended['speaker-asleep']]) assert.ok(ENGLISH_UI_COPY[line], line);
  setUiLanguage('en'); try { for (const line of SHORTER_BAR_WORDS.speaker) assert.doesNotMatch(uiText(line), /[一-鿿]/); } finally { setUiLanguage('zh-CN'); }
  assert.match(describeVoiceCallEntry({ type: 'voice-call', characterId: null, event: 'end', reason: 'speaker-asleep', seconds: 120, turns: 0, bargeIns: 0 }, 'x', (text, ...rest) => text.replace(/\{(\d)\}/g, (_, i) => String(rest[Number(i)]))), /喇叭一直没醒/);
});
