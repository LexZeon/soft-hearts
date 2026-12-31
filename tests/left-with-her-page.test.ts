// 寄放她这 on her folder's page: while the host sends no `left` the section is not there; with it, envelopes without their words, and what was typed leaves the
// box only when it is sealed. A tiny fake DOM: no browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import type { HerFolderView } from '../shared/initiative/her-folder';
import type { LeftView } from '../shared/initiative/left-with-her';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { HerFolderPanel } from '../src/initiative/HerFolderPanel';

class El {
  children: El[] = []; className = ''; hidden = false; disabled = false; value = ''; private own = ''; dataset: Record<string, string> = {}; parent: El | null = null;
  onclick: (() => void) | null = null; oninput: (() => void) | null = null;
  constructor(readonly tagName: string) {}
  get textContent(): string { return this.own + this.children.map(child => child.textContent).join(''); }
  set textContent(text: string) { this.own = text; this.children = []; }
  setAttribute() {}
  append(...nodes: El[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes: El[]) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  all(tag: string): El[] { return this.children.flatMap(child => [...(child.tagName === tag ? [child] : []), ...child.all(tag)]); }
  press(label: string): void { const button = this.all('button').find(one => one.textContent === label); assert.ok(button, label); if (!button.disabled) button.onclick!(); }
}
const doc = { createElement: (tag: string) => new El(tag) } as unknown as Document;
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const base: HerFolderView = { enabled: false, folder: null, actions: [], usedBytes: 0, limitBytes: 1048576 };
const left = (over: Partial<LeftView> = {}): LeftView => ({ who: 'gene', max: 20, chars: 4000, items: [], ...over });

async function page(first: HerFolderView, initial = Promise.resolve(first)) {
  const root = new El('div'), asked: unknown[] = [], errors: string[] = []; let answer: () => Promise<HerFolderView> = async () => first, push!: (view: HerFolderView) => void;
  new HerFolderPanel(root as unknown as HTMLElement, { get: () => initial, choose: async () => first, turnOff: async () => first, restore: async () => first, open: async () => true,
    control: request => { asked.push(request); return answer(); }, changed: callback => { push = callback; return () => {}; }, error: message => { errors.push(message); } }, doc);
  await settle();
  return { root, asked, errors, reply: (next: () => Promise<HerFolderView>) => { answer = next; }, push: (view: HerFolderView) => { push(view); }, words: () => root.all('textarea')[0], letters: () => root.all('ul')[0]!.children };
}

test('off: the page is the page it was; the section comes and goes with the switch', async () => {
  const p = await page(base), before = p.root.textContent, count = p.root.children.length;
  assert.equal(p.words(), undefined); assert.ok(!before.includes('先放你这儿'));
  p.push({ ...base, left: left() }); assert.equal(p.root.children.length, count + 1); assert.ok(p.root.textContent.includes('只存在本机，没有加密'));
  p.push({ ...base, left: left() }); assert.equal(p.root.children.length, count + 1);
  p.push(base); assert.equal(p.root.children.length, count); assert.equal(p.root.textContent, before);
});

test('sealing: what was typed stays when it failed and goes when it is sealed; the envelope has a date and three buttons', async () => {
  const p = await page({ ...base, left: left() }), at = Date.now(); assert.equal(p.root.all('button').find(one => one.textContent === '封上')!.disabled, true);
  p.words()!.value = '四行字'; p.words()!.oninput!();
  p.reply(async () => { throw new Error('写不进去'); }); p.root.press('封上'); await settle();
  assert.deepEqual(p.asked, [{ left: 'seal', who: 'gene', text: '四行字' }]); assert.equal(p.words()!.value, '四行字'); assert.deepEqual(p.errors, ['写不进去']);
  p.reply(async () => ({ ...base, left: left({ items: [{ id: 'a', at, hers: true }] }) })); p.root.press('封上'); await settle();
  assert.equal(p.words()!.value, ''); assert.ok(!p.root.textContent.includes('四行字'));
  assert.deepEqual(p.letters()[0]!.all('button').map(one => one.textContent), ['拿回来看', '让她也看', '扔掉']); assert.match(p.letters()[0]!.textContent, /今天 \d\d:\d\d 封的在她那儿，没拆/u);
  p.root.press('让她也看'); assert.deepEqual(p.asked.at(-1), { left: 'show', who: 'gene', id: 'a' });
  p.words()!.value = '还没封'; p.words()!.oninput!(); p.reply(async () => base); await settle(); p.root.press('封上'); await settle(); p.push({ ...base, left: left() }); assert.equal(p.words()!.value, '还没封', 'switched off meanwhile: nothing was sealed, nothing is lost');
});

test('扔掉 says where it went, until the next thing is done here', async () => {
  const p = await page({ ...base, left: left({ items: [{ id: 'a', at: 1, hers: true }, { id: 'b', at: 1, hers: true }] }) });
  p.reply(async () => { throw new Error('没扔成'); }); p.root.press('扔掉'); await settle(); assert.ok(!p.root.textContent.includes('扔进回收站了'));
  p.reply(async () => ({ ...base, left: left({ items: [{ id: 'b', at: 1, hers: true }] }) })); p.root.press('扔掉'); await settle();
  assert.deepEqual(p.asked.at(-1), { left: 'throw', who: 'gene', id: 'a' }); assert.ok(p.root.textContent.includes('扔进回收站了')); p.root.press('让她也看'); await settle(); assert.ok(!p.root.textContent.includes('扔进回收站了'));
});

test('拿回来看 opens the words here; folded away, or another character here, they are gone from the page', async () => {
  const sealed = { ...base, left: left({ items: [{ id: 'a', at: 1, hers: true }] }) }, back = left({ items: [{ id: 'a', at: 1, hers: false }] }), p = await page(sealed);
  p.reply(async () => ({ ...base, left: { ...back, open: { id: 'a', text: '里面的字' } } })); p.root.press('拿回来看'); await settle();
  assert.ok(p.root.textContent.includes('里面的字'));
  p.push({ ...base, left: { ...back } }); assert.ok(p.root.textContent.includes('里面的字'), 'an unrelated refresh leaves it open');
  p.root.press('收起'); assert.ok(!p.root.textContent.includes('里面的字')); p.push({ ...base, left: { ...back } }); assert.ok(!p.root.textContent.includes('里面的字'));
  p.root.press('打开看'); await settle(); assert.ok(p.root.textContent.includes('里面的字'));
  p.push({ ...base, left: left({ who: 'other' }) }); assert.ok(!p.root.textContent.includes('里面的字'));
});

test('full or unreadable: the box is shut and says why; waiting and read letters say so', async () => {
  const p = await page({ ...base, left: left({ max: 2, items: [{ id: 'a', at: 1, hers: true, waiting: true }, { id: 'b', at: 1, hers: true, seen: true }] }) });
  assert.equal(p.words()!.disabled, true); assert.ok(p.root.textContent.includes('已经放满 2 封了'));
  assert.ok(p.letters()[0]!.textContent.includes('下次聊天时她会看到') && p.letters()[1]!.textContent.includes('她看过了')); assert.ok(!p.root.textContent.includes('让她也看扔掉'));
  p.push({ ...base, left: left({ broken: true }) }); assert.equal(p.words()!.disabled, true); assert.ok(p.root.textContent.includes('读不出来'));
});

test('a letter already with the user and waiting to be shown: the button that cancels says it takes it back, not 「打开看」', async () => {
  const p = await page({ ...base, left: left({ items: [{ id: 'a', at: 1, hers: false, waiting: true }] }) });
  assert.deepEqual(p.letters()[0]!.all('button').map(one => one.textContent), ['拿回来看', '扔掉']);
});

test('the window hidden or closed: an opened letter is folded away, and is not on screen when the window comes back', async () => {
  let hidden!: () => void;
  const shown = Object.assign(doc, { hidden: false, addEventListener: (_type: string, listener: () => void) => { hidden = listener; } }) as unknown as { hidden: boolean };
  const back = left({ items: [{ id: 'a', at: 1, hers: false }] }), p = await page({ ...base, left: back });
  p.reply(async () => ({ ...base, left: { ...back, open: { id: 'a', text: '里面的字' } } })); p.root.press('打开看'); await settle();
  assert.ok(p.root.textContent.includes('里面的字'));
  shown.hidden = true; hidden();
  assert.ok(!p.root.textContent.includes('里面的字'));
});

test('unsealed letters stay with their author’s chosen character across a folder refresh', async () => {
  const first = { ...base, left: left() }, other = { ...base, left: left({ who: 'other' }) };
  const p = await page(first);
  p.words()!.value = '留给甲的信'; p.words()!.oninput!();
  p.push(other); p.root.press('封上'); await settle();
  assert.deepEqual(p.asked, []);
  assert.equal(p.words()!.value, '');
  p.words()!.value = '留给乙的信'; p.words()!.oninput!();
  p.push(first); assert.equal(p.words()!.value, '留给甲的信');
  p.push(other); assert.equal(p.words()!.value, '留给乙的信');
  p.reply(async () => other); p.root.press('封上'); await settle();
  assert.deepEqual(p.asked, [{ left: 'seal', who: 'other', text: '留给乙的信' }]);
  p.push(first); assert.equal(p.words()!.value, '留给甲的信');
  p.push(other); assert.equal(p.words()!.value, '');
});

test('a letter sealed while the user looks at someone else does not lie in the box again when they come back', async () => {
  const first = { ...base, left: left() }, other = { ...base, left: left({ who: 'other' }) };
  const p = await page(first);
  let sealed!: () => void; p.reply(async () => { await new Promise<void>(resolve => { sealed = resolve; }); return other; });
  p.words()!.value = '留给甲的信'; p.words()!.oninput!(); p.root.press('封上'); await settle();
  p.push(other); // looked at the other one before the letter was sealed
  sealed(); await settle();
  p.push(first); assert.equal(p.words()!.value, '', 'sealed: nothing left to send a second time');
});

test('换成她 updates the already mounted letter box without a manual folder refresh', { timeout: standInTimeout() }, async () => {
  type Change = { switched: boolean; fresh: boolean; views: HerFolderView[] };
  const r = await runScenario<{ first: HerFolderView; different: boolean; away: Change; back: Change; one: string; off: unknown; failed: unknown }>('draft-switch.ts', 'DRAFT-SWITCH');
  assert.ok(r.different && r.away.switched && r.away.fresh && r.back.switched && r.back.fresh, 'both changes reached controls and a fresh read saw the right recipient');
  assert.deepEqual(r.away.views.map(view => view.left?.who), [r.one]);
  assert.deepEqual(r.back.views.map(view => view.left?.who), [r.first.left!.who]);
  assert.deepEqual(r.failed, { rejected: true, blocked: true, restored: true, stayed: true, reads: 0, pushes: 0 });
  assert.deepEqual(r.off, { switched: true, reads: 0, pushes: 0 });
  const p = await page(r.first);
  const seal = () => p.root.all('button').find(b => b.textContent === '封上')!;
  p.words()!.value = '只留给第一位的半句'; p.words()!.oninput!();
  assert.equal(seal().disabled, false);
  for (const view of r.away.views) p.push(view);
  const visible = p.words()!.value, enabled = !seal().disabled;
  p.root.press('封上'); // page() records requests locally only
  await settle();
  assert.deepEqual({ visible, enabled, asked: p.asked }, { visible: '', enabled: false, asked: [] });
  for (const view of r.back.views) p.push(view);
  assert.equal(p.words()!.value, '只留给第一位的半句');
  assert.equal(seal().disabled, false);
});

test('a slow folder broadcast cannot follow the new recipient or reopen a disabled box', async () => {
  const shown: (string | undefined)[] = [];
  const host = new HerFolderHost({ profileDirectory: () => null, pickFolder: async () => null, openPath: async () => '',
    sendNote: () => {}, broadcast: view => { shown.push(view.left?.who); } });
  let release!: (view: LeftView) => void;
  host.attachLeftWithHer({ control: () => null, view: () => new Promise<LeftView>(done => { release = done; }) });
  const slow = host.refresh();
  host.attachLeftWithHer({ control: () => null, view: async () => left({ who: 'one' }) });
  await host.refresh();
  host.attachLeftWithHer(null); await host.refresh();
  release(left()); await slow;
  assert.deepEqual(shown, ['one', undefined]);
});

test('a late initial read and a late button result never replace the current draft', async () => {
  const first = { ...base, left: left() }, other = { ...base, left: left({ who: 'one' }) };
  let ready!: (view: HerFolderView) => void;
  const p = await page(first, new Promise<HerFolderView>(done => { ready = done; }));
  p.push(other);
  p.words()!.value = '写给乙'; p.words()!.oninput!();
  ready(first); await settle();
  assert.equal(p.words()!.value, '写给乙');
  p.push(first);
  let finish!: (view: HerFolderView) => void;
  p.reply(() => new Promise<HerFolderView>(done => { finish = done; }));
  p.words()!.value = '写给甲'; p.words()!.oninput!(); p.root.press('封上');
  p.push(other);
  finish(first); await settle();
  assert.equal(p.words()!.value, '写给乙');
  p.push(first); assert.equal(p.words()!.value, '', 'success still consumes the old draft');
});
