// Review c641 items 1-4 (docs/claude/2026-12-24-review-c641-consent.md): while 「允许记录」 is off, what is kept under it is read, shown and found back for no
// character and in no window; and what goes at that moment does not come back when the switch is turned on again before the files are gone. Made-up data only.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { emptyHandsLedger } from '../shared/behaviors/hands/choose';
import { RpsHost } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { HandsStore } from '../electron/initiative/hands/store';
import { createHerNotePage } from '../electron/memory/her-note/page';
import { HerNoteStore } from '../electron/memory/her-note/store';
import { createHerNote } from '../electron/memory/her-note/wiring';
import { MovingMemoryStore, type MovingMemoryVersion } from '../electron/memory/moving-memory/store';
import { createMovingMemory } from '../electron/memory/moving-memory/wiring';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { createRecycleHost, profileExtraPorts, recycleRegistry, takeHerNote } from '../electron/memory/recycle-wiring';
import { ITEM_RESTORERS, restoreMovingIfUnchanged, takeDiary } from '../electron/memory/recycle/items-wiring';
import { captureFiles } from '../electron/memory/recycle/ports';
import { recordingAllowed } from '../electron/memory/recording-allowed';
import { UpcomingStore } from '../electron/memory/upcoming/store';
import { createMemoryBridge } from '../electron/safety/agent-channel/memory-bridge';
import { UserProfileStore, userProfileScopeId, type UserProfileScope } from '../electron/memory/user-profile';
import { FeedRecognitionHost } from '../electron/senses/feed-recognition/host';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { HerNotePageView } from '../shared/memory/her-note';
import type { MovingMemoryView } from '../shared/memory/moving-memory';
import { HerNoteSection } from '../src/memory/HerNoteSection';
import { MovingMemoryPanel } from '../src/memory/MovingMemoryPanel';
import { wiringNodes } from './helpers/wiring-source';
import { withDirectory, world, type World } from './helpers/i144-world';
import { until } from './helpers/until';

