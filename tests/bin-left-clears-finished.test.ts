// 「把已经记下的也删掉」 and the computer went down before all of it was gone: the next start finishes it, and takes nothing else
// (docs/claude/2026-12-25-bin-left.md, 2; 2026-12-25-off-is-not-delete.md). Made-up characters; real stores in temporary folders.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { recordingOffIds } from '../electron/foundation/data-map';
import { withoutHandsPromises } from '../electron/initiative/hands/store';
import { finishRecordingClears, RecordingClears } from '../electron/memory/recording-clears';
import { userProfileScopeId, UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { emptyHandsLedger } from '../shared/behaviors/hands/choose';
import { wiringDeclaration } from './helpers/wiring-source';

const one: UserProfileScope = { characterId: 'card-one', providerScope: 'claude:default' }, two: UserProfileScope = { characterId: 'card-two', providerScope: 'claude:default' };
const LIST = 'user-profiles/recording-clears.json';
const ledger = (promises: { planId: string; at: number }[]) => JSON.stringify({ v: 1, ledger: { ...emptyHandsLedger(), rest: 3, promises } });
const FILES: Record<string, string> = {
  [`user-profiles/upcoming-${userProfileScopeId(one)}.json`]: 'plans of one', [`user-profiles/upcoming-${userProfileScopeId(two)}.json`]: 'plans of two',
  'user-profiles/upcoming-marks.json': 'marks', 'user-profiles/upcoming-marks.json.unreadable-12': 'old marks',
  [`user-profiles/her-note-${userProfileScopeId(one)}.json`]: 'page of one', [`user-profiles/her-note-${userProfileScopeId(two)}.json`]: 'page of two',
  [`user-profiles/moving-memory-${userProfileScopeId(one)}.json`]: 'moved one', [`user-profiles/moving-memory-${userProfileScopeId(two)}.json`]: 'moved two',
  [`user-profiles/${userProfileScopeId(one)}.json`]: 'diary of one', [`user-profiles/review-${userProfileScopeId(one)}-week.json`]: 'review',
  'rps.json': JSON.stringify({ version: 1, lines: { a: 1 }, characters: { 'card-one': { games: [1] }, 'card-two': { games: [2] } } }),
  'feed-recognition.json': JSON.stringify({ version: 1, characters: { 'card-one': { feeds: [1] }, 'card-two': { feeds: [2] } } }),
  'hands/card-one.json': ledger([{ planId: 'p1', at: 5 }]), 'hands/card-two.json': ledger([{ planId: 'p2', at: 5 }]), 'hands/card-three.json': ledger([]),
  'voiceprint.json': 'print', 'settings.json': 'settings',
};
/** What is left when the click has done all of it: every character's page, thing and plans are gone. */
const AFTER = Object.keys(FILES).filter(name => !/\/(?:upcoming|her-note|moving-memory)-/u.test(name) && name !== 'voiceprint.json');

async function world(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'soft-clears-'));
  try {
    for (const folder of ['user-profiles', 'hands']) await mkdir(path.join(dir, folder));
    for (const [name, body] of Object.entries(FILES)) { await writeFile(path.join(dir, name), body); await utimes(path.join(dir, name), 1_700_000_000, 1_700_000_000.25); }
    await run(dir);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const tree = async (dir: string) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();
const json = async (dir: string, name: string) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
/** The click, with the power gone before any clear did its work. */
const cutShort = async (dir: string) => {
  await new Promise<void>(resolve => { void new RecordingClears(dir, { withoutPromises: withoutHandsPromises }).erase(() => { resolve(); return new Promise(() => {}); }); });
};

test('cut short right after the click: the next start takes what the click was taking, and nothing else', () => world(async dir => {
  await cutShort(dir);
  const text = await readFile(path.join(dir, LIST), 'utf8');
  assert.doesNotMatch(text, /plans of|page of|"p1"/u, 'names only, no content');
  await finishRecordingClears(dir, withoutHandsPromises);
  assert.deepEqual(await tree(dir), [...AFTER].sort());
  assert.deepEqual(await json(dir, 'rps.json'), { version: 1, lines: { a: 1 }, characters: {} });
  assert.deepEqual(await json(dir, 'feed-recognition.json'), { version: 1, characters: {} });
  for (const who of ['card-one', 'card-two']) { const { ledger: kept } = await json(dir, `hands/${who}.json`); assert.deepEqual([kept.promises, kept.rest], [[], 3]); }
  for (const name of ['hands/card-three.json', 'settings.json', `user-profiles/${userProfileScopeId(one)}.json`])
    assert.equal(await readFile(path.join(dir, name), 'utf8'), FILES[name], name);
}));

test('no click, no list: a start deletes nothing', () => world(async dir => { await finishRecordingClears(dir, withoutHandsPromises); assert.deepEqual(await tree(dir), Object.keys(FILES).sort()); }));

test('a list left by the version before (there, turning the switch off deleted, and the page said so) is finished as it was written: only the files and the character it names', () => world(async dir => {
  const names = [`user-profiles/her-note-${userProfileScopeId(one)}.json`, 'voiceprint.json'];
  const at = async (file: string, who?: string) => { const now = await stat(path.join(dir, file)); return { file, size: now.size, mtimeMs: now.mtimeMs, ...(who ? { who } : {}) }; };
  await writeFile(path.join(dir, LIST), JSON.stringify({ version: 1, items: [...await Promise.all(names.map(name => at(name))), await at('rps.json', 'card-one')] }));
  await finishRecordingClears(dir, withoutHandsPromises);
  assert.deepEqual(await tree(dir), Object.keys(FILES).filter(name => !names.includes(name)).sort());
  assert.deepEqual((await json(dir, 'rps.json')).characters, { 'card-two': { games: [2] } });
}));

test('a file written after the click (recording on again) stays, whichever kind it is', () => world(async dir => {
  await cutShort(dir);
  const again = Object.keys(FILES).filter(name => name !== 'settings.json');
  for (const name of again) await writeFile(path.join(dir, name), FILES[name]!); // the same bytes, another time
  await finishRecordingClears(dir, withoutHandsPromises);
  assert.deepEqual(await tree(dir), Object.keys(FILES).sort());
  for (const name of again) assert.equal(await readFile(path.join(dir, name), 'utf8'), FILES[name], name);
}));

test('a file already newer than the click is not written down', () => world(async dir => {
  const name = `user-profiles/upcoming-${userProfileScopeId(two)}.json`, later = Date.now() / 1000 + 3600;
  await utimes(path.join(dir, name), later, later);
  await cutShort(dir); await finishRecordingClears(dir, withoutHandsPromises);
  assert.ok(existsSync(path.join(dir, name)));
}));

test('a list that cannot be read, is of another version, or names one thing that is not ours: nothing is deleted and it stays', () => world(async dir => {
  await cutShort(dir);
  const good = await json(dir, LIST), settings = await stat(path.join(dir, 'settings.json'));
  const with_ = (item: object) => JSON.stringify({ version: 1, items: [...good.items, { size: settings.size, mtimeMs: settings.mtimeMs, ...item }] });
  for (const bytes of ['{"version":1,"items":[', JSON.stringify({ ...good, version: 2 }), '[]', with_({ file: 'settings.json' }), with_({ file: 'user-profiles/../settings.json' }), with_({ file: path.join(dir, 'settings.json') }),
    with_({ file: `user-profiles/${userProfileScopeId(one)}.json` }), with_({ file: 'rps.json', who: '' }), with_({ file: 'rps.json', who: null }), with_({ file: 'hands/card-one.json', who: 'card-one' }), with_({ file: 'voiceprint.json', size: 'x' })]) {
    await writeFile(path.join(dir, LIST), bytes);
    await finishRecordingClears(dir, withoutHandsPromises);
    assert.deepEqual(await tree(dir), [...Object.keys(FILES), LIST].sort(), bytes.slice(-90));
    assert.equal(await readFile(path.join(dir, LIST), 'utf8'), bytes);
  }
}));

test('a counts file of another version stays as it is: the click did not write it either', () => world(async dir => {
  const newer = JSON.stringify({ version: 2, characters: { 'card-one': { games: [1] } } });
  for (const name of ['rps.json', 'feed-recognition.json']) await writeFile(path.join(dir, name), newer);
  await cutShort(dir); await finishRecordingClears(dir, withoutHandsPromises);
  for (const name of ['rps.json', 'feed-recognition.json']) assert.equal(await readFile(path.join(dir, name), 'utf8'), newer, name);
}));

test('one that is held open at that start is tried again at the next', () => world(async dir => {
  await cutShort(dir);
  const held = path.join(dir, `user-profiles/upcoming-${userProfileScopeId(two)}.json`);
  await finishRecordingClears(dir, withoutHandsPromises, async file => { if (file === held) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); await rm(file, { force: true }); });
  assert.deepEqual((await json(dir, LIST).catch(() => ({ items: [] }))).items.map((item: { file: string }) => item.file), [path.relative(dir, held).replaceAll('\\', '/')]);
  await finishRecordingClears(dir, withoutHandsPromises);
  assert.deepEqual(await tree(dir), [...AFTER].sort());
}));

