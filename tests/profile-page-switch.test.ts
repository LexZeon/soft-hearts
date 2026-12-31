// The profile page's other sections keep the rule of 「她眼中的你」 (review c625): what one character's page asked, showed, had typed into it or was
// asked to confirm never turns up on the next one's, however late the answer. The real page, every question to the host held open. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The profile page imports its stylesheet (Vite bundles it): an empty module here, so the real page runs.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = null) {}
  append(...nodes: (El | string)[]) { this.children.push(...nodes.filter((node): node is El => typeof node !== 'string')); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc = { createElement: (tag: string) => new El(tag, doc) } as unknown as Document;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const profile = (scopeId: string, generation: number) => ({ scopeId, generation, revision: 0, enabled: true, entries: [], diary: [], upcoming: [] });
const table = (name: string) => ({ herName: name, herNicknames: [`${name}名`], userNickname: null });
const alarms = (name: string) => ({ on: true, items: [{ id: `${name}1`, when: '', note: `${name}的心事` }] });
/** 暗号 rides on the alarms' call with its own action (src/memory/SecretSignalsSection.ts). */
const signals = (name: string) => ({ secretSignals: { on: true, items: [{ id: `${name}2`, input: 'tap2', means: `${name}的暗号`, say: '好', at: 1, used: 0 }] } });
/** 状态原话 (I-309) rides on it too (src/memory/SaidWordsSection.ts). */
const saidWords = (name: string) => ({ saidWords: { on: true, items: [{ id: `${name}3`, at: 1, words: `${name}说过的话` }] } });
const milestone = (name: string) => ({ milestone: { name: `${name}单`, notYet: '还没签收', reached: '已签收', done: true, date: null } });

interface Held { what: string; for: string; args: readonly unknown[]; answer(value: unknown): Promise<void>; fail(message: string): Promise<void> }
/** The page on A, opened; `asked` holds every question, each tagged with who was on stage when it was put. */
async function page() {
  const asked: Held[] = [], errors: string[] = [], at = { id: 'a', generation: 1 };
  const held = (what: string) => (...args: unknown[]) => new Promise((resolve, reject) => {
    asked.push({ what, for: at.id, args, answer: async value => { resolve(value); await turn(); }, fail: async message => { reject(Error(message)); await turn(); } });
  });
  let event!: (view: unknown) => void;
  const root = new El('section', doc); root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement, {
    getUserProfile: async () => profile('a', 1), onUserProfileChanged: (fn: (view: unknown) => void) => { event = fn; return () => {}; },
    getRelationshipNickname: held('nickname'), setRelationshipNickname: held('save'), getNicknameTable: held('table'), addHerNickname: held('add'),
    removeHerNickname: held('remove'), herAlarms: (request: { action?: string }) => held(request?.action === 'secret-signals' ? 'signals' : request?.action === 'said-words' ? 'said' : 'alarms')(request), getCharacterArchive: held('milestone'),
  } as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => { errors.push(message); }, () => {},
    { getRecycleBin: async () => ({ days: 7, ready: true, entries: [] }), onRecycleBin: () => () => {}, onCharacterCards: () => () => {},
      restoreRecycleEntry: async () => { throw Error('unused'); } }, () => at.id);
  await turn(); panel.open(); await turn();
  const nodes = () => root.all();
  const words = () => nodes().flatMap(node => [node.textContent, node.value]).join('|');
  const button = (text: string) => nodes().find(node => node.tag === 'button' && node.textContent === text) ?? null;
  const boxes = () => nodes().filter(node => node.tag === 'input' && node.type === 'text');
  const press = (text: string) => { const found = button(text); assert.ok(found && !found.disabled, text); found.onclick!(); };
  const type = (index: number, text: string) => { const box = boxes()[index]!; box.value = text; box.oninput!(); };
  /** The newest question of a kind. */
  const last = (what: string) => asked.filter(q => q.what === what).at(-1)!;
  const answerAll = async (name: string) => {
    await last('nickname').answer(`叫${name}`); await last('table').answer(table(name)); await last('alarms').answer(alarms(name)); await last('milestone').answer(milestone(name)); await last('signals').answer(signals(name)); await last('said').answer(saidWords(name));
  };
  /** A switch as the app does it: the page is invalidated, then the next character's arrives (`shown` null: hers cannot be read). */
  const go = async (shown: string | null, id = shown!) => { event(null); at.id = id; event(shown === null ? { scopeId: id, unreadable: true } : profile(id, ++at.generation)); await turn(); };
  return { panel, asked, errors, words, button, boxes, press, type, last, answerAll, go };
}
type Page = Awaited<ReturnType<typeof page>>;

