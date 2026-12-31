// Audit c637, 13 and 14 (docs/claude/2026-12-24-audit-c637-638-recall.md): how long she rested is never more than is known, and every line the
// experience journal writes reads back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FatigueHost } from '../electron/mood/fatigue-host';
import { lastStopFrom, type LastStop } from '../shared/foundation/app-session';
import { JOURNAL_LINE_MAX, buildJournalEntry, readJournalLine } from '../shared/memory/journal';
import { READING_SEGMENTS_MAX } from '../shared/voice/voice-gaps-journal';

const HOUR = 3_600_000, NOW = 1_800_000_000_000;
const stopAt = (stoppedAt: number, session = 'abcdefgh') => ({ version: 1 as const, session, stoppedAt, cause: 'tray' as const, characterId: 'made-up' });

test('a stop with no session record beside it is only a moment she is known to have run: an estimate, with no cause', () => {
  const alone = lastStopFrom(null, stopAt(NOW - 240 * HOUR), NOW)!;
  assert.deepEqual([alone.exact, alone.cause, alone.at, alone.characterId], [false, null, NOW - 240 * HOUR, 'made-up']);
  assert.equal(lastStopFrom(null, null, NOW), null);
});

test('her rest after an estimated stop is never longer than since her own last save', async t => {
  const rest = async (stop: Pick<LastStop, 'closedMs' | 'exact'>): Promise<number> => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'c637-rest-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await writeFile(path.join(directory, 'fatigue-state.json'), JSON.stringify({ version: 1, profiles: [{ characterId: 'made-up', A: .75, F: .69, W: 0, phase: 'awake', wallMs: NOW - HOUR }] }));
    const host = new FatigueHost(directory, { monotonicMs: () => 1_000, wallMs: () => NOW, localMinute: () => 900 });
    await host.load(); host.setLastStop({ at: NOW - stop.closedMs, cause: null, characterId: 'made-up', clockBack: false, ...stop } as LastStop);
    const level = { D: 50, O: 50, E: 50, N: 50, C: 50 };
    host.activate('made-up', level, level);
    return host.restNote('made-up')!.awayMs;
  };
  assert.equal(await rest({ closedMs: 240 * HOUR, exact: false }), HOUR, 'a stale stop of ten days ago: she was on screen an hour ago');
  assert.equal(await rest({ closedMs: HOUR / 2, exact: false }), HOUR / 2, 'a later sign of life still shortens it');
  assert.equal(await rest({ closedMs: 2 * HOUR, exact: true }), 2 * HOUR, 'an exact stop is taken as it is');
});

test('the longest reading line the journal writes is read back', () => {
  const segment = { synthMs: 123_456_789, silenceMs: 123_456_789, provider: 'instrument' as const, outcome: 'cancelled' as const };
  const entry = buildJournalEntry({ type: 'reading-segments', characterId: 'x'.repeat(100), reply: 999_999, segments: Array.from({ length: READING_SEGMENTS_MAX }, () => segment) } as never, NOW);
  assert.ok(entry);
  const line = JSON.stringify(entry);
  assert.ok(line.length > 4_000 && line.length < JOURNAL_LINE_MAX, `${line.length}`);
  assert.deepEqual(readJournalLine(line), entry);
  assert.equal(readJournalLine(JSON.stringify({ ...entry, pad: 'x'.repeat(JOURNAL_LINE_MAX) })), null, 'anything longer is still not one of ours');
});
