// 「她眼中的你」 (c623): one character's page is never shown, typed into or written under another, whatever the order of a save, a deletion, a
// read, an error and a switch. The window's part alone first, then in the profile page it stands in. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { HerNoteSection } from '../src/memory/HerNoteSection';
import type { HerNotePageRequest, HerNotePageView } from '../shared/memory/her-note';

// The profile page imports its stylesheet (Vite bundles it): an empty module here, so the real page runs.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { UserProfilePanel } = await import('../src/memory/UserProfilePanel');

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; disabled = false; hidden = false; checked = false; type = ''; rows = 0; maxLength = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; onclick?: () => void; oninput?: () => void; onchange?: () => void;
  constructor(readonly tag: string, readonly ownerDocument: unknown = null) {}
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
  all(): El[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
const doc = { createElement: (tag: string) => new El(tag, doc) } as unknown as Document;
const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const page = (scopeId: string, text: string, writtenAt = 1, outcome?: HerNotePageView['outcome']): HerNotePageView =>
  ({ scopeId, note: { text, writtenAt, editedByUser: false }, maxChars: 3000, ...(outcome ? { outcome } : {}) });

/** What a person sees and does there; every question to the host stays open until the test answers it. */
function look(root: El) {
  const box = () => root.all().find(node => node.tag === 'textarea') ?? null;
  const button = (text: string) => root.all().find(node => node.tag === 'button' && node.textContent === text) ?? null;
  return { box, button, words: () => root.all().flatMap(node => [node.textContent, node.value]).join('|'),
    type: (text: string) => { const at = box()!; at.value = text; at.oninput!(); }, press: (text: string) => { const b = button(text)!; assert.equal(b.disabled, false, text); b.onclick!(); } };
}
interface Asked { request: HerNotePageRequest; answer(view: HerNotePageView): Promise<void>; fail(message: string): Promise<void> }
function host() {
  const asked: Asked[] = [];
  const call = (request: HerNotePageRequest) => new Promise<HerNotePageView>((resolve, reject) => {
    asked.push({ request, answer: async view => { resolve(view); await turn(); }, fail: async message => { reject(Error(message)); await turn(); } });
  });
  return { asked, call, last: () => asked.at(-1)! };
}
function section() {
  const h = host(), errors: string[] = [], s = new HerNoteSection(doc, h.call, message => { errors.push(message); });
  const go = (scopeId: string | null) => { if (s.follow(scopeId)) void s.read(); return h.last(); };
  return { ...h, ...look(s.element as unknown as El), s, errors, go };
}

test('a save under way, then a switch: his page is gone at once, and nothing typed for B reaches A', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.type('A 的草稿'); w.press('保存这一页');
  const save = w.last();
  assert.deepEqual(save.request, { action: 'save', scopeId: 'a', writtenAt: 1, text: 'A 的草稿' });
  const readB = w.go('b');
  assert.equal(w.box(), null, 'nothing of A under B, and no box to type in before B is read');
  await save.answer(page('a', 'A 的草稿', 2, 'saved'));
  assert.doesNotMatch(w.words(), /A 的/, 'the late answer of the save shows nothing');
  assert.doesNotMatch(w.words(), /已保存/);
  await readB.answer(page('b', 'B 的页', 7));
  assert.equal(w.box()!.value, 'B 的页');
  w.type('给 B 写的');
  await w.go('a').answer(page('a', 'A 的草稿', 2));
  assert.equal(w.box()!.value, 'A 的草稿', 'what was saved, and nothing of B');
  await w.go('b').answer(page('b', 'B 的页', 7));
  assert.equal(w.box()!.value, '给 B 写的', 'B kept its own unsaved change');
});

test('a read under way, then a switch: the late page is dropped, and a page of somebody else than asked for is never shown', async () => {
  const w = section(), readA = w.go('a'), readB = w.go('b');
  await readA.answer(page('a', 'A 的页'));
  assert.doesNotMatch(w.words(), /A 的页/);
  // The host can already be with the next one when it answers: that page waits for the profile page to follow.
  await readB.answer(page('c', 'C 的页'));
  assert.equal(w.box(), null); assert.doesNotMatch(w.words(), /C 的页/);
  await w.go('c').answer(page('c', 'C 的页'));
  assert.equal(w.box()!.value, 'C 的页');
  w.go(null);
  assert.equal(w.box(), null, 'no profile open: nothing');
});

