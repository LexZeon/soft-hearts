// 2026-12-22: a voice bound to the model can be taken off (「解除这个模型绑定的声音」) and taken back. Only the one binding that supplies the voice is
// touched; the card, the other bindings and the keys stay; the page says beforehand who reads her afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { boundVoiceInUse } from '../shared/voice/bound-voice-in-use';
import { planUnbind, restoreUnbound } from '../shared/voice/unbind-bound-voice';
import { followedVoice } from '../shared/voice/character-voice-settle';
import { validateTtsConfig } from '../electron/voice/tts';
import { applyVoiceDraft } from '../src/voice/audition-voice';
import { withVoiceStyle } from '../electron/safety/agent-channel/tools/voice';
import { BoundVoiceUnbinder } from '../src/voice/bound-voice-unbind';
import { setBoundVoiceActions } from '../src/foundation/bound-voice-actions';
import { attachBoundVoiceNote } from '../src/foundation/bound-voice-note';
import { setUiLanguage } from '../shared/foundation/ui-language';

const ORIGINAL = 'original.pmx', OTHER = 'other.pmx', BOUND = 'bound-voice-one';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const card = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' } };
function settings(modelPath = ORIGINAL, bindings = [{ characterId: 'c', modelPath: ORIGINAL, fishVoiceId: BOUND }, { characterId: 'c', modelPath: OTHER, fishVoiceId: 'other-voice' },
  { characterId: 'someone', modelPath: ORIGINAL, fishVoiceId: 'their-voice' }]): VoiceSettings {
  const tts: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', introduced: true, styleBindings: bindings.map(item => ({ ...style, ...item })) };
  return { model: { path: modelPath }, tts } as VoiceSettings;
}
const ids = (s: VoiceSettings | { tts: TtsConfig }) => s.tts!.styleBindings!.map(item => item.fishVoiceId);

test('only the supplying binding loses its id, the plan says who reads her, and the card is not moved', () => {
  const s = settings(), plan = planUnbind(s, card, ORIGINAL)!;
  assert.deepEqual(ids(plan), ['', 'other-voice', 'their-voice']);
  assert.equal(plan.borrowed, false);
  assert.equal(plan.after, 'instrument');
  const next = { ...s, tts: plan.tts };
  assert.equal(characterTtsConfig(next, card, ORIGINAL).voicePlan?.used, plan.after);
  assert.equal(boundVoiceInUse(next, card, ORIGINAL), null);
  assert.equal(followedVoice(s, next, card), null);
  assert.deepEqual(ids(s), [BOUND, 'other-voice', 'their-voice'], 'the settings given are not edited in place');
  assert.deepEqual(ids({ tts: restoreUnbound(plan.tts, plan.receipt)! }), [BOUND, 'other-voice', 'their-voice']);
});
test('a voice held on another model is said to be borrowed, and that binding is the one emptied', () => {
  const s = settings('third.pmx', [{ characterId: 'c', modelPath: ORIGINAL, fishVoiceId: BOUND }]);
  const plan = planUnbind(s, card, 'third.pmx')!;
  assert.equal(plan.borrowed, true);
  assert.deepEqual(ids(plan), ['']);
});
test('nothing to take off: her own id on the card, or no bound voice', () => {
  assert.equal(planUnbind(settings(), { id: 'c', voice: { provider: 'fish', voiceId: 'card-own' } }, ORIGINAL), null);
  assert.equal(planUnbind(settings(ORIGINAL, []), card, ORIGINAL), null);
});
test('the take-back never overwrites a voice chosen since', () => {
  const plan = planUnbind(settings(), card, ORIGINAL)!;
  const later = { ...plan.tts, styleBindings: plan.tts.styleBindings!.map((item, at) => at === 0 ? { ...item, fishVoiceId: 'chosen-later' } : item) };
  assert.equal(restoreUnbound(later, plan.receipt), null);
});

// The host's side of a save: the form is validated (electron/voice/tts.ts), then her card follows a voice chosen for her (followedVoice).
const hostSave = (previous: VoiceSettings, tts: TtsConfig, subject: Parameters<typeof followedVoice>[2]) => {
  const next = { ...previous, tts: validateTtsConfig(structuredClone(tts)) };
  return { next, followed: followedVoice(previous, next, subject) };
};
test('taking it off and back never writes a voice onto her card', () => {
  const s = settings(), plan = planUnbind(s, card, ORIGINAL)!;
  const off = hostSave(s, plan.tts, card);
  assert.equal(off.followed, null);
  const back = hostSave(off.next, restoreUnbound(off.next.tts, plan.receipt)!, card);
  assert.equal(back.followed, null, 'the take-back is not a new choice: her card stays without an id');
  assert.equal(ids(back.next)[0], BOUND);
  assert.ok(boundVoiceInUse(back.next, card, ORIGINAL), 'the bound voice reads her again, and can be taken off again');
});
test('an id typed for her after taking the voice off is still her choice, also the same id', () => {
  const s = settings(), off = hostSave(s, planUnbind(s, card, ORIGINAL)!.tts, card);
  for (const typed of [BOUND, 'another-one']) {
    const tts = { ...off.next.tts!, styleBindings: off.next.tts!.styleBindings!.map((item, at) => at === 0 ? { ...item, fishVoiceId: typed } : item) };
    assert.equal(hostSave(off.next, tts, card).followed?.voiceId, typed);
  }
});

