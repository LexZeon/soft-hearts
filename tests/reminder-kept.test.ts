// A reminder that was promised ends up on disk, also when the file could not be written for a while; one stopped or deleted never comes back from
// an older write (docs/claude/2026-12-29-reminders-kept.md).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { RepeatReminders } from '../electron/initiative/moments/reminder-repeats';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { byEarCallTold, byEarSpoken, byEarUnsaved, flushReminderFiles, wireByEar } from '../electron/wiring/reminder-ear-wiring';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { evaluate } from './helpers/chat-world';
import { wiringFunction, wiringOption } from './helpers/wiring-source';
import { faceTurnFor } from '../electron/senses/face/chat-turn';

const NOW = new Date(2026, 11, 29, 7, 0).getTime(), DAILY = { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, guessed: false, startTomorrow: false };
const flush = () => new Promise<void>(resolve => { let n = 0; const turn = (): void => { if (++n > 40) resolve(); else setImmediate(turn); }; turn(); });

/** Who is on the desk. */
const desk = { id: 'c1' };
async function world(t: { after(fn: () => void): void }) {
  desk.id = 'c1';
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-kept-'));
  t.after(() => { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }); });
  mock.timers.reset(); mock.timers.enable({ apis: ['setTimeout'] });
  const disk = { refuse: 0, writes: 0, only: '', hold: null as Promise<void> | null };
  const write = async (file: string, data: string) => { disk.writes++; if (disk.hold) await disk.hold; if (disk.refuse > 0 && (!disk.only || disk.only === file)) { disk.refuse--; throw Object.assign(new Error('EBUSY: held by another program'), { code: 'EBUSY' }); } writeFileSync(file, data); };
  const files = [path.join(dir, 'reminders.json'), path.join(dir, 'reminder-repeats.json')] as const;
  const open = async () => {
    const store = new ReminderStore(() => files[0], write);
    const repeats = new RepeatReminders(() => files[1], () => store, write);
    await store.load(); await repeats.load();
    return { store, repeats };
  };
  const made = await open();
  const onDisk = (i: 0 | 1) => existsSync(files[i]) ? (JSON.parse(readFileSync(files[i], 'utf8')) as { items: { what: string; state?: string; characterId: string }[] }).items : [];
  const waiting = () => onDisk(0).filter(item => item.state === 'due').map(item => item.what);
  const ports = () => characterFilePorts(() => dir, () => ({ reminders: made.store.recyclable, reminderRepeats: made.repeats.recyclable }), { ids: () => [], persona: () => null }).reminders;
  wireByEar({ reminders: made.store, repeats: made.repeats, characterId: () => desk.id, host: { time: () => NOW }, on: () => false, onTurnsRemoved: () => {}, ask: async () => '' } as never);
  const later = async (seconds: number) => { for (let i = 0; i < seconds; i++) { mock.timers.tick(1000); await flush(); } };
  return { ...made, files, disk, onDisk, waiting, ports, open, later };
}
const add = (store: ReminderStore, what: string, id = 'c1') => store.add(id, { dueAt: NOW + 3_600_000, what, guessed: false }, NOW)!;

for (const times of [1, 3]) test(`refused ${times} time(s): it is on disk a little later, both files`, async t => {
  const w = await world(t);
  w.disk.refuse = times; add(w.store, '喝水'); await w.later(1);
  w.disk.refuse = times; w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  await w.later(300);
  assert.deepEqual(w.waiting().sort(), ['吃药', '喝水'].sort());
  assert.deepEqual(w.onDisk(1).map(rule => rule.what), ['吃药']);
  assert.equal(await say('提醒呢'), '');
});

test('never written: she is told it is not saved, and not told so once it is', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水');
  assert.match(await say('提醒呢'), /还没存下来/u);
  await w.later(200);
  assert.match(byEarSpoken('n', '提醒呢', false, 'c1'), /还没存下来/u);
  w.disk.refuse = 0; await w.later(200);
  assert.match(await say('提醒呢'), /现在已经存进文件/u); assert.equal(await say('提醒呢'), ''); assert.deepEqual(w.waiting(), ['喝水']);
});

