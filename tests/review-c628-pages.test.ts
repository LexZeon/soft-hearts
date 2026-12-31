// Review c628, findings 4 and 6 (docs/claude/2026-12-24-review-c628-pages.md): a 「找回」 answered after another character came on stage
// leaves her page alone and the first one reads again when she is back; an open profile page hears of what was noted, came back or went
// in the chat or another window, and keeps what is typed and not saved. Made-up data.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { RecentlyDeleted, type RecycleApi, type RecycleRestoreResult } from '../src/foundation/recently-deleted';
import { createNicknameRoute } from '../electron/memory/relationship/nickname-route';
import type { RecycleBinView, RecycleSummary } from '../shared/foundation/recycle-bin';
import { wiringDeclaration, wiringHandler } from './helpers/wiring-source';
import ts from 'typescript';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = doc) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  get tagName() { return this.tag.toUpperCase(); }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
  contains(node: El) { return this.all().includes(node); }
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc: { createElement(tag: string): El; activeElement: El | null } = { createElement: tag => new El(tag, doc), activeElement: null };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
const words = (root: El) => root.all().flatMap(node => [node.textContent, node.value]).join('|');
const entry = (id: string, characterId = 'a', part: RecycleSummary['part'] = 'her-note'): RecycleSummary =>
  ({ id, characterId, characterName: characterId.toUpperCase(), part, count: 1, label: '', deletedAt: 1, expiresAt: Date.now() + 86_400_000 });

// ---------------------------------------------------------------- 4: a 「找回」 answered after the character changed

async function place(entries: RecycleSummary[]) {
  let view: RecycleBinView = { days: 7, ready: true, entries };
  const heard = new Set<(v: RecycleBinView) => void>();
  let cards: (state: { activeId: string }) => void = () => {};
  let answer!: (value: RecycleRestoreResult) => void, refuse!: (why: Error) => void;
  const api = { getRecycleBin: async () => view,
    restoreRecycleEntry: () => new Promise<RecycleRestoreResult>((resolve, reject) => { answer = resolve; refuse = reject; }),
    onRecycleBin: (listener: (v: RecycleBinView) => void) => { heard.add(listener); return () => { heard.delete(listener); }; },
    onCharacterCards: (listener: typeof cards) => { cards = listener; return () => {}; } } as unknown as RecycleApi;
  const log: string[] = [], errors: string[] = [], root = new El('div');
  let shown = 'a';
  const list = new RecentlyDeleted(root as unknown as HTMLElement, { api, kinds: ['her-note'], characterId: () => shown, doc: doc as unknown as Document,
    onRestored: () => { log.push(`pressed:${shown}`); }, onReturned: () => { log.push(`returned:${shown}`); }, onError: message => { errors.push(message); } });
  await list.init();
  const send = (next: RecycleSummary[]) => { view = { ...view, entries: next }; for (const listener of heard) listener(view); };
  return { log, errors, root, list, send, note: () => words(root),
    press: async () => { root.all().find(node => node.dataset.recycle === 'restore')!.onclick!(); await settle(); },
    stage: (id: string) => { shown = id; cards({ activeId: id }); },
    done: async (failed = false) => { answer({ view, failed, replaced: false }); await settle(); },
    thrown: async () => { refuse(Error('disk')); await settle(); } };
}

for (const how of ['done', 'partly', 'thrown'] as const) test(`a restore answered (${how}) after another character came: her page is left alone, and the first one reads again when she is back`, async () => {
  const w = await place([entry('e1'), entry('b1', 'b')]);
  await w.press(); w.stage('b');
  if (how === 'thrown') await w.thrown(); else await w.done(how === 'partly');
  assert.deepEqual(w.log, [], 'nothing of B\'s page is read again or cleared');
  assert.doesNotMatch(w.note(), /找回了|没能找回/u);
  assert.deepEqual(w.errors, []);
  w.stage('c'); assert.deepEqual(w.log, []);
  w.stage('a'); assert.deepEqual(w.log, ['returned:a'], 'what came back for her shows, what is typed stays');
  w.stage('b'); w.stage('a'); assert.equal(w.log.length, 1, 'once');
  w.list.dispose();
});

test('switched away and back before the answer: read as something that came back, the new selection stays', async () => {
  const w = await place([entry('e1')]);
  await w.press(); w.stage('b'); w.stage('a'); await w.done();
  assert.deepEqual(w.log, ['returned:a']);
  w.list.dispose();
});

test('without a switch the button still does what it did', async () => {
  const w = await place([entry('e1')]);
  await w.press(); w.stage('a'); await w.done();
  assert.deepEqual(w.log, ['pressed:a']);
  w.list.dispose();
});

