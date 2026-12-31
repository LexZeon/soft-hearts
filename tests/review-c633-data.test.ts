// Review c633 findings 2, 3, 4 and 7 (docs/claude/2026-12-24-review-c633.md): the shared place book never writes over places it has not read;
// two deletions (or findings back) of shared files take turns whether or not the owning store runs; a recycle entry that is not whole changes
// nothing; a line for someone who already left the stage goes back before anything of its turn happens.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileFlush } from '../electron/foundation/atomic-file';
import { setHandedLineGate } from '../electron/brain/handed-line-gate';
import { characterFilePorts, type CharacterFileStores } from '../electron/memory/recycle/character-files';
import { restoreCharacterEntry } from '../electron/memory/recycle/character';
import { SharedPlaceBook } from '../electron/unbound/company/place-share';
import { UnboundPlaceStore, UNBOUND_PLACE_FILE, type UnboundPlaceStoreDeps } from '../electron/unbound/place-store';
import { chatWorld, settle, tick } from './helpers/chat-world';

async function folder(t: TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c633-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  return dir;
}

// ---- 2: the shared place book ------------------------------------------------------------------------------------------------

const a = { version: 2 as const, across: 0.1, size: 0.5 }, b = { version: 2 as const, across: 0.7, size: 0.5 };
const bookText = (places: Record<string, unknown>) => JSON.stringify({ version: 2, places });
async function places(t: TestContext, first: string | null, deps: UnboundPlaceStoreDeps = {}) {
  const dir = await folder(t), file = path.join(dir, UNBOUND_PLACE_FILE);
  if (first !== null) await writeFile(file, first);
  const shared = new SharedPlaceBook(new UnboundPlaceStore(dir, deps), () => 'a');
  const port = shared.portFor(() => 'b', false);
  return { dir, file, shared, port, save: () => Promise.resolve(port.save({ version: 2, places: { b } })), ids: async () => Object.keys(JSON.parse(await readFile(file, 'utf8')).places).sort() };
}
const locked = () => Promise.reject(Object.assign(new Error('the file is in use'), { code: 'EBUSY' }));

test('a place saved before the book was ever read keeps the places the file holds', async t => {
  const p = await places(t, bookText({ a }));
  await p.save();
  assert.deepEqual(await p.ids(), ['a', 'b']);
});

test('a place file that cannot be read is not written over: the save fails, and works once the file reads again', async t => {
  let busy = true;
  const p = await places(t, bookText({ a }), { read: file => busy ? locked() : readFile(file, 'utf8') });
  assert.deepEqual(await p.port.load(), { version: 2, places: {} }, 'she comes out at the default corner');
  await assert.rejects(p.save(), /in use/u, 'the keeper is told: nothing was kept');
  assert.equal(await readFile(p.file, 'utf8'), bookText({ a }));
  busy = false;
  await p.save();
  assert.deepEqual(await p.ids(), ['a', 'b']);
});

test('a place file that is not there is an empty book; a broken one is kept aside before the first write', async t => {
  const none = await places(t, null);
  await none.save();
  assert.deepEqual(await none.ids(), ['b']);
  for (const broken of ['{ not json', '{"version":3,"places":{}}', '']) {
    const p = await places(t, broken);
    await p.save();
    assert.deepEqual(await p.ids(), ['b'], broken);
    const aside = (await readdir(p.dir)).filter(name => name.startsWith(`${UNBOUND_PLACE_FILE}.unreadable-`));
    assert.equal(aside.length, 1, broken);
    assert.equal(await readFile(path.join(p.dir, aside[0]), 'utf8'), broken);
  }
});

test('a broken place file that cannot be moved aside stays as it is', async t => {
  const p = await places(t, '{ not json', { rename: locked });
  await assert.rejects(p.save(), /in use/u);
  assert.equal(await readFile(p.file, 'utf8'), '{ not json');
});

test('a character is deleted while the place file cannot be read for a moment: the step still runs', async t => {
  let busy = true;
  const p = await places(t, bookText({ a, b }), { read: file => busy ? locked() : readFile(file, 'utf8') });
  let ran = false;
  await p.shared.recyclable.hold(async () => { ran = true; });
  assert.equal(ran, true);
  busy = false;
  await p.save();
  assert.deepEqual(await p.ids(), ['a', 'b']);
});

// The second look (docs/claude/2026-12-24-review-c633.md 复查).

test('a read begun while a deletion rewrites the file does not bring her back', async t => {
  let calls = 0, open!: () => void;
  const gate = new Promise<void>(resolve => { open = resolve; });
  const p = await places(t, bookText({ a }), { read: async file => {
    if (++calls === 1) return locked();
    const text = await readFile(file, 'utf8');
    if (calls === 2) await gate; // taken before the step wrote, answered after it
    return text;
  } });
  let saved!: Promise<void>;
  await p.shared.recyclable.hold(async () => {
    saved = p.save();
    await new Promise(resolve => setTimeout(resolve, 30));
    await writeFile(p.file, bookText({}));
    p.shared.recyclable.held('a', undefined);
  });
  open();
  await saved;
  assert.deepEqual(await p.ids(), ['b']);
});

