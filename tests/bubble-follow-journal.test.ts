// I-165: the experience journal's first character stays "when her text arrived" even though her bubble now waits for her voice; a
// bubble that waited adds when its first sentence showed (electron/brain/reply-latency.ts firstCharTiming, shared/brain/journal-entries.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstCharTiming, ReplyLatencyProbe, type ReplyLatencyRecord } from '../electron/brain/reply-latency';
import { JournalExtras } from '../electron/memory/journal/extras';
import { buildBrainJournalEntry } from '../shared/brain/journal-entries';

test('first character: when the text arrived; a bubble that waited for her voice also says when its first sentence showed', () => {
  assert.deepEqual(firstCharTiming({ firstContentMs: 1800, firstVisibleMs: 1850 }), { ms: 1850 }, 'not followed: as before');
  assert.deepEqual(firstCharTiming({ firstContentMs: 1800, firstVisibleMs: 4200, heldForVoice: true }), { ms: 1800, shownMs: 4200 });
  assert.deepEqual(firstCharTiming({ firstContentMs: null, firstVisibleMs: 4200, heldForVoice: true }), { ms: 4200, shownMs: 4200 });
  assert.equal(firstCharTiming({ firstContentMs: null, firstVisibleMs: null }), null);
});

test('the journal keeps shownMs as a number of milliseconds, never anything else', () => {
  const base = { ms: 1800, pauseTalk: false, carried: false };
  const kept = buildBrainJournalEntry('first-char', { ...base, shownMs: 4200.4 }, 'c') as { shownMs?: number } | null;
  assert.equal(kept?.shownMs, 4200);
  const dropped = buildBrainJournalEntry('first-char', { ...base, shownMs: 'soon' }, 'c') as { shownMs?: number } | null;
  assert.equal(dropped?.shownMs, undefined);
});

test('the journal says when her first sentence was whole, so a stream that stopped half way through it is not the app\'s waiting', () => {
  let now = 0; const records: ReplyLatencyRecord[] = [];
  const probe = new ReplyLatencyProbe({ enabled: () => true, heldForVoice: () => true, file: () => null, now: () => now, wallNow: () => 0, onRecord: record => { records.push(record); }, log: () => {}, timers: { set: () => 0, clear: () => {} } });
  probe.begin('r', 'claude', 0, { pauseTalk: false, carried: false });
  now = 1600; probe.delta('r', '下雨');
  now = 11_300; probe.delta('r', '？今天待在屋里吧。');
  now = 11_400; probe.complete('r'); probe.end('r', false);
  now = 11_500; probe.painted('下雨？'); now = 12_500; probe.painted('下雨？今天待在屋里吧。');
  const extras = JournalExtras.prototype.firstChar.call({ replyClock: { take: () => ({ sinceStartMs: 1 }) } } as unknown as JournalExtras, records[0]!);
  assert.equal(extras.sentenceMs, 11_300);
  const row = buildBrainJournalEntry('first-char', { ...firstCharTiming(records[0]!), pauseTalk: false, carried: false, ...extras }, 'c') as { ms: number; sentenceMs?: number; shownMs?: number };
  assert.deepEqual([row.ms, row.sentenceMs, row.shownMs], [1600, 11_300, 11_500]);
});