test('something of the second character came back from outside while the first one\'s button waited: her page reads, then and only then', async () => {
  const w = await place([entry('e1'), entry('b1', 'b')]);
  await w.press(); w.stage('b');
  w.send([entry('e1')]); // B's went back into place, through another window
  await w.thrown();
  assert.deepEqual(w.log, ['returned:b']);
  w.list.dispose();
});

// ---------------------------------------------------------------- 6: the open profile page hears of it

function profilePage(recycle: boolean) {
  let changed: () => void = () => {};
  const data = { upcoming: [] as unknown[], nickname: null as string | null, names: [] as string[] };
  const view = () => ({ scopeId: 'A', generation: 1, revision: 0, enabled: true, upcoming: data.upcoming, diary: [],
    entries: [{ id: 'e1', kind: 'fact', text: '喜欢茶', source: { quote: '我喜欢茶' } }] });
  const api = { onUserProfileChanged: () => () => {}, onMemoryChanged: (listener: () => void) => { changed = listener; return () => {}; },
    getUserProfile: async () => structuredClone(view()), getRelationshipNickname: async () => data.nickname, setRelationshipNickname: async () => data.nickname,
    getNicknameTable: async () => ({ herName: '小桃', herNicknames: [...data.names], userNickname: data.nickname }), addHerNickname: async () => data.names, removeHerNickname: async () => data.names };
  const bin = { getRecycleBin: async () => ({ days: 7, ready: true, entries: [] }), restoreRecycleEntry: async () => { throw Error('unused'); },
    onRecycleBin: () => () => {}, onCharacterCards: () => () => {} } as unknown as RecycleApi;
  const root = new El('section'); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button') as unknown as HTMLButtonElement,
    api as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => assert.fail(message), () => {}, recycle ? bin : undefined, () => 'a');
  return { root, panel, data, changed: async () => { changed(); await settle(); } };
}
const plan = { id: 'p1', what: '考驾照', said: '明天', dueAt: Date.now() + 60_000, state: 'waiting' };

for (const recycle of [true, false]) test(`the open profile page (${recycle ? 'control' : 'small'} window) shows a plan, a nickname and a removed name as the host has them now; what is typed stays`, async () => {
  const w = profilePage(recycle);
  w.data.names = ['桃桃'];
  w.panel.open(); await settle();
  assert.match(words(w.root), /桃桃/);
  const box = w.root.all().find(node => node.tag === 'textarea')!;
  box.value = '喜欢茶和雨天'; box.oninput!(); // typed, not saved, the caret gone elsewhere
  w.data.upcoming = [plan]; w.data.nickname = '阿晴'; w.data.names = [];
  await w.changed();
  assert.match(words(w.root), /考驾照/);
  assert.match(words(w.root), /阿晴/);
  assert.doesNotMatch(words(w.root), /桃桃/);
  assert.ok(w.root.all().some(node => node.tag === 'textarea' && node.value === '喜欢茶和雨天'));
  w.panel.dispose();
});

test('a page opened after something came back shows it (nothing was said to the page about it)', async () => {
  const w = profilePage(true);
  await settle();
  w.data.upcoming = [plan];
  await w.changed(); // closed: not read
  w.panel.open(); await settle();
  assert.match(words(w.root), /考驾照/);
  w.panel.dispose();
});

// ---------------------------------------------------------------- 6: the host says so

/** Runs one wiring declaration with these names; every other name it reads is an inert stand-in. */
function wired(code: string, env: Record<string, unknown>): any {
  const stub: any = new Proxy(function () {}, { get: (_t, key) => key === 'then' || typeof key === 'symbol' ? undefined : stub, apply: () => stub, construct: () => stub });
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const name = /function (\w+)/u.exec(js)![1]!;
  const scope = new Proxy(env, { has: (_t, key) => typeof key === 'string' && (key in env || !(key in globalThis) && key !== name), get: (t, key) => typeof key === 'string' ? key in t ? t[key] : stub : undefined });
  return new Function('scope', `with (scope) { ${js}\nreturn ${name}; }`)(scope);
}

test('after anything leaves or comes back through the bin, every window is told', () => {
  let ports: { changed?(kind: string, id: string): void } = {};
  const told: unknown[] = [];
  wired(wiringDeclaration('startRecycleBin'), { createRecycleHost: (given: typeof ports) => { ports = given; return {}; }, broadcast: (channel: string) => { told.push(channel); },
    MemoryRecycleBin: class { load() { return Promise.resolve(); } }, setInterval: () => ({}) })();
  assert.ok(ports.changed, 'the bin host is given a way to say so');
  ports.changed!('her-nickname', 'a');
  assert.deepEqual(told, ['desk:memory-changed']);
});