test('a book in which nothing can be used is kept aside, not written over', async t => {
  for (const broken of ['{"version":2,"places":"x"}', '{"version":2,"places":[]}', '{"version":2}', bookText({ a: { version: 9 }, c: null })]) {
    const p = await places(t, broken);
    await p.save();
    const aside = (await readdir(p.dir)).filter(name => name.startsWith(`${UNBOUND_PLACE_FILE}.unreadable-`));
    assert.equal(aside.length, 1, broken);
    assert.equal(await readFile(path.join(p.dir, aside[0]!), 'utf8'), broken);
  }
  const empty = await places(t, bookText({}));
  await empty.save();
  assert.equal((await readdir(empty.dir)).length, 1, 'an empty book is a book: nothing is put aside');
});

test('a keeper that does not know whose it is writes nothing over a book of several', async t => {
  const p = await places(t, bookText({ a }));
  const unknown = p.shared.portFor(() => null, true);
  await unknown.load();
  for (const write of [() => unknown.save(b), () => unknown.clear()]) {
    await assert.rejects(Promise.resolve().then(write));
    assert.deepEqual(await p.ids(), ['a']);
  }
});

// ---- 3: two at once, with no store running -------------------------------------------------------------------------------------

const ROW = ['her-life.json', 'her-needs.json'] as const;
const texts = { ids: () => [], persona: () => null };
async function row(t: TestContext, live: () => CharacterFileStores = () => ({})) {
  const dir = await folder(t);
  const write = (ids: string[]) => Promise.all(ROW.map(rel => writeFile(path.join(dir, rel), JSON.stringify({ version: 1, characters: Object.fromEntries(ids.map(id => [id, { n: 1 }])) }))));
  await write(['kept', 'one', 'two']);
  const port = () => characterFilePorts(() => dir, live, texts)['her-life']; // a new one for every action, as the app makes them
  const names = async (rel: string) => Object.keys(JSON.parse(await readFile(path.join(dir, rel), 'utf8')).characters).sort();
  return { dir, write, port, names };
}
/** Holds the first two writes of the row until both are staged (or a while passed: they take turns). */
function together(t: TestContext) {
  const original = fileFlush.run;
  let arrived = 0, open!: () => void;
  const both = new Promise<void>(resolve => { open = resolve; });
  fileFlush.run = async file => {
    if (/her-(life|needs)\.json\./u.test(path.basename(file)) && arrived < 2) {
      if (++arrived === 2) open(); else await Promise.race([both, new Promise(resolve => setTimeout(resolve, 150))]);
    }
    return original(file);
  };
  t.after(() => { fileFlush.run = original; });
}

test('two characters removed at once with no store running: both are gone from every file', async t => {
  const r = await row(t), first = await r.port().capture('one'), second = await r.port().capture('two');
  together(t);
  await Promise.all([r.port().remove('one', first), r.port().remove('two', second)]);
  for (const rel of ROW) assert.deepEqual(await r.names(rel), ['kept'], rel);
});

test('two characters found back at once with no store running: both are back in every file', async t => {
  const r = await row(t), first = await r.port().capture('one'), second = await r.port().capture('two');
  await r.port().remove('one', first); await r.port().remove('two', second);
  await r.write(['kept']);
  together(t);
  await Promise.all([r.port().restore('one', first), r.port().restore('two', second)]);
  for (const rel of ROW) assert.deepEqual(await r.names(rel), ['kept', 'one', 'two'], rel);
});

test('a store that starts running in the middle: the next action still waits for the one on the file', async t => {
  let running = false, held = 0;
  const store = { hold: <T>(run: () => Promise<T>) => { held++; return run(); }, held: () => {} };
  const r = await row(t, () => running ? { herLife: store, herNeeds: store } : {});
  const first = await r.port().capture('one'), second = await r.port().capture('two');
  together(t);
  const one = r.port().remove('one', first, () => { running = true; });
  await tick();
  await Promise.all([one, r.port().remove('two', second)]);
  for (const rel of ROW) assert.deepEqual(await r.names(rel), ['kept'], rel);
  assert.ok(held > 0);
});

// ---- 4: an entry that is not whole ---------------------------------------------------------------------------------------------

