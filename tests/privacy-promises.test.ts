// What the switch pages promise is true in every state of the switches (docs/claude/2026-12-25-privacy-promises.md): the screenshots of watching
// together go when the app quits and what a crash left goes at the next start; a saved switch of a sense, or of something sent, that cannot be read is
// off; what happens while 「允许记录」 is off is not kept. Made-up data in throw-away folders; no window, no model, no real profile.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { ScreenshotCache, clearLeftScreenshots } from '../electron/senses/watch-notes/screenshots';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { createUserActivity } from '../electron/senses/user-activity';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { FeedRecognitionHost } from '../electron/senses/feed-recognition/host';
import { RpsHost, type RpsCharacterState } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { AssetRegistry } from '../electron/foundation/assets';
import { SettingsStore } from '../electron/settings/settings';
import { unreadableSettingsNotice } from '../electron/settings/unreadable-settings';
import { UserProfileStore } from '../electron/memory/user-profile';
import { readRecordingChoice } from '../electron/cards/character-convert/snapshot';
import { characterKey } from '../electron/memory';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { until } from './helpers/until';
import { filesUnder } from './helpers/files-under';

const MIN = 60_000, T0 = 1_800_000_000_000;
const JPEG = 'data:image/jpeg;base64,AAAA';
async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-privacy-promises-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {})); // a file still in use must not keep what the caller closes after this from being closed
  return directory;
}
const tree = async (directory: string): Promise<string[]> => (await filesUnder(directory)).map(item => item.name).sort();
const frames = async (directory: string) => (await tree(directory)).filter(name => name.includes('.frame'));
/** Opened by nobody: a folder where the file should be cannot be read as a file. */
const unopenable = (file: string) => mkdir(file, { recursive: true });

// ------------------------------------------------------------------------------------------------ 1: the screenshots of watching together

function watching(directory: string, describe: () => Promise<string> = () => new Promise(() => {})) {
  let clock = T0, shot = 0;
  const watch = new WatchTogether({ directory, characterId: () => 'gene', conditions: () => ({ watch: true, screen: true }), readListenNote: () => null, now: () => clock,
    capture: async () => { shot++; return `${JPEG}${shot}`; }, prepare: picture => ({ thumb: new Uint8Array(576).fill((shot * 60) % 256), picture }) });
  (watch.session as unknown as { ports: { describe: unknown } }).ports.describe = describe; // never the real model
  return { watch, round: async () => { clock += 10_000; await watch.session.tick(); } };
}

test('quitting deletes every screenshot, also one still being written, without waiting for a model that never answers', async t => {
  const directory = await folder(t), { watch, round } = watching(directory);
  await round();
  await until(async () => (await frames(directory)).length > 0);
  assert.equal((await frames(directory)).length, 1, 'one is kept while watching');
  await watch.screenshots.put('another', 'x1', JPEG, T0 + 10_000);
  const late = watch.screenshots.put('gene', 'late', JPEG, T0 + 10_000); // on its way as the quit begins
  void watch.dispose();
  await late;
  await until(async () => (await frames(directory)).length === 0);
  assert.deepEqual(await frames(directory), [], 'nothing stays behind');
  assert.equal(await watch.screenshots.put('gene', 'after', JPEG, T0 + 10_000), false, 'nothing is written after it');
  assert.deepEqual(await frames(directory), []);
});

test('what a crash left goes at the start of the next run, before anything is watched, however young it is', async t => {
  const directory = await folder(t), young = new ScreenshotCache(directory, () => T0);
  await young.put('gene', 'a', JPEG, T0); await young.put('mumi', 'b', JPEG, T0);
  await writeFile(path.join(directory, 'watch-screens', characterKey('gene'), `${T0}_c.frame.${randomUUID()}.tmp`), JPEG); // cut off while writing
  assert.equal(await clearLeftScreenshots(directory), 2);
  assert.deepEqual(await tree(directory), []);
  assert.equal(await clearLeftScreenshots(directory), 0, 'nothing there: nothing happens');
});