test('what went is crossed off by itself and how many are left is told; what could not go stays owed, also over a second click', () => world(async dir => {
  const clears = new RecordingClears(dir, { withoutPromises: withoutHandsPromises });
  const kept = `user-profiles/her-note-${userProfileScopeId(one)}.json`;
  const without = async (stays: string[]) => { for (const { file } of (await json(dir, LIST)).items) if (!stays.includes(file)) {
    if (/rps|feed|hands/u.test(file)) await writeFile(path.join(dir, file), '{}'); else await rm(path.join(dir, file)); } };
  assert.equal(await clears.erase(() => without([kept])), 1);
  assert.deepEqual((await json(dir, LIST)).items.map((item: { file: string }) => item.file), [kept]);
  assert.equal(await clears.erase(async () => { throw Error('no store did anything'); }), 1, 'a click that could do nothing keeps what is owed');
  assert.deepEqual((await json(dir, LIST)).items.map((item: { file: string }) => item.file), [kept]);
  assert.equal(await clears.erase(() => without([])), 0);
  assert.equal(existsSync(path.join(dir, LIST)), false, 'nothing owed: no list');
}));

test('the list is on the disk before anything is deleted', () => world(async dir => {
  let listed = 0;
  await new RecordingClears(dir, { withoutPromises: withoutHandsPromises }).erase(async () => { listed = (await json(dir, LIST)).items.length; });
  assert.equal(listed, Object.keys(FILES).length - AFTER.length + 4, 'every file that goes, and the four a part of which goes');
}));