test('quitting while refused: the last try at quit writes both', async t => {
  const w = await world(t);
  w.disk.refuse = 2; add(w.store, '喝水'); w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await flush();
  w.disk.refuse = 0; await flushReminderFiles();
  assert.deepEqual(w.waiting().sort(), ['吃药', '喝水'].sort()); assert.equal(w.onDisk(1).length, 1);
  w.disk.refuse = 1e9; add(w.store, '关灯');
  await flushReminderFiles(); // still refused: the quit is not held, and nothing throws
});

test('stopped or taken back while refused: it stays stopped on disk', async t => {
  const w = await world(t);
  const water = add(w.store, '喝水'); const pills = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; await w.later(1);
  w.disk.refuse = 4; w.store.cancel('c1', water.id, NOW); w.repeats.stop(pills.id, NOW); await w.later(300);
  assert.deepEqual(w.waiting(), []); assert.deepEqual(w.onDisk(1), []);
});

test('deleting her after a save that was refused: the bin has what she really had', async t => {
  const w = await world(t);
  const water = add(w.store, '喝水'); await w.later(1);
  w.disk.refuse = 2; w.store.cancel('c1', water.id, NOW); add(w.store, '关灯'); await flush();
  const captured = await w.ports().capture('c1');
  await w.ports().remove('c1', captured!);
  assert.deepEqual(w.waiting(), []);
  await w.ports().restore('c1', captured!); await w.later(300);
  assert.deepEqual(w.waiting(), ['关灯'], 'the stopped one does not come back, the unsaved one is not lost');
});

test('it cannot be written at all: she is not deleted halfway, and nothing is lost', async t => {
  const w = await world(t);
  add(w.store, '喝水'); await w.later(1);
  w.disk.refuse = 1e9; add(w.store, '关灯'); await flush();
  await assert.rejects(async () => { await w.ports().capture('c1'); }, /EBUSY/u);
  w.disk.refuse = 0; await w.later(300);
  assert.deepEqual(w.waiting().sort(), ['关灯', '喝水'].sort());
});

test('an old write on its way while she is deleted does not put her back; nor does taking back a stop made before', async t => {
  const w = await world(t);
  const pills = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; add(w.store, '别人的', 'c2'); await w.later(1);
  w.disk.refuse = 1; w.repeats.stop(pills.id, NOW); const keep = w.repeats.add('c1', { ...DAILY, what: '喂鱼', hour: 9 }, NOW)!.rule; add(w.store, '喝水');
  await w.ports().remove('c1', (await w.ports().capture('c1'))!);
  assert.equal(w.repeats.restore(pills.id, NOW), false); assert.equal(w.repeats.restore(keep.id, NOW), false);
  await w.later(300);
  assert.deepEqual(w.onDisk(1), []); assert.deepEqual(w.waiting(), ['别人的']);
});

test('the quit waits for that last try, beside the other things of hers', async () => {
  const log: string[] = [];
  const { flushHerDays } = evaluate<{ flushHerDays(): Promise<void> }>(`${wiringFunction('flushHerDays')}\nreturn { flushHerDays };`.replace(/^export /gmu, ''),
    { apart: async (steps: (() => unknown)[]) => { for (const step of steps) await step(); }, settleWithin: async (work: Promise<unknown>) => { await work; }, herDay: null, moments: null, flushSaid: async () => {},
      flushReminderFiles: async () => { log.push('reminders'); } });
  await flushHerDays();
  assert.deepEqual(log, ['reminders']);
});