const one: UserProfileScope = { characterId: 'card-one', providerScope: 'claude:default' };
const two: UserProfileScope = { characterId: 'card-two', providerScope: 'claude:default' };
const OFF = /「允许记录」关着，先不显示。关掉它不删东西，没删过的打开就能看。/u;
async function inFolder<T>(run: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-c641-'));
  try { return await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const page = (text: string) => ({ text, writtenAt: 1, cutoffAt: 1 });
const thing = (text: string, chosenAt = 1): MovingMemoryVersion => ({ date: '2026-11-04', text, quoteRef: { at: chosenAt, role: 'user' }, chosenAt });
const plan = (id: string) => ({ id, from: `seg-${id}`, what: '去面试', said: '改天', dueAt: 9e12, expiresAt: 9.1e12, state: 'waiting' as const, createdAt: 1, changedAt: 1 });
/** A removal that waits until it is let go. */
function heldRemoval() {
  let free = () => {}; const gate = new Promise<void>(resolve => { free = resolve; });
  return { free, rm: (async (file: string, options: object) => { await gate; await rm(file, options); }) as typeof rm };
}
const busy = (async () => { throw Object.assign(Error('held'), { code: 'EBUSY' }); }) as typeof rm;
const context = (stores: object) => ({ stores, keep: async () => null, characterName: 'One' }) as never;
const entry = (scope: UserProfileScope, part: string) => ({ id: 'entry', characterId: scope.characterId, characterName: 'One', part, count: 1, label: '', deletedAt: 0, expiresAt: 999 }) as never;
const noteOf = (directory: string, profiles: UserProfileStore) => createHerNote(directory, { enabled: () => true, profiles, scope: () => one, messages: () => [],
  character: () => ({ persona: 'P', english: false }), model: () => null, lastChatAt: () => null, ask: async () => '' });
const movingOf = (directory: string, profiles: UserProfileStore, scope: UserProfileScope) => createMovingMemory(directory, { enabled: () => true, profiles, scope: () => scope, messages: () => [],
  character: () => ({ persona: 'P', english: false }), model: () => null, ask: async () => '{"keep":true}' });

// ------------------------------------------------------------------ one answer

test('one answer for every character: the last choice, also while no profile is open; not known counts as off', () => inFolder(async directory => {
  const profiles = new UserProfileStore(directory);
  assert.equal(recordingAllowed(profiles), false, 'nothing read yet');
  await profiles.activate(one);
  assert.equal(recordingAllowed(profiles), false, 'never turned on');
  profiles.setEnabled(true);
  assert.equal(recordingAllowed(profiles), true);
  profiles.closeScope(one); // as while something is being found back
  assert.equal(profiles.diaryTicket(), null);
  assert.equal(recordingAllowed(profiles), true, 'still on: the bin asks at such a moment');
  await profiles.activate(two);
  profiles.setEnabled(false);
  assert.equal(recordingAllowed(profiles), false);
  profiles.closeScope(two);
  assert.equal(recordingAllowed(profiles), false);
  await profiles.settled(); profiles.dispose();
  for (const missing of [null, undefined, { diaryTicket: () => { throw Error('broken'); } }]) assert.equal(recordingAllowed(missing), false);
}));

// ------------------------------------------------------------------ off, then on again at once

test('c641-1: her page is not read from the moment the switch goes off and is there again when it is on; asked to be deleted, not from that moment, though it is on before the file is gone', () => inFolder(async directory => {
  const profiles = new UserProfileStore(directory); await profiles.activate(one); profiles.setEnabled(true);
  const note = noteOf(directory, profiles);
  await note.store.add(one, page('要删的那一页'));
  profiles.setEnabled(false); assert.equal(note.noteFor(one), '');
  profiles.setEnabled(true); assert.equal(note.noteFor(one), '要删的那一页', 'off deleted nothing');
  profiles.setEnabled(false);
  const cleared = note.store.clearAll();
  profiles.setEnabled(true);
  assert.equal(note.noteFor(one), ''); assert.deepEqual(note.store.versions(one), []);
  await cleared; await profiles.settled();
  assert.equal(note.noteFor(one), '');
  assert.equal(await note.store.add(one, page('打开以后新写的')), true);
  assert.equal(note.noteFor(one), '打开以后新写的', 'what is written after it is read as ever');
  profiles.dispose();
}));

test('her page and the thing that moved her: a save that was under way does not bring the old ones back while they are being deleted', () => inFolder(async directory => {
  for (const kind of ['page', 'thing'] as const) {
    const hold = heldRemoval(), notes = new HerNoteStore(directory, { rm: hold.rm }), things = new MovingMemoryStore(directory, { rm: hold.rm });
    const add = (n: number) => kind === 'page' ? notes.add(one, { ...page(`第 ${n} 个`), writtenAt: n }) : things.add(one, thing(`第 ${n} 个`, n));
    const current = () => (kind === 'page' ? notes : things).current(one);
    await add(1); assert.ok(current());
    const under = add(2), cleared = (kind === 'page' ? notes : things).clear(one), again = (kind === 'page' ? notes : things).clear(one);
    assert.equal(current(), null, `${kind}: at once`);
    await under;
    assert.equal(current(), null, `${kind}: the save finished, the deletion not yet`);
    hold.free(); await cleared; await again;
    assert.equal(current(), null); assert.equal((kind === 'page' ? new HerNoteStore(directory) : new MovingMemoryStore(directory)).current(one), null);
    await add(3); assert.equal(current()?.text, '第 3 个');
  }
}));

test('her page: a file that cannot be removed is emptied, not read again in this run or the next, and the failure is told', () => inFolder(async directory => {
  const store = new HerNoteStore(directory, { rm: busy });
  await store.add(one, page('删不掉的一页'));
  await assert.rejects(store.clear(one), /删不掉/u);
  assert.equal(store.current(one), null);
  assert.equal((await readFile(store.file(one), 'utf8')).includes('删不掉的一页'), false);
  assert.equal(new HerNoteStore(directory).current(one), null);
}));

test('plans: a list being read when they are deleted is not held afterwards, and one that cannot be removed is emptied', () => inFolder(async directory => {
  const id = userProfileScopeId(one), seed = new UpcomingStore(directory, { recording: () => true });
  const fill = () => seed.change(id, state => ({ ...state, items: [plan('p1')] }));
  assert.equal(await fill(), true);
  const hold = heldRemoval(), store = new UpcomingStore(directory, { recording: () => true, atomic: { rm: hold.rm } });
  const load = store.load(id), another = store.load(userProfileScopeId(two)), purge = store.purgeAll();
  await load;
  assert.deepEqual(store.shown(id, 1), [], 'read before the deletion, not shown after it was asked for');
  hold.free(); await another; await purge;
  assert.equal(await store.change(id, state => ({ ...state, items: [...state.items, plan('p2')] })), true);
  assert.deepEqual(store.shown(id, 1).map(item => item.id), ['p2']);
  const stuck = new UpcomingStore(directory, { recording: () => true, atomic: { rm: busy } });
  await stuck.purgeAll(); await stuck.load(id);
  assert.deepEqual(stuck.shown(id, 1), []);
}));

test('promises: a character whose file is being read when they are deleted loses them too', () => inFolder(async directory => {
  const file = path.join(directory, 'hands', 'card-one.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ v: 1, ledger: { ...emptyHandsLedger(), own: 3, promises: [{ planId: 'plan-1', at: 1_700_000_000_000 }] } }) + '\n');
  const store = new HandsStore({ directory: () => directory });
  const loading = store.load('card-one');
  await Promise.all([loading, store.eraseRecorded()]); await store.settled();
  assert.deepEqual(store.ledger('card-one')?.promises, []);
  const kept = JSON.parse(await readFile(file, 'utf8')).ledger;
  assert.deepEqual([kept.promises, kept.own], [[], 3], 'her own counts stay');
}));

// ------------------------------------------------------------------ not shown

test('c641-2: the thing that moved her is shown in the window for no character while the switch is off, and nothing of it can be changed there', () => inFolder(async directory => {
  const profiles = new UserProfileStore(directory); await profiles.activate(two); profiles.setEnabled(true);
  const host = movingOf(directory, profiles, two);
  await host.store.add(two, thing('另一位记着的事'));
  assert.equal(host.view(two).versions.length, 1);
  profiles.setEnabled(false);
  const off: MovingMemoryView = { active: true, recordingOff: true, versions: [] };
  assert.deepEqual(host.view(two), off);
  assert.deepEqual(await host.deleteCurrent(two, 1), off);
  assert.equal(host.store.current(two)?.text, '另一位记着的事', 'it stays on the disk, unread');
  await host.store.deleteCurrent(two, 1); assert.deepEqual(await host.restore(two, 1), off);
  assert.equal(host.store.current(two), null, 'nor is one brought back from the page');
  await host.store.restore(two, 1);
  profiles.setEnabled(true);
  assert.equal(host.view(two).versions[0]?.text, '另一位记着的事');
  profiles.closeScope(two);
  assert.equal(host.view(two).versions.length, 1, 'the answer does not depend on the shown one\'s profile being open');
  await profiles.settled(); profiles.dispose();
}));

test('c641-3: the profile page gets no page of hers while the switch is off, and is told that it is off', () => inFolder(async directory => {
  const store = new HerNoteStore(directory); await store.add(two, page('留在盘上的一页'));
  let recording = false, shown: UserProfileScope | null = two;
  const read = createHerNotePage({ scope: () => shown, store: () => store, recording: () => recording, bin: () => null });
  const off = await read({ action: 'read' });
  assert.deepEqual([off.note, off.recordingOff], [null, true]);
  recording = true;
  const on = await read({ action: 'read' });
  assert.deepEqual([on.note?.text, 'recordingOff' in on], ['留在盘上的一页', false]);
  recording = false; shown = null;
  assert.equal('recordingOff' in await read({ action: 'read' }), false, 'no character: nothing is said of the switch');
}));

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void;
  constructor(readonly tag: string) {}
  append(...nodes: El[]) { this.children.push(...nodes); } replaceChildren(...nodes: El[]) { this.children = nodes; } setAttribute() {}
  all(): El[] { return this.hidden ? [] : [this, ...this.children.flatMap(child => child.all())]; }
  words(): string { return this.all().map(node => `${node.textContent}|${node.value}`).join('|'); }
}
const doc = { createElement: (tag: string) => new El(tag) } as unknown as Document;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

test('the pages say that 「允许记录」 is off, not that there is nothing, and follow the switch; a typed change goes with the page it was typed over', async () => {
  let note: HerNotePageView = { scopeId: 'a', note: { text: '她的一页', writtenAt: 1, editedByUser: false }, maxChars: 3000 };
  const section = new HerNoteSection(doc, async () => note, message => assert.fail(message)), root = section.element as unknown as El;
  section.follow('a'); await section.read();
  const box = root.all().find(node => node.tag === 'textarea')!; box.value = '她的一页，我改了一句'; box.oninput!();
  note = { scopeId: 'a', note: null, recordingOff: true, maxChars: 3000 }; await section.read();
  assert.match(root.words(), OFF); assert.doesNotMatch(root.words(), /还没有写过|她的一页/u);
  note = { scopeId: 'a', note: { text: '后来新写的', writtenAt: 2, editedByUser: false }, maxChars: 3000 }; await section.read();
  assert.match(root.words(), /后来新写的/u); assert.doesNotMatch(root.words(), /我改了一句/u);

  let moving: MovingMemoryView = { active: true, versions: [{ date: '2026-11-04', text: '那一件', why: null, chosenAt: 1, current: true }] };
  let changed = () => {};
  const panel = new El('section');
  new MovingMemoryPanel(panel as unknown as HTMLElement, { get: async () => moving, remove: async () => moving, restore: async () => moving, changed: callback => { changed = callback; },
    error: message => assert.fail(message) }, doc);
  await turn(); assert.match(panel.words(), /那一件/u);
  moving = { active: true, recordingOff: true, versions: [] }; changed(); await turn();
  assert.match(panel.words(), OFF); assert.doesNotMatch(panel.words(), /2026-11-04|还没有记着/u);
});

// ------------------------------------------------------------------ not found back

test('c641-4: the thing that moved her is found back only while the switch is on', () => inFolder(async directory => {
  const profiles = new UserProfileStore(directory); await profiles.activate(one); profiles.setEnabled(true);
  const host = movingOf(directory, profiles, one); let recording = false;
  await host.store.add(one, thing('删掉的那件')); await host.store.deleteCurrent(one, 1);
  const stores = { movingMemory: host, upcomingStore: { recording: () => recording } }, data = { kind: 'moving-memory', providerScope: one.providerScope, chosenAt: 1 };
  const back = () => ITEM_RESTORERS['moving-memory'](entry(one, 'moving-memory'), data as never, context(stores));
  await assert.rejects(back(), /打开「允许记录」才能找回这一件/u);
  assert.equal(host.store.current(one), null);
  recording = true; await back();
  assert.equal(host.store.current(one)?.text, '删掉的那件');
  await profiles.settled(); profiles.dispose();
}));

/** The switch as the bin reads it, for a world. */
const switchOf = (w: World) => { const state = { on: false }; w.stores.upcomingStore = { recording: () => state.on } as never; return state; };
const profilePorts = (w: World, on: () => boolean): RecoverableForgetPorts => ({ providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!,
  bin: w.stores.bin, profileExtras: profileExtraPorts(recycleRegistry(w.stores), w.stores), recording: on });

test('a chat found back while the switch is off brings the thing that moved her that quoted it, unread until it is on', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), state = switchOf(w), store = w.stores.movingMemory!.store as MovingMemoryStore;
  const file = path.join(directory, 'user-profiles', `moving-memory-${userProfileScopeId(scope)}.json`), before = await captureFiles(directory, [`user-profiles/${path.basename(file)}`]);
  // Its chat was deleted, so it was taken out.
  const kept = JSON.parse(await readFile(file, 'utf8')), text = store.current(scope)!.text;
  await writeFile(file, JSON.stringify({ ...kept, versions: [] }) + '\n');
  const back = async () => { await restoreMovingIfUnchanged(w.stores, scope, before!); return (await readFile(file, 'utf8')).includes(text); };
  assert.equal(state.on, false); assert.equal(await back(), true);
  state.on = true; assert.equal(store.current(scope)?.text, text);
  await w.dispose();
}));

