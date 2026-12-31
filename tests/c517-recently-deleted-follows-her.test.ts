// 「最近删除的」 follows the character on stage by itself (docs/claude/2026-12-11-deepseek-c517.md item 4): every place that has the list hands it
// window.desktop, and the list listens to the card broadcasts. The window's own copy of "who is on stage" may be a moment behind; it does not matter.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecycleBinView, RecycleSummary } from '../shared/foundation/recycle-bin';
import type { HerDayPageView } from '../shared/memory/her-day/page-view';
import { RecentlyDeleted, type RecentlyDeletedOptions, type RecycleRestoreResult } from '../src/foundation/recently-deleted';
import { HerDayPanel } from '../src/memory/HerDayPanel';

class Node {
  children: Node[] = []; textContent = ''; className = ''; id = ''; hidden = false; disabled = false; checked = false; open = false; type = ''; title = ''; value = ''; placeholder = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick: (() => void) | null = null;
  readonly classList = { toggle: () => undefined, add: () => undefined, remove: () => undefined };
  constructor(readonly tagName: string) {}
  append(...nodes: (Node | string)[]) { this.children.push(...nodes.map(node => { if (typeof node !== 'string') return node; const text = new Node('#text'); text.textContent = node; return text; })); }
  replaceChildren(...nodes: (Node | string)[]) { this.children = []; this.append(...nodes); }
  setAttribute() {} contains(): boolean { return false; } querySelectorAll(): Node[] { return []; }
}
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const settle = async () => { for (let step = 0; step < 12; step++) await new Promise(resolve => setImmediate(resolve)); };
async function withDom(run: () => Promise<void>): Promise<void> {
  const before = ['document', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  class Other {}
  for (const [name] of before) Object.defineProperty(globalThis, name, { configurable: true, value: name === 'document' ? { createElement: (tag: string) => new Node(tag), activeElement: null } : Other });
  try { await run(); } finally { for (const [name, old] of before) { if (old) Object.defineProperty(globalThis, name, old); else Reflect.deleteProperty(globalThis, name); } }
}

const entry = (id: string, characterId: string, part: RecycleSummary['part'] = 'her-day-entry'): RecycleSummary => ({ id, characterId, characterName: characterId === 'a' ? '阿澄' : '小桃', part, count: 1, label: '标签',
  deletedAt: Date.now() - 1000, expiresAt: Date.now() + 6 * 86_400_000 });
function desktop(entries: RecycleSummary[]) {
  const cards = new Set<(state: { activeId: string }) => void>(), restored: string[] = [];
  const bin: RecycleBinView = { days: 7, ready: true, entries };
  const held = { wait: null as Promise<void> | null };
  const api = { getRecycleBin: async () => bin, onRecycleBin: () => () => undefined,
    onCharacterCards: (listener: (state: { activeId: string }) => void) => { cards.add(listener); return () => { cards.delete(listener); }; },
    restoreRecycleEntry: async (id: string): Promise<RecycleRestoreResult> => { restored.push(id); await held.wait; return { view: bin, failed: false, replaced: false }; } };
  return { api, cards, restored, held, show: (activeId: string) => { for (const listener of cards) listener({ activeId }); } };
}
async function listOf(world: ReturnType<typeof desktop>, options: Partial<RecentlyDeletedOptions> = {}) {
  const root = new Node('div'), errors: string[] = [];
  const list = new RecentlyDeleted(root as unknown as HTMLElement, { api: world.api, kinds: ['her-day-entry', 'assistant-chat'], characterId: () => 'a', onError: message => errors.push(message), ...options });
  await list.init();
  return { list, root, errors, rows: () => listed(root), text: () => all(root).map(node => node.textContent).join('|') };
}
const listed = (root: Node) => all(root).filter(node => node.dataset.recycleEntry).map(node => node.dataset.recycleEntry);
const restoreButton = (root: Node) => all(root).find(node => node.dataset.recycle === 'restore')!;

test('another character comes on stage: the list is hers at once, though this place still names the one before; and back again', () => withDom(async () => {
  const world = desktop([entry('of-a', 'a'), entry('of-b', 'b')]), { rows, list, root } = await listOf(world);
  assert.deepEqual(rows(), ['of-a']);
  world.show('b');
  assert.deepEqual(rows(), ['of-b']);
  world.show('c');
  assert.deepEqual([rows(), root.hidden], [[], true], 'nothing of hers: the list is not there');
  world.show('a');
  assert.deepEqual(rows(), ['of-a']);
  list.dispose();
  assert.equal(world.cards.size, 0, 'it stops listening with the page');
}));

test('a 「找回」 button of the list before brings nothing back', () => withDom(async () => {
  const world = desktop([entry('of-a', 'a')]), { root } = await listOf(world), old = restoreButton(root);
  world.show('b');
  old.onclick!(); await settle();
  assert.deepEqual(world.restored, []);
}));

test('what was said about a 「找回」 stays with the character it was for', () => withDom(async () => {
  const world = desktop([entry('of-a', 'a')]), { root, text } = await listOf(world);
  restoreButton(root).onclick!(); await settle();
  assert.match(text(), /已经找回了/u);
  world.show('a');
  assert.match(text(), /已经找回了/u, 'a change of the cards with the same one on stage takes nothing away');
  world.show('b');
  assert.doesNotMatch(text(), /已经找回了/u);
  world.show('a');
  let go!: () => void; world.held.wait = new Promise<void>(resolve => { go = resolve; });
  restoreButton(root).onclick!(); await settle();
  world.show('b'); go(); await settle();
  assert.deepEqual([world.restored.length, /已经找回了/u.test(text())], [2, false], 'nor when the answer comes after she left');
}));

test('a 「找回」 that fails after she left is not reported on the next one\'s page', () => withDom(async () => {
  const world = desktop([entry('of-a', 'a')]), { root, errors } = await listOf(world);
  let fail!: (problem: Error) => void; world.held.wait = new Promise<void>((_resolve, reject) => { fail = reject; });
  restoreButton(root).onclick!(); await settle();
  world.show('b'); fail(Error('磁盘坏了')); await settle();
  assert.deepEqual(errors, []);
  world.show('a'); world.held.wait = null; world.api.restoreRecycleEntry = async () => { throw Error('磁盘坏了'); };
  restoreButton(root).onclick!(); await settle();
  assert.deepEqual(errors, ['磁盘坏了'], 'on her own page it is');
}));

test('the assistant\'s conversations belong to no character: the list stays as it is', () => withDom(async () => {
  const world = desktop([entry('of-claude', 'the-assistant', 'assistant-chat')]), { rows } = await listOf(world, { characterId: () => 'the-assistant', fixedOwner: true });
  world.show('b');
  assert.deepEqual([rows(), world.cards.size], [['of-claude'], 0]);
}));

test('「她的一天」 page: after a switch the list under it is the new one\'s', () => withDom(async () => {
  const world = desktop([entry('of-a', 'a'), entry('of-b', 'b', 'her-day-file')]);
  let current = 'a', rev = 0;
  const view = (characterId: string): HerDayPageView => ({ rev: ++rev, shown: true, limits: { entry: 400, name: 40, note: 200 }, page: { characterId, switch: { on: true, since: null }, recording: true, notRecording: [], files: [],
    today: { date: '2026-12-10', blocks: [], holes: [] }, days: [], earlier: { count: 0, shown: false, nearlyFull: false, unreadable: false }, world: null, worldStatus: { hasPage: false, triesToday: 0, triesPerDay: 3, generating: false } } });
  const root = new Node('div'), errors: string[] = [];
  new HerDayPanel(root as unknown as HTMLElement, { get: async id => view(id), change: async () => ({ ok: true, view: view(current) }), changed: () => () => undefined,
    characterChanged: callback => world.api.onCharacterCards(state => { if (state.activeId !== current) { current = state.activeId; callback(); } }), currentCharacterId: () => current,
    recycle: world.api, error: message => errors.push(message) });
  await settle();
  assert.deepEqual([listed(root), errors], [['of-a'], []]);
  world.show('b');
  assert.deepEqual(listed(root), ['of-b'], 'before the new page has even come');
  await settle();
  assert.deepEqual([listed(root), errors], [['of-b'], []]);
}));
