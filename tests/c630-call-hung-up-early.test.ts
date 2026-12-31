// Review c630 finding 2 (docs/claude/2026-12-24-review-c630.md): a call that ends while its microphone is still on its way never comes on by
// itself afterwards. Every way it can end counts; the microphone it opened is closed, one that was on before stays; hanging up and calling
// again at once gives the second call. Fakes only: no microphone, no window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { openCallMicrophone } from '../electron/voice/voice-call/open-microphone';
import { InputCallBridge, inputCallPort } from '../electron/unbound/input-call';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { VOICE_CALL_TEXT, type VoiceCallOwner } from '../shared/voice/voice-call';
import type { RuntimeState } from '../shared/foundation/runtime-state';

const HERS = 'pet' as const; // no-pet-ok: the call host's name for her companion window (VoiceCallOwner)
const turns = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };

/** The real call host over a microphone whose opening the test lets through (`real`: through the app's own openCallMicrophone, which waits for the recogniser). */
function rig(options: { real?: boolean } = {}) {
  const w = { shown: true, asleep: false, micOns: 0, micOffs: 0, stopped: 0 };
  const state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState;
  const views: boolean[] = [], journal: string[] = [], waiting: ((ok?: boolean) => void)[] = [];
  const update = (value: unknown, owner: VoiceCallOwner) => {
    const on = (value as { voiceInput: boolean }).voiceInput;
    if (on && !state.voiceInput) w.micOns++;
    if (!on && state.voiceInput) w.micOffs++;
    Object.assign(state, { voiceInput: on, voiceOwner: on ? owner : null });
    return state;
  };
  const changed = () => { host.check(); };
  const known = () => new Promise<void>(resolve => { waiting.push(() => resolve()); });
  const host: VoiceCallHost = new VoiceCallHost({
    now: () => 0, timers: { set: () => 0, clear() {} }, media: () => state,
    turnOnVoice: options.real
      ? (owner, wanted) => openCallMicrophone({ media: { state, update: update as never }, audioCapture: null, localAsr: { whenKnown: known } }, owner, changed, wanted)
      : owner => new Promise<boolean>(resolve => { waiting.push((ok = true) => { if (ok) { update({ voiceInput: true }, owner); changed(); } resolve(ok); }); }),
    turnOffVoice: owner => { update({ voiceInput: false }, owner); changed(); },
    stopHerVoice: () => { w.stopped++; }, windowShown: () => w.shown, asleep: () => w.asleep,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {},
    broadcast: view => { views.push(view.on); }, journal: row => { journal.push(row.event); }, directory: () => null, synthesize: async () => {},
  });
  return { w, host, state, views, journal, update, waiting, answer: (ok?: boolean) => waiting.shift()!(ok) };
}
const settled = (r: ReturnType<typeof rig>) => { assert.equal(r.host.on, false); assert.equal(r.state.voiceInput, false, 'the microphone is closed'); assert.ok(!r.views.includes(true), 'no window ever saw a call'); assert.deepEqual(r.journal, [], 'no call, no record of one'); };

test('the user hangs up before the microphone is there: no call and no open microphone afterwards, and nothing to say', async () => {
  for (const real of [false, true]) {
    const r = rig({ real }), starting = r.host.set(HERS, true);
    await turns();
    assert.equal((await r.host.set(HERS, false)).on, false);
    r.answer(); assert.equal((await starting).on, false);
    await turns(); settled(r);
    if (real) assert.equal(r.w.micOns, 0, 'it was not even opened');
  }
});

