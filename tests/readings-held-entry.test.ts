// The privacy half of docs/claude/2026-12-25-readings-held.md: unbound-entry.json says what the user turned off while she was out. When it cannot be read, that is
// not known, so nothing is turned on for the user when she goes out, and they are told why; once it opens it is read first, and what this run chose
// joins it. A session a crashed run left is never written over. Real store, bundle, entry and switches (tests/helpers/panel-run.ts); only the reading
// of the file is refused. Made-up data.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createEntryBundle } from '../electron/unbound/entry-bundle';
import { UnboundEntry } from '../electron/unbound/entry';
import { MEANWHILE_FILE, UNBOUND_ENTRY_FILE, UnboundEntryStore } from '../electron/unbound/entry-store';
import { BUNDLE_ITEMS, BUNDLE_SIGNATURE, bundleDialog, bundleFactsFrom, openedNote, type BundleDialog, type BundleItem } from '../electron/unbound/permission-bundle';
import { FACE, profile, run, settle } from './helpers/panel-run';
import { until } from './helpers/until';

const ALL_OFF = { camera: false, images: false, microphone: false, screen: false, listen: false, face: false };
const HELD = () => Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
interface Saved { version: number; skipAsk: string | null; session: { attempted: BundleItem[] } | null; off?: BundleItem[]; unsure?: BundleItem[] }
async function held(t: TestContext, saved: object | string) {
  const directory = await profile(t), file = path.join(directory, UNBOUND_ENTRY_FILE);
  const text = typeof saved === 'string' ? saved : JSON.stringify({ version: 1, skipAsk: BUNDLE_SIGNATURE, session: null, ...saved });
  await writeFile(file, text);
  const door = { shut: true };
  const files = { read: (name: string) => door.shut ? Promise.reject(HELD()) : readFile(name, 'utf8') };
  return { directory, file, text, door, files, onDisk: async () => JSON.parse(await readFile(file, 'utf8')) as Saved };
}
const crashed = { signature: BUNDLE_SIGNATURE, attempted: ['camera', 'face'], baseline: { camera: true, face: true }, touched: [] };

test('held from the start: she goes out and nothing is turned on, now or later in the stay; the line beside her says why; the file is as it was', async t => {
  const w = await held(t, { off: ['camera'] }), r = await run(t, w.directory, { files: w.files });
  await r.out();
  assert.deepEqual(r.outcomes[0]!.unsure, [...BUNDLE_ITEMS]); assert.deepEqual(r.outcomes[0]!.opened, []);
  assert.match(openedNote(r.outcomes[0]!)!, /^你以前关掉过哪些，没能读出记录，所以这几样没有替你打开：.*右键点她打开/);
  await r.seconds(5);
  assert.deepEqual(r.asks, []); assert.deepEqual(r.reads, []); assert.deepEqual(r.seen(), ALL_OFF);
  await r.back(); await r.store.flush();
  assert.equal(await readFile(w.file, 'utf8'), w.text);
});

test('held at the start, let go before she goes out: it is read first, and only what the user had turned off stays off', async t => {
  const w = await held(t, { off: ['camera', 'images'] }), r = await run(t, w.directory, { files: w.files });
  w.door.shut = false;
  await r.out();
  assert.deepEqual(r.outcomes[0]!.keptOff, ['camera', 'images']); assert.equal(r.outcomes[0]!.unsure, undefined);
  assert.deepEqual(r.seen(), { camera: false, images: false, microphone: true, screen: true, listen: true, face: true });
});

test('let go while she is out: this stay keeps to what the user was told; the next one goes by the file', async t => {
  const w = await held(t, { off: ['camera'] }), r = await run(t, w.directory, { files: w.files });
  await r.out();
  w.door.shut = false; assert.equal(await r.store.open(), true); await settle();
  await r.seconds(5);
  assert.deepEqual(r.asks, []); assert.deepEqual(r.seen(), ALL_OFF);
  assert.deepEqual((await w.onDisk()).off, ['camera']);
  await r.back(); await r.out();
  assert.deepEqual(r.outcomes[1]!.keptOff, ['camera']); assert.equal(r.outcomes[1]!.unsure, undefined);
  assert.equal(r.seen().camera, false); assert.equal(r.seen().microphone, true);
});

test('let go between the page and her going out: what the page said would stay off stays off, and the next entry goes by the file', async t => {
  const w = await held(t, { off: ['camera'] }), r = await run(t, w.directory, { files: w.files });
  await r.entry.toggle();
  w.door.shut = false; assert.equal(await r.store.open(), true);
  r.entry.modeChanged('unbound'); await until(() => r.outcomes.length > 0, 'she is out'); await r.seconds(3);
  assert.deepEqual(r.asks, []); assert.deepEqual(r.outcomes[0]!.keptOff, ['camera']); assert.equal(r.outcomes[0]!.unsure!.length, BUNDLE_ITEMS.length - 1);
  await r.back(); await r.out();
  assert.deepEqual(r.outcomes[1]!.keptOff, ['camera']); assert.equal(r.outcomes[1]!.opened.length, BUNDLE_ITEMS.length - 1);
});