test('her page: turned off while its turn in the queue was coming, it stays gone', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), state = switchOf(w), store = w.stores.herNote!; state.on = true;
  const take = await takeHerNote(w.stores, scope); assert.ok(take);
  await store.clear(scope);
  const step = store.oneStep.bind(store);
  mock.method(store, 'oneStep', ((target: UserProfileScope, run: never) => { state.on = false; return step(target, run); }) as never);
  await assert.rejects(ITEM_RESTORERS['her-note'](entry(scope, 'her-note'), take.data as never, context(w.stores)), /打开「允许记录」才能找回这一页/u);
  assert.equal(store.current(scope), null);
  await w.dispose();
}));

test('all days of the diary found back while the switch is off: the days come, the match and feeding counts wait in the bin and come when it is on', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), state = switchOf(w), profiles = w.stores.profiles!; state.on = true;
  const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '小桃', providerScopes: id => w.ports().providerScopes(id),
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(Error('not here')), change: (_kind, _id, run) => run() });
  const rps = w.stores.rps as RpsStore, days = () => profiles.view().diary.length;
  await profiles.activate(scope); const had = days(); assert.ok(had > 0);
  await host.recycled(() => takeDiary(w.stores, scope, '*', true), async () => { await profiles.clearDiary(profiles.view().revision); rps.forget(w.kept); w.stores.feeding!.forget(w.kept); return true; }, went => went);
  await profiles.settled(); assert.equal(days(), 0);
  const id = host.view().entries.find(item => item.part === 'diary-all')!.id;
  state.on = false;
  await assert.rejects(host.restore(id), /日记已经放回。「允许记录」关着，猜拳和喂食的记录还留在回收站里/u);
  await profiles.activate(scope); assert.equal(days(), had); assert.equal(rps.games(w.kept).length, 0);
  assert.ok(host.view().entries.some(item => item.id === id), 'the entry stays');
  state.on = true; await host.restore(id);
  await profiles.activate(scope); assert.equal(days(), had, 'no day twice'); assert.equal(rps.games(w.kept).length, 1);
  await w.dispose();
}));

