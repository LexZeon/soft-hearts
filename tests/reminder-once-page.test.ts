// The one-off reminders on the user's page (docs/claude/2026-12-30-notes-things.md): listed, stopped the way a chat "不用提醒了" stops one,
// brought back while their time is still to come. Through the wiring's own handler and a real moments host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { MomentHost } from '../electron/initiative/moments/host';
import type { MomentHostPorts } from '../electron/initiative/moments/ports';
import { RepeatReminders } from '../electron/initiative/moments/reminder-repeats';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { wiringFunction } from './helpers/wiring-source';
import { RepeatRemindersSection } from '../src/memory/RepeatRemindersSection';

type Once = { id: string; at: number; what: string };
type Answer = { repeats: { items: unknown[]; once: Once[]; answer?: string } };
const HOUR = 3_600_000;

async function rig(t: import('node:test').TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-once-page-'));
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  const repeats = new RepeatReminders(() => path.join(dir, 'reminder-repeats.json'), () => store);
  await store.load(); await repeats.load();
  t.after(async () => { await store.flush(); await repeats.flush(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  const journal: string[] = [], gone: string[] = [];
  const moments = new MomentHost({ clock: () => Date.now(), characterId: () => 'c', reminders: store, repeats,
    state: new MomentStateStore(() => null), journal: (row: { outcome?: string }) => { journal.push(String(row.outcome)); } } as unknown as MomentHostPorts);
  const env: Record<string, unknown> = {
    herAlarms: undefined, userProfileManagement: null, moments, describeTrigger: () => '', onStage: () => 'c', readGone: (who: string) => gone.push(who),
    assertShownPage: (page: unknown) => { if (page !== 'shown') throw new Error('not the page shown'); },
    isSecretSignalsRequest: () => false, isSaidWordsRequest: () => false, isObjectNoteRequest: () => false, isCardMilestoneRequest: () => false,
  };
  const code = ts.transpileModule(`const made = ${wiringFunction('registerHerAlarms').replace(/^export /u, '')};\nreturn made;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  let call!: (request: object) => Promise<Answer>;
  (new Function(...Object.keys(env), code)(...Object.values(env)) as (ipc: unknown) => void)({ host: (_name: string, run: typeof call) => { call = run; } });
  const add = (what: string, inMs: number, characterId = 'c', madeAgo = 0) => store.add(characterId, { dueAt: Date.now() + inMs, what, guessed: false }, Date.now() - madeAgo)!;
  const once = async () => (await call({ action: 'view' })).repeats.once;
  return { call, store, repeats, journal, gone, add, once };
}

test('the page lists the one-off ones waiting, soonest first: not her alarms, not the occurrences of a repeating one', async t => {
  const r = await rig(t);
  r.add('睡觉', 5 * HOUR); r.add('交报告', HOUR, 'other');
  r.store.addHer('c', { at: Date.now() + HOUR, on: null, talk: null, note: '叫早' }, Date.now());
  r.repeats.add('c', { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药', guessed: false, startTomorrow: false }, Date.now());
  assert.deepEqual((await r.once()).map(item => item.what), ['交报告', '睡觉']);
});

test('the button stops it as a chat cancel does, with its twin under another character', async t => {
  const r = await rig(t), mine = r.add('睡觉', HOUR);
  r.add('睡觉', HOUR, 'other');
  const listed = await r.once();
  assert.equal(listed.length, 1, 'the same one noted twice is one row');
  const after = await r.call({ action: 'once-stop', id: listed[0]!.id, page: 'shown' });
  assert.equal(after.repeats.answer, 'stopped');
  assert.deepEqual(after.repeats.once, []);
  assert.equal(r.store.theUsers().length, 0);
  assert.equal(r.store.stateOf(mine.id), 'cancelled');
  assert.deepEqual(r.journal.filter(outcome => outcome === 'cancelled').length, 2, 'the moments host was told of each, as for words in chat');
  assert.deepEqual(r.gone, ['c'], 'she may have read it: her chat process is told');
});

test('restore brings it back while its time is to come', async t => {
  const r = await rig(t); r.add('睡觉', HOUR);
  const [row] = await r.once();
  await r.call({ action: 'once-stop', id: row!.id, page: 'shown' });
  const after = await r.call({ action: 'once-restore', id: row!.id, page: 'shown' });
  assert.equal(after.repeats.answer, 'back');
  assert.deepEqual(after.repeats.once.map(item => item.what), ['睡觉']);
});

test('restore says so and brings nothing back once the time has passed, or when it is no longer there', async t => {
  const r = await rig(t), old = r.add('睡觉', -1000, 'c', 10_000);
  const [row] = await r.once();
  await r.call({ action: 'once-stop', id: row!.id, page: 'shown' });
  const after = await r.call({ action: 'once-restore', id: row!.id, page: 'shown' });
  assert.equal(after.repeats.answer, 'past');
  assert.equal(r.store.stateOf(old.id), 'cancelled');
  assert.equal((await r.call({ action: 'once-restore', id: 'nothing', page: 'shown' })).repeats.answer, 'gone');
  assert.equal((await r.call({ action: 'once-stop', id: 'nothing', page: 'shown' })).repeats.answer, 'gone');
});

test('a button of a page that is not shown, or with no id, does nothing', async t => {
  const r = await rig(t); r.add('睡觉', HOUR);
  const [row] = await r.once();
  await assert.rejects(() => r.call({ action: 'once-stop', id: row!.id, page: 'before' }), /not the page shown/u);
  await assert.rejects(() => r.call({ action: 'once-stop', id: '', page: 'shown' }), /Invalid request/u);
  await assert.rejects(() => r.call({ action: 'once-restore', id: row!.id, page: 'before' }), /not the page shown/u);
  assert.equal(r.store.theUsers().length, 1);
});

test('the section: hidden with none, one row each with its time, stopped rows keep a way back and say when the time passed', async () => {
  class Node { textContent = ''; type = ''; disabled = false; hidden = false; className = ''; id = ''; onclick: (() => void) | null = null; children: Node[] = [];
    append(...nodes: Node[]) { this.children.push(...nodes); } replaceChildren(...nodes: Node[]) { this.children = [...nodes]; } }
  const doc = { createElement: () => new Node() } as unknown as Document;
  const now = new Date(2030, 0, 3, 12, 0).getTime();
  const item = { id: 'o1', at: new Date(2030, 0, 3, 22, 0).getTime(), what: '睡觉' };
  let restore = 'past';
  const section = new RepeatRemindersSection(doc, async request => ({ repeats: request.action === 'once-stop' ? { items: [], once: [], answer: 'stopped' } : { items: [], once: [], answer: restore as 'past' } }), () => {}, () => now);
  const texts = (node: Node): string[] => [node.textContent, ...node.children.flatMap(texts)].filter(Boolean);
  const press = (node: Node, label: string): boolean => (node.textContent === label && node.onclick ? (node.onclick(), true) : node.children.some(child => press(child, label)));
  const root = section.element as unknown as Node, settle = () => new Promise(resolve => { setImmediate(resolve); });
  section.follow('p'); section.show({ items: [], once: [] });
  assert.equal(root.hidden, true);
  section.show({ items: [], once: [item, { id: 'o2', at: new Date(2030, 0, 4, 9, 5).getTime(), what: '交报告' }, { id: 'o3', at: new Date(2031, 1, 1, 9, 0).getTime(), what: '体检' }] });
  assert.equal(root.hidden, false);
  for (const line of ['你让她提醒的事', '今天 22:00：睡觉', '明天 09:05：交报告', '2031年2月1日 09:00：体检']) assert.ok(texts(root).includes(line), line);
  section.show({ items: [{ id: 'r', days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, what: '吃药' }], once: [item] });
  for (const line of ['今天 22:00：睡觉', '每天 08:00：吃药']) assert.ok(texts(root).includes(line), `both kinds in one section: ${line}`);
  section.show({ items: [], once: [item] });
  assert.ok(press(root, '停掉')); await settle();
  assert.ok(texts(root).includes('已停掉') && texts(root).includes('恢复'));
  assert.ok(press(root, '恢复')); await settle();
  assert.ok(texts(root).includes('时间已经过了，恢复不了') && !texts(root).includes('恢复'), 'no pretending it came back');
});