test('her turn carries the fact after what was noted; a visitor\'s does not', async () => {
  const { turnFactLines } = evaluate<{ turnFactLines(input: unknown): Promise<{ text: string }> }>(`${wiringFunction('turnFactLines')}\nreturn { turnFactLines };`.replace(/^export /gmu, ''), {
    momentsChatTurn: () => '（记下了）', momentsNotTold: () => '（别人）', byEarTurn: async () => null, byEarUnsaved: async () => ({ line: '（没存下来）', done() { calls.push('saved-fact'); } }), turnFactsText, milestoneTurnLine: undefined,
    ownTime: undefined, objectTurnText: undefined, herDayHandle: {}, halfGesture: { turnLine: () => '', notTold() {} }, leftWithHer: { turn: async () => ({ line: '', done() {} }) }, switchedOff: { turn: () => ({ line: '', done() {} }) },
    touchedLine: () => '', unseenBehindLock: () => ({ line: '', done() {} }), cardLanguageOf: () => 'zh-CN' });
  const input = { text: '八点叫我', owner: 'c1', card: { id: 'c1' }, relationship: {} };
  const facts = await turnFactLines({ ...input, speaker: await faceTurnFor(null, null) }) as { text: string; done(): void };
  const mine = facts.text, before = calls.length;
  facts.done(); assert.equal(calls.length, before + 1, 'counted when her reply was said');
  assert.match(mine, /（记下了）\n（没存下来）/u);
  const theirs = (await turnFactLines({ ...input, speaker: await faceTurnFor({ host: { state: () => 'not-you', strangerLine: () => '' }, checkPhoto: async () => 'not-you' } as never, null) })).text;
  assert.doesNotMatch(theirs, /没存下来/u);
});

test('let go of the file: it is written within a quarter of a minute, however long it was held', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水'); await w.later(620);
  w.disk.refuse = 0; await w.later(16);
  assert.deepEqual(w.waiting(), ['喝水']);
});

test('told when it happens and when reminders come up again, not with every turn; and once that it is saved', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水');
  assert.match(await say('八点叫我喝水'), /还没存下来/u);
  assert.equal(await say('今天天气不错'), '');
  assert.match(await say('喝水那个记下了吗'), /还没存下来/u);
  w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW);
  assert.match(await say('嗯'), /还没存下来/u, 'another one has not been saved');
  w.disk.refuse = 0; await w.later(20);
  assert.match(await say('嗯'), /现在已经存进文件/u);
  assert.equal(await say('喝水那个记下了吗'), '', 'once');
});

test('nothing said when only the app\'s own records are not saved, or what was noted was taken back', async t => {
  const w = await world(t);
  const water = add(w.store, '喝水'); w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  const old = add(w.store, '早上的'); w.store.fired(old.id, NOW); await w.later(1);
  w.disk.refuse = 1e9; w.store.fired(water.id, NOW + 72 * 3_600_000); w.repeats.tick(NOW + 74 * 3_600_000); // the one said three days ago is dropped from the list
  assert.equal(await say('提醒呢'), '');
  const gone = add(w.store, '关灯'); w.store.cancel('c1', gone.id, NOW);
  assert.equal(await say('提醒呢'), '', 'the file and memory agree');
  w.disk.refuse = 0; await w.later(20);
  assert.equal(await say('嗯'), '', 'nothing was told, so nothing is owed');
});

for (const how of ['stop', 'skip', 'change'] as const) test(`not saved: ${how} of a daily one`, async t => {
  const w = await world(t);
  const rule = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; await w.later(1);
  w.disk.refuse = 1e9;
  if (how === 'stop') w.repeats.stop(rule.id, NOW); else if (how === 'skip') w.repeats.skip(rule.id, NOW); else w.repeats.change(rule.id, { days: rule.days, hour: 21, minute: 0 }, NOW);
  assert.match(await say('提醒呢'), /还没存下来/u);
});

test('held while finding her back: the refusal is about finding back, and deleting says what to do', async () => {
  const bin = (await import('../electron/memory/recycle/character')) as typeof import('../electron/memory/recycle/character');
  const ports = (restore: boolean) => ({ bin: { ready: true, purge: async () => 0, read: async () => ({ summary: { id: 'e', characterId: 'c1', characterName: '她' }, data: { kind: 'character-whole', characterId: 'c1', memories: true, rows: { reminders: { per: 'character', value: { parts: {} } } } } }), asKnown: () => ({ rows: {} }) },
    registry: { reminders: { per: 'character', capture: async () => { throw new Error('EBUSY'); } } }, providerScopes: () => [], cardExists: () => restore }) as never;
  await assert.rejects(bin.restoreCharacterEntry('e', ports(true)), /没有放回去[\s\S]*过一会儿再试/u);
  await assert.rejects(bin.restoreCharacterEntry('e', ports(true)), (error: Error) => !/什么都没删/u.test(error.message));
});