test('the switch itself: off writes no list and deletes nothing, also over a restart (an upgrade with the switch off is the same start)', () => world(async dir => {
  await rm(path.join(dir, `user-profiles/${userProfileScopeId(one)}.json`));
  const profiles = new UserProfileStore(path.join(dir, 'user-profiles')), management: UserProfileManagement = new UserProfileManagement(profiles, () => {}, () => one);
  await management.activate(one);
  const expected = () => { const view = management.get()!; return { scopeId: view.scopeId, generation: view.generation, revision: view.revision }; };
  management.setEnabled({ ...expected(), enabled: true }); await profiles.settled();
  management.setEnabled({ ...expected(), enabled: false }); await profiles.settled();
  assert.equal((await json(dir, 'user-profiles/recording.json')).on, false);
  assert.equal(existsSync(path.join(dir, LIST)), false);
  management.dispose(); await finishRecordingClears(dir, withoutHandsPromises);
  for (const [name, body] of Object.entries(FILES)) if (name !== `user-profiles/${userProfileScopeId(one)}.json`) assert.equal(await readFile(path.join(dir, name), 'utf8'), body, name);
}));

test('as wired: the start finishes the list before any store of these files is read', async () => {
  // Reads as text (test-affected selects this test when it changes): 'electron/wiring/ready-wiring.ts'.
  const code = ts.transpileModule(`${wiringDeclaration('startPartStores')}\nreturn startPartStores;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText.replace(/^export /gmu, '');
  const order: string[] = [], start = new Function('app', 'withoutHandsPromises', 'finishRecordingClears', 'startUnit', 'startUserActivity', code)({ getPath: (name: string) => name }, withoutHandsPromises,
    async (profile: string) => { await new Promise(resolve => setImmediate(resolve)); order.push(`finish ${profile}`); }, async (_part: string, unit: string) => { order.push(unit); }, async () => {}) as () => Promise<void>;
  await start();
  assert.equal(order[0], 'finish userData');
  assert.ok(order.includes('rps') && order.includes('feeding'));
});

test('every store that can be asked to be deleted is one the list knows: a new one has to be added to recording-clears.ts and here', () => {
  assert.deepEqual([...recordingOffIds()].sort(), ['feeding', 'hands', 'her-note', 'moving-memory', 'rps', 'upcoming-marks', 'upcoming-plans', 'voiceprint']);
});
