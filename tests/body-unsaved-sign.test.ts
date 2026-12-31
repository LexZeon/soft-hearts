// 2026-12-22: the body pose page says when what is in its boxes is not saved (src/foundation/unsaved-sign.ts, "未保存的设置要显示未保存，提示保存按钮在哪里。"),
// and says nothing while it only shows what is saved.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { PersonalizeBodyControls } from '../src/stage/PersonalizeBodyControls';
import { changedBodyRows, savedBodyValues } from '../src/stage/body-pose-unsaved';
import { unsavedPages } from '../src/foundation/unsaved-sign';
import { BODY_AUTHORING_PURPOSE, BODY_TWEAK_BINDING, type BodyPoseProfile, type BodyVisualState } from '../shared/stage/personalize-body';

class El {
  children: El[] = []; parentElement: El | null = null; textContent = ''; className = ''; value = ''; type = ''; src = ''; checked = false;
  disabled = false; hidden = false; open = false; dataset: Record<string, string> = {}; classes = new Set<string>();
  onclick: (() => void) | null = null; oninput: (() => void) | null = null; ontoggle: (() => void) | null = null;
  readonly classList = { add: (name: string) => { this.classes.add(name); }, remove: (name: string) => { this.classes.delete(name); } };
  constructor(readonly tagName = 'div') {}
  get firstChild(): El | null { return this.children[0] ?? null; }
  get nextSibling(): El | null { const list = this.parentElement?.children ?? []; return list[list.indexOf(this) + 1] ?? null; }
  append(...kids: El[]) { for (const kid of kids) { kid.remove(); kid.parentElement = this; this.children.push(kid); } }
  replaceChildren(...kids: El[]) { this.children = []; this.append(...kids); }
  insertBefore(kid: El, before: El | null) { kid.remove(); kid.parentElement = this; const at = before ? this.children.indexOf(before) : -1; if (at < 0) this.children.push(kid); else this.children.splice(at, 0, kid); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(kid => kid !== this); this.parentElement = null; }
  setAttribute() {} removeAttribute() {}
}
const all = (node: El): El[] => [node, ...node.children.flatMap(all)];
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const profile: BodyPoseProfile = { bindingId: BODY_TWEAK_BINDING, semantic: 'mood.happy', label: '抬手', strength: 0.5, enabled: true, targetModelSha: 's', sourceSha: 'x' };

async function page(t: TestContext, saved: BodyPoseProfile | null, targetSupported = true) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (tag: string) => new El(tag) } });
  let kept = saved;
  const state = (): BodyVisualState => ({ id: 'session', characterId: 'c', revision: 1, savedRevision: 1, purpose: BODY_AUTHORING_PURPOSE, connectionLabel: 'synthetic', imageSupported: false,
    targetSupported, targetModelSha: 's', material: null, submitNonce: null, study: null, saved: { characterId: 'c', revision: 1, profile: kept },
    choices: [{ id: BODY_TWEAK_BINDING, label: 'A', qualifiedStrength: 1 }] });
  const root = new El();
  const ui = new PersonalizeBodyControls(root as unknown as HTMLElement, { confirm: () => true, preview: async () => true, api: {
    getBodyAuthoring: async () => state(), cancelBodyAuthoring: async () => {}, bodyPreviewReceipt: async () => {}, onBodyPreviewCancelled: () => () => {},
    previewFixedBodyBinding: async () => ({ id: 'p', token: 't', revision: 2 }),
    saveBodyBehavior: async () => { kept = { ...profile, label: field('label').value }; return state(); },
  } as never });
  t.after(() => { ui.dispose(); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const field = (id: string) => all(root).find(n => n.dataset.bodyField === id)!;
  const button = (id: string) => all(root).find(n => n.dataset.bodyAction === id)!;
  const type = (id: string, value: string) => { field(id).value = value; field(id).oninput!(); };
  const click = async (id: string) => { assert.equal(button(id).disabled, false, id); button(id).onclick!(); await tick(); };
  const line = () => all(root).find(n => n.className === 'unsaved-sign' && !n.hidden);
  const badged = () => all(root).filter(n => n.className === 'unsaved-badge').map(n => n.parentElement!.textContent);
  ui.select({ id: 'c', name: '合成' });
  const details = all(root).find(n => n.tagName === 'details')!; details.open = true; details.ontoggle!(); await tick();
  return { type, click, line, badged, button, details };
}

test('a saved pose shown as it is says nothing; an edit shows the sign at the changed row; putting it back clears it', async t => {
  const p = await page(t, profile);
  assert.equal(p.line(), undefined);
  p.type('label', '挥一下');
  assert.match(p.line()?.textContent ?? '', /^未保存 · .*「确认保存并启用」/);
  assert.ok(p.button('save').classes.has('unsaved-save'));
  assert.deepEqual(p.badged(), ['你确认的标签']);
  assert.deepEqual(unsavedPages(), ['身体姿态']);
  p.type('label', '抬手');
  assert.equal(p.line(), undefined);
  assert.deepEqual(p.badged(), []);
});
test('while the save button cannot be pressed, the line says what is still missing', async t => {
  const p = await page(t, null);
  p.type('label', '抬手');
  assert.equal(p.button('save').disabled, true);
  assert.equal(p.line()?.textContent, '未保存 · 先选好姿势、情境并填上标签，预览过才能点「确认保存并启用」');
  p.type('binding', BODY_TWEAK_BINDING); p.type('semantic', 'mood.happy');
  assert.equal(p.line()?.textContent, '未保存 · 先点「预览手选姿势」看过，才能点「确认保存并启用」');
  await p.click('preview-fixed');
  assert.match(p.line()?.textContent ?? '', /改完点这一页下面的「确认保存并启用」/);
});
test('a model without a checked pose is told so, not to press a button that cannot be pressed', async t => {
  const p = await page(t, null, false);
  p.type('label', '抬手');
  assert.equal(p.line()?.textContent, '未保存 · 当前模型还没有核对过的姿势，这里改的内容现在存不了');
});
test('saving clears the sign', async t => {
  const p = await page(t, null);
  assert.equal(p.line(), undefined, 'the untouched empty form is not unsaved');
  p.type('binding', BODY_TWEAK_BINDING); p.type('semantic', 'mood.happy'); p.type('label', '抬手');
  assert.ok(p.line());
  await p.click('preview-fixed'); assert.ok(p.line(), 'a preview saves nothing');
  await p.click('save');
  assert.equal(p.line(), undefined); assert.deepEqual(unsavedPages(), []);
});
test('closing the section drops the draft, and the sign with it', async t => {
  const p = await page(t, profile);
  p.type('shoulder', '5'); assert.ok(p.line());
  p.details.open = false; p.details.ontoggle!(); await tick();
  assert.equal(p.line(), undefined);
});
test('the compare: the same number written differently is no change; a part switched on is one', () => {
  const rows = savedBodyValues(profile);
  assert.deepEqual(changedBodyRows(profile, rows.map(value => value === '0.5' ? '0.50' : value)), []);
  assert.deepEqual(changedBodyRows(profile, rows.map((value, at) => at === 7 ? true : value)), [7]);
  assert.deepEqual(changedBodyRows(profile, rows.map((value, at) => at === 3 ? '' : value)), [3]);
});
