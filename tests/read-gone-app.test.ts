// The same promise in the whole app under stand-ins (tests/helpers/app-stand-in/read-gone.ts, docs/claude/2026-12-26-read2-deleted.md): the pages' real calls and the
// deletion the user's own Claude asks for reach her chat processes, and her reply under way is not stopped. What the processes then do: tests/read-gone.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('every page call that deletes or rewrites, and delete_memories with the profile, reach her processes; her sentence goes on', { timeout: standInTimeout() }, async () => {
  const r = await runScenario('read-gone.ts', 'READ-GONE-REPORT');
  assert.equal(r.error, undefined);
  for (const name of ['editUserProfile', 'deleteUserProfile', 'editUserDiary', 'deleteUserDiary', 'setRelationshipNickname', 'deleteNickname', 'objectNoteEdit', 'saidWordsStrike', 'secretSignalForget', 'herAlarmCancel', 'delete_memories'])
    assert.deepEqual(r[name], { told: [r.active], closed: true, done: 'done' }, name);
  for (const name of ['editTextMemorial', 'editMemory', 'restoreMovingMemory', 'editUserReview']) assert.deepEqual(r[name].told, [r.active], name); // nothing to rewrite here; the call is wired
  assert.deepEqual(r.changeHerDay.told, ['someone-else'], '「她的一天」 names whose page it is');
  assert.deepEqual(r.clearListenRaw, { told: [null], closed: true, done: 'done' }, 'what was heard goes to whoever answers: everyone\'s, also with nothing for the bin');
  for (const name of ['look', 'listenLook', 'herDayLook', 'objectNoteSame', 'saidWordsLook', 'secretSignalsLook', 'herAlarmsLook']) assert.deepEqual(r[name], { told: [], closed: false, done: 'done' }, name);

  assert.deepEqual(r.whileSheAnswers, { told: [r.active], closed: false, done: 'done' });
  assert.deepEqual([r.stillAnswering, r.closedMeanwhile], [true, 0]);
  assert.equal(r.turn.read, true, 'fixture: this very reply had read it');
  assert.deepEqual([r.turn.text, r.turn.end], ['好哒。', 'done'], 'not cut');
  assert.deepEqual([r.closedWhileReading, r.closedAfter], [0, 1], 'and her voice reads it out first');
  assert.equal(r.left, 0);
});
