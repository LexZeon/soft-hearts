// L-03 (DeepSeek's lab finding, checked on the mainline 2026-11-26): her voice reads a reply once, and a cut reaches the sentence still sounding.
// F1: once the host handed out the last sentence its plan is "finished" ("nothing more to offer", not "the voice stopped"), so a cut by id
//     (a call barge-in, the stop command) found no reply and the last cloud sentence sounded on. F2: the window's own reason for giving up a
//     reading reached the host as 'error' every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { windowCancelCause } from '../electron/voice/read-cancel-cause';
import { CompletedReplySpeechQueue } from '../src/voice/completed-reply-speech-queue';
import { READING_CANCEL_BYS } from '../shared/voice';

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
/** A two-sentence reply whose sentences were both handed out (the host asks for "the one after the last" while the last still sounds). */
function lastSentenceSounding(): { plan: CompletedReplySpeech; id: string } {
  const plan = new CompletedReplySpeech(), id = 'reply-1';
  plan.record(7, id, 'scope', '第一句话。第二句话。');
  assert.ok(plan.next(7, id, 'scope'));
  assert.ok(plan.next(7, id, 'scope', 0));
  assert.equal(plan.next(7, id, 'scope', 1), null, 'no third sentence: the plan is finished');
  return { plan, id };
}

test('L-03 F1: a plan whose last sentence is still sounding can be cancelled by id', () => {
  const { plan, id } = lastSentenceSounding();
  assert.equal(plan.identity(), null, 'finished means nothing more to offer (what the busy gates rely on)');
  assert.deepEqual(plan.cancelTarget(id), { owner: 7, id }, 'but a cut by its id still finds the reply');
  assert.deepEqual(plan.cancelTarget(), { owner: 7, id }, 'and so does a cut of whatever is reading');
  assert.equal(plan.cancelTarget('someone-else'), null, 'another id is never taken for it');
});

test('L-03 F1: once the window says the last sentence ended or the reading is over, nothing is left to cut', () => {
  for (const [phase, index] of [['end', 1], ['skip', 1], ['over', -1]] as const) {
    const { plan, id } = lastSentenceSounding();
    plan.noteHeard('other-reply', index, phase);
    assert.ok(plan.cancelTarget(id), 'another reply\'s fact changes nothing: ' + phase);
    plan.noteHeard(id, index, phase);
    assert.equal(plan.cancelTarget(id), null, 'a reply that played to its end is not cut again: ' + phase);
  }
  const { plan, id } = lastSentenceSounding();
  plan.noteHeard(id, 0, 'end');
  plan.noteHeard(id, 1, 'start');
  assert.ok(plan.cancelTarget(id), 'an earlier sentence ending or the last one starting does not end the reading');
});

test('L-03 F1: "stop reading" (the readout command) finds the last sentence too, and not after it ended', () => {
  const { plan, id } = lastSentenceSounding();
  assert.ok(plan.captureReadout('scope'), 'the command sees the reading while the last sentence sounds');
  assert.equal(plan.captureReadout('other-scope'), null);
  plan.noteHeard(id, 1, 'end');
  assert.equal(plan.captureReadout('scope'), null, 'and says there is nothing to stop once it ended');
});

test('L-03 F1: a sentence not yet handed out is the ordinary case and unchanged', () => {
  const plan = new CompletedReplySpeech();
  plan.record(7, 'r', 'scope', '一。二。');
  plan.next(7, 'r', 'scope');
  assert.deepEqual(plan.identity(), { owner: 7, id: 'r' });
  assert.deepEqual(plan.cancelTarget('r'), { owner: 7, id: 'r' });
  assert.equal(plan.cancelTarget('x'), null);
  assert.equal(new CompletedReplySpeech().cancelTarget(), null, 'no plan: nothing to cancel, no owner made up');
  const afterCancel = new CompletedReplySpeech();
  afterCancel.record(7, 'r', 'scope', '一。二。');
  afterCancel.cancel(7, 'r');
  assert.equal(afterCancel.cancelTarget('r'), null, 'a cancelled reply is gone');
});

test('L-03 F2: the window\'s reason reaches the host as a closed word; null means no host cause; an old window means error', () => {
  assert.equal(windowCancelCause(null), undefined, 'no host cause: the window\'s own record carries it');
  assert.equal(windowCancelCause('stop'), 'stop');
  assert.equal(windowCancelCause('superseded'), 'superseded');
  assert.equal(windowCancelCause(undefined), 'error', 'an older window sends nothing: what it meant before');
  for (const bad of ['', 'not-a-word', 3, {}, ['stop']]) assert.equal(windowCancelCause(bad), 'error', 'outside the closed list: ' + JSON.stringify(bad));
  for (const word of READING_CANCEL_BYS) assert.equal(windowCancelCause(word), word);
});

test('L-03 F2: the real queue gives the host the reason it was cancelled for', async () => {
  const causes: Array<[string, unknown]> = [];
  const held: Array<() => void> = [];
  const host = new CompletedReplySpeech();
  const api = {
    async nextReplySpeechSegment(id: string, index?: number) { return host.next(1, id, 'scope', index); },
    async cancelReplySpeech(id: string, by?: unknown) { causes.push([id, by]); host.cancel(1, id); },
  };
  const queue = new CompletedReplySpeechQueue(api, () => new Promise<void>(resolve => held.push(resolve)), () => true);
  const play = async (id: string) => { host.record(1, id, 'scope', '甲。乙。'); const done = queue.speak(id); await tick(); return done; };
  void play('a'); await tick();
  queue.cancel('stop');
  void play('b'); await tick();
  queue.cancel(null);
  void play('c'); await tick();
  queue.cancel();
  void play('d'); await tick();
  void queue.speak('e'); await tick(); // a new reading takes the place of the one in progress
  assert.deepEqual(causes, [['a', 'stop'], ['b', null], ['c', undefined], ['d', 'superseded']]);
});