test('a list row whose part holds no item is not whole', async t => {
  const dir = await folder(t), rels = ['personalize-language.json', 'personalize-body.json', 'personalize-visual.json'];
  for (const rel of rels) await writeFile(path.join(dir, rel), JSON.stringify({ version: 1, entries: [{ characterId: 'one' }] }));
  const port = characterFilePorts(() => dir, () => ({}), texts)['character-personalization'];
  const captured = await port.capture('one') as { parts: Record<string, unknown> };
  await port.remove('one', captured);
  const before = await Promise.all(rels.map(rel => readFile(path.join(dir, rel), 'utf8')));
  await assert.rejects(port.restore('one', { parts: { ...captured.parts, [rels[2]!]: { items: [] } } }), /不完整/u);
  assert.deepEqual(await Promise.all(rels.map(rel => readFile(path.join(dir, rel), 'utf8'))), before);
});

test('a row entry whose part is there but empty changes no file; a part that is not there had nothing then', async t => {
  const r = await row(t), port = r.port(), captured = await port.capture('one') as { parts: Record<string, unknown> };
  await port.remove('one', captured);
  const before = await Promise.all(ROW.map(rel => readFile(path.join(r.dir, rel), 'utf8')));
  for (const bad of [null, 0, false, '', 'x', [], {}]) {
    await assert.rejects(port.restore('one', { parts: { ...captured.parts, 'her-needs.json': bad } }), /不完整/u, JSON.stringify(bad));
    assert.deepEqual(await Promise.all(ROW.map(rel => readFile(path.join(r.dir, rel), 'utf8'))), before, JSON.stringify(bad));
  }
  for (const parts of [{}]) {
    await assert.rejects(port.restore('one', { parts }), /不完整/u, JSON.stringify(parts));
    assert.deepEqual(await Promise.all(ROW.map(rel => readFile(path.join(r.dir, rel), 'utf8'))), before, JSON.stringify(parts));
  }
  await port.restore('one', { parts: { 'her-life.json': captured.parts['her-life.json'] } });
  assert.deepEqual(await r.names('her-life.json'), ['kept', 'one', 'two']);
  assert.deepEqual(await r.names('her-needs.json'), ['kept', 'two']);
});

test('a character entry with an empty row is refused before anything is read or written', async () => {
  const characterId = 'one';
  for (const broken of [null, 0, { per: 'character', value: null }, { per: 'scope', values: { p: null } }, { per: 'scope' }, {}]) {
    let touched = 0;
    const port = { per: 'character' as const, capture: async () => { touched++; return null; }, remove: async () => { touched++; }, restore: async () => { touched++; } };
    const ports = { bin: { read: async () => ({ summary: { id: 'e', characterId }, data: { kind: 'character', characterId, memories: true, rows: { 'her-life': broken } } }), remove: async () => { touched++; } },
      registry: { 'her-life': port }, providerScopes: () => ['p'], cardExists: () => false, removeCard: async () => {} };
    await assert.rejects(restoreCharacterEntry('e', ports as never), /不完整/u, JSON.stringify(broken));
    assert.equal(touched, 0, JSON.stringify(broken));
  }
});

// ---- 7: a line for someone who already left ------------------------------------------------------------------------------------

test('a line for someone who already left the stage goes back, waiting or not, and nothing of its turn happens', async () => {
  const card = (id: string) => ({ id, name: id, personality: '沉稳', voice: { provider: 'system', voiceId: '' }, greeting: '', description: '', scenario: '', examples: '', systemPrompt: '', understandingNotes: '' });
  for (const waits of [false, true]) {
    const w = chatWorld({ hold: waits, env: { characterCards: { getActive: () => card('c1'), getCard: card } } });
    let archived!: () => void; const archive = new Promise<void>(resolve => { archived = resolve; });
    w.env.onFinish = async (status: string) => { if (status === 'stopped') await archive; };
    (w.env.companion as { speechScopeOf?: (id: string) => string }).speechScopeOf = () => { throw new Error('她不在台上'); };
    const sent: number[] = [];
    setHandedLineGate({ open: () => true, sent: line => { sent.push(line); }, ownerOf: () => 'c2' });
    try {
      if (waits) { w.send('r1', 'old'); await settle(() => w.tasks.length === 1, 'thinking'); w.cancel(1, 'r1'); w.release(); await settle(() => w.finishes.length === 1, 'stopping'); }
      const revoked = w.revoked.length;
      let coming: unknown;
      try { coming = w.chat(1, { id: 'r2', line: 7, messages: [{ role: 'user', content: 'second' }], sentAt: 0 }); } catch (error) { coming = Promise.reject(error); }
      const back = assert.rejects(Promise.resolve(coming), /已改变/u, String(waits));
      archived(); await back; await tick();
      assert.deepEqual(w.begins, waits ? ['old'] : [], String(waits));
      assert.equal(w.revoked.length, revoked, 'her voice is not stopped for a line that goes nowhere');
      assert.deepEqual(sent, [], 'the box still holds the line');
      assert.equal(w.events.some(event => event.id === 'r2'), false);
    } finally { setHandedLineGate(null); }
  }
});
