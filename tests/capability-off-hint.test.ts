import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelCapabilityPanel } from '../src/stage/ModelCapabilityPanel';
import { MODEL_CAPABILITY_IDS, type ModelCapabilities, type ModelCapabilityEntry, type ModelCapabilityId } from '../shared/stage/model-capability';
import { registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';
import { ENGLISH_CHARACTER_UI_COPY } from '../shared/foundation/ui-copy.character.en';

class NodeStub {
  children: NodeStub[] = [];
  dataset: Record<string, string> = {};
  className = ''; textContent = ''; disabled = false;
  onclick?: () => void;
  append(...nodes: NodeStub[]) { this.children.push(...nodes); }
  remove() {}
  setAttribute() {}
  all(): NodeStub[] { return [this, ...this.children.flatMap(n => n.all())]; }
}

function fixture(en = false) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new NodeStub() } });
  if (en) { registerUiMessages({ en: ENGLISH_CHARACTER_UI_COPY, 'zh-CN': {} }); setUiLanguage('en'); }
  const root = new NodeStub();
  const options = { preview: async () => 'cannot' as const, setChoice: async () => {}, onError: () => {} };
  const panel = new ModelCapabilityPanel(root as unknown as HTMLElement, options);
  const row = (id: ModelCapabilityId) => root.all().find(n => n.dataset.capability === id)!;
  const text = (id: ModelCapabilityId) => row(id).all().find(n => n.className === 'model-capability-detail')!.textContent;
  function update(key: string, enabled = false, detected = true) {
    const entry = (id: ModelCapabilityId): ModelCapabilityEntry => ({ id, enabled, detected, missing: [], source: detected ? 'name' : 'none', choice: enabled ? 'on' : 'off' });
    const card = Object.fromEntries(MODEL_CAPABILITY_IDS.map(id => [id, entry(id)])) as ModelCapabilities;
    panel.update({ modelKey: key, targetKey: key, card, loaded: true, checking: false, record: null, adaptation: null, waitingForReload: false });
    panel.setLids({ modelKey: key, blinks: true, on: false, point: null, reshaped: false, shutsAtOne: true });
  }
  return { root, row, text, update, close() {
    panel.dispose(); if (en) setUiLanguage('zh-CN');
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor); else Reflect.deleteProperty(globalThis, 'document');
  } };
}

test('disabled eye trial: a reason in the clicked row as well as the existing status', async () => {
  const f = fixture();
  try {
    f.update('a');
    const button = f.row('closeEyes').all().find(n => n.dataset.modelCapability === 'try')!;
    assert.equal(button.disabled, false); button.onclick!();
    await new Promise(r => setImmediate(r));
    const words = '「能闭眼」关着，打开后再试。';
    assert.ok(f.root.all().some(n => n.className === 'model-capabilities-status' && n.textContent.includes(words)));
    assert.ok(f.text('closeEyes').includes(words));
    assert.match(f.text('closeEyes'), /名字认出/u);
    f.update('a', true); assert.doesNotMatch(f.text('closeEyes'), /打开后再试/u);
    f.update('a'); f.update('b', false, false); assert.doesNotMatch(f.text('closeEyes'), /打开后再试/u);
  } finally { f.close(); }
});

test('no disabled hint for the independent lid shape preview', () => {
  const f = fixture();
  try { f.update('m'); assert.doesNotMatch(f.text('lidShape'), /打开后再试/u); }
  finally { f.close(); }
});

test('the existing English reason is visible before preview too', () => {
  const f = fixture(true);
  try { f.update('m'); assert.match(f.text('mouth'), /is off\. Turn it on, then try again\./u); }
  finally { f.close(); }
});
