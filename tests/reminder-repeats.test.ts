// I-317: the repeating rules and their one occurrence in reminders.json (electron/initiative/moments/reminder-repeats.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { RepeatReminders, nextAt } from '../electron/initiative/moments/reminder-repeats';

const at = (day: number, hour: number, minute = 0, month = 11) => new Date(2026, month, day, hour, minute).getTime(); // December 2026: the 28th is a Monday
const HOUR = 3_600_000;
const when = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

async function rig(t: import('node:test').TestContext, dir = mkdtempSync(path.join(os.tmpdir(), 'sh-repeat-'))) {
  let ids = 0;
  const store = new ReminderStore(() => path.join(dir, 'reminders.json'), undefined, undefined, () => `i${dir.length}-${++ids}-${Math.random().toString(36).slice(2, 8)}`);
  const repeats = new RepeatReminders(() => path.join(dir, 'reminder-repeats.json'), () => store);
  await store.load(); await repeats.load();
  const waiting = () => store.theUsers().map(item => when(item.dueAt));
  const flush = async () => { await store.flush(); await repeats.flush(); };
  t.after(async () => { await flush(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }); // the writes are through before the folder goes
  return { dir, store, repeats, waiting, flush };
}
const daily = { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药', guessed: false, startTomorrow: false };
/** She says the one that is due now. */
const say = (r: Awaited<ReturnType<typeof rig>>, now: number) => { r.repeats.tick(now); const { item } = r.store.due('c', now); if (item) r.store.fired(item.id, now); return item ? when(item.dueAt) : null; };

test('only the next occurrence stands among the reminders, and the next one comes after it', async t => {
  const r = await rig(t), now = at(28, 12);
  r.repeats.add('c', daily, now);
  assert.deepEqual(r.waiting(), ['12/29 8:00']);
  assert.equal(say(r, at(29, 8)), '12/29 8:00');
  r.repeats.tick(at(29, 8, 0));
  assert.deepEqual(r.waiting(), ['12/30 8:00']);
  assert.equal(say(r, at(29, 9)), null, 'not the same day twice');
  assert.equal(say(r, at(30, 8)), '12/30 8:00');
});

test('an earlier version reads the reminders file as before: one ordinary reminder', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  await r.flush();
  const file = JSON.parse(readFileSync(path.join(r.dir, 'reminders.json'), 'utf8'));
  assert.equal(file.version, 1);
  assert.deepEqual(Object.keys(file.items[0]).sort(), ['again', 'characterId', 'createdAt', 'dueAt', 'guessed', 'id', 'nextTryAt', 'state', 'tries', 'what']);
});

test('the rule and its occurrence survive a restart', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  await r.flush();
  const again = await rig(t, r.dir);
  assert.equal(say(again, at(29, 8)), '12/29 8:00');
  again.repeats.tick(at(29, 8));
  assert.deepEqual(again.waiting(), ['12/30 8:00']);
});

test('off for days: only the latest one is said, not each of them', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  const now = new Date(2027, 0, 1, 10).getTime(); // the app was off from the 28th
  assert.equal(say(r, now), '1/1 8:00');
  assert.equal(say(r, now + 60_000), null);
  r.repeats.tick(now + 60_000);
  assert.deepEqual(r.waiting(), ['1/2 8:00']);
});

test('later than the store allows: given up for that day, the next one stands', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  assert.equal(say(r, at(29, 23)), null);
  r.repeats.tick(at(29, 23));
  assert.deepEqual(r.waiting(), ['12/30 8:00']);
});

test('the clock set back, or another time zone: the rule\'s own hour, and never the same day twice', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  assert.equal(say(r, at(29, 8)), '12/29 8:00');
  r.repeats.tick(at(29, 8));
  r.store.clockMoved(-2 * HOUR, at(29, 6));
  assert.equal(say(r, at(29, 8)), null, 'said once today already');
});

test('an occurrence that no longer is at the rule\'s hour by the local clock is put there again', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  await r.flush();
  const file = path.join(r.dir, 'reminders.json'), kept = JSON.parse(readFileSync(file, 'utf8'));
  kept.items[0].dueAt = kept.items[0].nextTryAt = at(29, 11); // written in another time zone
  writeFileSync(file, JSON.stringify(kept));
  const again = await rig(t, r.dir);
  again.repeats.tick(at(28, 13));
  assert.deepEqual(again.waiting(), ['12/29 8:00']);
});

