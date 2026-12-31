// A line that ended in an error, back into the box (SendGuard.unanswered, split out of src/wiring/chat-wiring.ts, 2026-12-28): which come back, where,
// and with what of it was pasted (I-316). The boxes in a real page are in tests/pasted-boxes-back.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillMarked, pastedIn } from '../src/foundation/pasted-words';
import { testSendGuard } from './helpers/send-guard';

const LINE = '看这个：打开麦克风', MARKS: [number, number][] = [[4, 9]];
/** `LINE` goes out as r1 with its last part pasted, then ends in an error. */
function ended(how: Partial<{ accepted: boolean; spoke: boolean; ours: boolean; unbound: boolean }>, now = '') {
  const guard = testSendGuard(), box = { value: '' };
  fillMarked(box, { text: LINE, pasted: MARKS });
  guard.begin(null, LINE, box, 0, how.unbound === true).keep('r1');
  fillMarked(box, { text: now });
  guard.unanswered('r1', LINE, () => box, { accepted: false, spoke: false, ours: true, unbound: false, ...how });
  return { text: box.value, pasted: pastedIn(box, box.value) };
}

test('not taken in: back with its marks, the full-screen one too; a box with words in it is left alone', () => {
  for (const unbound of [false, true]) {
    assert.deepEqual(ended({ unbound }), { text: LINE, pasted: MARKS }, `full screen: ${unbound}`);
    assert.equal(ended({ unbound }, '我接着写').text, '我接着写');
  }
});

test('taken in and not one word of hers: back where it was typed; not once she spoke, nor another window\'s, nor the full-screen one', () => {
  assert.deepEqual(ended({ accepted: true }), { text: LINE, pasted: MARKS });
  assert.deepEqual(ended({ accepted: true }, '我接着写').text.split('\n'), [LINE, '我接着写']);
  for (const not of [{ spoke: true }, { ours: false }, { unbound: true }]) assert.equal(ended({ accepted: true, ...not }).text, '', JSON.stringify(not));
});
