// Codex T-1939 (voice round 4): the start log of the instrument-voice move says what was planned and what the card store really wrote, as two numbers.
// It used to say "N characters moved from the system voice" with the PLANNED count, so two planned and one written still read as two moved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { instrumentMigrationLine } from '../electron/voice';

test('T-1939: the log names the planned count and the written count separately', () => {
  const line = instrumentMigrationLine({ kind: 'moved', cards: 2, global: false, written: 1 });
  assert.match(line, /计划.*2 个角色/);
  assert.match(line, /实际写了 1 个/);
  assert.doesNotMatch(line, /^I-288 乐器声迁移：2 个角色/, 'the planned count is never worded as a result');
});

test('T-1939: nothing written reads as zero written, and the default voice is still mentioned', () => {
  const line = instrumentMigrationLine({ kind: 'finished', cards: 1, global: true, written: 0 });
  assert.match(line, /实际写了 0 个/);
  assert.match(line, /默认声音也换了/);
});
