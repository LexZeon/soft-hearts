// 2026-12-25 trial finding P4: a profile entry edited and not saved, another character, back again, save: it was refused as "the profile
// changed" although nothing in the entry had.
import { EraseRecordedOption } from '../src/memory/EraseRecordedOption';
import { closeDrawerOnEscape } from '../src/memory/drawer-escape';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { focusBack } from '../src/foundation/focus-back';
import { transformSync } from 'esbuild';
import { uiText, uiTemplate } from '../src/foundation/ui-language';
import { ProfileViewGate } from '../src/memory/ProfileViewGate';
import { TextMemorialPanel } from '../src/memory/TextMemorialPanel';

class Element {
  children: Element[] = []; textContent = ''; hidden = false; disabled = false; value = ''; checked = false; className = ''; maxLength = 0; rows = 0;
  type = ''; open = false; onclick: (() => void) | null = null; oninput: (() => void) | null = null;
  constructor(public tagName: string, public ownerDocument: unknown) {}
  append(...nodes: Element[]) { this.children.push(...nodes); } replaceChildren(...nodes: Element[]) { this.children = nodes; }
  setAttribute() {} addEventListener() {} removeEventListener() {} focus() {}
}
const doc = { createElement: (tag: string) => new Element(tag, doc) };
const all = (root: Element, p: (e: Element) => boolean): Element[] => [...(p(root) ? [root] : []), ...root.children.flatMap(c => all(c, p))];
const texts = (root: Element): string => [root.textContent, ...root.children.map(texts)].join('|');
const button = (root: Element, label: string) => all(root, n => n.tagName === 'button' && n.textContent === label)[0];
const tick = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
function PanelCtor() {
  const source = readFileSync(new URL('../src/memory/UserProfilePanel.ts', import.meta.url), 'utf8').replace(/^import .*;\s*$/gm, '').replace('export class UserProfilePanel', 'class UserProfilePanel');
  const js = transformSync(source, { loader: 'ts', target: 'es2022' }).code;
  return new Function('ProfileViewGate', 'focusBack', 'uiText', 'uiTemplate', 'EraseRecordedOption', 'closeDrawerOnEscape', `${js};return UserProfilePanel`)(ProfileViewGate, focusBack, uiText, uiTemplate, EraseRecordedOption, closeDrawerOnEscape);
}
const page = (scopeId: string, generation: number, text: string, revision = 0) => ({ scopeId, generation, revision, enabled: true,
  entries: [{ id: 'e1', text, kind: 'fact', source: { quote: '原话' } }], diary: [], upcoming: [] });

async function mount() {
  const calls: Record<string, unknown>[] = [];
  let show: (view: unknown) => void = () => {};
  const api = { onUserProfileChanged: (listener: (view: unknown) => void) => { show = listener; return () => {}; }, getUserProfile: async () => page('A', 1, '喜欢喝茶'),
    editUserProfile: async (request: Record<string, unknown>) => { calls.push(request); return page('A', Number(request.generation), '喜欢喝毛尖', 1); } };
  const panel = new Element('section', doc), trigger = new Element('button', doc); panel.hidden = true;
  const Panel = PanelCtor(), instance = new Panel(panel, trigger, api, (message: string) => { throw Error(message); });
  await tick(); instance.open(); await tick();
  const box = () => all(panel, n => n.tagName === 'textarea')[0]!;
  box().value = '喜欢喝毛尖'; box().oninput!();
  return { panel, instance, calls, box, show: (view: unknown) => show(view) };
}

test('an unsaved entry survives a visit to another character and saves', async () => {
  const { panel, instance, calls, box, show } = await mount();
  show(page('B', 2, '别人的事'));
  show(page('A', 3, '喜欢喝茶'));
  assert.equal(box().value, '喜欢喝毛尖', 'what was typed is still there');
  assert.equal(button(panel, '核对后使用最新版本'), undefined, 'nothing changed, so nothing to check');
  button(panel, '保存修改')!.onclick!(); await tick();
  assert.deepEqual(calls, [{ scopeId: 'A', generation: 3, revision: 0, id: 'e1', edit: { text: '喜欢喝毛尖', kind: 'fact' } }]);
  instance.dispose();
});

test('an entry that really changed is not overwritten, and the line names a button that is on the page', async () => {
  const { panel, instance, calls, box, show } = await mount();
  show(page('A', 1, '喜欢喝咖啡', 1));
  button(panel, '保存修改')!.onclick!(); await tick();
  assert.deepEqual(calls, [], 'not sent');
  const status = all(panel, n => n.className === 'user-profile-status')[0]!.textContent;
  const named = /「(.+?)」/.exec(status)?.[1];
  assert.ok(named && button(panel, named), `the line names a button on the page: ${status}`);
  assert.equal(box().value, '喜欢喝毛尖');
  button(panel, named)!.onclick!();
  assert.equal(all(panel, n => n.className === 'user-profile-status')[0]!.textContent, '', 'the line goes once the button it names is gone');
  button(panel, '保存修改')!.onclick!(); await tick();
  assert.equal(calls.length, 1); assert.ok(!texts(panel).includes('请重新读取'));
  instance.dispose();
});

test('an unsaved memorial under her page survives the same visit, and one that really changed still waits', async () => {
  let show: (view: any) => void = () => {};
  const calls: unknown[] = [];
  const memorial = (scopeId: string, generation: number, text: string, revision = 0) => ({ scopeId, generation, revision, entries: [{ id: 'm1', text, purpose: '回忆', createdAt: 1, updatedAt: 1 }] });
  const panel = new TextMemorialPanel({ onTextMemorialsChanged: listener => { show = listener; return () => {}; }, getTextMemorials: async () => memorial('A', 1, '原文'),
    editTextMemorial: async request => { calls.push(request); return memorial('A', 3, '草稿', 1); }, deleteTextMemorial: async () => { throw Error('unused'); } }, () => {});
  const draw = () => panel.render(doc as unknown as Document) as unknown as Element;
  const box = () => all(draw(), n => n.tagName === 'textarea')[0]!;
  const type = (text: string) => { const element = box(); element.value = text; element.oninput!(); };
  show(memorial('A', 1, '原文'));
  type('草稿');
  show(memorial('B', 2, '别人的'));
  show(memorial('A', 3, '原文'));
  assert.equal(box().value, '草稿');
  assert.equal(button(draw(), '核对后使用最新版本'), undefined, 'nothing changed, so nothing to check');
  button(draw(), '保存纪念修改')!.onclick!(); await tick();
  assert.deepEqual(calls, [{ scopeId: 'A', generation: 3, revision: 0, id: 'm1', text: '草稿', purpose: '回忆' }]);
  type('又一稿');
  show(memorial('A', 3, '别处改了', 2));
  assert.ok(button(draw(), '核对后使用最新版本'));
  panel.dispose();
});
