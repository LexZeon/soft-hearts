// Finger ownership round 3, step 2 (docs/claude/2026-12-20-finger-ownership.md「第三轮」; Codex T-1916): one side's wrist unclear or an arm part
// missing. The stage waves 试一下 with the whole arm (window-capability.ts waveArmFound: the right else the left) and her greeting plays on the
// right, yet the card asked for both arms and refused the try locally. Now 能做手势 needs one whole arm (model-capability.ts eitherArm): the card
// says which side is out and that the other works as usual, 试一下 is sent, the stage plays it; with neither arm whole it still says what is
// missing. On the bundled Gene with bones added or renamed in memory. ui-zh-ok: MMD bone names and the card's words below
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Skeleton, type SkinnedMesh } from 'three';
import { ModelCapabilityPanel, sideOutWords, type ModelCapabilityPanelOptions } from '../src/stage/ModelCapabilityPanel';
import { setUiLanguage } from '../src/foundation/ui-language';
import { StageModelProfile } from '../src/stage/model-profile';
import { deriveModelCapabilities, type ModelCapabilities } from '../shared/stage/model-capability';
import { missingNeeds } from '../shared/stage/model-capability-check';
import { herActionSupport } from '../shared/actions/her-actions';
import { WindowCapabilityPreviews, type WindowCapabilityContext } from '../src/unbound/window-mode/window-capability';
import { ArmReach } from '../src/unbound/arm-reach';
import { boneNamed, loadModel } from './helpers/finger-owner-rigs';

type Side = 'left' | 'right';
const P: Readonly<Record<Side, string>> = { left: '左', right: '右' };

/** A weightless second wrist under that side's elbow (Codex T-1888 / T-1916's same-elbow twin): the side's wrist is unclear. */
function twinWrist(mesh: SkinnedMesh, side: Side, name: string): void {
  const b = new Bone(); b.name = name; b.position.set(side === 'left' ? 1 : -1, 0, 0);
  boneNamed(mesh, `${P[side]}ひじ`).add(b);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton([...mesh.skeleton.bones, b]), mesh.bindMatrix);
}

class ElementStub {
  children: unknown[] = []; dataset = {}; textContent = ''; className = '';
  append(...nodes: unknown[]) { this.children.push(...nodes); }
  remove() {} setAttribute() {} addEventListener() {}
}

/** The 能做手势 row's words and what one click of its 试一下 does (sent to the stage, and the notice). */
async function rowAndClick(card: ModelCapabilities): Promise<{ row: string; sent: number; notice: string }> {
  let sent = 0;
  const options: ModelCapabilityPanelOptions = {
    preview: async () => { sent++; return 'shown'; },
    setChoice: async () => assert.fail('no switch is changed'), onError: () => assert.fail('no error'),
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementStub() } });
  const panel = new ModelCapabilityPanel(new ElementStub() as unknown as HTMLElement, options);
  try {
    panel.update({ modelKey: 'k', targetKey: 'k', loaded: true, settled: true, card } as Parameters<ModelCapabilityPanel['update']>[0]);
    const row = (panel as unknown as { rows: Map<string, { detail: { textContent: string }; tryButton: { onclick: () => void } }> }).rows.get('gesture')!;
    const words = row.detail.textContent.split(' · ')[0];
    row.tryButton.onclick();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    return { row: words, sent, notice: (panel as unknown as { status: { textContent: string } }).status.textContent.split('\n')[0] };
  } finally {
    panel.dispose();
    if (old) Object.defineProperty(globalThis, 'document', old); else Reflect.deleteProperty(globalThis, 'document');
  }
}

/** The companion's stage answer to 试一下 能做手势 with this card (she is drawn and free). */
function stageTries(mesh: SkinnedMesh, card: ModelCapabilities): boolean {
  const ctx: WindowCapabilityContext = { ready: true, card, faceBlocked: false, mouthBlocked: false, lids: true, mouth: true, mood: true, blush: true,
    head: true, headOwned: false, drowsy: true, tears: true, free: true };
  return new WindowCapabilityPreviews().start('gesture', mesh, ctx);
}

const CASES: readonly { label: string; edit(mesh: SkinnedMesh): void; out: Side; missing: string[]; ask: string; zh: string; en: string }[] = [
  { label: 'T-1916: two left wrists under one elbow (the same name)', edit: mesh => twinWrist(mesh, 'left', '左手首'), out: 'left', missing: ['左手腕（有重名骨骼）'], ask: 'wristLeft',
    zh: '左手腕有重名骨骼，右手照常', en: 'The left wrist shares its name with another bone; the right hand works as usual' },
  { label: 'T-1916: two right wrists under one elbow (an alias)', edit: mesh => twinWrist(mesh, 'right', 'RightHand'), out: 'right', missing: ['右手腕（有重名骨骼）'], ask: 'wristRight',
    zh: '右手腕有重名骨骼，左手照常', en: 'The right wrist shares its name with another bone; the left hand works as usual' },
  { label: 'T-1777: no left elbow', edit: mesh => { boneNamed(mesh, '左ひじ').name = 'hinge_unread'; }, out: 'left', missing: ['左前臂'], ask: 'elbowLeft',
    zh: '缺左前臂，右手照常', en: 'Missing left forearm; the right hand works as usual' },
];

