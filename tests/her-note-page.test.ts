// 「她眼中的你」 on the user profile page: read, edit (the next rewrite starts from it), delete (the whole page into the recycle bin first) and
// find back; a page rewritten meanwhile is neither written over nor removed; the channel is the control window's only. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { HerNoteStore, HER_NOTE_MAX_CHARS } from '../electron/memory/her-note/store';
import { HerNoteWriter, type HerNoteAskInput } from '../electron/memory/her-note/writer';
import { createHerNotePage, registerHerNotePage } from '../electron/memory/her-note/page';
import { createRecycleHost, takeHerNote } from '../electron/memory/recycle-wiring';
import { userProfileScopeId, type UserProfileScope } from '../electron/memory/user-profile';
import type { HerNotePageRequest, HerNotePageView } from '../shared/memory/her-note';
import { HerNoteSection } from '../src/memory/HerNoteSection';
import type { Timed } from '../electron/brain/long-chat/history';
import { withDirectory, world, type World } from './helpers/i144-world';

const binHost = (w: World) => createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept),
  characterName: () => '小桃', providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id),
  restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind, _id, run) => run() });

/** The bin's entries of her page (the fixture's bin holds others). */
const binOf = (w: World, host: ReturnType<typeof binHost>) => () => (scope: UserProfileScope, remove: () => Promise<boolean>) =>
  host.recycled(() => takeHerNote(w.stores, scope), remove, went => went);
const pages = (host: ReturnType<typeof binHost>) => host.view().entries.filter(entry => entry.part === 'her-note');

async function rig(w: World, options: { recording?: () => boolean; bin?: boolean } = {}) {
  const store = w.stores.herNote!, scope = w.scope(w.kept), host = binHost(w);
  await store.clear(scope);
  await store.add(scope, { text: '第一版', writtenAt: 1_000, cutoffAt: 900 });
  await store.add(scope, { text: '第二版：你累了会说没事。', writtenAt: 2_000, cutoffAt: 1_900 });
  let shown: UserProfileScope | null = scope;
  const page = createHerNotePage({ scope: () => shown, store: () => store, recording: options.recording ?? (() => true),
    bin: options.bin === false ? () => null : binOf(w, host), now: () => 5_000 });
  const file = () => { try { return readFileSync(store.file(scope), 'utf8'); } catch { return null; } };
  return { store, scope, host, page, file, scopeId: userProfileScopeId(scope), show: (next: UserProfileScope | null) => { shown = next; } };
}

test('read: the current page with its date; none yet; no profile open', async () => withDirectory(async directory => {
  const r = await rig(await world(directory));
  assert.deepEqual(await r.page({ action: 'read' }), { scopeId: r.scopeId, note: { text: '第二版：你累了会说没事。', writtenAt: 2_000, editedByUser: false }, maxChars: HER_NOTE_MAX_CHARS });
  await r.store.clear(r.scope);
  assert.equal((await r.page({ action: 'read' })).note, null);
  r.show(null);
  assert.equal((await r.page({ action: 'read' })).scopeId, null);
}));

test('save: a new version on top, the older ones kept; empty, too long, stale, another scope or recording off write nothing', async () => withDirectory(async directory => {
  let recording = true;
  const r = await rig(await world(directory), { recording: () => recording });
  const saved = await r.page({ action: 'save', scopeId: r.scopeId, writtenAt: 2_000, text: '  我改过的一页。 ' });
  assert.equal(saved.outcome, 'saved');
  assert.deepEqual(saved.note, { text: '我改过的一页。', writtenAt: 5_000, editedByUser: true });
  assert.deepEqual(r.store.versions(r.scope).map(v => [v.text, v.cutoffAt]), [['我改过的一页。', 1_900], ['第二版：你累了会说没事。', 1_900], ['第一版', 900]]);
  const before = r.file();
  for (const text of ['   ', '长'.repeat(HER_NOTE_MAX_CHARS + 1)]) assert.equal((await r.page({ action: 'save', scopeId: r.scopeId, writtenAt: 5_000, text })).outcome, 'invalid');
  assert.equal((await r.page({ action: 'save', scopeId: r.scopeId, writtenAt: 2_000, text: '旧窗口' })).outcome, 'stale');
  assert.equal((await r.page({ action: 'save', scopeId: 'f'.repeat(64), writtenAt: 5_000, text: '别人的' })).outcome, 'stale');
  recording = false;
  await assert.rejects(r.page({ action: 'save', scopeId: r.scopeId, writtenAt: 5_000, text: '关着' }), /允许记录/);
  await assert.rejects(r.page({ action: 'save', scopeId: r.scopeId, writtenAt: 5_000 }), /格式/);
  assert.equal(r.file(), before);
}));