test('a day of spring forward or fall back holds one occurrence', () => {
  const rule = { id: 'r', characterId: 'c', what: 'x', days: [0, 1, 2, 3, 4, 5, 6], hour: 2, minute: 30, guessed: false, createdAt: 0, start: '2000-01-01', done: '', itemId: null, lastItemId: null };
  let now = new Date(2027, 0, 1).getTime(); const seen: string[] = [];
  for (let i = 0; i < 365; i++) { const next = nextAt(rule, now)!; const d = new Date(next); seen.push(d.toDateString()); rule.done = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; now = next; }
  assert.equal(new Set(seen).size, 365);
});

test('workdays and a day of the week', async t => {
  const r = await rig(t);
  r.repeats.add('c', { ...daily, days: [1, 2, 3, 4, 5], hour: 7, what: '起床' }, at(31, 12, 0)); // a Thursday noon
  assert.deepEqual(r.waiting(), ['1/1 7:00']);
  r.repeats.add('c', { ...daily, days: [5], hour: 20, what: '倒垃圾' }, at(28, 12));
  assert.deepEqual(r.waiting().slice(1), ['1/1 20:00']);
});

test('cancelled as a single one is: only that once, the rule goes on', async t => {
  const r = await rig(t);
  r.repeats.add('c', daily, at(28, 12));
  const first = r.repeats.all()[0]!.itemId!;
  r.store.cancel('c', first, at(28, 13));
  r.repeats.tick(at(28, 13));
  assert.equal(r.repeats.all().length, 1);
  assert.notEqual(r.repeats.all()[0]!.itemId, first);
  assert.equal(r.waiting().length, 1);
});

test('stopped: never again; skipped: today only', async t => {
  const r = await rig(t);
  const { rule } = r.repeats.add('c', daily, at(28, 7))!;
  assert.equal(r.repeats.skip(rule.id, at(28, 7, 30)), 'skipped');
  assert.deepEqual(r.waiting(), ['12/29 8:00']);
  assert.equal(r.repeats.skip(rule.id, at(28, 9)), 'already');
  assert.equal(say(r, at(29, 8)), '12/29 8:00');
  r.repeats.tick(at(29, 9));
  r.repeats.stop(rule.id, at(29, 9));
  assert.deepEqual(r.repeats.all(), [], 'gone at once, not only at the next look');
  assert.equal(say(r, at(30, 8)), null);
  assert.deepEqual(r.waiting(), []);
});

test('the same one asked twice stays one; her deletion takes the rules, finding her back brings them', async t => {
  const r = await rig(t);
  assert.equal(r.repeats.add('c', daily, at(28, 12))!.had, false);
  assert.equal(r.repeats.add('c', daily, at(28, 12))!.had, true);
  assert.equal(r.waiting().length, 1);
  const kept = r.repeats.all();
  r.repeats.recyclable.held('c', undefined);
  r.store.recyclable.held('c', undefined);
  r.repeats.tick(at(29, 8));
  assert.deepEqual([r.repeats.all().length, r.waiting().length], [0, 0]);
  r.repeats.recyclable.held('c', kept);
  assert.equal(r.repeats.all().length, 1);
});

test('the data map names the rules file with the reminders: with her, not stopped by "recording off", never in an export', async () => {
  const { APP_ROWS } = await import('../electron/foundation/data-map-rows-app');
  const row = APP_ROWS.find(entry => entry.id === 'reminders')!;
  assert.deepEqual(row.paths, ['reminders.json', 'reminder-repeats.json']);
  assert.deepEqual([row.scope, row.recycle, row.recordingOff, row.cardExport, row.carry], ['character', 'take', 'unaffected', 'never', 'hers']);
});

test('an unreadable rules file is left alone', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-repeat-'));
  writeFileSync(path.join(dir, 'reminder-repeats.json'), '{broken');
  const r = await rig(t, dir);
  assert.equal(r.repeats.add('c', daily, at(28, 12)), null);
  r.repeats.tick(at(28, 12));
  await r.flush();
  assert.equal(readFileSync(path.join(dir, 'reminder-repeats.json'), 'utf8'), '{broken');
});
