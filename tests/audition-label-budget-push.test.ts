import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { providerAfterSave } from '../src/voice/audition-voice';

// Both the initial read and a push end at refreshBudget. Never save, play or discard the dirty form here.
function fixture() {
  const fallback = new FishVoiceFallback();
  const settings = { tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish' as const, fishApiKey: 'placeholder', fishVoiceId: 'demo', fishMonthlyCapUsd: 2 } };
  const fields = 'provider host region model voice emotion instruction rate key fishKey fishVoice fishActing fishCap speed cloud fish preview panelPreview ownHint rateValue clearKey clearFishKey stop save intro contextLabel fishUsage'.split(' ');
  const c = Object.assign(Object.create(EmotionalVoiceControls.prototype),
    Object.fromEntries(fields.map(key => [key, { value: '' }])), {
      busy: false, touched: new Set(), playback: { phase: 'idle' }, options: {
        getConfig: () => settings.tts, getFishBudget: () => fallback.view(),
        getAuditionProvider: (draft: TtsConfig) => providerAfterSave({ settings, draft, context: { characterId: 'test', modelPath: '' },
          card: { id: 'test' }, fallback: config => fallback.peek(config) }),
      },
    });
  c.refresh();
  c.fishCap.value = '1';
  c.fishActing.value = 'draft';
  c.setDirty(true, c.fishCap);
  const draft = c.formConfig();
  function update(spentMicroUsd: number) {
    fallback.update({ month: fishMonthKey(new Date()), bytes: 10, spentMicroUsd });
    c.refreshBudget();
    assert.deepEqual(c.formConfig(), draft);
    assert.equal(c.dirty, true);
    assert.equal(settings.tts.fishMonthlyCapUsd, 2);
  }
  return { c, fallback, update };
}

test('late budget updates the audition label both ways against the unsaved cap', () => {
  const { c, update } = fixture();
  assert.equal(c.preview.textContent, '保存并试听 Drama 3');
  update(1_000_000);
  assert.match(c.fishUsage.textContent, /已到上限/);
  assert.equal(c.preview.textContent, '保存并试听乐器声');
  update(0);
  assert.equal(c.preview.textContent, '保存并试听 Drama 3');
});

test('a push during a reading leaves the latch and a busy button alone, and the label names what the press (stop first) plays', () => {
  const { c, fallback, update } = fixture();
  c.busy = true;
  c.applyAvailability();
  fallback.playback('playing');
  update(1_000_000);
  assert.equal(c.preview.disabled, true);
  assert.equal(c.preview.textContent, '保存并试听乐器声');
  assert.equal(fallback.speaking(c.formConfig()).provider, 'fish');
});