test('answers about the one before are not shown, whichever section asked and however late they come', async () => {
  const w = await page(), old = [w.last('nickname'), w.last('table'), w.last('alarms'), w.last('milestone'), w.last('signals'), w.last('said')];
  await w.go('b');
  assert.deepEqual(['nickname', 'table', 'alarms', 'milestone', 'signals', 'said'].map(what => w.last(what).for), ['b', 'b', 'b', 'b', 'b', 'b'], 'every section asks again, also with a read still under way');
  await w.answerAll('乙');
  await old[0]!.answer('叫甲'); await old[1]!.answer(table('甲')); await old[2]!.answer(alarms('甲')); await old[3]!.answer(milestone('甲')); await old[4]!.answer(signals('甲')); await old[5]!.answer(saidWords('甲'));
  assert.match(w.words(), /乙名/); assert.match(w.words(), /乙的心事/); assert.match(w.words(), /乙单/); assert.match(w.words(), /乙的暗号/); assert.match(w.words(), /乙说过的话/);
  assert.doesNotMatch(w.words(), /甲/);
  // Nor kept out of sight: the next thing pressed redraws each section from what it holds.
  w.press('清除'); w.press('取消'); await turn();
  assert.doesNotMatch(w.words(), /甲/);
  w.panel.dispose();
});

test('a switch takes away at once what was on screen, typed and not saved, and asked for confirmation', async () => {
  const w = await page();
  await w.answerAll('甲');
  w.type(0, '给甲的'); w.type(1, '只给甲'); w.press('清除'); assert.ok(w.button('确定'));
  await w.go('b');
  assert.doesNotMatch(w.words(), /甲/, 'nothing of the one before while hers is still being read');
  assert.equal(w.button('确定'), null); assert.equal(w.button('取消'), null, 'no alarm of the one before to cancel');
  await w.answerAll('乙');
  assert.deepEqual(w.boxes().map(box => box.value), ['叫乙', '']);
  w.press('加上'); await turn();
  assert.equal(w.asked.filter(q => q.what === 'add').length, 0);
  assert.equal(w.button('确定'), null, 'the question was about the one before');
  w.panel.dispose();
});

test('what was under way for the one before and fails is not reported on the next page, and locks nothing there', async () => {
  const starts: [string, boolean, (w: Page) => void][] = [
    ['save', true, w => { w.type(0, '阿甲'); w.press('保存称呼'); }], ['add', true, w => { w.type(1, '阿甲'); w.press('加上'); }],
    ['remove', true, w => w.press('删除')], ['alarms', true, w => w.press('取消')], ['signals', true, w => w.press('忘掉这个')], ['said', true, w => w.press('划掉')],
    ['milestone', false, () => {}], ['table', false, () => {}], ['nickname', false, () => {}], ['alarms', false, () => {}], ['signals', false, () => {}], ['said', false, () => {}]];
  for (const [what, read, start] of starts) {
    const w = await page();
    if (read) await w.answerAll('甲');
    start(w);
    const under = w.last(what);
    await w.go('b'); await w.answerAll('乙');
    await under.fail('磁盘坏了');
    assert.deepEqual(w.errors, [], what);
    assert.doesNotMatch(w.words(), /操作没有完成|磁盘坏了|甲/, what);
    assert.equal(w.button('加上')!.disabled, false, what); assert.equal(w.button('取消')!.disabled, false, what);
    w.panel.dispose();
  }
});

test('from one whose profile cannot be read to another: nothing of the first stays, and what is changed says whose page it was changed on', async () => {
  const w = await page();
  await w.go(null, 'c'); await w.answerAll('丙');
  w.type(0, '阿丙'); w.press('保存称呼'); w.type(1, '小丙'); w.press('加上'); w.press('取消'); w.press('清除'); w.press('确定'); await turn();
  assert.deepEqual(w.last('save').args, ['阿丙', 'c']); assert.deepEqual(w.last('add').args, ['小丙', 'c']);
  assert.deepEqual(w.asked.filter(q => q.what === 'alarms').map(q => (q.args[0] as { page?: string }).page).filter(page => page !== undefined), ['c', 'c'], 'an alarm cancelled and the milestone cleared');
  w.press('忘掉这个'); assert.equal((w.last('signals').args[0] as { page?: string }).page, 'c', 'a signal forgotten says whose page too');
  for (const what of ['save', 'add']) await w.last(what).fail('磁盘坏了');
  w.type(0, '给丙的');
  await w.go(null, 'd');
  assert.doesNotMatch(w.words(), /丙/); assert.equal(w.button('确定'), null);
  assert.deepEqual(['nickname', 'table', 'alarms', 'milestone', 'signals'].map(what => w.last(what).for), ['d', 'd', 'd', 'd', 'd']);
  await w.answerAll('丁');
  assert.match(w.words(), /丁名/); assert.deepEqual(w.boxes().map(box => box.value), ['叫丁', '']);
  w.panel.dispose();
});
