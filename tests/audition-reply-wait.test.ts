// Codex T-1679 (the bridge, read only): the voice panel's audition saves first; a reply that begins during that save was cancelled as
// "superseded" when the save returned. Now the reply is read out first and the audition sounds after it; stop and a save failure behave as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompletedReplySpeechQueue } from '../src/voice/completed-reply-speech-queue';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { waitOutReply } from '../src/voice/audition-wait-reply';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const soon = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('hung: the audition never started')), 60_000).unref())]);
function gate() { let release!: () => void; const promise = new Promise<void>(r => { release = r; }); return { promise, release }; }

function world(options: { saveFails?: boolean } = {}) {
  const heard: string[] = [], cancelled: string[] = [], errors: string[] = [];
  const save = gate(), sentence = gate();
  let delivered = false;
  const queue = new CompletedReplySpeechQueue({
    nextReplySpeechSegment: async (id, prior) => { if (prior !== undefined) return null; delivered = true; return { replyId: id, index: 0, text: '乙的第一句。', context: { replyId: id, segmentIndex: 0 } } as never; },
    cancelReplySpeech: async id => { cancelled.push(id); },
  }, async piece => { heard.push('reply:' + piece.text); await sentence.promise; heard.push('reply-end'); }, () => true);
  const panel = Object.assign(Object.create(EmotionalVoiceControls.prototype), {
    previewGeneration: 0, busy: false, disposed: false, previewText: { value: '甲。' }, key: { value: '' }, fishKey: { value: '' },
    formConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }),
    applyAvailability() {}, refresh() {}, setDirty() {}, setPlaybackState() {},
    options: {
      getConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), onStop: async () => {}, onError: (m: string) => errors.push(m),
      onChange: async () => { await save.promise; if (options.saveFails) throw Error('save failed'); },
      // the real wiring cancels the queue as "superseded" before a preview starts (src/wiring/voice-wiring.ts speech.preview)
      onPreview: async (t: string) => { queue.cancel('superseded'); heard.push('audition:' + t); }, onCharacterPreview: async (t: string) => { queue.cancel('superseded'); heard.push('audition:' + t); },
      replyBusy: { busy: () => queue.replyId !== null, settled: () => queue.idle() },
    },
  });
  const press = () => (panel as unknown as { previewCurrent(c: boolean): Promise<void> }).previewCurrent(true);
  return { heard, cancelled, errors, save, sentence, queue, panel, press, delivered: () => delivered };
}

test('a reply that begins while the audition saves is read out first, then the audition sounds', async () => {
  const w = world();
  const pending = w.press(); await flush();
  const reading = w.queue.speak('B'); await flush();
  assert.equal(w.queue.replyId, 'B');
  w.save.release(); await flush();
  assert.deepEqual(w.heard, ['reply:乙的第一句。'], 'the audition does not start over her reply');
  assert.deepEqual(w.cancelled, [], 'her reply was never cancelled');
  w.sentence.release(); await reading; await soon(pending);
  assert.deepEqual(w.heard, ['reply:乙的第一句。', 'reply-end', 'audition:甲。']);
  assert.deepEqual(w.cancelled, []);
});

test('with no reply the audition starts at once, as before', async () => {
  const w = world();
  const pending = w.press(); await flush(); w.save.release(); await pending;
  assert.deepEqual(w.heard, ['audition:甲。']);
});

test('a save failure starts no audition and leaves her reply alone', async () => {
  const w = world({ saveFails: true });
  const pending = w.press(); await flush();
  const reading = w.queue.speak('B'); await flush();
  w.save.release(); await pending;
  assert.deepEqual(w.heard, ['reply:乙的第一句。']);
  assert.equal(w.errors.length, 1);
  w.sentence.release(); await reading;
  assert.deepEqual(w.cancelled, []);
});

test('stop while the audition waits ends the wait: no audition afterwards', async () => {
  const w = world();
  const pending = w.press(); await flush();
  const reading = w.queue.speak('B'); await flush();
  w.save.release(); await flush();
  // the stop button: a new generation and the queue cancelled (src/voice/EmotionalVoice.ts stop.onclick, voice-wiring speech.stop)
  (w.panel as unknown as { previewGeneration: number }).previewGeneration++;
  w.queue.cancel(null); w.sentence.release(); await reading; await pending;
  assert.ok(!w.heard.some(h => h.startsWith('audition')), 'stopped: no audition');
});

test('queue.idle resolves on finish and on cancel, at once when idle', async () => {
  const w = world();
  await w.queue.idle();
  const reading = w.queue.speak('B'); await flush();
  let done = false; void w.queue.idle().then(() => { done = true; });
  await flush(); assert.equal(done, false);
  w.queue.cancel('window'); await flush(); assert.equal(done, true);
  w.sentence.release(); await reading;
});

test('waitOutReply: loops while busy, stops when no longer wanted, no port means no wait', async () => {
  assert.equal(await waitOutReply(undefined, () => true), true);
  let busy = true, calls = 0;
  const port = { busy: () => busy, settled: async () => { calls++; if (calls === 2) busy = false; } };
  assert.equal(await waitOutReply(port, () => true), true);
  assert.equal(calls, 2);
  assert.equal(await waitOutReply({ busy: () => true, settled: async () => {} }, () => false), false);
});
