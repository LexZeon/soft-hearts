// Something brought back from the bin from outside a page (the internal channel's restore_memories or undo) shows on that page while it
// is open (2026-12-23 trial: 「她眼中的你」 restored through the channel still read 「她还没有写过这一页」 until the page was reopened).
// The bin's broadcast is what every such path sends; what is typed and not saved stays.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { RecentlyDeleted, type RecycleApi } from '../src/foundation/recently-deleted';
import type { RecycleBinView, RecycleEntryKind, RecycleSummary } from '../shared/foundation/recycle-bin';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = doc) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc: unknown = { createElement: (tag: string) => new El(tag, doc) };
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
const words = (root: El) => root.all().flatMap(node => [node.textContent, node.value]).join('|');

const entry = (id: string, part: RecycleEntryKind, characterId = 'a'): RecycleSummary =>
  ({ id, characterId, characterName: '小桃', part, count: 1, label: '', deletedAt: 1, expiresAt: Date.now() + 86_400_000 });
function bin(entries: RecycleSummary[]) {
  let view: RecycleBinView = { days: 7, entries, ready: true };
  const listeners = new Set<(v: RecycleBinView) => void>();
  const send = (next: RecycleSummary[]) => { view = { ...view, entries: next }; for (const listener of listeners) listener(structuredClone(view)); };
  const api = { getRecycleBin: async () => structuredClone(view),
    restoreRecycleEntry: async (id: string) => { send(view.entries.filter(e => e.id !== id)); return { view: structuredClone(view), failed: false, replaced: false }; },
    onRecycleBin: (listener: (v: RecycleBinView) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    onCharacterCards: () => () => undefined };
  return { api: api as unknown as RecycleApi, send };
}

test('a place reads again when one of its own entries leaves the bin from outside, and only then', async () => {
  const other = entry('x', 'text-memorial'), hers = entry('n', 'her-note'), someoneElses = entry('b', 'her-note', 'b');
  const b = bin([hers, other, someoneElses]);
  let restored = 0;
  const root = new El('div');
  const list = new RecentlyDeleted(root as unknown as HTMLElement, { api: b.api, kinds: ['her-note'], characterId: () => 'a', doc: doc as Document,
    onRestored: () => { restored++; }, onError: message => assert.fail(message) });
  await list.init();
  b.send([hers, other, someoneElses, entry('n2', 'her-note')]); // something deleted: nothing came back
  b.send([hers, someoneElses, entry('n2', 'her-note')]); // another place's kind left
  b.send([hers, entry('n2', 'her-note')]); // another character's left
  assert.equal(restored, 0);
  b.send([entry('n2', 'her-note')]); // the channel put hers back
  assert.equal(restored, 1);
  root.all().find(node => node.dataset.recycle === 'restore')!.onclick!(); // the place's own button: once, not twice
  await settle();
  assert.equal(restored, 2);
  list.dispose();
});

test('the open profile page shows her page and the nickname again after the channel restores them; what is typed stays', async () => {
  const b = bin([entry('n', 'her-note'), entry('k', 'nickname')]);
  let note: { text: string; writtenAt: number; editedByUser: boolean } | null = null, nickname: string | null = null;
  const profile = { scopeId: 'A', generation: 1, revision: 0, enabled: true, upcoming: [], diary: [],
    entries: [{ id: 'e1', kind: 'fact', text: '喜欢茶', source: { quote: '我喜欢茶' } }] };
  const api = { onUserProfileChanged: () => () => {}, getUserProfile: async () => structuredClone(profile),
    getRelationshipNickname: async () => nickname, setRelationshipNickname: async () => nickname,
    herNotePage: async () => ({ scopeId: 'A', note: note && { ...note }, maxChars: 3000 }) };
  const root = new El('section'); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button') as unknown as HTMLButtonElement,
    api as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => assert.fail(message), () => {}, b.api, () => 'a');
  panel.open(); await settle();
  assert.match(words(root), /她还没有写过这一页/);
  const box = () => root.all().filter(node => node.tag === 'textarea');
  box()[0]!.value = '喜欢茶和雨天'; box()[0]!.oninput!(); // typed, not saved
  note = { text: '找回来的那一页', writtenAt: 5, editedByUser: false }; nickname = '阿晴';
  b.send([]); await settle();
  assert.match(words(root), /找回来的那一页/);
  assert.match(words(root), /阿晴/);
  assert.doesNotMatch(words(root), /她还没有写过这一页/);
  assert.ok(box().some(node => node.value === '喜欢茶和雨天'), words(root));
  panel.dispose();
});

test('found back from outside while this place\'s own button is being answered: read once more when that button brought nothing', async () => {
  const b = bin([entry('n', 'her-note'), entry('m', 'her-note')]);
  let read = 0, refuse!: (why: Error) => void;
  const errors: string[] = [];
  const root = new El('div');
  const list = new RecentlyDeleted(root as unknown as HTMLElement, { api: { ...b.api, restoreRecycleEntry: () => new Promise((_, reject) => { refuse = reject; }) }, kinds: ['her-note'],
    characterId: () => 'a', doc: doc as Document, onRestored: () => { read++; }, onError: message => { errors.push(message); } });
  await list.init();
  root.all().find(node => node.dataset.recycle === 'restore')!.onclick!();
  b.send([entry('m', 'her-note')]); // the channel was first
  assert.equal(read, 0);
  refuse(new Error('回收站里没有这一项')); await settle();
  assert.deepEqual([read, errors.length], [1, 1]);
  list.dispose();
});

