// Codex T-1159, T-1162, T-1163 (docs/claude/2026-12-15-arm-release-receipt.md): the check-up page's 能做手势 row and its 试一下.
//  - The row said "（挥手照常）" ("waving as usual") whenever either hand's bones carried a wave, while the try sent nothing (a model without a right
//    wrist name is stopped on the page). Now the line says only what the arm layer's report says, per side, in Chinese and English, and never
//    promises that a try moves. Two complete hands, and no report, keep the text as it was, byte for byte.
//  - With both wrists named but hung off the arm chain, the companion answered "shown" and the wave was skipped on its first frame ("已在桌宠上试了一下",
//    nothing moved). The companion now checks its own arms (armOn, the pose reaction's wave picks the same way) on both sides before it begins the try.
// Real modules: ModelCapabilityPanel (an element stub for the DOM), WindowCapabilityPreviews, armOn on synthetic skeletons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { ModelCapabilityPanel, WAVE_PREVIEW_NOTE, armsWords } from '../src/stage/ModelCapabilityPanel';
import { MODEL_CAPABILITY_IDS, type ModelCapabilities } from '../shared/stage/model-capability';
import { ARM_GESTURE_POSES, type ArmAbilityReport } from '../shared/unbound/arm-ability';
import { currentUiLanguage, registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';
import { ENGLISH_CHARACTER_UI_COPY } from '../shared/foundation/ui-copy.character.en';
import { ENGLISH_MODEL_CAPABILITY_UI_COPY } from '../shared/foundation/ui-copy.model-capability.en';
import { WindowCapabilityPreviews, type WindowCapabilityContext } from '../src/unbound/window-mode/window-capability';
import { standardMesh } from '../src/unbound/model/standard-skeleton';
import { releaseRig } from './helpers/hand-release-run';

class ElementStub {
  children: ElementStub[] = [];
  dataset: Record<string, string> = {};
  className = ''; textContent = ''; hidden = false; disabled = false; checked = false; type = '';
  append(...nodes: ElementStub[]) { this.children.push(...nodes); }
  setAttribute() {}
  addEventListener() {}
  remove() {}
  all(): ElementStub[] { return [this, ...this.children.flatMap(n => n.all())]; }
}

type Side = ArmAbilityReport['right'];
const ALL: Side = [...ARM_GESTURE_POSES], WAVES: Side = ['wave-small', 'wave-big'];
/** The gesture row as the panel paints it: the card (`state`), then the arm report (null: none). */
function gestureRow(report: { left: Side; right: Side } | null, en: boolean, state: 'on' | 'missing' | 'off' = 'on'): string {
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document'), lang = currentUiLanguage();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementStub() } });
  registerUiMessages({ en: { ...ENGLISH_CHARACTER_UI_COPY, ...ENGLISH_MODEL_CAPABILITY_UI_COPY } });
  setUiLanguage(en ? 'en' : 'zh-CN');
  try {
    const root = new ElementStub();
    const panel = new ModelCapabilityPanel(root as unknown as HTMLElement, { preview: async () => 'cannot', setChoice: async () => {}, onError() {} });
    const card = Object.fromEntries(MODEL_CAPABILITY_IDS.map(id => [id, { id, enabled: state === 'on', detected: state !== 'missing',
      missing: state === 'missing' ? ['右手腕'] : [], source: state === 'missing' ? 'none' : 'name', choice: null }])) as unknown as ModelCapabilities;
    panel.update({ modelKey: 'k', targetKey: 'k', card, loaded: true, checking: false, record: null, adaptation: null, waitingForReload: false } as never);
    panel.setArms(report ? { modelUrl: 'here', ...report } : null);
    const text = root.all().find(n => n.dataset.capability === 'gesture')!.all().find(n => n.className === 'model-capability-detail')!.textContent;
    panel.dispose();
    return text;
  } finally {
    setUiLanguage(lang);
    if (doc) Object.defineProperty(globalThis, 'document', doc); else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('two complete hands, and no report, keep the row byte for byte (Chinese and English)', () => {
  for (const en of [false, true]) for (const state of ['on', 'off', 'missing'] as const) {
    const none = gestureRow(null, en, state);
    assert.equal(gestureRow({ left: ALL, right: ALL }, en, state), none, `${en ? 'en' : 'zh'} ${state}`);
    // Round 11 (Codex T-1758): a left hand with no wave beside a complete right hand gets one sentence on the row (tests/arm-left-wave-note.test.ts); nothing else on it changes.
    assert.equal(gestureRow({ left: [], right: ALL }, en, state).startsWith(none), true, 'the row itself is unchanged');
  }
  assert.equal(gestureRow(null, false), '有 · 名字认出 · 聊天时抬手比划、挥挥手');
  assert.equal(armsWords(null), '');
  assert.equal(armsWords({ modelUrl: 'x', left: ALL, right: ALL }), '');
});

test('a missing right wrist: the row says what each hand\'s bones carry, and never that waving goes on as usual', () => {
  const zh = gestureRow({ left: ALL, right: [] }, false, 'missing'), en = gestureRow({ left: ALL, right: [] }, true, 'missing');
  assert.doesNotMatch(zh, /照常/);
  assert.doesNotMatch(en, /works|as usual/i);
  assert.equal(zh, '缺右手腕 · 聊天时抬手比划、挥挥手 · 边说边比划时，手放脸边、比V改用左手（右手做不了）。从骨骼看：右手挥手、手放脸边、比V都做不了，左手能挥手、手放脸边、比V' + WAVE_PREVIEW_NOTE);
  assert.match(en, /^Missing .* · While talking, hand to cheek, V sign goes to her left hand \(her right cannot\)\. From the bones: right hand cannot do any of waving, hand to cheek, V sign; left hand can do waving, hand to cheek, V sign\. This line covers only the hand-shape gestures\b.*$/);
  assert.doesNotMatch(en, /[一-鿿]/, 'no Chinese left in English');
});

test('each side is said as reported: waves only, both the same, neither, and a right hand that waves but cannot reach her face', () => {
  assert.equal(armsWords({ modelUrl: 'vrm', left: WAVES, right: WAVES }), '做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手能挥手');
  assert.equal(armsWords({ modelUrl: 'off-chain', left: [], right: [] }), '做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手挥手、手放脸边、比V都做不了' + WAVE_PREVIEW_NOTE);
  assert.equal(armsWords({ modelUrl: 'one', left: [], right: ['wave-small', 'vsign'] }), '做不了手放脸边（两只手都不行）。从骨骼看：右手能挥手、比V，左手挥手、手放脸边、比V都做不了' + WAVE_PREVIEW_NOTE);
  for (const report of [{ left: WAVES, right: WAVES }, { left: [] as Side, right: [] as Side }, { left: ALL, right: WAVES }]) {
    const en = gestureRow(report, true);
    assert.doesNotMatch(en, /[一-鿿]/);
    assert.match(en, /From the bones: /);
  }
});

// ── T-1163: the try knows before it begins that no arm can wave ──

/** A two-armed body; `hung`: both wrists keep their names but hang off the upper body (not under their elbows). */
function body(hung: 'none' | 'both' | 'right'): ReturnType<typeof standardMesh> {
  if (hung === 'none') return releaseRig();
  const specs: Parameters<typeof standardMesh>[0][number][] = [];
  const bone = (name: string, parent: number, x: number, y: number) => specs.push({ name, slot: null, finger: null, parent, position: new Vector3(x, y, 0) } as never) - 1;
  bone('上半身', -1, 0, 13); bone('頭', 0, 0, 16); // ui-zh-ok: MMD bone names
  for (const [side, d] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok: MMD bone names
    const upper = bone(`${side}腕`, 0, 1.65 * d, 14), elbow = bone(`${side}ひじ`, upper, 4 * d, 12.5); // ui-zh-ok: MMD bone names
    const off = hung === 'both' || (hung === 'right' && d === -1);
    bone(`${side}手首`, off ? 0 : elbow, 6 * d, 11); // ui-zh-ok: MMD bone names
  }
  return standardMesh(specs, []);
}
const FREE: WindowCapabilityContext = { ready: true, card: Object.fromEntries(MODEL_CAPABILITY_IDS.map(id => [id, { id, enabled: true, detected: true, missing: [], source: 'name', choice: null }])) as unknown as ModelCapabilities,
  faceBlocked: false, mouthBlocked: false, lids: true, mouth: true, mood: true, blush: true, head: true, headOwned: false, drowsy: true, tears: true, free: true };

test('试一下 能做手势: a body whose wrists both hang off the arm chain is refused before the try begins; one whole arm is enough', () => {
  assert.equal(new WindowCapabilityPreviews().start('gesture', body('both'), FREE), false, 'no whole arm: never answered as shown');
  assert.equal(new WindowCapabilityPreviews().start('gesture', body('right'), FREE), true, 'the left arm is whole: the wave uses it');
  assert.equal(new WindowCapabilityPreviews().start('gesture', body('none'), FREE), true);
  // Not a skeleton (an owner token): nothing to check, as before.
  assert.equal(new WindowCapabilityPreviews().start('gesture', {}, FREE), true);
  // The other rows do not ask for an arm.
  assert.equal(new WindowCapabilityPreviews().start('closeEyes', body('both'), FREE), true);
});