test('there and back quickly while a save is under way: the page is locked until the save is answered, then read again', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.type('A 的草稿'); w.press('保存这一页');
  const save = w.last(), readB = w.go('b'), asked = w.asked.length;
  w.go('a');
  assert.equal(w.asked.length, asked, 'A is read only after its save');
  assert.equal(w.box(), null, 'nothing to type into meanwhile');
  await readB.answer(page('b', 'B 的页'));
  assert.doesNotMatch(w.words(), /B 的页/);
  await save.answer(page('a', 'A 的草稿', 2, 'saved'));
  assert.equal(w.box()!.value, 'A 的草稿');
  assert.equal(w.asked.length, asked + 1);
  await w.last().answer(page('a', 'A 的草稿', 2));
  assert.match(w.words(), /已保存/);
});

test('a deletion under way, then a switch: B is not asked to be deleted, and keeps its page', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.press('删除这一页');
  const readB = w.go('b'); await readB.answer(page('b', 'B 的页', 7));
  assert.equal(w.button('确认删除这一页'), null, 'the question was about A');
  await w.go('a').answer(page('a', 'A 的页'));
  w.press('删除这一页'); w.press('确认删除这一页');
  const gone = w.last();
  assert.deepEqual(gone.request, { action: 'delete', scopeId: 'a', writtenAt: 1 });
  await w.go('b').answer(page('b', 'B 的页', 7));
  w.type('给 B 写的');
  await gone.answer({ scopeId: 'a', note: null, maxChars: 3000, outcome: 'deleted' });
  assert.equal(w.box()!.value, '给 B 写的');
});

test('an answer that did nothing, or an error, arriving late: A keeps its draft, B is told so in words only', async () => {
  for (const [name, late] of [['stale', (a: Asked) => a.answer(page('b', 'B 的页', 7, 'stale'))], ['her new page', (a: Asked) => a.answer(page('a', '她重写的', 3, 'stale'))], ['error', (a: Asked) => a.fail('磁盘满了')]] as const) {
    const w = section();
    await w.go('a').answer(page('a', 'A 的页'));
    w.type('A 的草稿'); w.press('保存这一页');
    const save = w.last();
    await w.go('b').answer(page('b', 'B 的页', 7));
    await late(save);
    assert.equal(w.box()!.value, 'B 的页', name); assert.equal(w.box()!.disabled, false, name);
    assert.doesNotMatch(w.words(), /A 的|她重写的/, name);
    assert.match(w.words(), /换了角色，刚才的改动没有保存/, name);
    assert.deepEqual(w.errors, name === 'error' ? ['磁盘满了'] : [], name);
    await w.go('a').answer(page('a', 'A 的页'));
    assert.equal(w.box()!.value, 'A 的草稿', name);
    assert.doesNotMatch(w.words(), /换了角色/, name);
  }
});

test('the host switched first: its answer names B while the page is still A; the word about the change is said once B is there', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.type('A 的草稿'); w.press('保存这一页');
  await w.last().answer(page('b', 'B 的页', 7, 'stale'));
  assert.doesNotMatch(w.words(), /B 的页/);
  assert.equal(w.box()!.value, 'A 的草稿');
  w.go(null);
  await w.go('b').answer(page('b', 'B 的页', 7));
  assert.match(w.words(), /换了角色，刚才的改动没有保存/);
  assert.equal(w.box()!.value, 'B 的页');
});

test('saved without a change made, and overtaken: no word of a change that waits in the box, for there is none', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.press('保存这一页');
  const save = w.last();
  await w.go('b').answer(page('b', 'B 的页', 7)); await save.answer(page('b', 'B 的页', 7, 'stale'));
  assert.doesNotMatch(w.words(), /换了角色/);
  w.press('保存这一页'); await w.last().answer(page('b', '她重写的', 8, 'stale'));
  assert.match(w.words(), /下面是新的/); assert.doesNotMatch(w.words(), /它还在框里/);
  // A change that was told of and then dropped by the user is not told of again on the next page.
  w.type('给 B 写的'); w.press('保存这一页'); await w.last().answer(page('a', 'A 的页', 1, 'stale'));
  assert.match(w.words(), /换了角色，刚才的改动没有保存/);
  void w.s.read(); await w.last().answer(page('b', '她又重写的', 9)); w.press('丢掉我的改动，看她的');
  await w.go('a').answer(page('a', 'A 的页'));
  assert.doesNotMatch(w.words(), /换了角色/);
});

test('a save that fails after it overtook a read asks for the page again: 「允许记录」 went off, and the cleared page does not stay on screen', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  void w.s.read(); const overtaken = w.last();
  w.type('A 的草稿'); w.press('保存这一页');
  const save = w.last();
  await overtaken.answer({ scopeId: 'a', note: null, maxChars: 3000 });
  await save.fail('「允许记录」关着，这一页没有保存。');
  assert.equal(w.last().request.action, 'read'); await w.last().answer({ scopeId: 'a', note: null, maxChars: 3000 });
  assert.equal(w.box(), null); assert.doesNotMatch(w.words(), /A 的/);
  assert.deepEqual(w.errors, ['「允许记录」关着，这一页没有保存。']);
});