test('two characters with the same daily one: each has her own, and stopping one leaves the other', async t => {
  const w = await world(t);
  const hers = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule, other = w.repeats.add('c2', { ...DAILY, what: '吃药' }, NOW)!.rule;
  assert.notEqual(w.repeats.all().find(rule => rule.id === hers.id)!.itemId, w.repeats.all().find(rule => rule.id === other.id)!.itemId);
  w.repeats.stop(hers.id, NOW);
  assert.deepEqual(w.store.theUsers().map(item => item.characterId), ['c2']);
});

test('a file in which two already share one: the second gets her own at the next look', async t => {
  const w = await world(t);
  w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); w.repeats.add('c2', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  const file = JSON.parse(readFileSync(w.files[1], 'utf8')) as { items: { characterId: string; itemId: string }[] };
  file.items[1]!.itemId = file.items[0]!.itemId; writeFileSync(w.files[1], JSON.stringify(file));
  const again = await w.open(); again.repeats.tick(NOW);
  const [a, b] = again.repeats.all(); assert.notEqual(a!.itemId, b!.itemId);
  assert.equal(again.store.find(b!.itemId!)!.characterId, 'c2');
});

const say = async (text: string, owner = 'c1', heard = true) => { const fact = await byEarUnsaved(text, owner); if (heard) fact.done(); return fact.line; };

for (const how of ['today', 'another day'] as const) test(`only reminders.json refused: a skip of ${how} is told as not saved, until it is written`, async t => {
  const w = await world(t);
  const rule = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; await w.later(1);
  w.disk.only = w.files[0]; w.disk.refuse = 1e9;
  // Another day: today's has been said, so the one that waits is tomorrow's.
  if (how === 'another day') { w.disk.only = ''; w.disk.refuse = 0; w.store.fired(w.store.theUsers()[0]!.id, NOW + 3_600_000); w.repeats.tick(NOW + 7_200_000); await w.later(1); w.disk.only = w.files[0]; w.disk.refuse = 1e9; }
  if (how === 'today') w.repeats.skip(rule.id, NOW); else assert.equal(w.repeats.skipDay(rule.id, '2026-12-30', NOW + 7_200_000), true);
  assert.match(await say('提醒呢'), /还没存下来/u);
  w.disk.refuse = 0; await w.later(20);
  assert.match(await say('嗯'), /现在已经存进文件/u);
});

test('a reply that was cut off did not tell her: told again, and so is "saved"', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水');
  assert.match(await say('八点叫我', 'c1', false), /还没存下来/u);
  assert.match(await say('天气不错'), /还没存下来/u);
  w.disk.refuse = 0; await w.later(20);
  assert.match(await say('嗯', 'c1', false), /现在已经存进文件/u);
  assert.match(await say('嗯'), /现在已经存进文件/u);
  assert.equal(await say('嗯'), '');
});

test('each character hears of her own only', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水', 'c1');
  assert.equal(await say('提醒呢', 'c2'), '');
  assert.match(await say('提醒呢', 'c1'), /还没存下来/u);
  w.disk.refuse = 0; await w.later(20);
  assert.equal(await say('嗯', 'c2'), '');
  assert.match(await say('嗯', 'c1'), /现在已经存进文件/u);
});

test('the one on the desk stops another character\'s reminder and it is not written: she is the one who says so', async t => {
  const w = await world(t);
  const rule = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; await w.later(1);
  desk.id = 'c2'; w.disk.refuse = 1e9; w.repeats.stop(rule.id, NOW);
  assert.equal(await say('天气不错', 'c2'), '', 'nothing of it in small talk');
  assert.match(await say('吃药那个提醒停了', 'c2'), /还没存下来/u);
  w.disk.refuse = 0; await w.later(20);
  assert.match(await say('嗯', 'c2'), /现在已经存进文件/u);
  assert.equal(await say('嗯', 'c1'), '');
});

test('in a call: "saved" is not said while a write is still on its way, and it counts only once she has said her reply', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水');
  await say('八点叫我');
  w.disk.refuse = 0; await w.later(20);
  w.disk.hold = new Promise<void>(() => {}); add(w.store, '关灯'); await flush();
  assert.equal(byEarSpoken('t1', '嗯', false, 'c1'), '');
});

