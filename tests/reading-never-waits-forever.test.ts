import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { CompletedPrefixProof } from '../electron/voice/completed-prefix-proof';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { SpeechOutput, SYSTEM_ENDED_SILENTLY_MS, SYSTEM_START_LIMIT_MS } from '../src/voice/speech';
import { flush } from './helpers/r02-audio-world';
import { pausableEngine } from './helpers/feed-pause-audio';

/*
 * 2026-12-24 (docs/claude/2026-12-24-reading-never-waits-forever.md): the next sentence is asked for when this one settles,
 * so a sentence that can never settle stops the whole reply for good, with nothing to say why.
 */
const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };

function output(t: TestContext) {
  const e = pausableEngine(t);
  const speech = new SpeechOutput(() => {}, { timers: e.timers, now: e.now });
  t.after(() => speech.dispose());
  const state = { done: false, failed: '' };
  const say = (text: string) => void speech.speak(text, voice).then(() => { state.done = true; }, (error: Error) => { state.done = true; state.failed = error.message; });
  return { e, speech, state, say };
}

test('system voice: an utterance the engine never starts is handed over once more, then given up', async t => {
  const o = output(t);
  o.say('第十句话在这里。');
  await o.e.advance(SYSTEM_START_LIMIT_MS - 100);
  assert.equal(o.e.queued.length, 1, 'a slow engine is given its time');
  await o.e.advance(300);
  assert.equal(o.e.queued.length, 2, 'the same words again');
  assert.equal(o.state.done, false);
  await o.e.advance(SYSTEM_START_LIMIT_MS + 300);
  assert.equal(o.state.done, true);
  assert.match(o.state.failed, /系统语音/);
});

test('system voice: the second hand-over starting is an ordinary reading', async t => {
  const o = output(t);
  o.say('第十句话在这里。');
  await o.e.advance(SYSTEM_START_LIMIT_MS + 300);
  o.e.start(o.e.queued[1]); await o.e.advance(2000); o.e.end(o.e.queued[1]); await flush();
  assert.deepEqual([o.state.done, o.state.failed], [true, '']);
});

test('system voice: the engine holds nothing any more and never reported an end: the sentence is over', async t => {
  const o = output(t);
  o.say('第十句话在这里。');
  o.e.start(o.e.queued[0]);
  await o.e.advance(3000);
  assert.equal(o.state.done, false);
  o.e.synth.speaking = false; // dropped from the queue (another cancel, a device that went): no event
  await o.e.advance(SYSTEM_ENDED_SILENTLY_MS + 1000);
  assert.deepEqual([o.state.done, o.state.failed], [true, '']);
});

test('system voice: a feed pause is not a stuck engine', async t => {
  const o = output(t);
  o.say('第十句话在这里。');
  o.speech.pause(true);
  await o.e.advance(SYSTEM_START_LIMIT_MS * 3);
  assert.equal(o.state.done, false);
  assert.equal(o.e.queued.length, 1);
});

test('bubble proof: a bubble that comes into sight with nobody saying so is still found', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let held: string | null = null, accepted: boolean | null = null;
  const proof = new CompletedPrefixProof({
    snapshot: () => ({ text: '一。二。', revision: 1, ready: false, ownerCurrent: true }),
    current: () => false, waitExact: async () => false, following: () => held,
  });
  void proof.wait('一。二。', 0, new AbortController().signal, 60_000, () => true).then(value => { accepted = value; });
  t.mock.timers.tick(5_000); await flush();
  assert.equal(accepted, null, 'still not in sight');
  held = '一。'; // the window is up again; no content, layout or paint event follows
  t.mock.timers.tick(1_000); await flush();
  assert.equal(accepted, true);
});