test('every other way it ends: she fell asleep, the window left, its page went, everything reset, quitting; each stays ended also when it is over again', async () => {
  const ends: [string, (r: ReturnType<typeof rig>) => void, RegExp | null][] = [
    ['asleep', r => { r.w.asleep = true; r.host.check(); r.w.asleep = false; }, /她睡着了/u],
    ['asleep, seen only at the end', r => { r.w.asleep = true; }, /她睡着了/u],
    ['hidden and shown again', r => { r.w.shown = false; r.host.check(); r.w.shown = true; r.host.check(); }, /先让这个窗口显示出来/u],
    ['hidden, seen only at the end', r => { r.w.shown = false; }, /先让这个窗口显示出来/u],
    ['page gone', r => r.host.pageGone(HERS), new RegExp(VOICE_CALL_TEXT.ended['page-gone'], 'u')],
    ['reset', r => { r.host.because('reset', () => {}); }, new RegExp(VOICE_CALL_TEXT.ended.reset, 'u')],
    ['its microphone failed', r => r.host.end('capture'), new RegExp(VOICE_CALL_TEXT.ended.capture, 'u')],
    ['quit', r => r.host.dispose(), null],
  ];
  for (const [name, end, says] of ends) for (const real of [false, true]) {
    const r = rig({ real }), starting = r.host.set(HERS, true).then(view => String(view.on), (error: Error) => error.message);
    await turns(); end(r); r.answer();
    const said = await starting;
    if (says) assert.match(said, says, name); else assert.equal(said, 'false', name);
    r.w.shown = true; r.w.asleep = false; r.host.check(); await turns();
    settled(r);
  }
});

test('the other window\'s page going, or a change that closes nothing, does not end it', async () => {
  const r = rig(), starting = r.host.set(HERS, true);
  await turns(); r.host.pageGone('controls'); r.host.because(undefined, () => {}); r.host.check(); r.answer();
  assert.equal((await starting).on, true);
  r.host.pageGone(HERS); // a call that is on ends with its microphone, for its own reason
  assert.equal(r.host.on, true);
});

test('hanging up and calling again at once: the second call is on, with its microphone open, and hanging that up closes it', async () => {
  for (const real of [false, true]) {
    const r = rig({ real }), first = r.host.set(HERS, true);
    await turns(); await r.host.set(HERS, false);
    const second = r.host.set(HERS, true);
    await turns(); r.answer(); await turns(); r.answer();
    assert.equal((await second).on, true); assert.equal((await first).on, false, 'the one hung up is told it is off, before the second comes on');
    assert.equal(r.host.on, true); assert.equal(r.state.voiceInput, true);
    await r.host.set(HERS, false);
    assert.equal(r.state.voiceInput, false); assert.equal(r.w.micOns, r.w.micOffs);
    assert.deepEqual(r.journal, ['start', 'end']);
  }
});

test('call, hang up, call, hang up, all before the microphone answers: nothing is on', async () => {
  const r = rig(), all = [r.host.set(HERS, true)];
  await turns(); await r.host.set(HERS, false); all.push(r.host.set(HERS, true)); await turns(); await r.host.set(HERS, false);
  r.answer(); await Promise.all(all); await turns();
  assert.equal(r.waiting.length, 0, 'the second one never asked for the microphone');
  settled(r);
});

test('two presses while it is on its way are one call', async () => {
  const r = rig(), both = [r.host.set(HERS, true), r.host.set('controls', true)];
  await turns(); assert.equal(r.waiting.length, 1); r.answer();
  assert.deepEqual((await Promise.all(both)).map(view => view.owner), [HERS, HERS]);
});

test('hanging up a call that is on and calling again in the same moment starts the second one', async () => {
  const r = rig(); r.update({ voiceInput: true }, HERS); // her microphone was already on
  const first = r.host.set(HERS, true); const off = r.host.set(HERS, false); const second = r.host.set(HERS, true);
  await Promise.all([first, off]); assert.equal((await second).on, true); assert.equal(r.host.on, true);
  await r.host.set(HERS, false);
  assert.equal(r.state.voiceInput, true, 'a microphone that was on before stays on');
  assert.equal(r.w.micOffs, 0);
});

test('the user turned their microphone on themselves while the hung-up call was waiting: it stays on', async () => {
  const r = rig({ real: true }), starting = r.host.set(HERS, true);
  await turns(); await r.host.set(HERS, false); r.update({ voiceInput: true }, HERS); r.answer(); await starting;
  assert.equal(r.host.on, false); assert.equal(r.state.voiceInput, true);
});

test('from the full-screen box: a call hung up before it was there says nothing and its button stays 打电话', async () => {
  const r = rig(), bridge = new InputCallBridge(); bridge.connect(inputCallPort(r.host));
  const starting = bridge.request(true, () => 'unbound');
  await turns(); assert.deepEqual(await bridge.request(false, () => 'unbound'), { ok: true, on: false });
  r.answer(); assert.deepEqual(await starting, { ok: false, on: false });
  settled(r);
});
