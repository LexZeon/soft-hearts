/**
 * Codex T-1599 / T-1600 / T-1601 (2026-12-19), docs/claude/2026-12-19-audition-mouth-and-stale-start.md:
 *  - an audition that fails closes its own mouth turn (by its key) and still reports the error;
 *  - an audition that ends on its own closes its mouth and it stays closed (no beat in the speech hold's tail);
 *  - of two audition buttons, the one pressed last is the one heard, whichever has to wait for a save.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import type { StreamCallbacks } from '../src/voice/voice-output-types';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { UnboundMouth } from '../src/unbound/mouth';
import { AuditionOrder, auditionOrder } from '../src/voice/audition-order';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';

const flush = () => new Promise<void>(done => setImmediate(done));

function rig(system: boolean) {
  let now = 0, id = 0, speaking!: (on: boolean) => void;
  let fail!: (e: Error) => void, end!: () => void;
  const players: StreamCallbacks[] = [], events: string[] = [], errors: string[] = [];
  const mouth = new UnboundMouth([0], 0, {}, { clock: () => now / 1000, seed: 1 });
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  const config = { ...DEFAULT_TTS_CONFIG, provider: system ? 'system' as const : 'bailian' as const };
  const out = new VoiceOutput({
    getVoiceConfig: () => voice, getTtsConfig: () => config,
    createId: () => 'v' + ++id, now: () => now,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {} },
    createSystem: cb => {
      speaking = cb;
      return { voices: () => [], speak: () => new Promise<void>((resolve, reject) => { end = resolve; fail = reject; }), stop() {} };
    },
    createPlayer: callbacks => {
      players.push(callbacks);
      let finish!: () => void;
      const finished = new Promise<void>(resolve => { finish = resolve; });
      return { finished, async begin() {}, async accept() {}, dispose: () => finish(), stop: () => finish() };
    },
    onSpeaking: on => mouth.speaking(on), onError: message => errors.push(message),
    onSpeechFace: cue => {
      if (cue.kind === 'begin' || cue.kind === 'stop') events.push(cue.kind + '/' + cue.key);
      mouth.voiceCue(cue);
    },
  });
  const frames = (n = 15) => Array.from({ length: n }, () => {
    now += 20; mouth.restore(); mouth.apply(0.02); return mouth.open;
  });
  const start = (audible = true) => {
    if (system) { speaking(true); return; }
    const cb = players.at(-1)!;
    cb.onLevels?.({ tag: 0, aheadMs: 0, stepMs: 40, levels: Array(25).fill(0.6) });
    if (audible) cb.onSpeaking(true);
  };
  const error = () => system ? fail(new Error('fault')) : players.at(-1)!.onError('fault');
  return { out, players, frames, start, error, events, errors, end: () => end(), voice };
}

for (const system of [true, false]) {
  const label = system ? 'system' : 'cloud';
  test(label + ' audition that fails while sounding closes its mouth by its key and reports the error', async () => {
    const r = rig(system);
    const playback = r.out.preview('甲。');
    await flush(); r.start();
    assert.ok(Math.max(...r.frames()) > 0.2);
    r.error(); await assert.rejects(playback, /fault/);
    r.out.stop(); r.out.stop();
    assert.deepEqual(r.errors, ['fault']);
    assert.deepEqual(r.events, ['begin/preview:v1#0', 'stop/preview:v1#0'], 'one stop only, however often stop is pressed after');
    assert.equal(r.frames(15).at(-1), 0, 'the mouth is closed 300 ms after the failure');
    r.out.dispose();
  });
  test(label + ' audition that fails before any sound sends nothing to the mouth', async () => {
    const r = rig(system), play = r.out.preview('甲。');
    await flush(); r.error(); await assert.rejects(play, /fault/);
    assert.ok(!r.events.includes('begin/preview:v1#0'));
    assert.deepEqual(r.errors, ['fault']);
    r.out.dispose();
  });
  test(label + ' reading that fails is not touched by the audition rule', async () => {
    const r = rig(system), play = r.out.speak('甲。', r.voice);
    await flush(); r.start(); r.error(); await assert.rejects(play, /fault/);
    assert.deepEqual(r.events, []); r.out.dispose();
  });
}

test('a cloud audition that only sent loudness before failing is still closed once', async () => {
  const r = rig(false), first = r.out.preview('甲。');
  await flush(); r.start(false); r.error(); await assert.rejects(first, /fault/);
  const next = r.out.preview('乙。');
  await flush(); r.start(); r.players[0]!.onError('stale'); // the old player's late error belongs to nobody
  assert.ok(Math.max(...r.frames()) > 0.2);
  r.out.stop(); r.out.stop(); await next;
  assert.deepEqual(r.errors, ['fault']);
  assert.deepEqual(r.events, ['begin/preview:v1#0', 'stop/preview:v1#0', 'begin/preview:v3#0', 'stop/preview:v3#0']);
  r.out.dispose();
});

test('a system audition with no shadow that ends on its own closes the mouth and it stays closed', async () => {
  const r = rig(true), play = r.out.preview('甲。');
  await flush(); r.start();
  assert.ok(Math.max(...r.frames(40)) > 0.2, 'the beat moves the lips while it sounds');
  r.end(); await play;
  const after = r.frames(75); // 1.5 s
  const settled = after.slice(25); // the speech hold's tail and the easing are over within half a second
  assert.ok(Math.max(...settled) < 0.01, `the lips opened again after the audition ended: ${Math.max(...settled).toFixed(3)}`);
  let rises = 0; for (let i = 1; i < after.length; i++) if (after[i]! > after[i - 1]! + 0.02) rises++;
  assert.equal(rises, 0, 'no second opening after the end');
  assert.ok(r.events.at(-1)?.startsWith('stop/preview:'), 'the end closed its own turn by its key');
  r.out.dispose();
});

// T-1600
test('the audition pressed last is the one heard', () => {
  const order = new AuditionOrder();
  const panel = order.take();
  assert.ok(order.latest(panel));
  const other = order.take(); // pressed while the panel's save runs
  assert.ok(!order.latest(panel) && order.latest(other));
});

test('the voice panel audition that waited for its save does not start over a later press of the other button', async () => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const heard: string[] = []; let saved = 0;
  const panel = Object.assign(Object.create(EmotionalVoiceControls.prototype), {
    previewGeneration: 0, busy: false, disposed: false, previewText: { value: '甲。' }, key: { value: '' }, fishKey: { value: '' },
    formConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }),
    applyAvailability() {}, refresh() {}, setDirty() {}, setPlaybackState() {},
    options: {
      getConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), onStop: async () => {}, onChange: async () => { await held; saved++; }, onError: (m: string) => assert.fail(m),
      onPreview: async (t: string) => { heard.push('panel:' + t); }, onCharacterPreview: async (t: string) => { heard.push('panel:' + t); },
    },
  });
  const pending = (panel as unknown as { previewCurrent(c: boolean): Promise<void> }).previewCurrent(true);
  await flush();
  const other = rig(true); void other.out.preview('乙。'); // the other button is pressed and sounds at once
  heard.push('other');
  release(); await pending;
  assert.deepEqual(heard, ['other'], 'the older press did not start and cut the newer one');
  assert.equal(saved, 1, 'T-1607: the save itself is kept; only the old playback is withdrawn');
  // and alone it still starts
  const alone = (panel as unknown as { previewCurrent(c: boolean): Promise<void> }).previewCurrent(true);
  release(); await alone;
  assert.deepEqual(heard, ['other', 'panel:甲。']);
  other.out.stop(); other.out.dispose();
});