test('delete: every version goes into the bin first, and comes back byte for byte; what she wrote since goes into its own entry', async () => withDirectory(async directory => {
  const w = await world(directory), r = await rig(w), before = r.file();
  assert.equal((await r.page({ action: 'delete', scopeId: r.scopeId, writtenAt: 1_000 })).outcome, 'stale');
  assert.equal(r.file(), before, 'a page rewritten meanwhile stays');
  assert.equal(pages(r.host).length, 0);
  const deleted = await r.page({ action: 'delete', scopeId: r.scopeId, writtenAt: 2_000 });
  assert.equal(deleted.outcome, 'deleted');
  assert.equal(deleted.note, null);
  assert.equal(r.file(), null);
  const [entry] = pages(r.host);
  assert.deepEqual([entry!.part, entry!.count, entry!.characterId], ['her-note', 2, w.kept]);
  await r.store.add(r.scope, { text: '删掉以后又写的', writtenAt: 3_000, cutoffAt: 2_900 });
  const outcome = await r.host.restore(entry!.id);
  assert.equal(r.file(), before);
  assert.equal(r.store.current(r.scope)!.text, '第二版：你累了会说没事。', 'the store reads the file again');
  assert.equal(outcome.replaced?.part, 'her-note');
  await r.host.restore(outcome.replaced!.id);
  assert.equal(r.store.current(r.scope)!.text, '删掉以后又写的');
}));

test('delete with no bin, or a bin that is not ready, removes nothing', async () => withDirectory(async directory => {
  const w = await world(directory), r = await rig(w, { bin: false }), before = r.file();
  await assert.rejects(r.page({ action: 'delete', scopeId: r.scopeId, writtenAt: 2_000 }), /回收站/);
  Object.defineProperty(w.stores.bin, 'ready', { get: () => false });
  const unready = createHerNotePage({ scope: () => r.scope, store: () => r.store, recording: () => true, bin: binOf(w, r.host) });
  await assert.rejects(unready({ action: 'delete', scopeId: r.scopeId, writtenAt: 2_000 }), /回收站/);
  assert.equal(r.file(), before);
}));

test('finding it back while 允许记录 is off is refused and the entry stays', async () => withDirectory(async directory => {
  const w = await world(directory), r = await rig(w);
  await r.page({ action: 'delete', scopeId: r.scopeId, writtenAt: 2_000 });
  w.stores.upcomingStore = { ...w.stores.upcomingStore!, recording: () => false } as never;
  await assert.rejects(r.host.restore(pages(r.host)[0]!.id), /允许记录/);
  assert.equal(pages(r.host).length, 1);
  assert.equal(r.file(), null);
}));

// ---- the writer ----

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();
const scope: UserProfileScope = { characterId: 'akiko', providerScope: 'claude' };
const ticket = Object.freeze({ scopeId: userProfileScopeId(scope), scopeEpoch: 1, enableEpoch: 1 });
const settle = async (writer: { readonly busy: boolean }) => { while (writer.busy) await new Promise<void>(resolve => setImmediate(resolve)); };
const chat: Timed[] = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `line ${i}`, createdAt: at(10, 10, i) }) as Timed);

function writerRig(ask: (input: HerNoteAskInput, store: HerNoteStore) => Promise<string>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-note-page-')), store = new HerNoteStore(dir), asks: HerNoteAskInput[] = [];
  const writer = new HerNoteWriter({ enabled: () => true, profiles: { diaryTicket: () => ticket, diaryTicketValid: () => true }, store, scope: () => scope,
    messages: () => chat, character: () => ({ persona: 'P', english: false }), model: () => 'sonnet', lastChatAt: () => null, now: () => at(11, 5), relaxed: () => true,
    ask: async input => { asks.push(input); return ask(input, store); } });
  return { dir, store, asks, run: async () => { writer.tick(); await settle(writer); }, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the next rewrite starts from the page the user edited, even when a from-scratch rewrite was due', async () => {
  const r = writerRig(async () => '新的一页');
  await r.store.add(scope, { text: '她写的', writtenAt: 1_000, cutoffAt: at(9, 0) }); // no form: a from-scratch rewrite is due
  await r.store.edit(scope, 1_000, '你改的那一页', 2_000);
  await r.run();
  assert.match(r.asks[0]!.prompt, /<previous-note>\n"你改的那一页"/);
  assert.match(r.asks[0]!.prompt, /亲自改过/);
  assert.equal(r.store.current(scope)!.text, '新的一页');
  assert.equal(r.store.current(scope)!.by, undefined);
  r.remove();
});