test('only files of its own go, in folders of its own: other files, folders inside and links stay', async t => {
  const directory = await folder(t), elsewhere = await folder(t), mine = path.join(directory, 'watch-screens', characterKey('gene'));
  await mkdir(path.join(mine, `${T0}_folder.frame`), { recursive: true });
  await writeFile(path.join(mine, `${T0}_folder.frame`, `${T0}_x.frame`), 'inside a folder');
  for (const name of ['notes.txt', `${T0}_a.frame.bak`, `${T0}_a.frame`]) await writeFile(path.join(mine, name), 'x');
  await mkdir(path.join(elsewhere, 'deep')); await writeFile(path.join(elsewhere, `${T0}_theirs.frame`), 'not ours');
  await symlink(elsewhere, path.join(directory, 'watch-screens', 'linked'), 'junction');
  const cache = new ScreenshotCache(directory, () => T0);
  await clearLeftScreenshots(directory); await cache.sweep(); await cache.forget('gene'); await cache.close();
  assert.deepEqual((await readdir(mine)).sort(), [`${T0}_a.frame.bak`, `${T0}_folder.frame`, 'notes.txt'].sort());
  assert.deepEqual((await readdir(elsewhere)).sort(), [`${T0}_theirs.frame`, 'deep'].sort(), 'a linked character folder is not followed');
  const whole = await folder(t);
  await mkdir(path.join(elsewhere, characterKey('gene'))); await writeFile(path.join(elsewhere, characterKey('gene'), `${T0}_theirs.frame`), 'not ours');
  await symlink(elsewhere, path.join(whole, 'watch-screens'), 'junction');
  const linked = new ScreenshotCache(whole, () => T0 + 60 * MIN);
  await clearLeftScreenshots(whole); await linked.sweep(); await linked.forget('gene'); await linked.remove('gene', 'theirs');
  assert.equal(await new ScreenshotCache(whole, () => T0).put('gene', 'new', JPEG, T0), false, 'nothing is written behind a link, where it could not be deleted');
  assert.deepEqual(await readdir(path.join(elsewhere, characterKey('gene'))), [`${T0}_theirs.frame`], 'the cache folder itself a link: the same');
});

test('about thirty minutes while the app runs, also after the clock was set back', async t => {
  const directory = await folder(t); let now = T0;
  const cache = new ScreenshotCache(directory, () => now);
  await cache.put('gene', 'a', JPEG, T0);
  now = T0 + 29 * MIN; assert.equal(await cache.sweep(), 0);
  now = T0 + 30 * MIN; assert.equal(await cache.sweep(), 1);
  await cache.put('gene', 'b', JPEG, now);
  now -= 24 * 60 * MIN; assert.equal(await cache.sweep(), 1, 'its age is not known any more');
});

// ------------------------------------------------------------------------------------------------ 2: a switch that cannot be read is off

const activity = (directory: string, seen: string[] = []) => createUserActivity({ directory: () => directory, idleSeconds: () => { seen.push('idle'); return 1; }, windowFocused: () => false, lockedNow: () => { seen.push('locked'); return false; } });
const DAMAGED = ['', '{"version":1,"ena', 'null', '{"version":1,"enabled":"no"}', '{"version":2,"enabled":true}'];

test('知道你是不是在忙: a file that cannot be read is off, shown as off, nothing is read, also at the next start; no file is still on', async t => {
  for (const text of [...DAMAGED, null]) {
    const directory = await folder(t), file = path.join(directory, 'user-activity.json');
    if (text === null) await unopenable(file); else await writeFile(file, text);
    for (let start = 0; start < 2; start++) {
      const seen: string[] = [], host = activity(directory, seen);
      await host.load(); host.tick(T0); host.tick(T0 + 1000); await host.flush();
      assert.deepEqual([host.switchView().enabled, seen], [false, []], `${text} at start ${start + 1}`);
    }
    if (text === null) continue;
    const host = activity(directory); await host.load(); host.setEnabled(true); await host.flush();
    const aside = (await readdir(directory)).filter(name => name.startsWith('user-activity.json.unreadable-'));
    assert.equal(aside.length, 1, 'the damaged one is kept beside it before the new choice is written');
    assert.equal(await readFile(path.join(directory, aside[0]!), 'utf8'), text);
    const next = activity(directory); await next.load(); assert.equal(next.switchView().enabled, true, 'chosen again: remembered');
  }
  const fresh = activity(await folder(t)); await fresh.load(); assert.equal(fresh.switchView().enabled, true, 'nobody chose: the default');
});

