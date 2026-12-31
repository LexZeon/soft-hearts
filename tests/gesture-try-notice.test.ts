// Codex T-1777 / T-1782 (docs/claude/2026-12-20-finger-ownership.md): a model with no left elbow still waves in chat with the right hand. The click
// said 「这个模型做不了：能做手势」; it then named the arm part the card could not find. Round 3 (Codex T-1916): one whole arm is enough, as on the
// stage, so the card now says 「缺左前臂，右手照常」 and the try is sent (tests/finger-ownership-card-sides.test.ts); the notice is said only when
// neither arm is whole. The row, the click and the stage say the same thing. The public Gene with its elbows renamed at test time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ModelCapabilityPanel, gestureTryNotice, type ModelCapabilityPanelOptions } from '../src/stage/ModelCapabilityPanel';
import { setUiLanguage } from '../src/foundation/ui-language';
import { StageModelProfile } from '../src/stage/model-profile';
import { deriveModelCapabilities, type ModelCapabilities } from '../shared/stage/model-capability';
import { ArmReach } from '../src/unbound/arm-reach';
import { boneNamed, loadModel } from './helpers/finger-owner-rigs';

class ElementStub {
  children: unknown[] = []; dataset = {}; textContent = ''; className = '';
  append(...nodes: unknown[]) { this.children.push(...nodes); }
  remove() {} setAttribute() {} addEventListener() {}
}

async function click(card: ModelCapabilities): Promise<{ sent: number; text: string }> {
  let sent = 0;
  const options: ModelCapabilityPanelOptions = {
    preview: async () => { sent++; return 'not-ready'; },
    setChoice: async () => assert.fail('no switch is changed'), onError: () => assert.fail('no error'),
  };
  const panel = new ModelCapabilityPanel(new ElementStub() as unknown as HTMLElement, options);
  try {
    panel.update({ modelKey: 'k', targetKey: 'k', loaded: true, settled: true, card } as Parameters<ModelCapabilityPanel['update']>[0]);
    const row = (panel as unknown as { rows: Map<string, { tryButton: { disabled: boolean; onclick: () => void } }> }).rows.get('gesture')!;
    row.tryButton.onclick();
    await Promise.resolve(); await Promise.resolve();
    return { sent, text: (panel as unknown as { status: { textContent: string } }).status.textContent.split('\n')[0] }; // the notice is the status's first line
  } finally { panel.dispose(); }
}

test('T-1777/T-1782: no elbow on either side: the row, the click and the stage agree; the click names the missing parts', async () => {
  const { mesh, close } = await loadModel('gene');
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementStub() } });
  try {
    boneNamed(mesh, '左ひじ').name = 'hinge_unread'; // ui-zh-ok: MMD bone name, renamed so no table reads it
    boneNamed(mesh, '右ひじ').name = 'hinge_unread_r'; // ui-zh-ok: MMD bone name, renamed so no table reads it
    const card = deriveModelCapabilities(new StageModelProfile(mesh, { reviewed: false }).profile);
    assert.equal(card.gesture.detected, false);
    assert.deepEqual([...card.gesture.missing], ['左前臂', '右前臂']);
    const reach = new ArmReach(mesh);
    assert.equal(reach.can('right', 'wave-small'), false);
    assert.equal(reach.can('left', 'wave-small'), false);
    for (const lang of ['zh-CN', 'en'] as const) {
      setUiLanguage(lang);
      const { sent, text } = await click(card);
      assert.equal(sent, 0, 'nothing is sent to the stage');
      assert.equal(text, lang === 'zh-CN' ? '试做挥手要至少一只手臂齐全，还没认出：左前臂、右前臂。' : 'Trying the wave needs at least one whole arm. Not recognised yet: left forearm, right forearm.');
      assert.doesNotMatch(text, /做不了|cannot/);
    }
  } finally {
    setUiLanguage('zh-CN');
    if (old) Object.defineProperty(globalThis, 'document', old); else Reflect.deleteProperty(globalThis, 'document');
    close();
  }
});

test('the notice: a shared name keeps its words, no arm part on the card gives the general rule, a whole card sends the try', () => {
  setUiLanguage('zh-CN');
  const entry = (missing: string[]) => ({ id: 'gesture', detected: false, source: 'none', choice: null, enabled: false, missing }) as unknown as Parameters<typeof gestureTryNotice>[0];
  assert.equal(gestureTryNotice(entry(['左上臂', '右手腕（有重名骨骼）'])), '试做挥手要至少一只手臂齐全，还没认出：左上臂、右手腕（有重名骨骼）。');
  assert.equal(gestureTryNotice(entry([])), '试做挥手要认出至少一侧的上臂、前臂和手腕。');
  assert.equal(gestureTryNotice(entry(['眨眼表情'])), '试做挥手要认出至少一侧的上臂、前臂和手腕。', 'only the arm parts of the card are named');
});