test('saving the voice page or her style in between leaves the take-back working', () => {
  const s = settings(), plan = planUnbind(s, card, ORIGINAL)!;
  const context = { characterId: 'c', modelPath: ORIGINAL };
  const panel = applyVoiceDraft(plan.tts, { ...plan.tts, fishVoiceId: '', rate: 1.2 }, context);
  const channel = withVoiceStyle({ model: { path: ORIGINAL }, tts: plan.tts } as never, 'c', { rate: 1.2 }).tts!;
  for (const tts of [panel, channel]) {
    const restored = restoreUnbound(validateTtsConfig(structuredClone(tts)), plan.receipt)!;
    assert.equal(restored.styleBindings!.find(item => item.characterId === 'c' && item.modelPath === ORIGINAL)!.fishVoiceId, BOUND);
  }
});

test('a save on a model that borrows the voice does not stand in the way of the take-back', () => {
  const THIRD = 'third.pmx', s = settings(THIRD, [{ characterId: 'c', modelPath: ORIGINAL, fishVoiceId: BOUND }]);
  const plan = planUnbind(s, card, THIRD)!;
  const panel = applyVoiceDraft(plan.tts, { ...plan.tts, fishVoiceId: '', rate: 1.2 }, { characterId: 'c', modelPath: THIRD });
  const channel = withVoiceStyle({ model: { path: THIRD }, tts: plan.tts } as never, 'c', { rate: 1.2 }).tts!;
  for (const [road, tts] of [['voice page', panel], ['her style', channel]] as const) {
    const saved = hostSave({ ...s, tts: plan.tts }, tts, card);
    const restored = restoreUnbound(saved.next.tts, plan.receipt)!;
    const back = hostSave(saved.next, restored, card);
    assert.equal(boundVoiceInUse(back.next, card, THIRD)?.id, BOUND, road);
    assert.equal(boundVoiceInUse(back.next, card, ORIGINAL)?.id, BOUND, road);
    assert.equal(back.followed, null, `${road}: the take-back is no new choice for her card`);
  }
});
test('the take-back leaves a voice taken off another model earlier taken off', () => {
  const s = settings(ORIGINAL, [{ characterId: 'c', modelPath: ORIGINAL, fishVoiceId: BOUND }, { characterId: 'c', modelPath: OTHER, fishVoiceId: BOUND }]);
  const first = planUnbind(s, card, ORIGINAL)!;
  const second = planUnbind({ ...s, model: { path: OTHER }, tts: first.tts }, card, OTHER)!;
  assert.deepEqual(ids({ tts: restoreUnbound(second.tts, second.receipt)! }), ['', BOUND]);
});

test('the same id typed back after a take-off can be taken off and taken back again, also from stored settings that hold both', () => {
  const start = settings('third.pmx', [{ characterId: 'c', modelPath: ORIGINAL, fishVoiceId: BOUND }, { characterId: 'c', modelPath: OTHER, fishVoiceId: BOUND }]);
  const first = planUnbind(start, card, OTHER)!;
  const typed = hostSave({ ...start, model: { path: OTHER } } as VoiceSettings,
    applyVoiceDraft(first.tts, { ...first.tts, fishVoiceId: BOUND }, { characterId: 'c', modelPath: OTHER }), card).next;
  const again = planUnbind(typed, card, OTHER)!;
  assert.deepEqual(ids({ tts: restoreUnbound(again.tts, again.receipt)! }), [BOUND, BOUND]);
  // Another model's binding with both (typed back there) is not an earlier take-off either; one still empty is.
  const both = again.tts.styleBindings!.map(item => ({ ...item, fishVoiceId: BOUND, fishVoiceRemoved: BOUND }));
  const stored = { model: { path: OTHER }, tts: validateTtsConfig({ ...again.tts, styleBindings: both }) } as VoiceSettings;
  const plan = planUnbind(stored, card, OTHER)!;
  assert.equal(plan.receipt.earlier, undefined);
  assert.deepEqual(ids({ tts: restoreUnbound(plan.tts, plan.receipt)! }), [BOUND, BOUND]);
  const next = planUnbind({ ...stored, model: { path: ORIGINAL }, tts: plan.tts }, card, ORIGINAL)!;
  assert.deepEqual(next.receipt.earlier, [OTHER]);
  assert.deepEqual(ids({ tts: restoreUnbound(next.tts, next.receipt)! }), [BOUND, '']);
});