test('what the user turns on out here opens, what they turn off then stays off, and both join the list in the file: never a short list in its place', async t => {
  const w = await held(t, { off: ['camera', 'microphone'] }), r = await run(t, w.directory, { files: w.files });
  await r.out();
  await r.click({ voiceInput: true }); await r.click({ screenSharing: true }); await settle();
  assert.equal(r.seen().microphone, true); assert.equal(r.seen().screen, true);
  await r.click({ screenSharing: false }); await settle(); await r.seconds(3);
  assert.equal(r.seen().screen, false);
  w.door.shut = false; await r.store.open(); await settle(); await r.store.flush();
  const now = await w.onDisk();
  assert.deepEqual([...now.off ?? []].sort(), ['camera', 'screen'], 'the camera from the file, the screen from now; the microphone was turned on again');
  assert.equal(now.unsure, undefined);
});

test('held until the app closes: what was turned off in this run is tried once more then', async t => {
  const w = await held(t, { off: ['camera'] }), r = await run(t, w.directory, { files: w.files });
  await r.out();
  await r.click({ screenSharing: true }); await r.click({ screenSharing: false }); await settle();
  w.door.shut = false;
  await r.entry.quit(); await r.store.flush();
  assert.deepEqual([...(await w.onDisk()).off ?? []].sort(), ['camera', 'screen']);
});

test('held to the very end: what was turned off is kept beside it, and is off after the next start; gone once the file itself has it', async t => {
  const w = await held(t, { off: ['camera'] }), r = await run(t, w.directory, { files: w.files }), beside = path.join(w.directory, MEANWHILE_FILE);
  await r.out();
  await r.click({ screenSharing: true }); await r.click({ screenSharing: false }); await settle();
  await r.entry.quit(); await r.store.flush();
  assert.equal(await readFile(w.file, 'utf8'), w.text); assert.deepEqual(JSON.parse(await readFile(beside, 'utf8')), { version: 1, off: ['screen'] });
  const again = await run(t, w.directory, { files: w.files }); // held once more
  assert.deepEqual(again.bundle.turnedOff, ['screen']); assert.ok(again.bundle.notKnown.includes('camera'));
  w.door.shut = false;
  const next = await run(t, w.directory);
  await next.out();
  assert.deepEqual(next.outcomes[0]!.keptOff, ['camera', 'screen']);
  await next.click({ screenSharing: true }); await settle(); await next.store.flush();
  assert.deepEqual((await w.onDisk()).off, ['camera']); assert.ok(!(await readdir(w.directory)).includes(MEANWHILE_FILE), 'it never turns the screen off again');
  await writeFile(beside, '{"vers');
  assert.deepEqual((await run(t, w.directory)).bundle.notKnown, BUNDLE_ITEMS.filter(item => item !== 'camera'), 'one that does not read: not known');
});

test('the page while it cannot be read: every line that stays off says so, and it does not say they will be on', async t => {
  const w = await held(t, {}), r = await run(t, w.directory, { files: w.files }), pages: BundleDialog[] = [];
  let mode: 'normal' | 'unbound' = 'normal';
  const entry = new UnboundEntry({ state: () => mode, enter: () => { mode = 'unbound'; }, exit: () => { mode = 'normal'; }, ask: async page => { pages.push(page); return { confirmed: false, remember: false }; },
    skipAsk: () => r.store.skipAsk, setSkipAsk: async () => {}, bundle: r.bundle, read: () => bundleFactsFrom(r.switches.read()), face: () => FACE });
  assert.equal(await entry.toggle(), 'cancelled', 'the saved 「不再问」 cannot be read either: the page comes');
  assert.equal(pages[0]!.detail.split('\n').filter(line => line.startsWith('· ') && line.includes('没能读出记录，这次先不开')).length, BUNDLE_ITEMS.length);
  assert.ok(!pages[0]!.detail.includes('下面这些会一起打开')); assert.ok(!pages[0]!.detail.includes('这些会开着'));
  // Called off, then the file opens: the next entry is not told by the page that was closed.
  w.door.shut = false;
  await r.out();
  assert.equal(r.outcomes[0]!.unsure, undefined); assert.equal(r.outcomes[0]!.opened.length, BUNDLE_ITEMS.length);
  assert.deepEqual(pages[0]!.detail, bundleDialog({ ...ALL_OFF }, FACE, undefined, [], [...BUNDLE_ITEMS]).detail);
});

