import assert from 'node:assert/strict';
import test from 'node:test';
import { ReadNotes } from '../electron/voice/read-notes';

test('the 65th distinct offer forgets only the oldest reply-to-number association', () => {
  const notes = new ReadNotes();
  for (let n = 1; n <= 64; n++) assert.equal(notes.numberOf(`fixture-${n}`), n);
  assert.equal(notes.numberOf('fixture-1'), 1, 'reading an existing association does not create another');
  assert.equal(notes.numberOf('fixture-65'), 65);
  assert.equal(notes.numberOf('fixture-2'), 2, 'the second association is still inside the 64-reply window');
  assert.equal(notes.numberOf('fixture-1'), 66, 'forget the oldest ID before the next lookup');
});

test('a retried failure belongs to one reply and is consumed once, including across other lookups', () => {
  const notes = new ReadNotes();
  const first = notes.numberOf('fixture-a');
  const second = notes.numberOf('fixture-b');
  notes.noteRetriedFailure(first);
  assert.equal(notes.takeRetriedFailure(second), false);
  assert.equal(notes.takeRetriedFailure(null), false);
  assert.equal(notes.takeRetriedFailure(first), true);
  assert.equal(notes.takeRetriedFailure(first), false, 'a settled failure must not mark a later journal entry');
});
