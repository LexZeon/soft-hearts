import assert from 'node:assert/strict';
import test from 'node:test';
import { ReadingSteps } from '../electron/voice/reading-steps';
import { ReadingJournal } from '../electron/memory/journal/extras';
import { READING_STUCK_MS } from '../shared/voice/reading-stuck';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';

/* 2026-12-24: a reading that stops half way is written as such, with the link it stopped at; before, its row said she had read it all. */
function world() {
  let now = 0;
  const lines: Record<string, unknown>[] = [], due: (() => void)[] = [];
  const steps = new ReadingSteps(() => now);
  const journal = new ReadingJournal({ record: (entry: any) => { lines.push(entry); return true; }, accepting: () => true } as any, () => 'c',
    { set: callback => { due.push(callback); return due.length; }, clear: () => {} });
  journal.steps = steps;
  const sentence = (index: number) => journal.segment({ kind: 'reply', provider: 'system', segmentIndex: index, textLength: 5, outcome: 'ended', t: { playbackStart: 1 } } as any, 'r1');
  return { steps, journal, lines, sentence, pass(ms: number) { now += ms; }, quiet() { due.splice(0).at(-1)?.(); } };
}

test('a sentence handed to the window and never heard: the row says so, with its number', () => {
  const w = world();
  w.sentence(0); w.steps.at('r1', 'heard', 8); w.steps.at('r1', 'text'); w.steps.at('r1', 'handed', 9);
  w.pass(READING_STUCK_MS + 5_000); w.quiet();
  const row = w.lines[0];
  assert.deepEqual([row.stuckAt, row.stuckSegment, row.stuckSeconds], ['handed', 9, 15]);
});

test('a reading that reached its end, or still moves, carries nothing', () => {
  const w = world();
  w.sentence(0); w.steps.at('r1', 'heard', 0); w.steps.done('r1', 0); w.pass(60_000); w.quiet();
  assert.equal(w.lines[0].stuckAt, undefined);
  w.sentence(0); w.steps.at('r1', 'sounding', 0); w.pass(1_000); w.quiet();
  assert.equal(w.lines.filter(line => line.type === 'reading-time')[1].stuckAt, undefined);
});

test('the row keeps the three fields through the journal and says them in words; anything else is dropped', () => {
  const base = { type: 'reading-time', characterId: 'c', firstAudioMs: 1, waitMs: 1, chars: 5, provider: 'system', result: 'played', why: null, firstSinceStart: false } as const;
  const entry = buildJournalEntry({ ...base, stuckAt: 'handed', stuckSeconds: 15, stuckSegment: 9 } as any, 1) as any;
  assert.deepEqual([entry.stuckAt, entry.stuckSeconds, entry.stuckSegment], ['handed', 15, 9]);
  assert.match(describeJournalEntry(entry, (text, ...values) => text.replace(/\{(\d)\}/g, (_, i) => String(values[Number(i)]))), /第 10 句.*没听到它开口.*15 秒/);
  assert.equal((buildJournalEntry({ ...base, stuckAt: '一句原话', stuckSeconds: 15, stuckSegment: 9 } as any, 1) as any).stuckAt, undefined);
});

test('a voice that asks one ahead: told there is no more while the last sentence sounds, over only once it was heard out', () => {
  const w = world();
  w.steps.at('r1', 'sounding', 1); w.steps.done('r1', 1); w.pass(20_000);
  assert.equal(w.steps.stuck('r1')?.stuckAt, 'sounding');
  w.steps.at('r1', 'heard', 1); w.pass(20_000);
  assert.equal(w.steps.stuck('r1'), null);
});

test('a voice that asks one ahead: the sentence before ending does not take back that the next one was handed over', () => {
  let now = 0;
  const steps = new ReadingSteps(() => now);
  steps.at('r', 'sounding', 2);          // sentence 3 starts
  steps.at('r', 'text', 3);              // the next is asked for while it sounds
  steps.at('r', 'handed');
  now = 4_000; steps.at('r', 'heard', 2); // sentence 3 ends; sentence 4 never opens
  now = 9_000; assert.equal(steps.stuck('r'), null, 'the wait counts from the last thing that happened');
  now = 30_000;
  assert.deepEqual(steps.stuck('r'), { stuckAt: 'handed', stuckSeconds: 26, stuckSegment: 3 });
  steps.done('r', 3); steps.at('r', 'heard', 3);
  now = 60_000; assert.equal(steps.stuck('r'), null, 'heard to its end');
});