test('a session a crashed run left behind a held file: put back once it opens, also when she went out meanwhile', async t => {
  for (const goesOut of [false, true]) {
    const w = await held(t, { session: crashed }), r = await run(t, w.directory, { files: w.files });
    await r.switches.set('face_check', true, [], () => {}, 'app'); // it outlives a restart: still on from that run
    await r.bundle.recover();
    assert.equal(r.seen().face, true, 'not known yet that it has to go back');
    if (goesOut) await r.out();
    w.door.shut = false; await r.store.open(); await r.bundle.recover(); await settle(); await r.store.flush();
    assert.equal(r.seen().face, false, 'put back');
    if (goesOut) { await r.seconds(3); assert.equal(r.seen().face, false); await r.back(); await r.store.flush(); }
    assert.equal((await w.onDisk()).session, null);
  }
});

test('a new session is written while the old one is not put back: the old one is in it', async t => {
  const w = await held(t, { session: crashed });
  const store = new UnboundEntryStore(w.directory, w.files); await store.ready;
  await store.setSession({ signature: BUNDLE_SIGNATURE, attempted: ['microphone'], baseline: {}, touched: [] });
  assert.equal(await readFile(w.file, 'utf8'), w.text);
  w.door.shut = false; await store.flush();
  assert.deepEqual((await w.onDisk()).session!.attempted, ['microphone', 'face']);
});

test('the store alone: what the user turned off while the file was held is still off after the next change, and so is what it had', async t => {
  const w = await held(t, { skipAsk: null, off: ['microphone'] });
  const store = new UnboundEntryStore(w.directory, w.files); await store.ready;
  await store.setOff(['camera']);
  w.door.shut = false; await store.setSkipAsk('signature');
  assert.deepEqual((await w.onDisk()).off, ['camera', 'microphone']); assert.equal((await w.onDisk()).skipAsk, 'signature');
});

test('「下次进来时再问我」 while the file is held: the tick it may have goes when it opens', async t => {
  const w = await held(t, {}), store = new UnboundEntryStore(w.directory, w.files);
  assert.equal(await store.clearSkipAsk(), true);
  w.door.shut = false; await store.open();
  assert.equal((await w.onDisk()).skipAsk, null);
});

test('a damaged file: set aside, and nothing is turned on until the user turns each on themselves, also after the next start', async t => {
  const w = await held(t, '{"version":1,"off":["cam'); w.door.shut = false;
  const first = await run(t, w.directory);
  await first.out();
  assert.deepEqual(first.asks, []);
  await first.click({ voiceInput: true }); await settle();
  await first.back(); await first.store.flush();
  assert.ok((await readdir(w.directory)).some(name => name.startsWith(`${UNBOUND_ENTRY_FILE}.unreadable-`)));
  const second = await run(t, w.directory);
  await second.out();
  assert.deepEqual(second.asks, ['microphone']); assert.ok(second.outcomes[0]!.unsure!.includes('camera'));
});

test('nobody goes out: a held file is looked at again by itself until it opens, and then no more', async t => {
  const w = await held(t, { off: ['camera'] }), store = new UnboundEntryStore(w.directory, w.files);
  const timer: { again: (() => void) | null } = { again: null };
  const bundle = await createEntryBundle(store, { read: () => ({ ...ALL_OFF }), face: () => FACE, set: async () => {}, every: () => () => {} }, (_ms, go) => { timer.again = go; return () => { timer.again = null; }; });
  timer.again!(); await settle(); assert.ok(timer.again, 'still held'); assert.deepEqual(bundle.turnedOff, []);
  w.door.shut = false; timer.again!(); await store.open(); await settle();
  assert.equal(timer.again, null); assert.deepEqual(bundle.turnedOff, ['camera']); assert.deepEqual(bundle.notKnown, []);
});

test('a damaged file and a run in which nothing is written (she never went out): the next start still does not know, and turns nothing on', async t => {
  for (const text of ['{"version":1,"off":["cam', JSON.stringify({ version: 2, off: ['camera'] })]) {
    const w = await held(t, text); w.door.shut = false;
    const first = await run(t, w.directory); await first.store.flush(); // the app closes
    assert.deepEqual(first.bundle.notKnown, [...BUNDLE_ITEMS]);
    const second = await run(t, w.directory);
    await second.out();
    assert.deepEqual(second.asks, []); assert.deepEqual(second.outcomes[0]!.unsure, [...BUNDLE_ITEMS]);
    await second.back(); await second.store.flush();
    const names = await readdir(w.directory), kept = names.filter(name => name.startsWith(`${UNBOUND_ENTRY_FILE}.unreadable-`));
    assert.equal(kept.length, 1); assert.equal(await readFile(path.join(w.directory, kept[0]!), 'utf8'), text, 'its bytes are kept before the first write over it');
  }
});