test('closed for good meanwhile: a late answer changes nothing and throws nothing', async () => {
  const w = section();
  await w.go('a').answer(page('a', 'A 的页'));
  w.press('保存这一页');
  const save = w.last(), before = w.words();
  w.s.dispose();
  await save.fail('晚了'); await w.s.read();
  assert.equal(w.words(), before); assert.deepEqual(w.errors, []);
});

// ---- in the profile page: it says whose page it is, also when it was closed while the character changed ----

const profile = (scopeId: string, generation: number) => ({ scopeId, generation, revision: 0, enabled: true, entries: [], diary: [], upcoming: [] });

test('in the profile page: a switch takes her page away in the same moment, open or closed', async () => {
  const h = host(); let event!: (view: unknown) => void;
  const root = new El('section', doc), errors: string[] = []; root.hidden = true;
  const panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement, {
    getUserProfile: async () => profile('a', 1), onUserProfileChanged: (fn: (view: unknown) => void) => { event = fn; return () => {}; }, herNotePage: h.call,
  } as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => { errors.push(message); });
  const w = look(root), notes = () => w.words();
  await turn();
  assert.equal(h.asked.length, 0, 'closed: nothing is read');
  panel.open(); await h.last().answer(page('a', 'A 的页'));
  assert.equal(w.box()!.value, 'A 的页');
  event(profile('b', 2));
  assert.equal(w.box(), null); assert.doesNotMatch(notes(), /A 的页/);
  assert.equal(h.asked.length, 2, 'asked once for B');
  await h.last().answer(page('b', 'B 的页', 7));
  assert.equal(w.box()!.value, 'B 的页');
  // The same character again (「允许记录」 was changed): the page is read again.
  event(profile('b', 3)); assert.equal(h.asked.length, 3); await h.last().answer({ scopeId: 'b', note: null, maxChars: 3000 });
  assert.equal(w.box(), null);
  event(profile('b', 4)); await h.last().answer(page('b', 'B 的页', 7));
  // Closed while the character changes: opened again it starts from nothing, not from the page it had.
  panel.close(); event(null); event(profile('a', 5));
  const asked = h.asked.length;
  panel.open();
  assert.equal(w.box(), null); assert.doesNotMatch(notes(), /B 的页/);
  assert.equal(h.asked.length, asked + 1);
  await h.last().answer(page('a', 'A 的页'));
  assert.equal(w.box()!.value, 'A 的页');
  assert.deepEqual(errors, []);
  panel.dispose();
});

test('on the same page: what she calls you is the shown character\'s; what was typed for one is never saved under another, nor a late answer shown', async () => {
  const names: Record<string, string | null> = { a: '甲', b: '乙' }; let at = 'a', event!: (view: unknown) => void; const saves: (() => void)[] = [];
  const root = new El('section', doc), panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement, {
    getUserProfile: async () => profile('a', 1), onUserProfileChanged: (fn: (view: unknown) => void) => { event = fn; return () => {}; }, getRelationshipNickname: async () => names[at],
    setRelationshipNickname: (value: string | null) => { names[at] = value; return new Promise(resolve => { saves.push(() => resolve(value)); }); },
  } as unknown as ConstructorParameters<typeof UserProfilePanel>[2], message => { throw Error(message); });
  await turn(); panel.open(); await turn();
  const box = () => root.all().find(node => node.tag === 'input' && node.type === 'text')!, go = async (c: string, generation: number) => { at = c; event(null); event(profile(c, generation)); await turn(); };
  const type = (text: string) => { box().value = text; box().oninput!(); };
  assert.equal(box().value, '甲'); type('给甲的'); await go('b', 2);
  assert.equal(box().value, '乙'); look(root).press('保存称呼');
  await go('a', 3); saves.pop()!(); await turn(); event(profile('a', 4));
  assert.equal(box().value, '甲', 'the late answer of B\'s save is not A\'s'); assert.deepEqual(names, { a: '甲', b: '乙' });
  type('阿甲'); look(root).press('保存称呼'); saves.pop()!(); await turn();
  assert.equal(names.a, '阿甲'); assert.match(look(root).words(), /已保存/);
  panel.dispose();
});

/** Small seeded numbers: the same orders on every run. */
const seeded = (s: number) => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

