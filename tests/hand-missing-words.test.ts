// 2026-12-22: when a hand stays down because the arm layer built no side for it, the check-up page says why, beside 能做手势, in plain words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armAbilityReport, type HandMissingReason } from '../src/unbound/arm-ability';
import { ArmReach } from '../src/unbound/arm-reach';
import { handMissingWords } from '../src/stage/hand-missing-words';
import { ModelCapabilityPanel } from '../src/stage/ModelCapabilityPanel';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { parseArmAbilityReport } from '../shared/unbound/arm-ability';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const REASONS: readonly HandMissingReason[] = ['no-arm-chain', 'no-finger-roots', 'finger-roots-incomplete', 'finger-names-unclear', 'finger-numbering-unreadable', 'nonstandard-chain'];
const report = (missing: { left?: HandMissingReason; right?: HandMissingReason }) => ({ modelUrl: 'synthetic', left: [], right: [], missing });

test('one sentence per reason, each different, no technical words, naming the hand', () => {
  const lines = REASONS.map(reason => handMissingWords(report({ left: reason }))[0]!);
  assert.equal(new Set(lines).size, REASONS.length);
  for (const line of lines) { assert.ok(line.startsWith('左手'), line); assert.doesNotMatch(line, /指根|骨头链|手臂链|VRM|PMX/); }
  assert.deepEqual(handMissingWords(report({ left: 'no-arm-chain', right: 'no-finger-roots' })).map(line => line.slice(0, 2)), ['右手', '左手']);
  assert.deepEqual(handMissingWords({ modelUrl: 'synthetic', left: [], right: [] }), []);
  assert.deepEqual(handMissingWords(null), []);
});
test('English: every sentence is translated', () => {
  setUiLanguage('en');
  try { for (const reason of REASONS) { const [line] = handMissingWords(report({ right: reason })); assert.doesNotMatch(line!, /[\u4e00-\u9fff]/); assert.match(line!, /^Right hand: /); } }
  finally { setUiLanguage('zh-CN'); }
});
test('the reason travels with the report the stage builds, and only when a hand has one; the host leaves it behind', async () => {
  const { mesh, model } = await syntheticStandardBody('1.0', syntheticVrm({ face: 'full', fingers: false }));
  const built = armAbilityReport(new ArmReach(mesh, model), 'u')!;
  assert.deepEqual(built.missing, { left: 'finger-roots-incomplete', right: 'finger-roots-incomplete' });
  assert.equal(handMissingWords(built).length, 2);
  assert.equal('missing' in parseArmAbilityReport(built)!, false);
  assert.equal('missing' in armAbilityReport({ can: () => true, noHand: () => undefined }, 'u')!, false);
});
test('the page shows the sentences under 能做手势, and nothing when both hands were built', t => {
  class El {
    children: El[] = []; textContent = ''; className = ''; hidden = false; disabled = false; checked = false; type = ''; id = ''; dataset: Record<string, string> = {};
    append(...kids: El[]) { this.children.push(...kids); } setAttribute() {} remove() {}
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new El() } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const all = (node: El): El[] => [node, ...node.children.flatMap(all)];
  const root = new El();
  const panel = new ModelCapabilityPanel(root as unknown as HTMLElement, { preview: async () => ({} as never), setChoice: async () => null, onError: () => {} });
  const why = () => all(root).find(node => node.className === 'model-capability-hand-why')!;
  assert.equal(why().hidden, true);
  panel.setArms(report({ left: 'no-finger-roots' }));
  assert.equal(why().hidden, false); assert.equal(why().textContent, handMissingWords(report({ left: 'no-finger-roots' })).join('\n'));
  const gesture = all(root).find(node => node.dataset.capability === 'gesture')!;
  assert.ok(all(gesture).includes(why()), 'it sits in the gesture row');
  panel.setArms({ modelUrl: 'synthetic', left: [], right: [] });
  assert.equal(why().hidden, true); assert.equal(why().textContent, '');
  panel.dispose();
});
