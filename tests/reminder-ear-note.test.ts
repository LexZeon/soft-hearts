// I-317: the small line under her reply: what was done, in the user's language, and an Undo only when there is something to take back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { earLines, renderEarNote } from '../src/brain/reminder-ear-note';

const now = new Date(2026, 11, 28, 14).getTime();
const doc = { createElement: (tag: string) => { const listeners: (() => unknown)[] = []; return { tag, className: '', textContent: '', type: '', disabled: false, hidden: false, kids: [] as any[], listeners,
  append(...kids: any[]) { this.kids.push(...kids); }, addEventListener(_: string, run: () => unknown) { listeners.push(run); }, remove() {} }; } } as any;

test('a repeating one and a single one are written out, in Chinese and in English', () => {
  const note = { items: [{ action: 'noted' as const, what: '浇花', days: [1, 3, 5], hour: 8, minute: 0 }, { action: 'changed' as const, what: '交报告', dueAt: new Date(2026, 11, 31, 17).getTime() }] };
  setUiLanguage('zh-CN');
  assert.deepEqual(earLines(note, now), ['记下了：每周一、三、五 08:00 浇花', '改成了：12月31日 17:00 交报告']);
  setUiLanguage('en');
  assert.match(earLines(note, now)[0]!, /^Noted: .*08:00 浇花$/);
  setUiLanguage('zh-CN');
});

test('several days of one are all written, today with the hour it rings at and not the hour it was said', () => {
  const daily = { what: '起床', days: [1, 2, 3, 4, 5, 6, 0], hour: 7, minute: 0 }, late = { ...daily, what: '吃药', hour: 21 };
  const on = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
  const lines = () => earLines({ items: [{ action: 'skipped', ...daily, on: on(29, 7), ons: [on(30, 7), on(29, 7)] }, { action: 'skipped', ...late, ons: [now, on(29, 21)] }, { action: 'restored', ...daily, on: on(29, 7), ons: [on(29, 7), on(30, 7)] }] }, now);
  setUiLanguage('zh-CN');
  assert.deepEqual(lines(), ['只跳过这几次：12月29日 07:00、12月30日 07:00 起床', '只跳过这几次：今天 21:00、12月29日 21:00 吃药', '这几次照常响：12月29日 07:00、12月30日 07:00 起床']);
  setUiLanguage('en');
  assert.deepEqual(lines(), ['Skipped just these times: 12/29 07:00, 12/30 07:00 起床', 'Skipped just these times: today 21:00, 12/29 21:00 吃药', 'These ring after all: 12/29 07:00, 12/30 07:00 起床']);
  setUiLanguage('zh-CN');
});

test('Undo is there only when something can be taken back, and it asks with that token', async () => {
  const asked: unknown[] = [], ask = async (request: unknown) => { asked.push(request); return {}; };
  const none = renderEarNote({ items: [], ask: '没说几点' }, doc, ask as any, now) as any;
  assert.equal(none.kids.some((kid: any) => kid.tag === 'button'), false);
  const done = renderEarNote({ items: [{ action: 'stopped', what: '吃药' }], undo: 'u1' }, doc, ask as any, now) as any;
  const button = done.kids.find((kid: any) => kid.tag === 'button');
  assert.equal(button.textContent, '撤销');
  button.onclick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.textContent, '撤销不了', 'the answer that it could not be taken back is said');
  button.disabled = false;
  assert.deepEqual(asked, ['u1']);
});
