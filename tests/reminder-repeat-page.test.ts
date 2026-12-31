// I-317: the stop button of the user's page, through the wiring's own handler (electron/wiring/initiative-moments-wiring.ts registerHerAlarms).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { RepeatReminders } from '../electron/initiative/moments/reminder-repeats';
import { wiringFunction } from './helpers/wiring-source';
import { RepeatRemindersSection } from '../src/memory/RepeatRemindersSection';

async function rig(t: import('node:test').TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-repeat-page-'));
  const store = new ReminderStore(() => path.join(dir, 'reminders.json'));
  const repeats = new RepeatReminders(() => path.join(dir, 'reminder-repeats.json'), () => store);
  await store.load(); await repeats.load();
  t.after(async () => { await store.flush(); await repeats.flush(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  const gone: string[] = [];
  const env: Record<string, unknown> = {
    herAlarms: undefined, userProfileManagement: null, moments: { repeats }, describeTrigger: () => '', onStage: () => 'c', readGone: (who: string) => gone.push(who),
    assertShownPage: (page: unknown) => { if (page !== 'shown') throw new Error('not the page shown'); },
    isSecretSignalsRequest: () => false, isSaidWordsRequest: () => false, isObjectNoteRequest: () => false, isCardMilestoneRequest: () => false,
  };
  const code = ts.transpileModule(`const made = ${wiringFunction('registerHerAlarms').replace(/^export /u, '')};\nreturn made;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  let call!: (request: object) => Promise<{ repeats: { items: { id: string; what: string; marks?: { day: string; to?: number }[] }[] } }>;
  (new Function(...Object.keys(env), code)(...Object.values(env)) as (ipc: unknown) => void)({ host: (_name: string, run: typeof call) => { call = run; } });
  repeats.add('c', { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药', guessed: false, startTomorrow: false }, Date.now());
  return { call, repeats, store, gone };
}

test('the page lists the repeating ones and its button stops one, with the one waiting', async t => {
  const r = await rig(t), listed = (await r.call({ action: 'view' })).repeats.items;
  assert.deepEqual(listed.map(item => item.what), ['吃药']);
  const after = await r.call({ action: 'repeat-stop', id: listed[0]!.id, page: 'shown' });
  assert.deepEqual(after.repeats.items, []);
  assert.equal(r.repeats.all().length, 0);
  assert.equal(r.store.theUsers().length, 0);
  assert.deepEqual(r.gone, ['c']);
});

test('a button of a page that is not shown, or with no id, stops nothing', async t => {
  const r = await rig(t), id = r.repeats.all()[0]!.id;
  await assert.rejects(() => r.call({ action: 'repeat-stop', id, page: 'before' }), /not the page shown/u);
  await assert.rejects(() => r.call({ action: 'repeat-stop', id: '', page: 'shown' }), /Invalid request/u);
  assert.equal(r.repeats.all().length, 1);
  assert.equal(r.store.theUsers().length, 1);
});

test('the restore button puts a stopped one back with its next time', async t => {
  const r = await rig(t), id = r.repeats.all()[0]!.id;
  await r.call({ action: 'repeat-stop', id, page: 'shown' });
  const after = await r.call({ action: 'repeat-restore', id, page: 'shown' });
  assert.deepEqual(after.repeats.items.map(item => item.what), ['吃药']);
  assert.equal(r.store.theUsers().length, 1);
  await assert.rejects(() => r.call({ action: 'repeat-restore', id, page: 'before' }), /not the page shown/u);
});

test('the page keeps a stopped row, with a way back, until it is left', async () => {
  class Node { textContent = ''; type = ''; disabled = false; hidden = false; className = ''; id = ''; onclick: (() => void) | null = null; children: Node[] = [];
    append(...nodes: Node[]) { this.children.push(...nodes); } replaceChildren(...nodes: Node[]) { this.children = [...nodes]; } }
  const doc = { createElement: () => new Node() } as unknown as Document;
  const item = { id: 'r1', days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药' };
  const asked: string[] = [];
  const section = new RepeatRemindersSection(doc, async request => { asked.push(request.action); return { repeats: { items: request.action === 'repeat-stop' ? [] : [item] } }; }, () => {});
  section.follow('p'); section.show({ items: [item] });
  const texts = (node: Node): string[] => [node.textContent, ...node.children.flatMap(texts)].filter(Boolean);
  const press = (node: Node, label: string): boolean => (node.textContent === label && node.onclick ? (node.onclick(), true) : node.children.some(child => press(child, label)));
  const root = section.element as unknown as Node, settle = () => new Promise(resolve => { setImmediate(resolve); });
  assert.ok(press(root, '停掉')); await settle();
  assert.ok(texts(root).includes('已停掉') && texts(root).includes('恢复'));
  section.show({ items: [] }); // the page is read again meanwhile
  assert.ok(texts(root).includes('恢复'));
  assert.ok(press(root, '恢复')); await settle();
  assert.ok(!texts(root).includes('已停掉') && texts(root).includes('停掉'));
  assert.ok(press(root, '停掉')); await settle();
  section.follow('other'); section.show({ items: [] });
  assert.deepEqual([texts(root), asked], [[], ['repeat-stop', 'repeat-restore', 'repeat-stop']]);
});

test('a skipped day is listed, and its button lets it come again; a day gone by is not listed', async t => {
  const r = await rig(t), id = r.repeats.all()[0]!.id;
  const inTwo = new Date(Date.now() + 2 * 86_400_000), key = `${inTwo.getFullYear()}-${String(inTwo.getMonth() + 1).padStart(2, '0')}-${String(inTwo.getDate()).padStart(2, '0')}`;
  assert.equal(r.repeats.skipDay(id, key, Date.now()), true);
  assert.deepEqual((await r.call({ action: 'view' })).repeats.items[0]!.marks, [{ day: key }]);
  await assert.rejects(() => r.call({ action: 'repeat-unskip', id, day: key, page: 'before' }), /not the page shown/u);
  await assert.rejects(() => r.call({ action: 'repeat-unskip', id, page: 'shown' }), /Invalid request/u);
  const after = await r.call({ action: 'repeat-unskip', id, day: key, page: 'shown' });
  assert.deepEqual([after.repeats.items[0]!.marks, r.repeats.all()[0]!.skips], [undefined, []]);

  class Node { textContent = ''; type = ''; disabled = false; hidden = false; className = ''; id = ''; onclick: (() => void) | null = null; children: Node[] = [];
    append(...nodes: Node[]) { this.children.push(...nodes); } replaceChildren(...nodes: Node[]) { this.children = [...nodes]; } }
  const asked: unknown[] = [], item = { id: 'r1', days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药' };
  const section = new RepeatRemindersSection({ createElement: () => new Node() } as unknown as Document, async request => { asked.push(request); return { repeats: { items: [item] } }; }, () => {});
  section.follow('p'); section.show({ items: [{ ...item, marks: [{ day: '2027-01-01' }, { day: '2027-01-02', to: new Date(2027, 0, 2, 21).getTime() }] }] });
  const texts = (node: Node): string[] => [node.textContent, ...node.children.flatMap(texts)].filter(Boolean);
  const press = (node: Node, label: string): boolean => (node.textContent === label && node.onclick ? (node.onclick(), true) : node.children.some(child => press(child, label)));
  const root = section.element as unknown as Node;
  assert.ok(texts(root).includes('1月1日那次不响') && texts(root).includes('1月2日那次挪到 21:00'));
  assert.ok(press(root, '恢复那次')); await new Promise(resolve => { setImmediate(resolve); });
  assert.deepEqual(asked, [{ action: 'repeat-unskip', id: 'r1', day: '2027-01-01', page: 'p' }]);
  assert.ok(!texts(root).includes('1月1日那次不响'));
});

test('the same one kept by two is one row, and its stop stops both, its restore brings both back', async t => {
  const r = await rig(t);
  r.repeats.add('d', { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药', guessed: false, startTomorrow: false }, Date.now());
  const listed = (await r.call({ action: 'view' })).repeats.items;
  assert.equal(listed.length, 1);
  assert.deepEqual((await r.call({ action: 'repeat-stop', id: listed[0]!.id, page: 'shown' })).repeats.items, []);
  assert.equal(r.repeats.all().length, 0);
  await r.call({ action: 'repeat-restore', id: listed[0]!.id, page: 'shown' });
  assert.equal(r.repeats.all().length, 2);
});