test('a profile found back while the switch is off: the profile comes, her plans, her page and the thing that moved her wait, and come at the next try once it is on', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), profiles = w.stores.profiles!; let on = true;
  const note = w.stores.herNote!, moving = w.stores.movingMemory!.store as MovingMemoryStore, planFile = path.join(directory, 'user-profiles', `upcoming-${userProfileScopeId(scope)}.json`);
  const plans = () => readFile(planFile, 'utf8').then(() => true, () => false);
  const text = note.current(scope)!.text, held = moving.current(scope)!.text;
  profiles.closeScope(scope);
  const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], profilePorts(w, () => on)), id = forgot.entries[0]!.id;
  assert.equal(await plans(), false);
  on = false;
  // Through the bridge the window and the user's own agent both use.
  const ports = profilePorts(w, () => on), bridge = createMemoryBridge(w.stores.bin, { providerScopes: ports.providerScopes, chat: () => ports.chat, profiles: () => ports.profiles,
    profileExtras: () => ports.profileExtras, recording: () => on, change: (_character, _parts, _mode, _guard, run) => run() });
  await assert.rejects(bridge.restore(id, () => {}), /其余的已经放回。「允许记录」关着，.+还留在回收站里/u);
  assert.deepEqual([note.current(scope), moving.current(scope), await plans()], [null, null, false]);
  await profiles.activate(scope); assert.ok(profiles.view().diary.length, 'the diary is back'); profiles.closeScope(scope);
  assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === id), 'the entry stays');
  on = true; await restoreRecoverably(id, profilePorts(w, () => on));
  assert.deepEqual([note.current(scope)?.text, moving.current(scope)?.text, await plans()], [text, held, true]);
  assert.equal(w.stores.bin.summaries(w.kept).some(item => item.id === id), false);
  await w.dispose();
}));

