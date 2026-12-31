// Codex T-1719 (docs/claude/2026-12-20-missing-hand-receipt-and-wave-wording.md): the capability page said "能做手势 · 聊天时…挥挥手" and then "挥手…做不了",
// while 试一下 really waves (a plain pose reaction that needs only a whole arm chain). A hand the chat arm layer cannot wave with now gets one more
// sentence saying the preview is another wave; hands that do wave, and reports with nothing to say, are worded as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armsWords, WAVE_PREVIEW_NOTE } from '../src/stage/ModelCapabilityPanel';
import { setUiLanguage } from '../src/foundation/ui-language';

const none = { modelUrl: 'synthetic', left: [], right: [] } as const;
const wave = ['wave-small', 'wave-big'] as const;
const all = ['wave-small', 'wave-big', 'cheek', 'vsign'] as const;

test('no hand waves in chat: the old detail, then the note that the preview is another wave', () => {
  assert.equal(armsWords(none), '做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手挥手、手放脸边、比V都做不了' + WAVE_PREVIEW_NOTE);
  assert.match(WAVE_PREVIEW_NOTE, /只说边说边比划的手势.*挥手动作和「试一下」另算/);
  assert.doesNotMatch(WAVE_PREVIEW_NOTE, /编排|能挥|播的是/, 'it claims nothing about what chat or the try button does');
});

test('one hand waves, the other does not: left and right stay apart and the note is there', () => {
  const text = armsWords({ ...none, right: wave });
  assert.match(text, /右手能挥手，左手挥手、手放脸边、比V都做不了/);
  assert.ok(text.endsWith(WAVE_PREVIEW_NOTE));
  assert.ok(armsWords({ ...none, left: wave }).includes('右手挥手、手放脸边、比V都做不了，左手能挥手'));
});

test('both hands wave (head surface missing) or everything works or unknown: no note, as before', () => {
  assert.equal(armsWords({ ...none, left: wave, right: wave }), '做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手能挥手');
  assert.equal(armsWords({ ...none, left: all, right: all }), '');
  assert.equal(armsWords(null), '');
  assert.equal(armsWords(undefined), '');
});

test('English: the note is translated, nothing falls back to Chinese', () => {
  setUiLanguage('en');
  try {
    const text = armsWords(none);
    assert.match(text, /covers only the hand-shape gestures/);
    assert.match(text, /chat wave motion and Try it are counted separately/);
    assert.doesNotMatch(text, /[\u4e00-\u9fff]/);
  } finally { setUiLanguage('zh-CN'); }
});

// DeepSeek c605 4.2 / Codex T-1726: the old note said the try button plays another wave (untrue with no arm chain, where it cannot start) and that "chat
// waving is as said above" (untrue: a chat tail note `wave` plays a clip that moves the wrist on a finger-missing rig). The new one says what the detail covers.
test('the note makes no claim about the try button or the chat wave clip, so it holds with no arm chain and with a clip-waving finger-missing hand', () => {
  const armless = armsWords({ modelUrl: 'synthetic', left: [], right: [] });
  assert.ok(armless.endsWith(WAVE_PREVIEW_NOTE));
  assert.doesNotMatch(WAVE_PREVIEW_NOTE, /播|能挥|为准/);
});
