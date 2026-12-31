// Codex T-1613, T-1615: the lower audition button says that it saves first, and names the voice it will really play
// (her own choice, else the default being edited). It never says 「系统语音」 for what is her instrument.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentUiLanguage, setUiLanguage } from '../src/foundation/ui-language';
import { auditionButtonLabel } from '../src/voice/audition-label';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { characterTtsConfig, wantedProvider } from '../shared/voice/character-voice-resolver';
import { DEFAULT_TTS_CONFIG, type TtsProvider } from '../shared/voice/tts';
import type { CharacterVoice } from '../shared/foundation/character-voice';

// Only the fields applyAvailability reads or writes. No browser, key or player.
function shown(provider: TtsProvider, draft: TtsProvider, ownProvider?: TtsProvider, card?: CharacterVoice | 'none'): string {
  const fields = 'host region model voice emotion instruction rate key fishKey fishVoice fishActing fishCap speed cloud fish preview panelPreview ownHint rateValue clearKey clearFishKey stop save'.split(' ');
  const controls = Object.assign(Object.create(EmotionalVoiceControls.prototype),
    Object.fromEntries(fields.map(key => [key, { value: '' }])), {
      busy: false, playback: { phase: 'idle' }, provider: { value: draft },
      options: { ...(card ? { getOwnCardVoice: () => card === 'none' ? undefined : card } : {}), getConfig: () => ({ provider, ownProvider, apiKey: '', apiHost: '', fishApiKey: '' }) },
    });
  controls.applyAvailability();
  return controls.preview.textContent;
}

test('each voice has its own save-and-listen label', () => {
  assert.equal(auditionButtonLabel('system'), '保存并试听系统声音');
  assert.equal(auditionButtonLabel('instrument'), '保存并试听乐器声');
  assert.equal(auditionButtonLabel('bailian'), '保存并试听百炼');
  assert.equal(auditionButtonLabel('fish'), '保存并试听 Drama 3');
});
test('the button names her own choice first, else the default in the form', () => {
  assert.equal(shown('system', 'system', 'fish'), '保存并试听 Drama 3');
  assert.equal(shown('system', 'instrument'), '保存并试听乐器声');
  assert.equal(shown('instrument', 'bailian'), '保存并试听百炼');
  assert.equal(shown('fish', 'system', 'instrument'), '保存并试听乐器声');
});
test('no label claims system speech for something else, or hides that it saves', () => {
  for (const own of [undefined, 'system', 'instrument', 'bailian', 'fish'] as const)
    for (const draft of ['system', 'instrument', 'bailian', 'fish'] as const) {
      const text = shown('system', draft, own);
      assert.match(text, /^保存并试听/);
      assert.ok(!text.includes('当前角色') && !text.includes('系统语音'), text);
    }
});
test('English says the same thing', t => {
  const before = currentUiLanguage();
  t.after(() => setUiLanguage(before));
  setUiLanguage('en');
  assert.equal(auditionButtonLabel('fish'), 'Save and play Drama 3');
  assert.equal(auditionButtonLabel('instrument'), 'Save and play instrument voice');
  assert.equal(auditionButtonLabel('system'), 'Save and play system voice');
  assert.equal(auditionButtonLabel('bailian'), 'Save and play Bailian');
});

// Codex T-1635 (groups 29, 30) and T-1638: the card chose the same voice as the saved default, then the default in the form changes.
// ownProvider is empty for that card (it equals the default), yet the card's own voice is what speaks after saving.
const own = (provider: TtsProvider): CharacterVoice => ({ provider, voiceId: '' });
test('a card that chose the same voice as the saved default keeps its own voice in the label when the default is edited', () => {
  assert.equal(shown('system', 'instrument', undefined, own('system')), '保存并试听系统声音');
  assert.equal(shown('instrument', 'system', undefined, own('instrument')), '保存并试听乐器声');
});
test('a card that follows the default names the default in the form', () => {
  assert.equal(shown('system', 'instrument', undefined, 'none'), '保存并试听乐器声');
  assert.equal(shown('instrument', 'system', undefined, 'none'), '保存并试听系统声音');
});
test('the label names the provider characterTtsConfig resolves after saving, for every card and default', () => {
  const providers: TtsProvider[] = ['system', 'instrument', 'bailian', 'fish'];
  const ready = { ...DEFAULT_TTS_CONFIG, apiKey: 'k', fishApiKey: 'k', apiHost: 'https://example.invalid', model: 'm', voice: 'v', fishVoiceId: 'f' };
  for (const card of [undefined, ...providers]) for (const draft of providers) {
    const voice = card ? { provider: card, voiceId: card === 'fish' ? 'f' : card === 'bailian' ? 'v' : '' } : undefined;
    const settings = { tts: { ...ready, provider: draft }, voice: null, model: null } as never;
    const resolved = characterTtsConfig(settings, { id: 'c', ...(voice ? { voice } : {}) } as never, '').provider;
    assert.equal(wantedProvider(voice, draft), resolved, `card ${card} default ${draft}`);
    assert.equal(shown(draft, draft, undefined, voice ?? 'none'), auditionButtonLabel(resolved));
  }
});
