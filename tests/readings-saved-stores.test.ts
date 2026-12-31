// The other files she writes and reads herself, by the rule of her mood file (tests/readings-mood-saved.test.ts): what was written reads back, whole, and
// one character's broken row costs no other. A reading side that stopped at 64 or 128 characters lost the rest at the next save: rows of deleted
// characters stay in these files, and what is over the limit is cut from the end, where the newest are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readMentions } from '../electron/initiative/her-folder/mention';
import { HerOwnFolders, type HerOwnFoldersOptions } from '../electron/initiative/her-folder/own';
import { RpsStore } from '../electron/initiative/rps/store';
import { SecretSignalStore } from '../electron/initiative/secret-signal/store';
import { FatigueHost } from '../electron/mood/fatigue-host';
import { HerNeedsHost } from '../electron/mood/her-needs/host';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { UnreadableSidecar } from '../electron/foundation/unreadable-sidecar';
import { readOwnTimeLedger } from '../shared/initiative/own-time';
import { readLedger } from '../shared/memory/keepsake';
import { createHerNeedState, readHerNeedSaved, restoreHerNeedState, serializeHerNeedState } from '../shared/mood/her-needs';

const DAY = 24 * 3_600_000, NOW = Date.UTC(2026, 11, 1, 9), calm = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const ids = (count: number) => Array.from({ length: count }, (_, i) => `c${String(i).padStart(3, '0')}`);
const forAll = (list: readonly string[], row: (index: number) => unknown) => Object.fromEntries(list.map((id, i) => [id, row(i)]));