test('a deleted character: what she was worried about for you goes with her, and only then', () => {
  let ports: { gone?(kind: string, id: string): void } = {};
  const left: string[] = [];
  wired(wiringDeclaration('startRecycleBin'), { createRecycleHost: (given: typeof ports) => { ports = given; return {}; }, needs: { store: { directory: '.' }, companion: { mood: { worry: { forget: (id: string) => { left.push(id); } } } } },
    binChangedReading: (kind: string, id: string) => { left.push(`${kind} ${id}`); }, MemoryRecycleBin: class { load() { return Promise.resolve(); } }, setInterval: () => ({}) })();
  ports.gone!('chat', 'a'); ports.gone!('character', 'b');
  assert.deepEqual(left, ['chat a', 'b', 'character b']);
});

test('a name saved or added by hand, and one noticed in the chat, are told to every window', async () => {
  const told: string[] = [];
  const env = { companion: { mood: { get: () => ({ characterId: 'a' }) }, relationship: { ensure: async () => {}, setNickname: async (_id: string, value: string) => value,
    addHerNickname: async () => 'saved', herNicknames: () => ['桃桃'] } }, assertShownPage: () => {}, broadcast: (channel: string) => { told.push(channel); } };
  for (const [name, value] of [['setRelationshipNickname', '阿晴'], ['addHerNickname', '桃桃']] as const) {
    const code = ts.transpileModule(`const run = ${wiringHandler(name)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const run = new Function(...Object.keys(env), `${code}\nreturn run;`)(...Object.values(env)) as (value: string, page: string) => Promise<unknown>;
    await run(value, 'page');
  }
  assert.deepEqual(told, ['desk:memory-changed', 'desk:memory-changed']);
  for (const [outcome, times] of [['saved', 2], ['changed', 2], ['same', 0], ['invalid', 0]] as const) {
    let said = 0;
    createNicknameRoute({ verdict: async () => ({ kind: 'called', name: '桃桃' }) as never, changed: () => { said++; },
      relationship: { noteUserNickname: async () => outcome, noteHerNickname: async () => outcome } })('r', 'a', '桃桃早');
    await settle();
    assert.equal(said, times, outcome);
  }
});

test('the chat\'s nickname route is wired to tell the windows', () => {
  assert.match(wiringDeclaration('startCompanion'), /createNicknameRoute\(\{[^\n]*changed: \(\) => broadcast\('desk:memory-changed', undefined\)/u);
});

// ---------------------------------------------------------------- found while reviewing that fix

test('two characters each got something back from outside while one button waited: both pages read again', async () => {
  const w = await place([entry('e1'), entry('a2'), entry('b1', 'b')]);
  await w.press(); w.stage('b');
  w.send([entry('e1'), entry('a2')]); // B's went back
  w.stage('a');
  w.send([entry('e1')]); // then one of A's, the button still waiting
  await w.thrown();
  assert.deepEqual(w.log, ['returned:a']);
  w.stage('b');
  assert.deepEqual(w.log, ['returned:a', 'returned:b']);
  w.list.dispose();
});

test('a chat turn under the open control window page does not fold what was opened or take back a question being asked', async () => {
  let changed: () => void = () => {};
  const api = { onUserProfileChanged: () => () => {}, onMemoryChanged: (listener: () => void) => { changed = listener; return () => {}; },
    getUserProfile: async () => ({ scopeId: 'A', generation: 1, revision: 0, enabled: true, upcoming: [], diary: [], entries: [{ id: 'e1', kind: 'fact', text: '喜欢茶', source: { quote: '我喜欢茶' } }] }),
    herAlarms: async () => ({ on: false, items: [] }), getCharacterArchive: async () => ({ milestone: { name: '这一单', notYet: '还没签收', reached: '已签收', done: true, date: '2026-11-23' } }) };
  const root = new El('section'); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button') as unknown as HTMLButtonElement,
    api as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => assert.fail(message), () => {}, undefined, () => 'a');
  panel.open(); await settle();
  const details = () => root.all().find(node => node.tag === 'details') as El & { open: boolean; ontoggle?: () => void };
  const press = (text: string) => root.all().find(node => node.tag === 'button' && node.textContent === text)!.onclick!();
  details().open = true; details().ontoggle?.();
  press('清除');
  assert.match(words(root), /确定清除/u);
  changed(); await settle();
  assert.equal(details().open, true, 'the source stays open');
  assert.match(words(root), /确定清除/u, 'still asking');
  panel.close(); panel.open(); await settle();
  assert.doesNotMatch(words(root), /确定清除/u, 'closing the page drops the question, as before');
  panel.dispose();
});
