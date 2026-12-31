import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { FeedCuePlayer } from '../src/initiative/feed-cue-player';
import { CANCEL_SETTLE_MS, SpeechOutput } from '../src/voice/speech';
import { THINK_CUE_DEADLINE_MS } from '../src/brain/reply-thinking';
import { flush } from './helpers/r02-audio-world';

/*
 * 2026-12-24: with the system voice, a reply that arrived within tens of milliseconds left the waiting "嗯…" queued BEHIND
 * her first sentence; at 350 ms the cue had not started and cancelled the whole system queue, her sentence with it.
 *
 * The stand-in follows Blink's SpeechSynthesis (third_party/blink/renderer/modules/speech/speech_synthesis.cc): one queue,
 * only its front is with the platform; `speaking` = the queue is not empty, `pending` = something waits behind the front;
 * there is no per-utterance cancel, cancel() empties the queue, and a dropped utterance need not report anything.
 */
class Utterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = ''; rate = 1; pitch = 1; volume = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event?: { error: string }) => void) | null = null;
  constructor(readonly text: string) {}
}

function engine(t: TestContext) {
  let now = 0, ids = 0;
  const due: { at: number; id: number; callback: () => void }[] = [];
  const timers = {
    set: (callback: () => void, ms: number) => { due.push({ at: now + ms, id: ++ids, callback }); return ids; },
    clear: (handle: unknown) => { const index = due.findIndex(item => item.id === handle); if (index >= 0) due.splice(index, 1); },
  };
  const queue: Utterance[] = [], dropped: string[] = [];
  let cancels = 0;
  const synth = {
    paused: false,
    get speaking() { return queue.length > 0; },
    get pending() { return queue.length > 1; },
    getVoices: () => [] as SpeechSynthesisVoice[],
    speak(utterance: Utterance) { queue.push(utterance); },
    cancel() { cancels++; dropped.push(...queue.map(item => item.text)); queue.length = 0; },
    pause() {}, resume() {},
  };
  const saved = ['speechSynthesis', 'SpeechSynthesisUtterance'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: Utterance });
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, writable: true, value: synth });
  t.after(() => { for (const [name, descriptor] of saved) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); });
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  const player = new FeedCuePlayer({ api: {}, getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice, timers, now: () => now, kinds: ['think'] });
  const output = new SpeechOutput(() => {}, { timers, now: () => now });
  t.after(() => { player.dispose(); output.dispose(); });
  return {
    queue, dropped, player, output, voice, cancels: () => cancels, texts: () => queue.map(item => item.text),
    async advance(ms: number) {
      const end = now + ms;
      while (now < end) {
        now++;
        for (;;) {
          due.sort((a, b) => a.at - b.at);
          const next = due[0];
          if (!next || next.at > now) break;
          due.shift(); next.callback(); await flush();
        }
        await flush();
      }
      await flush();
    },
  };
}

const HERS = '我在呢，今天过得怎么样。';

test('her sentence already with the engine: the "嗯…" never queues behind it, and nothing cancels it', async t => {
  const e = engine(t);
  const cue = e.player.play('think', THINK_CUE_DEADLINE_MS);
  await e.advance(CANCEL_SETTLE_MS - 40);
  void e.output.speak(HERS, e.voice).catch(() => {});
  await e.advance(THINK_CUE_DEADLINE_MS + 200);
  assert.equal(await cue, null);
  assert.deepEqual(e.dropped, []);
  assert.deepEqual(e.texts(), [HERS]);
});

test('her sentence replaces a queued "嗯…" that reports nothing back: the cue deadline leaves hers alone', async t => {
  const e = engine(t);
  const cue = e.player.play('think', THINK_CUE_DEADLINE_MS);
  await e.advance(CANCEL_SETTLE_MS + 10);
  assert.deepEqual(e.texts(), ['嗯…']);
  void e.output.speak(HERS, e.voice).catch(() => {});
  await e.advance(THINK_CUE_DEADLINE_MS + 200);
  assert.equal(await cue, null);
  assert.deepEqual(e.dropped, ['嗯…'], 'only she cancels, and only the cue');
  assert.deepEqual(e.texts(), [HERS]);
});

test('the "嗯…" slips in during the settle gap before her next sentence: its deadline cannot take hers with it', async t => {
  const e = engine(t);
  void e.output.speak('上一句话还在念着。', e.voice).catch(() => {});
  e.output.stop();
  void e.output.speak('又来一句。', e.voice).catch(() => {});
  e.output.stop(); // the engine is free; her next one waits out the settle gap
  const cue = e.player.play('think', THINK_CUE_DEADLINE_MS);
  void e.output.speak(HERS, e.voice).catch(() => {});
  await e.advance(CANCEL_SETTLE_MS);
  e.dropped.length = 0;
  await e.advance(THINK_CUE_DEADLINE_MS + 200);
  await cue;
  assert.deepEqual(e.dropped, []);
  assert.ok(e.texts().includes(HERS), `hers is still with the engine: ${e.texts()}`);
});

test('a player stop while something else is queued behind the cue cancels nothing', async t => {
  const e = engine(t);
  void e.player.play('think', THINK_CUE_DEADLINE_MS);
  await e.advance(CANCEL_SETTLE_MS + 10);
  (globalThis.speechSynthesis as unknown as { speak(u: unknown): void }).speak(new Utterance('别处放进来的一句'));
  e.player.stop();
  assert.deepEqual(e.dropped, []);
});

test('a "嗯…" alone in the engine that does not start in time is still withdrawn', async t => {
  const e = engine(t);
  const cue = e.player.play('think', THINK_CUE_DEADLINE_MS);
  await e.advance(THINK_CUE_DEADLINE_MS + 20);
  assert.equal(await cue, null);
  assert.deepEqual(e.dropped, ['嗯…']);
  assert.deepEqual(e.texts(), []);
});

test('once her speak() has cleared the queue, the cue deadline does not clear it again just before hers goes in', async t => {
  const e = engine(t);
  const cue = e.player.play('think', THINK_CUE_DEADLINE_MS);
  await e.advance(THINK_CUE_DEADLINE_MS - 40);
  assert.deepEqual(e.texts(), ['嗯…']);
  void e.output.speak(HERS, e.voice).catch(() => {}); // cancels the cue, hands hers after the settle gap
  assert.equal(e.cancels(), 1);
  await e.advance(200);
  assert.equal(await cue, null);
  assert.equal(e.cancels(), 1, 'an empty queue is left alone: cancel() is not this window\'s alone');
  assert.deepEqual(e.texts(), [HERS]);
});