async function folder(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-saved-stores-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
const charactersIn = async (file: string) => Object.keys(JSON.parse(await readFile(file, 'utf8')).characters);

test('matches, snacks, her day, her needs and signals of 210 characters: all are there after a start and a save', async () => {
  await folder(async directory => {
    const list = ids(210), at = (name: string) => path.join(directory, name);
    const put = (name: string, row: (index: number) => unknown, more: object = {}) => writeFile(at(name), JSON.stringify({ version: 1, ...more, characters: forAll(list, row) }));

    await put('rps.json', () => ({ games: [{ at: NOW, origin: 'user', result: 'user', rounds: [{ her: 'rock', user: 'paper', result: 'user' }] }] }), { invites: [], lastGameAt: NOW, voice: null, lines: {} });
    const rps = new RpsStore({ file: () => at('rps.json'), now: () => NOW });
    await rps.load(); rps.noteInvite(NOW, '2026-12-01'); await rps.flush();
    assert.deepEqual(await charactersIn(at('rps.json')), list, 'rps');

    await put('feed-recognition.json', () => ({ fed: [{ name: '草莓', category: 'fruit', count: 2, lastAt: NOW }] }), { recognize: true });
    const feeding = new FeedRecognitionStore({ file: () => at('feed-recognition.json') });
    await feeding.load(); feeding.setRecognize(false); await feeding.flush();
    assert.deepEqual(await charactersIn(at('feed-recognition.json')), list, 'feeding');

    await put('her-life.json', () => ({ record: { activity: 'company', since: NOW - 1000, until: NOW, source: 'start' }, log: [] }));
    const life = new HerLifeHost({ file: () => at('her-life.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, clock: () => NOW, random: () => 0.5 });
    await life.load(); await life.flush();
    assert.deepEqual(await charactersIn(at('her-life.json')), list, 'her day');

    await put('her-needs.json', () => ({ day: '2026-12-01', used: ['lonely'], lastStartAt: NOW }));
    const needs = new HerNeedsHost({ file: () => at('her-needs.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {}, lift: () => {}, clock: () => NOW, random: () => 0 } as unknown as ConstructorParameters<typeof HerNeedsHost>[0]);
    await needs.load(); await needs.flush();
    assert.deepEqual(await charactersIn(at('her-needs.json')), list, 'her needs');

    const first = new SecretSignalStore(() => at('secret-signals.json'));
    await first.load();
    for (const id of list) assert.ok(first.add(id, { input: 'tap2', act: 'hush', feel: 'tired', means: '累了', say: '过来' }, NOW), id);
    await first.flush();
    const again = new SecretSignalStore(() => at('secret-signals.json'));
    await again.load();
    assert.equal(list.filter(id => again.list(id).length === 1).length, list.length, 'signals');
  });
});

test('her own time, her keepsakes, her folder: the ledgers of 210 characters read back whole', async () => {
  const list = ids(210);
  const time = readOwnTimeLedger({ v: 1, characters: forAll(list, i => ({ rows: [], nextAt: NOW + i, untold: [] })) }).ledger;
  assert.equal(list.filter((id, i) => time.characters[id]?.nextAt === NOW + i).length, list.length);
  const kept = readLedger({ v: 1, specials: forAll(list.map(id => `${id}|birthday|2026`), () => ({ attempts: 1, lastAttemptAt: NOW, done: true, told: true })),
    characters: forAll(list, i => ({ nextAt: NOW + i, special: 1, occasional: 2 })) }, NOW);
  assert.equal(Object.values(kept.characters).filter(one => one.special === 1).length, list.length);
  assert.equal(Object.values(kept.specials).filter(one => one.done).length, list.length, 'a day she has kept is not kept twice');
  assert.equal(Object.values(readMentions(forAll(list, () => ({ hints: 1, done: true })))).filter(one => one.done).length, list.length);
  await folder(async directory => {
    await writeFile(path.join(directory, 'her-own-folders.json'), JSON.stringify({ v: 1, allowAsk: true, chars: forAll(list, () => ({ state: 'later', laterUntil: NOW })) }));
    const own = new HerOwnFolders({ profileDirectory: () => directory, characterId: () => 'c000', characterName: () => 'x', changed() {}, days: () => 3 } as unknown as HerOwnFoldersOptions);
    await own.load(); await own.setAllow(false);
    const file = JSON.parse(await readFile(path.join(directory, 'her-own-folders.json'), 'utf8'));
    assert.equal(file.allowAsk, false); assert.deepEqual(Object.keys(file.chars), list);
  });
});

test('a day with more needs than sixteen: what she began today and who left her waiting read back', () => {
  let state = createHerNeedState('2026-12-01');
  for (let i = 0; i < 40; i++) state = { ...state, used: [...state.used, i % 2 ? 'dream' : 'lonely'], lastStartAt: NOW + i };
  const back = readHerNeedSaved(JSON.parse(JSON.stringify(serializeHerNeedState(state))));
  assert.ok(back, 'the file she wrote is hers again');
  assert.deepEqual(serializeHerNeedState(restoreHerNeedState(back)), serializeHerNeedState(state));
});

const tired = (characterId: string, over: object = {}) => ({ characterId, A: 0.4, F: 0.8, W: 0.1, phase: 'awake', wallMs: NOW - 60_000, ...over });
async function fatigue(directory: string): Promise<FatigueHost> {
  const host = new FatigueHost(directory, { monotonicMs: () => DAY, wallMs: () => NOW, localMinute: () => 15 * 60 });
  await host.load();
  return host;
}

test('tiredness past its range is the nearest inside it, for her alone or with others: nothing is refused', async () => {
  await folder(async directory => {
    const file = path.join(directory, 'fatigue-state.json');
    await writeFile(file, JSON.stringify({ version: 1, profiles: [tired('over', { F: 1.0000001, A: -0.2 }), tired('late', { wallMs: 1e300 }), tired('gene')] }));
    const host = await fatigue(directory);
    for (const id of ['over', 'late', 'gene']) { const view = host.activate(id, calm, calm); assert.equal(view.storageError, undefined, id); assert.ok(view.F > 0.6 && view.F <= 1, `${id} ${view.F}`); }
    assert.equal(await host.flush(), true);
    assert.deepEqual((await readdir(directory)).filter(name => name.includes('.unreadable-')), []);
  });
});

test('one character\'s tiredness cannot be read: only she begins rested, and the file as it was is kept before the first write', async t => {
  for (const bad of [tired('gene', { F: 'x' }), tired('gene', { phase: 'floating' }), { characterId: 'gene', A: 0.4, W: 0.1, phase: 'awake', wallMs: NOW }, null, tired('../up')]) await folder(async directory => {
    const file = path.join(directory, 'fatigue-state.json'), before = JSON.stringify({ version: 1, profiles: [bad, tired('mumi')] });
    await writeFile(file, before);
    const host = await fatigue(directory);
    assert.ok(host.activate('mumi', calm, calm).F > 0.6, 'the other one is as tired as she was');
    assert.ok(host.activate('gene', calm, calm).F < 0.3);
    const keep = t.mock.method(UnreadableSidecar.prototype, 'keep', async () => { throw new Error('no room'); });
    assert.equal(await host.flush(), false, 'no copy, no write');
    assert.equal(await readFile(file, 'utf8'), before);
    keep.mock.restore();
    assert.equal(await host.flush(), true); assert.equal(await host.flush(), true);
    const kept = (await readdir(directory)).filter(name => name.startsWith('fatigue-state.json.unreadable-'));
    assert.equal(kept.length, 1); assert.equal(await readFile(path.join(directory, kept[0]!), 'utf8'), before);
  });
});
