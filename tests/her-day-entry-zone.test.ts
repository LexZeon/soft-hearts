// 她的一天: which local date an entry is kept under, on real files: either side of midnight, on the two daylight-saving days, and when the computer's zone was changed
// between two runs (what was written stays under the date it was written on; the new one goes under the new zone's). The zone is handed in. (Codex T-697)
import assert from 'node:assert/strict';
import test from 'node:test';
import { localCalendar } from '../electron/memory/her-day/calendar';
import { FIRST, makeWorld, settle } from './her-day-host-support';

const ny = (ms: number) => ms >= Date.UTC(2026, 2, 8, 7) && ms < Date.UTC(2026, 10, 1, 6) ? -240 : -300;

for (const [name, firstAt, nextAt, firstDate, nextDate, changeZone] of [
  ['midnight', '2026-01-15T04:59Z', '2026-01-15T05:01Z', '2026-01-14', '2026-01-15', false],
  ['spring', '2026-03-08T06:59Z', '2026-03-08T07:01Z', '2026-03-08', '2026-03-08', false],
  ['fall', '2026-11-01T05:30Z', '2026-11-01T06:30Z', '2026-11-01', '2026-11-01', false],
  ['timezone changed between launches', '2026-01-15T15:30Z', '2026-01-15T15:31Z', '2026-01-16', '2026-01-15', true],
] as const) {
  test('persisted entries keep their local date: ' + name, async () => {
    const first = Date.parse(firstAt), next = Date.parse(nextAt);
    const w = makeWorld({ start: first, calendar: localCalendar(changeZone ? () => 540 : ny) });
    try {
      w.tickAt(first);
      await settle(w);
      const before = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '读完了红色的画册。' }] });
      assert.deepEqual(before.kept.map(k => k.date), [firstDate]);
      await settle(w);
      const reopened = makeWorld({ directory: w.dir, start: next, calendar: localCalendar(changeZone ? () => -480 : ny) });
      reopened.tickAt(next);
      await settle(reopened);
      const after = await reopened.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '给窗台的小花浇水。' }] });
      assert.deepEqual(after.kept.map(k => k.date), [nextDate]);
      await settle(reopened);
      await reopened.host.core.store.reload(FIRST);
      const dates = reopened.host.core.store.days(FIRST).flatMap(day => day.entries.map(entry => [entry.at, day.date]));
      assert.deepEqual(dates.sort((a, b) => Number(a[0]) - Number(b[0])), [[first, firstDate], [next, nextDate]]);
    } finally { w.cleanup(); }
  });
}