test('T-1916 / T-1777: one arm out: the card says which side and that the other works, 试一下 is sent, the stage plays it', async () => {
  for (const c of CASES) {
    const { mesh, close } = await loadModel('gene');
    try {
      c.edit(mesh);
      const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
      const card = deriveModelCapabilities(profile);
      assert.equal(card.gesture.detected, true, `${c.label}: one whole arm is enough`);
      assert.equal(card.gesture.enabled, true, c.label);
      assert.deepEqual(card.gesture.sideOut, { side: c.out, missing: c.missing }, c.label);
      assert.deepEqual([...card.gesture.missing], [], c.label);
      assert.equal(stageTries(mesh, card), true, `${c.label}: the stage plays 试一下 with the whole arm`);
      const other = c.out === 'left' ? 'right' : 'left';
      assert.equal(new ArmReach(mesh).can(other, 'wave-small'), true, `${c.label}: the ${other} hand waves`);
      // The action checks: the same rule per side (herActionMissing over profileBoneState). Round 4 (Codex T-1946): the greeting waves the arm
      // that is whole, so it is offered with either arm out.
      assert.equal(herActionSupport(profile)['hello-wave'].ok, true, `${c.label}: the greeting waves the whole arm`);
      // haiku is still asked for the side that is out (a renamed bone it may find), as before.
      assert.ok(missingNeeds(profile).bones.includes(c.ask as never), `${c.label}: ${JSON.stringify(missingNeeds(profile))}`);
      for (const lang of ['zh-CN', 'en'] as const) {
        setUiLanguage(lang);
        const { row, sent, notice } = await rowAndClick(card);
        assert.equal(row, lang === 'zh-CN' ? c.zh : c.en, `${c.label} (${lang})`);
        assert.equal(sent, 1, `${c.label} (${lang}): 试一下 is sent`);
        assert.doesNotMatch(notice, /做不了|还没认出|cannot|Not recognised/, `${c.label} (${lang})`);
      }
    } finally { setUiLanguage('zh-CN'); close(); }
  }
});

test('neither arm whole: the card still says what is missing, 试一下 is not sent, the stage does not play it', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    twinWrist(mesh, 'left', '左手首'); twinWrist(mesh, 'right', '右手首');
    const card = deriveModelCapabilities(new StageModelProfile(mesh, { reviewed: false }).profile!);
    assert.equal(card.gesture.detected, false);
    assert.equal(card.gesture.sideOut, undefined);
    assert.deepEqual([...card.gesture.missing], ['左手腕（有重名骨骼）', '右手腕（有重名骨骼）']);
    assert.equal(stageTries(mesh, card), false);
    for (const lang of ['zh-CN', 'en'] as const) {
      setUiLanguage(lang);
      const { sent, notice } = await rowAndClick(card);
      assert.equal(sent, 0);
      assert.equal(notice, lang === 'zh-CN' ? '试做挥手要至少一只手臂齐全，还没认出：左手腕（有重名骨骼）、右手腕（有重名骨骼）。'
        : 'Trying the wave needs at least one whole arm. Not recognised yet: left wrist (shares its name with another bone), right wrist (shares its name with another bone).');
    }
  } finally { setUiLanguage('zh-CN'); close(); }
});

test('the row words: shared names and missing parts of one side together; a whole card gives no side words', () => {
  setUiLanguage('zh-CN');
  assert.equal(sideOutWords({ side: 'left', missing: ['左前臂（有重名骨骼）', '左手腕（有重名骨骼）'] }), '左前臂、左手腕有重名骨骼，右手照常');
  assert.equal(sideOutWords({ side: 'right', missing: ['右手腕（有重名骨骼）', '右前臂'] }), '右手腕有重名骨骼，缺右前臂，左手照常');
  const whole = deriveModelCapabilities({ morphs: {}, bones: { map: { armLeft: {}, armRight: {}, elbowLeft: {}, elbowRight: {}, wristLeft: {}, wristRight: {} } } });
  assert.equal(whole.gesture.detected, true);
  assert.equal(whole.gesture.sideOut, undefined);
  const none = deriveModelCapabilities({ morphs: {}, bones: { map: {} } });
  assert.equal(none.gesture.detected, false, 'no arm at all');
  assert.deepEqual([...none.gesture.missing], ['左上臂', '右上臂', '左前臂', '右前臂', '左手腕', '右手腕']);
});