function world() {
  let s = settings(), model = ORIGINAL, fail = false, changed = 0;
  const unbinder = new BoundVoiceUnbinder({ settings: () => s, context: () => ({ characterId: 'c', modelPath: model }), card: () => card,
    save: async tts => { if (fail) return false; s = { ...s, tts }; return true; }, changed: () => { changed++; } });
  return { unbinder, get s() { return s; }, setModel: (path: string) => { model = path; s = { ...s, model: { path } }; }, fail: () => { fail = true; }, get changed() { return changed; } };
}
test('take off, take back: saved both times, offered only for the character on stage', async () => {
  const w = world();
  assert.equal(w.unbinder.offer('someone'), null);
  assert.deepEqual(w.unbinder.offer('c'), { after: 'instrument', borrowed: false });
  await w.unbinder.remove();
  assert.equal(ids(w.s)[0], ''); assert.equal(w.unbinder.offer(), null);
  assert.deepEqual(w.unbinder.undone('c'), { after: 'instrument' });
  assert.equal(w.unbinder.undone('someone'), null);
  w.setModel(OTHER); assert.equal(w.unbinder.undone(), null, 'another model: the line is about this one');
  w.setModel(ORIGINAL);
  await w.unbinder.undo();
  assert.equal(ids(w.s)[0], BOUND); assert.equal(w.unbinder.undone(), null); assert.equal(w.changed, 2);
});
test('a save that fails leaves nothing to take back', async () => {
  const w = world(); w.fail();
  await w.unbinder.remove();
  assert.equal(ids(w.s)[0], BOUND); assert.equal(w.unbinder.undone(), null);
});

class El {
  textContent = ''; className = ''; type = ''; value = ''; placeholder = ''; hidden = false; disabled = false; onclick: (() => void) | null = null;
  children: unknown[] = [];
  append(...items: unknown[]) { this.children.push(...items); }
}
function note(t: test.TestContext) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  // A real element drops its children when its text is set; this stand-in does the same.
  const make = () => { const el = new El(); let text = ''; Object.defineProperty(el, 'textContent', { get: () => text, set: value => { text = value; el.children = []; } }); return el; };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: make } });
  t.after(() => { setBoundVoiceActions(null); setUiLanguage('zh-CN'); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const w = world(); setBoundVoiceActions(w.unbinder);
  const input = make();
  const attached = attachBoundVoiceNote(input as never, () => { const bound = boundVoiceInUse(w.s, card, ORIGINAL); return bound ?? undefined; }, 'fallback');
  const root = attached.root as unknown as El;
  const said = () => root.textContent + root.children.map(item => typeof item === 'string' ? item : (item as El).textContent).join('');
  const press = async (name: string) => { const button = root.children.find(item => typeof item !== 'string' && (item as El).className.includes(name)) as El; button.onclick!(); await new Promise(resolve => setImmediate(resolve)); attached.update(); };
  return { w, root, said, press, input, attached };
}
test('the line under the box offers it, says the voice afterwards, and then offers the way back', async t => {
  const n = note(t);
  assert.match(n.said(), /这个模型绑定的声音.*不会清掉它。解除后，她改用她自己的乐器声读。.*解除这个模型绑定的声音/, 'no space between the two Chinese sentences');
  await n.press('bound-voice-unbind');
  assert.equal(n.root.hidden, false);
  assert.match(n.said(), /已解除这个模型绑定的声音，现在用她自己的乐器声读她。 撤回/);
  await n.press('bound-voice-restore');
  assert.equal(ids(n.w.s)[0], BOUND);
  assert.match(n.said(), /解除后，她改用/);
});
test('English: nothing is left in Chinese, and a typed id hides the actions', async t => {
  setUiLanguage('en');
  const n = note(t);
  assert.doesNotMatch(n.said(), /[\u4e00-\u9fff]/);
  assert.match(n.said(), /does not remove it\. After removing it, her voice is: her own instrument voice\./);
  await n.press('bound-voice-unbind');
  assert.doesNotMatch(n.said(), /[\u4e00-\u9fff]/);
  assert.match(n.said(), /Her voice now: her own instrument voice\./);
  n.input.value = 'typed'; n.attached.update();
  assert.equal(n.root.hidden, true); assert.deepEqual(n.root.children, []);
});