test('知道你是不是在忙: turned off while the file was held for a moment is written when the app quits', async t => {
  const directory = await folder(t); let held = true;
  const host = createUserActivity({ directory: () => directory, idleSeconds: () => 1, windowFocused: () => false,
    write: async (file, data) => { if (held) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); await writeFile(file, data); } });
  await host.load(); host.setEnabled(false); await new Promise(resolve => setTimeout(resolve, 20));
  held = false; await host.flush();
  const next = activity(directory); await next.load(); assert.equal(next.switchView().enabled, false);
});

const feedFile = (directory: string) => path.join(directory, 'feed-recognition.json');
const feeds = (directory: string) => new FeedRecognitionStore({ file: () => feedFile(directory) });
const cake = { edible: true, name: '草莓蛋糕', category: '甜点', liking: '爱吃', summary: '一块蛋糕' } as const;

test('喂食时让她认出是什么: a file that cannot be read is off (no picture goes out), also at the next start; no file is still on', async t => {
  for (const text of ['', '{"version":1,"reco', '{"version":3,"recognize":true}', '{"version":1,"recognize":"no","characters":{}}']) {
    const directory = await folder(t); await writeFile(feedFile(directory), text);
    for (let start = 0; start < 2; start++) { const store = feeds(directory); await store.load(); await store.flush(); assert.equal(store.recognize, false, `${text} at start ${start + 1}`); }
  }
  const directory = await folder(t); await writeFile(feedFile(directory), '{"version":1,"reco');
  const store = feeds(directory); await store.load(); store.setRecognize(true); await store.flush();
  assert.equal((await readdir(directory)).filter(name => name.startsWith('feed-recognition.json.unreadable-')).length, 1);
  const again = feeds(directory); await again.load(); assert.equal(again.recognize, true);
  again.note('gene', cake, T0, true); again.forget('gene'); await again.flush();
  assert.deepEqual(await readdir(directory), ['feed-recognition.json'], 'forgetting takes the copy too: her list may be in it');
  assert.doesNotMatch(await readFile(feedFile(directory), 'utf8'), /草莓/u);
  const fresh = feeds(await folder(t)); await fresh.load(); assert.equal(fresh.recognize, true);
});

test('喂食: a file held by another program is off for now, never written over, and what was asked to go goes once it opens', async t => {
  const directory = await folder(t), file = feedFile(directory);
  await unopenable(file);
  const store = feeds(directory); await store.load(); assert.equal(store.recognize, false);
  store.forget('gene'); await store.flush();
  await rm(file, { recursive: true });
  const seed = feeds(directory); await seed.load(); seed.note('gene', cake, T0, true); seed.note('mumi', cake, T0, true); await seed.flush();
  store.setRecognize(true); await store.flush();
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual([saved.recognize, Object.keys(saved.characters)], [true, ['mumi']]);
  // Out of the bin while it cannot be opened: said so, nothing of the file is lost, and the next try puts it back.
  const part = store.recycleCopy('mumi')!, other = await folder(t); await unopenable(feedFile(other));
  const held2 = feeds(other); await held2.load(); assert.throws(() => held2.recycleRestore('gene', part)); held2.recycleTakeOut('gene'); assert.equal(await held2.saved(), false);
  await rm(feedFile(other), { recursive: true }); await writeFile(feedFile(other), JSON.stringify({ version: 1, recognize: false, characters: { gene: part.value } }));
  assert.throws(() => held2.recycleRestore('mumi', part)); assert.equal(await held2.saved(), true); held2.recycleRestore('mumi', part); assert.equal(await held2.saved(), true);
  assert.deepEqual([held2.recognize, held2.fed('gene').length, held2.fed('mumi').length], [false, 1, 1], 'the switch as the file has it');
});