test('edited or deleted while she is writing: her late answer is not written', async () => {
  for (const meanwhile of ['edit', 'delete'] as const) {
    const r = writerRig(async (_input, store) => {
      if (meanwhile === 'edit') await store.edit(scope, 1_000, '你刚改的', 2_000); else await store.clear(scope);
      return '按旧页写的';
    });
    await r.store.add(scope, { text: '旧页', writtenAt: 1_000, cutoffAt: at(9, 0) });
    await r.run();
    assert.equal(r.store.current(scope)?.text ?? null, meanwhile === 'edit' ? '你刚改的' : null);
    r.remove();
  }
});

test('the channel is registered for the control window only', () => {
  const registered: [string, boolean][] = [];
  registerHerNotePage((method, _operation, controlOnly) => registered.push([method, controlOnly]), {
    scope: () => null, store: () => null, recording: () => false, bin: () => null });
  assert.deepEqual(registered, [['herNotePage', true]]);
});

test('what the user wrote stays the base through every later rewrite: no from-scratch rewrite ever again', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-note-base-')), store = new HerNoteStore(dir), asks: HerNoteAskInput[] = [];
  let day = 11;
  const writer = new HerNoteWriter({ enabled: () => true, profiles: { diaryTicket: () => ticket, diaryTicketValid: () => true }, store, scope: () => scope,
    messages: () => chat, character: () => ({ persona: 'P', english: false }), model: () => 'sonnet', lastChatAt: () => null, now: () => at(day, 5), relaxed: () => true,
    minNewMessages: 0, rawEvery: 2, ask: async input => { asks.push(input); return `第 ${day} 天的一页`; } });
  await store.add(scope, { text: '她写的', writtenAt: 1_000, cutoffAt: at(9, 0), form: 'raw' });
  assert.equal(await store.edit(scope, 1_000, '她写的', 2_000), 'saved'); // Saved as it was: not an edit.
  assert.equal(store.versions(scope).length, 1);
  await store.edit(scope, 1_000, '你改的那一页', 2_000);
  for (; day < 19; day++) { writer.tick(); await settle(writer); }
  assert.equal(asks.length, 8);
  for (const ask of asks) assert.match(ask.prompt, /<previous-note>/, 'every rewrite starts from the page before it');
  assert.equal(new HerNoteStore(dir).current(scope)!.userBase, true, 'and it is remembered on disk');
  rmSync(dir, { recursive: true, force: true });
});

// ---- the page in the window ----

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; type = ''; rows = 0; maxLength = 0; style: Record<string, string> = {};
  onclick?: () => void; oninput?: () => void;
  constructor(readonly tag: string) {}
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

function windowRig() {
  let view: HerNotePageView = { scopeId: 'a', note: { text: '旧页', writtenAt: 1, editedByUser: false }, maxChars: 3000 };
  const sent: HerNotePageRequest[] = [];
  const section = new HerNoteSection({ createElement: (tag: string) => new El(tag) } as unknown as Document, async request => { sent.push(request); return view; }, message => { throw Error(message); });
  const root = section.element as unknown as El;
  const box = () => root.all().find(node => node.tag === 'textarea')!;
  const shows = (text: string) => root.all().some(node => node.tag !== 'textarea' && node.textContent === text);
  const read = async (next: HerNotePageView) => { view = next; section.follow(next.scopeId); await section.read(); await turn(); };
  return { view: () => view, read, box, shows, sent, type: (text: string) => { box().value = text; box().oninput!(); } };
}

test('she rewrites while the box holds an unsaved change: her new page is shown beside it, and the change stays', async () => {
  const w = windowRig();
  await w.read(w.view());
  w.type('我正在改');
  assert.equal(w.shows('她的新页'), false);
  await w.read({ scopeId: 'a', note: { text: '她刚重写的', writtenAt: 2, editedByUser: false }, maxChars: 3000 });
  assert.equal(w.box().value, '我正在改');
  assert.equal(w.shows('她刚重写的'), true);
});

test('switching the character and back does not drop an unsaved change, and it never shows on the other one', async () => {
  const w = windowRig(), first = w.view();
  await w.read(first);
  w.type('给第一个角色改的');
  await w.read({ scopeId: 'b', note: { text: '另一页', writtenAt: 7, editedByUser: false }, maxChars: 3000 });
  assert.equal(w.box().value, '另一页');
  await w.read(first);
  assert.equal(w.box().value, '给第一个角色改的');
});