test('a restore that closes and reopens the same profile keeps every unsaved word; another character\'s page gets none of them', async () => {
  const b = bin([entry('d', 'diary-day')]);
  const profile = (scopeId: string, generation: number) => ({ scopeId, generation, revision: 0, enabled: true, upcoming: [], entries: [], diary: [],
    reviews: [{ kind: 'week', key: '2026-11-02', text: '那一周', writtenAt: 1 }] });
  let event!: (view: unknown) => void;
  const api = { onUserProfileChanged: (listener: typeof event) => { event = listener; return () => {}; }, getUserProfile: async () => profile('A', 1),
    editUserReview: async () => profile('A', 1), deleteUserReview: async () => profile('A', 1), getRelationshipNickname: async () => null, setRelationshipNickname: async () => null,
    getNicknameTable: async () => ({ herName: '小桃', herNicknames: [], userNickname: null }), addHerNickname: async () => [], removeHerNickname: async () => [] };
  const root = new El('section'); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button') as unknown as HTMLButtonElement,
    api as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => assert.fail(message), () => {}, b.api, () => 'a');
  panel.open(); await settle();
  const boxes = () => root.all().filter(node => node.tag === 'textarea' || (node.tag === 'input' && node.type === 'text'));
  root.all().find(node => node.textContent === '修改回顾')!.onclick!();
  const typed = ['改到一半的回顾', '阿晴晴', '小桃桃'];
  assert.equal(boxes().length, 3);
  boxes().forEach((box, index) => { box.value = typed[index]!; box.oninput!(); });
  event(null); b.send([]); event(profile('A', 2)); await settle(); // what the host does for a diary day (recycleSuspendsProfile)
  assert.deepEqual(boxes().map(box => box.value), typed);
  event(null); event(profile('B', 3)); await settle();
  for (const word of typed) assert.ok(!words(root).includes(word), word);
  event(null); event(profile('A', 4)); await settle();
  for (const word of typed) assert.ok(!words(root).includes(word), `${word}: dropped by the switch`);
  panel.dispose();
});

test('the open archive reads again when the bin changes; a margin note being edited stays until its edit is over', async () => {
  const { CharacterArchivePanel } = await import('../src/cards/CharacterArchive');
  let asked = 0;
  const item = { id: 'object-note:1', date: null, title: '', text: '批注', tag: 'note' };
  const panel = new CharacterArchivePanel(doc as Document, { onError: message => assert.fail(message), notes: { edit: async () => true, remove: async () => true },
    api: async () => { asked++; return { characterId: 'a', query: '', milestone: null, object: { name: '本子' }, sections: [{ kind: 'object', total: 1, items: [item], more: false }] } as never; } });
  const root = panel.element as unknown as El, press = (action: string) => root.all().find(node => node.dataset.archiveAction === action)!.onclick!();
  panel.refresh(); assert.equal(asked, 0, 'closed: nothing is read');
  await panel.open('a', '小桃'); panel.refresh(); await settle();
  assert.equal(asked, 2);
  press('note-edit'); root.all().find(node => node.tag === 'textarea')!.value = '改到一半';
  panel.refresh(); await settle();
  assert.equal(asked, 2); assert.match(words(root), /改到一半/);
  press('note-cancel'); await settle();
  assert.equal(asked, 3);
});

test('two things found back one right after the other: the moving memory shows both', async () => {
  const { MovingMemoryPanel } = await import('../src/memory/MovingMemoryPanel');
  const b = bin([entry('x', 'moving-memory'), entry('y', 'moving-memory')]);
  const answers: (() => void)[] = [];
  let kept = 0;
  const get = () => { const versions = Array.from({ length: kept }, (_, i) => ({ date: '2026-11-03', text: `第${i + 1}件`, why: null, chosenAt: i + 1, current: i === 0 }));
    return new Promise(resolve => answers.push(() => resolve({ active: true, versions }))); };
  const root = new El('section');
  new MovingMemoryPanel(root as unknown as HTMLElement, { get, remove: get, restore: get, recycle: b.api, currentCharacterId: () => 'a', error: (message: string) => assert.fail(message) } as unknown as ConstructorParameters<typeof MovingMemoryPanel>[1], doc as Document);
  answers.shift()!(); await settle();
  kept = 1; b.send([entry('y', 'moving-memory')]);
  kept = 2; b.send([]);
  for (let i = 0; i < 4; i++) { answers.shift()?.(); await settle(); }
  assert.match(words(root), /第2件/);
});

test('the small window has no recycle bin to hear from: its open profile page reads again when the host says its stores changed, not under a caret', async () => {
  let nickname: string | null = null, changed!: () => void, off = 0, reads = 0;
  const caret: { activeElement: unknown } = { activeElement: null };
  const root = Object.assign(new El('section', { createElement: (tag: string) => new El(tag), get activeElement() { return caret.activeElement; } }), { contains: () => true });
  root.hidden = true;
  const api = { onUserProfileChanged: () => () => {}, onMemoryChanged: (listener: () => void) => { changed = listener; return () => { off++; }; },
    getUserProfile: async () => ({ scopeId: 'A', generation: 1, revision: 0, enabled: true, upcoming: [], diary: [], entries: [] }),
    getRelationshipNickname: async () => { reads++; return nickname; }, setRelationshipNickname: async () => nickname };
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button') as unknown as HTMLButtonElement,
    api as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => assert.fail(message));
  await settle(); const before = reads;
  changed(); await settle();
  assert.equal(reads, before, 'closed: nothing is read');
  panel.open(); await settle();
  nickname = '阿晴'; caret.activeElement = { tagName: 'INPUT', type: 'text' };
  changed(); await settle();
  assert.doesNotMatch(words(root), /阿晴/);
  caret.activeElement = null; changed(); await settle();
  assert.match(words(root), /阿晴/);
  panel.dispose();
  assert.equal(off, 1);
});