test('她自己看一眼: a settings.json that cannot be read, or was set aside with nothing saved since, has it off; a new profile has it on', async t => {
  const secrets = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (bytes: Buffer) => bytes.toString() };
  const look = async (directory: string) => { const store = new SettingsStore(directory, secrets, new AssetRegistry()); await store.load(); return store.current.selfLook; };
  for (const text of ['{"version":2,"sel', 'null', null]) {
    const directory = await folder(t), file = path.join(directory, 'settings.json');
    if (text === null) await unopenable(file); else await writeFile(file, text);
    assert.deepEqual([await look(directory), await look(directory)], [false, false], `${text}: this start and the next`);
  }
  // Held by another program: nothing can be saved this run, so the notice must not say it can be turned on now.
  const held = await folder(t); await unopenable(path.join(held, 'settings.json'));
  const store = new SettingsStore(held, secrets, new AssetRegistry()); await store.load();
  await assert.rejects(store.save({ ...store.current, selfLook: true }));
  assert.doesNotMatch(unreadableSettingsNotice(store.unreadable!, (text) => text, held).detail, /要用再打开/u);
  const directory = await folder(t); assert.equal(await look(directory), true, 'a new profile');
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, selfLook: 'off' })); assert.equal(await look(directory), false, 'something that is not a yes');
  const { selfLook: _, ...older } = DEFAULT_SETTINGS;
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify(older)); assert.equal(await look(directory), true, 'a file from before it existed');
});

test('允许记录: a choice that cannot be read is off for every character, whatever an older mark of one of them says', async t => {
  const scope = { characterId: 'char-a', providerScope: 'p' };
  for (const text of ['{not json', '{"version":1,"on":"no"}', null]) {
    const directory = await folder(t), profiles = path.join(directory, 'user-profiles'), first = new UserProfileStore(profiles);
    await first.activate(scope); first.setEnabled(true); await first.settled(); first.dispose(); // leaves her mark: on
    await rm(path.join(profiles, 'recording.json'));
    if (text === null) await unopenable(path.join(profiles, 'recording.json')); else await writeFile(path.join(profiles, 'recording.json'), text);
    const next = new UserProfileStore(profiles); await next.activate(scope);
    assert.deepEqual([next.view().enabled, next.recordingAllowed(), next.diaryTicket(), await readRecordingChoice(directory)], [false, false, null, false], String(text));
    next.dispose();
  }
});

// ------------------------------------------------------------------------------------------------ 3: nothing of what happens while 「允许记录」 is off is kept

async function feeding(t: TestContext, options: { recording: boolean; line?: string }) {
  const directory = await folder(t), store = feeds(directory); await store.load();
  const now = { value: T0 }, state = { recording: options.recording, free: false, character: 'gene', phase: 'idle' };
  const pending = new Map<number, { at: number; run: () => void }>(); let next = 0, bites = 0, eaten = '';
  const kept: string[] = [], prompts: string[] = [], shown: string[] = [];
  let answer!: () => void; const looked = new Promise<void>(resolve => { answer = resolve; });
  const host: FeedRecognitionHost = new FeedRecognitionHost({ store, acceptedFood: () => ({ sessionId: eaten, characterId: 'gene', at: now.value, delta: null }),
    character: () => ({ id: state.character, persona: '爱吃甜的', language: '' }), moodLabel: () => '', moodContext: () => '', moodPhase: () => state.phase, lift: () => {}, identity: () => 'scope',
    shrink: () => ({ dataUrl: JPEG, width: 1, height: 1, bytes: 4 }), recognize: async () => { await looked; return JSON.stringify(cake); },
    line: async prompt => { prompts.push(prompt); return JSON.stringify({ text: options.line ?? '好吃。' }); }, available: () => true, recording: () => state.recording, free: () => state.free,
    publish: message => { shown.push(message.text); queueMicrotask(() => host.done(true, { id: message.id, shown: true })); return true; }, speechStyle: () => {}, archive: async () => {},
    keep: entry => { kept.push(entry.name); }, clock: () => now.value,
    timers: { set: (run, ms) => { pending.set(++next, { at: now.value + ms, run }); return next; }, clear: handle => { pending.delete(handle as number); } } });
  const pass = async (ms: number) => { for (let end = now.value + ms; now.value < end;) { now.value += 50; for (const [id, timer] of [...pending]) if (timer.at <= now.value) { pending.delete(id); timer.run(); } for (let i = 0; i < 30; i++) await Promise.resolve(); } };
  const bite = async () => { eaten = `pet-1-${++bites}` /* no-pet-ok: the touch session id the window sends */; assert.equal(await host.accept(true, { sessionId: eaten, image: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]) }), true); await pass(100); };
  return { directory, store, host, state, kept, prompts, shown, answer, pass, bite, onDisk: async () => { await store.flush(); return readFile(feedFile(directory), 'utf8').catch(() => ''); } };
}