test('wiring: the bin asks for the last choice, also while the profile is closed for something being found back; finding a profile back asks the same', () => {
  const evaluate = (text: string, env: Record<string, unknown>) => new Function(...Object.keys(env), `return (${ts.transpile(text, { target: ts.ScriptTarget.ES2022 }).trim().replace(/;$/u, '')});`)(...Object.values(env)) as () => boolean;
  const made = wiringNodes((node): node is ts.NewExpression => ts.isNewExpression(node) && node.expression.getText() === 'UpcomingStore'); assert.equal(made.length, 1);
  const options = made[0]!.node.arguments![1] as ts.ObjectLiteralExpression;
  const asked = (options.properties[0] as ts.PropertyAssignment).initializer.getText();
  for (const on of [true, false]) assert.equal(evaluate(asked, { recordingAllowed, userProfiles: { recordingAllowed: () => on, diaryTicket: () => null }, userProfileManagement: { get: () => null } })(), on);
  assert.equal(evaluate(asked, { recordingAllowed, userProfiles: undefined, userProfileManagement: undefined })(), false);
  const port = wiringNodes((node): node is ts.PropertyAssignment => ts.isPropertyAssignment(node) && node.name.getText() === 'recording').filter(found => found.file.endsWith('memory-recycle-wiring.ts'));
  assert.equal(port.length, 2, 'finding a profile back, and the look for her own writing before a deletion');
  for (const { node } of port) for (const on of [true, false]) assert.equal(evaluate(node.initializer.getText(), { recycleStores: () => ({ upcomingStore: { recording: () => on } }) })(), on);
});