test('in a call: not said out, it is said again', async t => {
  const w = await world(t);
  w.disk.refuse = 1e9; add(w.store, '喝水'); await w.later(1);
  assert.match(byEarSpoken('t1', '嗯', false, 'c1'), /还没存下来/u);
  assert.match(byEarSpoken('t2', '嗯', false, 'c1'), /还没存下来/u);
  byEarCallTold();
  assert.equal(byEarSpoken('t3', '天气不错', false, 'c1'), '');
});

test('her own alarm taken back and not written is not said to be your reminder', async t => {
  const w = await world(t);
  let held = false;
  const alarms = new AlarmStore(() => w.files[0], async (file, data) => { if (held) throw new Error('EBUSY'); writeFileSync(file, data); });
  await alarms.load();
  wireByEar({ reminders: alarms, repeats: w.repeats, host: { time: () => NOW }, on: () => false, onTurnsRemoved: () => {}, ask: async () => '' } as never);
  const hers = alarms.addHer('c1', { at: NOW + 3_600_000, note: '看看你' } as never, NOW);
  assert.ok(hers, 'she has one');
  await alarms.settled(); held = true;
  alarms.dropHerIds('c1', new Set([(hers as { id: string }).id]), NOW);
  assert.equal(await say('提醒呢'), '');
});

test('in a call the app counts it when the reply has been said', () => {
  const { told } = evaluate<{ told(): void }>(`const speechBeatsPorts = ${wiringOption('voiceHost', 'speechBeats')};\nreturn { told: speechBeatsPorts.told };`, { byEarCallTold: () => { calls.push('told'); }, stageTurn: { unheard: () => ({ heard() {} }) } });
  const before = calls.length; told(); assert.equal(calls.length, before + 1);
});
const calls: string[] = [];

// Her card is back and hers are still in the bin (the moment between, or a first try that could not write them): what is noted then stays noted.
const findBack = async (w: Awaited<ReturnType<typeof world>>, kept: unknown) => {
  const { restoreCharacterEntry } = await import('../electron/memory/recycle/character');
  const put: unknown[] = [];
  const outcome = await restoreCharacterEntry('e', { bin: { ready: true, purge: async () => 0, remove: async () => {}, put: async (_s: unknown, data: unknown) => { put.push(data); return { id: 'x' }; }, discard: async () => {},
    read: async () => ({ summary: { id: 'e', characterId: 'c1', characterName: '她' }, data: { kind: 'character-whole', characterId: 'c1', memories: true, rows: { reminders: { per: 'character', value: kept } } } }),
    asKnown: (_kind: unknown, value: unknown) => value }, registry: { reminders: w.ports() }, providerScopes: () => [], cardExists: () => true } as never);
  assert.deepEqual(outcome.failed, []);
  return put;
};

test('noted while hers are still in the bin: it stays noted when she is found back', async t => {
  const w = await world(t);
  add(w.store, '喝水'); w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  const kept = await w.ports().capture('c1'); await w.ports().remove('c1', kept!);
  add(w.store, '关灯'); await w.later(1);
  const put = await findBack(w, kept); await w.later(300);
  assert.deepEqual(w.waiting().sort(), ['关灯', '吃药', '喝水'].sort());
  assert.deepEqual(w.store.theUsers().map(item => item.what).sort(), ['关灯', '吃药', '喝水'].sort(), 'and it is what she has in memory');
  assert.deepEqual(put, [], 'nothing of the new ones goes to the bin');
});

test('the same ones asked again while hers are in the bin: after finding back each is there once', async t => {
  const w = await world(t);
  add(w.store, '喝水'); w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  const kept = await w.ports().capture('c1'); await w.ports().remove('c1', kept!);
  add(w.store, '喝水'); w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW); await w.later(1);
  await findBack(w, kept); await w.later(300);
  assert.deepEqual(w.waiting().sort(), ['吃药', '喝水'].sort());
  assert.deepEqual(w.onDisk(1).map(rule => rule.what), ['吃药']);
  assert.deepEqual(w.repeats.all().map(rule => rule.what), ['吃药']);
});