test('a bite given while 「允许记录」 is off is not kept, also when it comes on before she has recognised it; she still answers it', async t => {
  const r = await feeding(t, { recording: false });
  await r.bite(); r.state.recording = true; r.state.free = true; r.answer(); await r.pass(4_000);
  assert.deepEqual(r.shown, ['好吃。'], 'she reacts to it now');
  assert.match(r.host.momentLine('gene'), /草莓蛋糕/u, 'and knows it in this turn');
  assert.deepEqual([r.store.fed('gene'), r.kept, await r.onDisk()], [[], [], ''], 'nothing of it is kept');
  await r.bite(); await r.pass(4_000);
  assert.deepEqual([r.store.fed('gene').map(item => item.count), r.kept], [[1], ['草莓蛋糕']], 'the next one, with it on, is');
});

test('while she waits to be free: 「允许记录」, the recognition or the character switched, the food and its picture are not kept', async t => {
  for (const [what, change] of [
    ['允许记录 off', r => { r.state.recording = false; }], ['off and on again', r => { r.state.recording = false; r.store.putAway(); r.state.recording = true; }],
    ['the recognition off', r => { r.store.setRecognize(false); }], ['another character', r => { r.state.character = 'mumi'; }],
  ] as [string, (r: Awaited<ReturnType<typeof feeding>>) => void][]) {
    const r = await feeding(t, { recording: true, line: '' });
    await r.bite(); r.answer(); await r.pass(3_000); assert.deepEqual(r.kept, [], 'she has not been free yet');
    change(r); r.state.free = true; await r.pass(1_000);
    assert.deepEqual(r.kept, [], what);
  }
  const r = await feeding(t, { recording: true, line: '' });
  await r.bite(); r.answer(); await r.pass(3_000); r.state.free = true; await r.pass(1_000);
  assert.deepEqual(r.kept, ['草莓蛋糕'], 'nothing changed: kept as before');
});

test('while it is off, what she was fed and what you played before are not read for a diary either', async t => {
  const r = await feeding(t, { recording: true });
  r.store.note('gene', cake, T0, true);
  assert.match(r.host.diaryLine('gene', T0 - 1, T0 + 1), /草莓蛋糕/u); r.state.recording = false; assert.equal(r.host.diaryLine('gene', T0 - 1, T0 + 1), '');
});