// ------------------------------------------------------------------ begun before, finished after

test('a match and a bite that began before the switch went off are not counted when they finish after it is on again', () => inFolder(async directory => {
  const store = new RpsStore({ file: () => path.join(directory, 'rps.json'), now: () => 1_700_000_000_000 }); await store.load();
  const run = async (between: () => void) => {
    let now = 1_700_000_000_000, n = 0; const timers: { at: number; id: number; fn: () => void }[] = [], views: { id: string; round: number; accepting: boolean; userHand: unknown }[] = [];
    const host = new RpsHost({ store, character: () => ({ id: 'card-one', persona: 'P', parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' }) as never,
      visible: () => true, recording: () => true, localDate: () => '2026-11-03', publish: (view: unknown) => { if (view) views.push(view as never); }, mood: () => {}, chatBusy: () => false, quick: undefined, available: () => true,
      speechStyle: () => {}, clock: () => now, random: () => 0.4, voiceRandom: () => 0.4, nonce: () => `n${++n}`, createId: () => `id${++n}`,
      timers: { set: (fn: () => void, ms: number) => { timers.push({ at: now + ms, id: ++n, fn }); return n; }, clear: (id: unknown) => { const at = timers.findIndex(t => t.id === id); if (at >= 0) timers.splice(at, 1); } } } as never);
    const forward = (ms: number) => { const end = now + ms; for (;;) { timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0]!.at > end) break; const next = timers.shift()!; now = Math.max(now, next.at); next.fn(); } now = end; };
    host.chatTurn('r', '来玩猜拳吧'); host.chatDone('r', true); forward(800); assert.equal(host.active, true);
    between();
    for (let i = 0; i < 600 && host.active; i++) { const view = views.at(-1)!; if (view.accepting && view.userHand === null) host.throwHand({ gameId: view.id, round: view.round, hand: 'rock', source: 'click' }); forward(250); }
    assert.equal(host.active, false); host.dispose(); await store.flush();
    return store.games('card-one').length;
  };
  assert.equal(await run(() => {}), 1, 'an ordinary match counts');
  assert.equal(await run(() => { store.forget('card-one'); }), 0, 'turned off and on during it: neither the old ones nor this one');

  for (const between of [0, 1]) {
    let clears = 0, asks = 0, answer = (_raw: string) => {}, now = 1_000_000; const noted: string[] = [];
    const host = new FeedRecognitionHost({ store: { recognize: true, note: (_id: string, verdict: { name: string }) => { noted.push(verdict.name); return 0; }, fed: () => [], last: () => null, clears: () => clears },
      acceptedFood: () => ({ sessionId: 'bite-1', characterId: 'card-one', at: now, delta: null }), character: () => ({ id: 'card-one', persona: 'P', language: '' }), moodLabel: () => '', moodContext: () => '', moodPhase: () => 'idle',
      lift: () => {}, identity: () => 'same', shrink: () => ({ dataUrl: 'data:image/jpeg;base64,/9j/', width: 1, height: 1, bytes: 1 }), recognize: () => new Promise<string>(resolve => { asks++; answer = resolve; }), line: () => null,
      available: () => true, recording: () => true, free: () => true, publish: () => true, speechStyle: () => {}, archive: async () => {}, journal: () => {}, clock: () => now, timers: { set: () => 1, clear: () => {} }, createId: () => 'id' } as never);
    let asked = false; const accepted = host.accept(true, { sessionId: 'bite-1', image: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]) }).then(value => { asked = value; });
    await accepted; assert.equal(asked, true); await until(() => asks === 1);
    clears += between;
    answer('{"edible":true,"name":"桃子","category":"水果","liking":"爱吃","summary":"是桃子"}'); await turn(); await turn();
    assert.deepEqual(noted, between ? [] : ['桃子']); host.dispose?.(); now++;
  }
}));
