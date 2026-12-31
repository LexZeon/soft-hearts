import test from 'node:test';
import assert from 'node:assert/strict';
import { SoftLayerPage, type SoftLayerPagePorts } from '../src/settings/soft-layer-page';
import { defaultDeformSettings, type SoftReport } from '../shared/stage';

const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

// Exercise the real page with only an in-memory document and ports. Every render looks up the feel hint once.
export async function replay() {
  let renders = 0, asks = 0, pulses = 0;
  const doc = { hidden: true, activeElement: null as NodeStub | null,
    createElement: () => new NodeStub(), createTextNode: () => new NodeStub() };
  const nodes: NodeStub[] = [];
  class NodeStub {
    ownerDocument = doc;
    dataset = {};
    classList = { toggle() {} };
    isConnected = true;
    id = ''; value = ''; textContent = ''; title = ''; checked = false; disabled = false; hidden = false;
    get valueAsNumber() { return Number(this.value); }
    oninput?: () => void;
    onchange?: () => void;
    constructor() { nodes.push(this); }
    setAttribute() {}
    append() {}
    replaceChildren() {}
    getClientRects() { return [1]; }
    querySelector(sel: string) {
      if (sel === '#soft-layer-feel-hint') renders++;
      return nodes.find(n => '#' + n.id === sel);
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  try {
    const base = defaultDeformSettings();
    let report: SoftReport = { model: true, looked: true, supported: true, scene: 1, where: 'window', status: [] };
    let settings!: (s: typeof base) => void, scene!: (s: SoftReport) => void;
    const listeners = new Set<(on: boolean) => void>(), timers = new Set<() => void>();
    const mood = (on: boolean) => { pulses++; for (const f of listeners) f(on); };
    let resolve!: (on: boolean) => void;
    const lab = { open: async () => {}, developerMode: () => new Promise<boolean>(r => { resolve = r; }),
      developerModeChanged(f: (on: boolean) => void) { listeners.add(f); return () => listeners.delete(f); } };
    const ports: SoftLayerPagePorts = {
      get: async () => base, save: async () => { throw Error('synthetic rollback'); },
      changed(f) { settings = f; return () => {}; }, reportChanged(f) { scene = f; return () => {}; },
      report: async () => { asks++; return report; }, tryOut: async () => 'shown', lab,
    };
    function mount() {
      nodes.length = 0;
      return new SoftLayerPage(new NodeStub() as unknown as HTMLElement, ports, {
        every(run, ms) { assert.equal(ms, 4000); timers.add(run); return () => timers.delete(run); },
      });
    }
    const el = (id: string) => nodes.find(n => n.id === id)!;
    const labShown = () => !el('soft-layer-lab').hidden;
    const frames: { name: string; renders: number; state: unknown }[] = [];
    function mark(name: string) {
      const dom = nodes.map(n => [n.id, n.value, n.textContent, n.title, n.checked, n.disabled, n.hidden]);
      frames.push({ name, renders, state: { dom, lab: labShown(), enabled: el('soft-layer-enabled').checked,
        scene: report.scene, asks, pulses, hidden: doc.hidden, listeners: listeners.size } });
    }
    const page = mount();
    mark('mount');
    mood(true); assert(labShown()); mark('early');
    resolve(false); await settle(); assert(!labShown()); mark('read');
    mood(true); assert(labShown()); mark('corrected');
    for (let i = 0; i < 180; i++) mood(true);
    mark('idle');
    mood(false); mood(false); assert(!labShown()); mark('off');
    settings({ ...base, enabled: true }); assert(el('soft-layer-enabled').checked); mark('options');
    report = { ...report, scene: 2, where: 'unbound', model: false, looked: false, supported: false };
    scene(report); mood(false); for (const f of timers) f(); assert.equal(asks, 1); mark('model');
    report = { ...report, scene: 3, model: true, looked: true, supported: true };
    doc.hidden = false; for (const f of timers) f(); await settle(); assert.equal(asks, 2); mark('shown');
    for (const id of ['box-amount', 'grab-rebound', 'box-breath']) {
      const input = el('soft-tool-' + id), expected = input.value;
      assert(expected);
      doc.activeElement = input; input.value = '0.123';
      settings(base); mood(false); assert.equal(input.value, '0.123');
      doc.activeElement = null; mood(false); assert.equal(input.value, expected, id);
      mark(id);
    }
    const drag = el('soft-tool-box-amount'), previous = drag.value;
    drag.value = '0.123'; drag.oninput!(); mood(false);
    assert.equal(drag.value, previous, 'a cancelled input is reconciled even without change');
    mark('cancel');
    const master = el('soft-layer-enabled');
    master.checked = true; master.onchange!(); mood(false); mark('pending');
    await settle(); assert.equal(master.checked, false); mark('rollback');
    page.dispose(); const count = renders; mood(true); assert.equal(renders, count);
    assert.equal(listeners.size + timers.size, 0); mark('disposed');
    const next = mount(); resolve(true); await settle(); assert(labShown()); mark('rebound');
    mood(true); mood(false); assert(!labShown()); mark('last');
    next.dispose();
    return frames;
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('soft layer skips a repeated developer-mode value, but keeps a focused slider and other updates correct', async () => {
  const frames = await replay(); // the in-replay asserts hold: lab shown/hidden, a focused slider written back after blur, a cancelled input reconciled, a rollback shown
  const count = (name: string) => frames.find(f => f.name === name)!.renders;
  assert.equal(count('idle') - count('corrected'), 0, '180 unchanged developer-mode notices should not rebuild the page');
  assert.equal(count('off') - count('idle'), 1, 'the first notice that changes the value renders at once; the repeat does not');
});
