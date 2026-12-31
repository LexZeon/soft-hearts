import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveModelCapabilities, type CapabilityProfile } from '../shared/stage/model-capability';
import { ModelCapabilityPanel } from '../src/stage/ModelCapabilityPanel';
import { lidsViewOf } from '../src/unbound/model/lid-shape-choice';
import type { LidRead } from '../src/unbound/model/lid-closing';

class ElementStub {
  children: ElementStub[] = [];
  dataset: Record<string, string> = {};
  id = '';
  disabled = false;
  textContent = '';
  append(...items: ElementStub[]) { this.children.push(...items); }
  setAttribute() {}
  remove() {}
}

for (const side of ['left', 'right', 'pair', 'both', 'legacy'] as const) {
  test('eye preview affordance: ' + side, t => {
    const elements: ElementStub[] = [];
    const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
      createElement() { const el = new ElementStub(); elements.push(el); return el; },
    } });
    t.after(() => { if (old) Object.defineProperty(globalThis, 'document', old); else Reflect.deleteProperty(globalThis, 'document'); });
    const slots = side === 'both' ? { blink: 0 } : side === 'left' ? { blinkLeft: 0 }
      : side === 'right' ? { blinkRight: 0 } : { blinkLeft: 0, blinkRight: 1 };
    const morphs: CapabilityProfile['morphs'] = Object.fromEntries(Object.entries(slots).map(([key, index]) => [key, { index }]));
    const card = deriveModelCapabilities({ morphs, bones: { map: {} } });
    const read = (yes: boolean): LidRead => ({ why: yes ? 'shuts-at-one' : 'no-blink', eyes: [], point: null, reshaped: false });
    const panel = new ModelCapabilityPanel(new ElementStub() as unknown as HTMLElement, {
      async preview() { throw Error('unexpected preview'); }, async setChoice() {}, onError: assert.fail,
    });
    panel.update({ card, targetKey: 'toy' } as Parameters<ModelCapabilityPanel['update']>[0]);
    panel.setLids(lidsViewOf({ blink: read('blink' in slots), blinkLeft: read('blinkLeft' in slots), blinkRight: read('blinkRight' in slots) },
      { modelKey: 'toy', on: true }, side === 'legacy' ? undefined : slots));
    const blocked = side !== 'both' && side !== 'legacy';
    for (const id of ['close-eyes', 'lid-shape']) {
      assert.equal(elements.find(el => el.id === 'model-capability-try-' + id)!.disabled, blocked);
    }
    assert.equal(elements.find(el => el.id === 'model-capability-lid-shape')!.disabled, false);
    assert.equal(elements.filter(el => el.textContent.includes('单眼')).length, blocked ? 2 : 0);
  });
}
