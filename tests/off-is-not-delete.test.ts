// 「允许记录」 off deletes nothing: everything of every character stays, none of it is read, and on again all of it is there; deleting is the user's own second
// choice, for every character. Real stores in temporary folders, two made-up characters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { recordingOffIds, type RecordingOffId } from '../electron/foundation/data-map';
import { HandsStore, withoutHandsPromises } from '../electron/initiative/hands/store';
import { RpsHost } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { CharacterArchiveReader } from '../electron/memory/archive/reader';
import { createHerNote } from '../electron/memory/her-note/wiring';
import { createMovingMemory } from '../electron/memory/moving-memory/wiring';
import { diaryClearedRegistry, diaryWasCleared, eraseWithList, keptUnreadRegistry, noteRecording, onRecordingChanged, recordingOffSettled, recordingWentOff, type PrivacyStores } from '../electron/memory/privacy-wiring';
import { recordingAllowed } from '../electron/memory/recording-allowed';
import { finishRecordingClears, RecordingClears } from '../electron/memory/recording-clears';
import { herWritingExists } from '../electron/memory/residue-hint';
import { UpcomingAsk } from '../electron/memory/upcoming/ask';
import { ProfileUpcomingBook } from '../electron/memory/upcoming/book';
import { UpcomingHost } from '../electron/memory/upcoming/host';
import { UpcomingStore } from '../electron/memory/upcoming/store';
import { userProfileScopeId, UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { FeedRecognitionHost } from '../electron/senses/feed-recognition/host';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { emptyHandsLedger } from '../shared/behaviors/hands/choose';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { emptyRelationship } from '../shared/memory/relationship';

const PROVIDER = 'claude:default', T = Date.UTC(2026, 11, 20, 4), DAY = 86_400_000;
const one: UserProfileScope = { characterId: 'card-one', providerScope: PROVIDER }, two: UserProfileScope = { characterId: 'card-two', providerScope: PROVIDER };
/** The second connection of the first character: 「所有角色、所有连接」. */
const other: UserProfileScope = { characterId: 'card-one', providerScope: 'claude:another' };
const EVERYONE = [one, two, other], SECRET = '私密内容';
const exists = (file: string) => stat(file).then(() => true, () => false);
const files = async (dir: string) => { const out: Record<string, string> = {}; for (const item of await readdir(dir, { recursive: true, withFileTypes: true })) if (item.isFile()) {
  const full = path.join(item.parentPath, item.name); out[path.relative(dir, full).replaceAll('\\', '/')] = await readFile(full, 'utf8'); } return out; };

/** The parts as the app wires them, over one folder. */
async function app(directory: string, now = { t: T }) {
  const profilesDir = path.join(directory, 'user-profiles');
  const upcomingStore: UpcomingStore = new UpcomingStore(profilesDir, { now: () => now.t, recording: () => recordingAllowed(profiles) });
  const profiles: UserProfileStore = new UserProfileStore(profilesDir, { now: () => now.t, upcoming: upcomingStore });
  const recording = () => recordingAllowed(profiles);
  const rps = new RpsStore({ file: () => path.join(directory, 'rps.json'), now: () => now.t }), feeding = new FeedRecognitionStore({ file: () => path.join(directory, 'feed-recognition.json') });
  await rps.load(); await feeding.load();
  const words = { enabled: () => true, profiles, scope: () => one, messages: () => [], character: () => ({ persona: 'P', english: false }), model: () => null, lastChatAt: () => null };
  const herNote = createHerNote(profilesDir, { ...words, ask: async () => '' }), moving = createMovingMemory(profilesDir, { ...words, ask: async () => '{"keep":true}' });
  const hands = new HandsStore({ directory: () => directory });
  const book = new ProfileUpcomingBook(upcomingStore, () => userProfileScopeId(one), () => now.t);
  const upcoming = new UpcomingHost({ directory: profilesDir, book, recording, scopeOf: () => userProfileScopeId(one) });
  await upcoming.start();
  // A stand-in for the voiceprint's host (tests/voiceprint.test.ts holds the real one to the switch).
  const print = path.join(directory, 'voiceprint.json');
  const voiceprint = { recordingChanged: () => {}, deleteData: () => rm(print, { force: true }) };
  const timers = { set: () => 0, clear: () => {} };
  const rpsHost = new RpsHost({ store: rps, character: () => ({ id: one.characterId, persona: 'P', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' }) as never,
    visible: () => true, recording, localDate: () => '2026-12-20', publish: () => {}, mood: () => {}, chatBusy: () => false, available: () => false, clock: () => now.t, random: () => 0.4, timers });
  const feedHost = new FeedRecognitionHost({ store: feeding, character: () => ({ id: one.characterId, persona: 'P', language: '' }), recording, clock: () => now.t, timers, free: () => true, available: () => true } as never);
  const stores: PrivacyStores = { rps, feeding, herNote: herNote.store, movingMemory: moving.store, plans: upcomingStore, upcoming, hands: { eraseRecorded: () => hands.eraseRecorded() }, voiceprint };
  const clears = new RecordingClears(directory, { withoutPromises: withoutHandsPromises });
  const management: UserProfileManagement = new UserProfileManagement(profiles, () => {}, () => one, {
    off: () => recordingWentOff(() => keptUnreadRegistry(stores)), diaryCleared: scope => diaryWasCleared(diaryClearedRegistry(stores), scope),
    erase: () => eraseWithList(clears, keptUnreadRegistry(stores)) });
  const archive = new CharacterArchiveReader({ profileDirectory: directory, shown: () => one.characterId, card: id => EVERYONE.some(item => item.characterId === id) ? {} : undefined, providerScopes: () => [PROVIDER],
    noteScope: scope => `${scope.characterId}:${scope.providerScope}`, noteSegments: () => [], relationship: async () => emptyRelationship('2026-11-01'), recording, now: () => now.t });
  await management.activate(one);
  for (const scope of EVERYONE) await upcomingStore.load(userProfileScopeId(scope));
  for (const id of [one.characterId, two.characterId]) await hands.load(id);
  const page = () => { const view = management.get()!; return { scopeId: view.scopeId, generation: view.generation, revision: view.revision }; };
  const settle = async () => { await profiles.settled(); await upcomingStore.settled(); await upcoming.marks.flush(); await rps.flush(); await feeding.flush(); await hands.settled(); await clears.settled(); };
  const turn = async (on: boolean) => { management.setEnabled({ ...page(), enabled: on }); await settle(); };
  const close = async () => { await settle(); rpsHost.dispose(); await upcoming.dispose(); management.dispose(); profiles.dispose(); };
  /** What anybody can get of each kept row right now, for every character: [] when nothing. A new row of the data map has no answer here and does not compile. */
  const probes: { readonly [K in RecordingOffId]: () => Promise<unknown[]> | unknown[] } = {
    'upcoming-plans': async () => [...EVERYONE.flatMap(scope => { const id = userProfileScopeId(scope); return [...upcomingStore.shown(id, now.t), ...upcomingStore.due(id, now.t), ...upcomingStore.recent(id, 0)]; }),
      ...book.list(), ...management.get()?.upcoming ?? [], ...(await archive.read({ characterId: one.characterId })).sections.find(item => item.kind === 'plans')!.items,
      ...(await archive.read({ characterId: one.characterId, query: SECRET })).sections.find(item => item.kind === 'plans')!.items],
    'upcoming-marks': () => ['seg-one', 'seg-two'].filter(id => upcoming.hooks().marked(id)),
    'her-note': async () => [...EVERYONE.map(scope => herNote.noteFor(scope)).filter(Boolean),
      ...await herWritingExists({ profileDirectory: directory, providerScopes: () => [PROVIDER], recording }, two.characterId) ? ['there is one'] : []], // the second has no diary
    'moving-memory': () => EVERYONE.flatMap(scope => [...moving.view(scope).versions, ...moving.openingFor(scope) ? ['opening'] : []]),
    rps: () => [rpsHost.diaryLine(one.characterId, 0, T * 2)].filter(Boolean),
    feeding: () => [feedHost.diaryLine(one.characterId, 0, T * 2), feedHost.momentLine(one.characterId)].filter(Boolean),
    hands: () => [one, two].flatMap(scope => [...hands.ours(scope.characterId, recording()).signs]),
    voiceprint: () => [], // tests/voiceprint.test.ts: the real host
  };
  const available = async () => { const out: Partial<Record<RecordingOffId, number>> = {}; for (const id of recordingOffIds()) out[id] = (await probes[id]()).length; return out as Record<RecordingOffId, number>; };
  return { directory, now, profiles, management, stores, upcomingStore, upcoming, book, herNote, moving, hands, rps, feeding, clears, print, page, settle, turn, close, available, archive };
}
type App = Awaited<ReturnType<typeof app>>;
const plansFound = async (a: App) => (await a.archive.read({ characterId: one.characterId, query: SECRET })).sections.find(item => item.kind === 'plans')!.items;

/** Something of everyone in every row, noted while the switch is on. */
async function fill(a: App): Promise<void> {
  await a.turn(true);
  const plan = (n: number) => ({ id: `plan-${n}`, from: `seg-${n}`, what: `${SECRET}去面试${n}`, said: '改天', dueAt: T - DAY, expiresAt: T + 20 * DAY, state: 'waiting' as const, createdAt: T - 2 * DAY, changedAt: T - 2 * DAY });
  for (const [n, scope] of EVERYONE.entries()) {
    assert.equal(await a.upcomingStore.change(userProfileScopeId(scope), state => ({ ...state, items: [plan(n)] })), true);
    assert.equal(await a.herNote.store.add(scope, { text: `${SECRET}她的一页${n}`, writtenAt: T, cutoffAt: 1 }), true);
    assert.equal(await a.moving.store.add(scope, { date: '2026-12-01', text: `${SECRET}那件事${n}`, quoteRef: { at: 1, role: 'user' }, chosenAt: T }), true);
  }
  a.upcoming.marks.add('seg-one'); a.upcoming.marks.add('seg-two');
  for (const { characterId } of [one, two]) {
    a.rps.finish(characterId, { at: T, origin: 'user', result: 'her', rounds: [{ her: 'rock', user: 'scissors', outcome: 'her' }] }, true);
    a.feeding.note(characterId, { edible: true, name: `${SECRET}草莓`, category: '水果', liking: '喜欢', summary: '草莓' } as never, T, true);
    await a.hands.set(characterId, { ...emptyHandsLedger(), own: 3, promises: [{ planId: 'plan-1', at: T }], ours: { signs: [{ reach: 'high-five', answer: 'touch', when: 'parting', weight: 5 }], open: null, kept: null } as never });
  }
  await writeFile(a.print, 'encrypted print');
  assert.equal(await a.profiles.saveDiary(a.profiles.diaryTicket()!, '2026-12-19', `${SECRET}日记`), true);
  await a.settle();
}
const world = async (run: (directory: string) => Promise<void>) => { const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-off-keeps-')); await mkdir(path.join(directory, 'user-profiles'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } };
const NONE = Object.fromEntries(recordingOffIds().map(id => [id, 0]));
const RECORDED = /^(?:user-profiles\/(?:upcoming|her-note|moving-memory)-|rps\.json|feed-recognition\.json|hands\/|voiceprint\.json)/u;

test('off: nothing is deleted, of nobody, and nothing of it can be read; on again, every row is as it was; the same over a restart', () => world(async directory => {
  const a = await app(directory); await fill(a);
  const before = await files(directory), had = await a.available();
  for (const [id, n] of Object.entries(had)) if (id !== 'voiceprint') assert.ok(n > 0, `${id}: readable while it is on`);
  assert.ok((await plansFound(a)).length > 0);
  await a.turn(false);
  assert.deepEqual(await plansFound(a), [], 'searched right after it went off: what the page read a moment ago is not given either');
  assert.deepEqual(await a.available(), NONE);
  assert.equal((await a.archive.read({ characterId: one.characterId })).plansOff, true, 'the page is told that it is off, not that there is none');
  const kept = await files(directory);
  assert.deepEqual(Object.keys(kept).filter(name => RECORDED.test(name)), Object.keys(before).filter(name => RECORDED.test(name)));
  for (const name of Object.keys(before)) if (RECORDED.test(name)) assert.equal(kept[name], before[name], name);
  assert.equal(await exists(path.join(directory, 'user-profiles', 'recording-clears.json')), false, 'nothing is written down to be deleted');
  await a.close();
  // A start with the switch off (an upgrade is the same start): nothing goes, nothing is read.
  await finishRecordingClears(directory, withoutHandsPromises);
  const b = await app(directory);
  assert.deepEqual(await b.available(), NONE); await b.settle();
  const after = await files(directory); for (const name of Object.keys(before)) if (RECORDED.test(name)) assert.equal(after[name], before[name], name);
  await b.turn(true);
  assert.deepEqual(await b.available(), had, 'all of it is back');
  await b.close();
}));

test('off: nothing that happens meanwhile is noted, and what is read again later has no trace of it', () => world(async directory => {
  const a = await app(directory); await fill(a); const had = await a.available(), before = await files(directory);
  await a.turn(false);
  assert.equal(await a.book.add({ from: 'seg-off', items: [{ what: '关着时说的', said: '改天', dueAt: T + DAY }] }), 0);
  assert.equal(await a.upcomingStore.change(userProfileScopeId(two), state => ({ ...state, items: [] })), false, 'nor can a list that is not shown be changed');
  const ours = a.hands.ours(one.characterId, false); await a.hands.setOurs(one.characterId, { ...ours, signs: [{ reach: 'hold', answer: 'touch', when: 'parting', weight: 1 }] as never }, false);
  await a.settle();
  const kept = await files(directory); for (const name of Object.keys(before)) if (RECORDED.test(name)) assert.equal(kept[name], before[name], name);
  await a.turn(true);
  assert.deepEqual(await a.available(), had);
  assert.deepEqual(a.hands.ours(one.characterId, true).signs.map(item => item.reach), ['high-five']);
  await a.close();
}));

test('「把已经记下的也删掉」: every row, every character and every connection; the profile, the diary and her own counts stay; refused while the switch is on', () => world(async directory => {
  const a = await app(directory); await fill(a);
  await assert.rejects(a.management.eraseRecorded(a.page()), /什么都没删/u);
  assert.ok((await a.available())['upcoming-plans'] > 0);
  await a.turn(false);
  await assert.rejects(a.management.eraseRecorded({ ...a.page(), revision: a.page().revision + 1 }), /重新读取/u, 'a page that is not the one shown any more');
  await assert.rejects(a.management.eraseRecorded({ ...a.page(), all: true }), /./u, 'only the page, nothing else');
  assert.ok(await exists(a.print));
  assert.deepEqual(await a.management.eraseRecorded(a.page()), { left: 0 }); await a.settle();
  const left = await files(directory);
  assert.deepEqual(Object.keys(left).filter(name => /(?:upcoming|her-note|moving-memory)-|voiceprint|recording-clears/u.test(name)), []);
  assert.deepEqual([JSON.parse(left['rps.json']!).characters, JSON.parse(left['feed-recognition.json']!).characters], [{}, {}]);
  for (const { characterId } of [one, two]) { const { ledger } = JSON.parse(left[`hands/${characterId}.json`]!); assert.deepEqual([ledger.promises, ledger.ours, ledger.own], [[], undefined, 3]); }
  assert.deepEqual(Object.entries(left).filter(([, text]) => text.includes(SECRET)).map(([name]) => name.replace(/[0-9a-f]{64}/u, '*')), ['user-profiles/profile-*.json'], 'the diary is not part of it');
  await a.turn(true);
  assert.deepEqual(await a.available(), { ...NONE }); assert.equal(a.management.get()!.diary.length, 1);
  await a.close();
}));

test('deleting cut short by a power cut: the next start finishes it, for every character', () => world(async directory => {
  const a = await app(directory); await fill(a); await a.turn(false);
  let begun = () => {}; const started = new Promise<void>(resolve => { begun = resolve; });
  void a.clears.erase(() => { begun(); return new Promise(() => {}); }); await started; // the list is written, nothing is deleted yet
  await finishRecordingClears(directory, withoutHandsPromises);
  const b = await app(directory); await b.turn(true);
  assert.deepEqual(await b.available(), NONE); assert.equal(await exists(b.print), false);
  assert.equal(await exists(path.join(directory, 'user-profiles', 'recording-clears.json')), false);
  await b.close();
}));

test('on again after days: what is long over is not asked, and the rest comes one at a time, never all at once', () => world(async directory => {
  const now = { t: T }, a = await app(directory, now); await a.turn(true);
  const plan = (n: number, dueAt: number) => ({ id: `plan-${n}`, from: `seg-${n}`, what: ['去看牙', '交房租', '见老同学', '寄包裹'][n]!, said: '改天', dueAt, expiresAt: dueAt + 3 * DAY, state: 'waiting' as const, createdAt: T, changedAt: T });
  await a.upcomingStore.change(userProfileScopeId(one), state => ({ ...state, items: [plan(0, T + DAY), plan(1, T + 9 * DAY), plan(2, T + 9 * DAY + 1), plan(3, T + 30 * DAY)] }));
  await a.turn(false); now.t = T + 10 * DAY;
  const ask = new UpcomingAsk({ book: a.book, recording: () => recordingAllowed(a.profiles), hour: () => 15, asleep: () => false, userState: () => null, now: () => now.t, random: () => 0 });
  assert.deepEqual([ask.askTurn('你好'), ask.topic()], [null, null], 'off: nothing');
  await a.turn(true);
  const lines: string[] = [];
  for (let i = 0; i < 3; i++) { const ticket = ask.askTurn(`第 ${i} 句`); if (ticket) { lines.push(ticket.line); ticket.done(); } }
  assert.equal(lines.length, 1, 'one of them'); assert.match(lines[0]!, /交房租/u); assert.equal(ask.topic(), null, 'and she rests after it');
  assert.doesNotMatch(lines.join(), /看牙/u);
  await a.close();
}));

test('quitting right after the confirming click waits for all of it, the list crossed off included', async () => {
  let finish = () => {}, over = false;
  const erasing = eraseWithList({ erase: async run => { await run(); await new Promise<void>(resolve => { finish = resolve; }); return 3; } }, keptUnreadRegistry({ rps: { putAway() {}, forget: () => true, forgetAll() {} }, feeding: { putAway() {}, forget: () => true, forgetAll() {} } } as unknown as PrivacyStores));
  const quit = recordingOffSettled().then(() => { over = true; });
  await new Promise<void>(resolve => setTimeout(resolve, 20)); assert.equal(over, false);
  finish(); assert.equal(await erasing, 3); await quit;
});

test('who listens for the switch: told once per change, one that fails stops nobody', () => {
  const told: string[] = []; const stop = [onRecordingChanged(() => { told.push('a'); throw Error('its own business'); }), onRecordingChanged(() => { told.push('b'); })];
  noteRecording(true); noteRecording(true); noteRecording(false);
  assert.deepEqual(told.slice(-4), ['a', 'b', 'a', 'b']); assert.ok(told.length === 4);
  stop.forEach(end => end()); noteRecording(true); assert.equal(told.length, 4);
});