const day = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
/** Her daily one goes into the bin with her at 7:00; `meanwhile` happens; she is found back and the next look is taken at `now`. */
async function around(t: { after(fn: () => void): void }, before: (w: Awaited<ReturnType<typeof world>>, id: string) => void, meanwhile: (w: Awaited<ReturnType<typeof world>>) => void, now: number) {
  const w = await world(t);
  const rule = w.repeats.add('c1', { ...DAILY, what: '吃药' }, NOW)!.rule; before(w, rule.id); await w.later(1);
  const kept = await w.ports().capture('c1'); await w.ports().remove('c1', kept!);
  meanwhile(w); await w.later(1);
  await findBack(w, kept); w.repeats.tick(now); await w.later(1);
  const waitingAt = () => w.store.theUsers().map(item => item.dueAt);
  return { ...w, waitingAt, id: () => w.repeats.all()[0]!.id };
}
const again = (at: number) => (w: Awaited<ReturnType<typeof world>>) => { w.repeats.add('c1', { ...DAILY, what: '吃药' }, at); };

for (const how of ['stop', 'change'] as const) test(`asked again while hers are in the bin, found back, then ${how}: the old time does not ring again`, async t => {
  const w = await around(t, () => {}, again(day(29, 8, 30)), day(29, 8, 40));
  assert.deepEqual(w.waitingAt(), [day(29, 8)], 'one waits: the next of the rule she had');
  if (how === 'stop') w.repeats.stop(w.id(), day(29, 8, 41)); else w.repeats.change(w.id(), { days: DAILY.days, hour: 21, minute: 0 }, day(29, 8, 41));
  w.repeats.tick(day(29, 8, 42));
  assert.deepEqual(w.waitingAt(), how === 'stop' ? [] : [day(29, 21)]);
});

test('asked again while hers are in the bin: tomorrow still comes once today\'s is said', async t => {
  const w = await around(t, () => {}, again(day(29, 8, 30)), day(29, 8, 40));
  w.store.fired(w.store.theUsers()[0]!.id, day(29, 8, 41)); w.repeats.tick(day(29, 8, 42));
  assert.deepEqual(w.waitingAt(), [day(30, 8)]);
});

test('"not tomorrow" said before she was deleted holds after the same one was asked again', async t => {
  const w = await around(t, (w, id) => { w.repeats.skipDay(id, '2026-12-30', NOW); }, again(NOW), day(29, 8, 10));
  assert.deepEqual(w.repeats.all()[0]!.skips, ['2026-12-30']);
  w.store.fired(w.store.theUsers()[0]!.id, day(29, 8, 11)); w.repeats.tick(day(29, 8, 12));
  assert.deepEqual(w.waitingAt(), [day(31, 8)]);
});

for (const [word, skipped, waits, then] of [['today', '2026-12-29', 30, 31], ['tomorrow', '2026-12-30', 29, 31]] as const) test(`"not ${word}" said of the one asked again while hers are in the bin holds when she is found back`, async t => {
  const w = await around(t, () => {}, w => { again(NOW)(w); w.repeats.skipDay(w.repeats.all()[0]!.id, skipped, NOW); }, skipped.endsWith('29') ? day(29, 8, 40) : NOW + 1000); // today's: found back only after its time
  assert.deepEqual(w.waitingAt(), [day(waits, 8)]);
  w.store.fired(w.store.theUsers()[0]!.id, day(waits, 8, 1)); w.repeats.tick(day(waits, 8, 2));
  assert.deepEqual(w.waitingAt(), [day(then, 8)]);
});

for (const [word, skipped, waits, then] of [['today', '2026-12-29', 30, 32], ['tomorrow', '2026-12-30', 29, 32]] as const) test(`a day skipped before she was deleted and "not ${word}" said meanwhile both hold`, async t => {
  const w = await around(t, (w, id) => { w.repeats.skipDay(id, '2026-12-31', NOW); }, w => { again(NOW)(w); w.repeats.skipDay(w.repeats.all()[0]!.id, skipped, NOW); }, NOW + 1000);
  assert.deepEqual(w.waitingAt(), [day(waits, 8)]);
  w.store.fired(w.store.theUsers()[0]!.id, day(waits, 8, 1)); w.repeats.tick(day(waits, 8, 2));
  assert.deepEqual(w.waitingAt(), [day(then, 8)]);
});