test('random orders of read, save, delete, switch, error and typing over three characters: no text reaches another one, no edit goes missing', async () => {
  let typed = 0, switched = 0, told = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = seeded(seed), pick = <T>(from: readonly T[]) => from[Math.floor(r() * from.length)]!, who = ['a', 'b', 'c'];
    let clock = 1, serial = 0, generation = 1, at = 'a', event!: (view: unknown) => void;
    const notes = new Map<string, { text: string; writtenAt: number } | null>(who.map(c => [c, { text: `<${c}> 0`, writtenAt: clock++ }]));
    const waiting = new Map<string, string>(); // the last text typed for each and neither saved, deleted nor dropped
    const events: unknown[] = [], calls: { request: HerNotePageRequest; out?: HerNotePageView | Error; resolve(view: HerNotePageView): void; reject(problem: Error): void }[] = [];
    const now = (outcome?: HerNotePageView['outcome']): HerNotePageView => { const note = notes.get(at); return { scopeId: at, note: note ? { ...note, editedByUser: false } : null, maxChars: 3000, ...(outcome ? { outcome } : {}) }; };
    const act = (q: HerNotePageRequest): HerNotePageView | Error => { // the host's rules (electron/memory/her-note/page.ts)
      if (q.action === 'read') return now();
      if (r() < 0.15) return Error('磁盘');
      if (q.scopeId !== at || notes.get(at)?.writtenAt !== q.writtenAt) return now('stale');
      if (q.action === 'delete') { notes.set(at, null); waiting.delete(at); return now('deleted'); }
      assert.ok(q.text.startsWith(`<${at}>`), `seed ${seed}: ${q.text} written under ${at}`);
      notes.set(at, { text: q.text, writtenAt: clock++ }); if (waiting.get(at) === q.text) waiting.delete(at);
      return now('saved');
    };
    const root = new El('section', doc), panel = new UserProfilePanel(root as unknown as HTMLElement, new El('button', doc) as unknown as HTMLButtonElement, {
      getUserProfile: async () => profile('a', 1), onUserProfileChanged: (fn: (view: unknown) => void) => { event = fn; return () => {}; },
      herNotePage: (request: HerNotePageRequest) => new Promise<HerNotePageView>((resolve, reject) => { calls.push({ request, resolve, reject }); }),
    } as unknown as ConstructorParameters<typeof UserProfilePanel>[2], () => { told++; });
    await turn();
    const w = look(root); let shown: string | null = 'a';
    const press = (text: string) => { const b = w.button(text); if (b && !b.disabled) { b.onclick!(); return true; } return false; };
    const step: Record<string, () => void | Promise<void>> = {
      type: () => { const box = w.box(); if (!box || box.disabled || !shown) return; const text = `<${shown}> ${++serial}`; w.type(text); waiting.set(shown, text); typed++; },
      save: () => { press('保存这一页'); }, ask: () => { press('删除这一页'); }, sure: () => { press('确认删除这一页'); },
      drop: () => { if (press('丢掉我的改动，看她的')) waiting.delete(shown!); },
      rewrite: () => { const c = pick(who); notes.set(c, { text: `<${c}> ${++serial}`, writtenAt: clock++ }); },
      go: () => { at = pick(who); switched++; events.push(null, profile(at, ++generation)); }, again: () => { events.push(profile(at, ++generation)); },
      event: () => { if (events.length) { const view = events.shift() as { scopeId: string } | null; event(view); shown = view?.scopeId ?? null; } },
      host: () => { const c = calls.find(call => !call.out); if (c) c.out = act(c.request); },
      answer: async () => { const c = pick(calls.filter(call => call.out)); if (!c) return; calls.splice(calls.indexOf(c), 1); if (c.out instanceof Error) c.reject(c.out); else c.resolve(c.out!); await turn(); },
    };
    const check = () => {
      for (const c of who) if (c !== shown) assert.ok(!w.words().includes(`<${c}>`), `seed ${seed}: ${c}'s text under ${shown}`);
      const box = w.box(); if (box && shown && waiting.has(shown)) assert.equal(box.value, waiting.get(shown), `seed ${seed}: ${shown}'s edit`);
    };
    const settle = async () => { while (calls.length || events.length) { step.event!(); step.host!(); await step.answer!(); check(); } };
    for (let i = 0; i < 90; i++) { await step[pick(['type', 'type', 'type', 'save', 'save', 'ask', 'sure', 'drop', 'rewrite', 'go', 'again', 'event', 'event', 'event', 'host', 'host', 'host', 'answer', 'answer', 'answer'])]!(); check(); }
    await settle();
    for (const c of who) { // everybody visited once more: the page the host has, unlocked, with what waited
      at = c; notes.set(c, notes.get(c) ?? { text: `<${c}> ${++serial}`, writtenAt: clock++ }); events.push(null, profile(c, ++generation)); await settle();
      assert.equal(w.box()?.disabled, false, `seed ${seed}: ${c}`); assert.equal(w.box()!.value, waiting.get(c) ?? notes.get(c)!.text, `seed ${seed}: ${c}`);
    }
    panel.dispose();
  }
  assert.ok(typed > 500 && switched > 1000 && told > 50, `${typed} ${switched} ${told}: the orders were really tried`);
});