async function game(t: TestContext, recording: boolean) {
  const directory = await folder(t), clock = { now: T0 }, state = { recording };
  const store = new RpsStore({ file: () => path.join(directory, 'rps.json'), now: () => clock.now }); await store.load();
  const character = { id: 'gene', persona: '角色', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' } as RpsCharacterState;
  const timers = new Map<number, { at: number; run: () => void }>(); let next = 0;
  const host = new RpsHost({ store, character: () => character, visible: () => true, recording: () => state.recording, localDate: () => '2026-12-25', publish: () => {}, mood: () => {}, chatBusy: () => false,
    available: () => false, clock: () => clock.now, random: () => 0.4, timers: { set: (run, ms) => { timers.set(++next, { at: clock.now + ms, run }); return next; }, clear: id => { timers.delete(id as number); } } });
  t.after(() => host.dispose());
  const play = (rounds = 99) => { for (let guard = 0; guard < 2_000 && host.active && rounds > 0; guard++) {
    const view = host.view(); if (view?.accepting && view.userHand === null && host.throwHand({ gameId: view.id, round: view.round, hand: 'rock', source: 'click' }) === 'accepted') rounds--;
    clock.now += 100; for (const [id, timer] of [...timers]) if (timer.at <= clock.now) { timers.delete(id); timer.run(); }
  } };
  return { host, store, state, play };
}

test('猜拳: a match begun while 「允许记录」 is off is not counted, also when it ends after it came on; the next one is', async t => {
  const g = await game(t, false);
  assert.equal(g.host.testStart(), true); g.play(1); g.state.recording = true; g.play();
  assert.equal(g.host.active, false); assert.deepEqual(g.store.games('gene'), []);
  assert.equal(g.host.testStart(), true); g.play(); assert.equal(g.store.games('gene').length, 1);
  assert.notEqual(g.host.diaryLine('gene', 0, T0 * 2), ''); g.state.recording = false; assert.equal(g.host.diaryLine('gene', 0, T0 * 2), '');
});

test('猜拳: turned off in the middle, the rounds after it are played without what she remembered of your hands', async t => {
  const g = await game(t, true), always = { at: T0 - 1, origin: 'user', rounds: Array.from({ length: 5 }, () => ({ her: 'paper', user: 'rock', outcome: 'her' })), result: 'her' };
  for (let i = 0; i < 6; i++) g.store.finish('gene', always as never, true);
  assert.equal(g.host.testStart(), true);
  const options = (g.host as unknown as { match: { options: { habits: { habit: unknown } | null } } }).match.options;
  assert.ok(options.habits?.habit, 'she has seen you throw rock a lot'); g.state.recording = false; assert.equal(options.habits, null);
  g.store.putAway(); g.state.recording = true; assert.equal(options.habits, null, 'off and on again: this match goes on without them');
  assert.equal(g.store.games('gene').length, 6, 'and none of them was deleted');
});

test('喂食: a held file that opens in the middle of a run does not switch the recognition on behind a page that shows it off', async t => {
  const directory = await folder(t), file = feedFile(directory);
  await unopenable(file);
  const store = feeds(directory); await store.load(); assert.equal(store.recognize, false);
  await rm(file, { recursive: true }); await writeFile(file, JSON.stringify({ version: 1, recognize: true, characters: {} }));
  store.forget('gene'); await store.flush(); // the diary cleared: the file is opened now
  assert.equal(store.recognize, false, 'still off in this run, as the page says');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).recognize, true, 'and what the user had saved is not replaced by a choice nobody made');
  store.setRecognize(true); assert.equal(store.recognize, true, 'chosen: on');
  // Chosen while it was still held: written once it opens.
  const other = await folder(t); await unopenable(feedFile(other));
  const held = feeds(other); await held.load(); held.setRecognize(true); await held.flush();
  await rm(feedFile(other), { recursive: true }); await writeFile(feedFile(other), JSON.stringify({ version: 1, recognize: false, characters: {} }));
  await held.flush(); const next = feeds(other); await next.load(); assert.equal(next.recognize, true);
});

test('喂食: while the file cannot be opened, the bin does not say her list is taken; once it opens it is in the bin\'s copy', async t => {
  const directory = await folder(t), file = feedFile(directory);
  await unopenable(file);
  const store = feeds(directory); await store.load();
  const port = recycleRegistry({ profileDirectory: directory, feeding: store } as never).feeding!;
  assert.equal(port.per, 'character');
  const capture = () => (port as { capture(id: string): Promise<unknown> }).capture('gene');
  await assert.rejects(capture(), 'what it holds of hers is not known: nothing may be deleted on the strength of an empty copy');
  await rm(file, { recursive: true });
  const seed = feeds(directory); await seed.load(); seed.note('gene', cake, T0, true); await seed.flush();
  assert.match(JSON.stringify(await capture()), /草莓蛋糕/u);
});
