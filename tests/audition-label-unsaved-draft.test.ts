import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { auditionButtonLabel } from '../src/voice/audition-label';
import { providerAfterSave } from '../src/voice/audition-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import type { CharacterVoice } from '../shared/foundation/character-voice';

class ElementMock {
  id = ''; textContent = ''; className = ''; value = ''; type = ''; placeholder = ''; hidden = false; disabled = false;
  autocomplete = ''; spellcheck = true; maxLength = 0; rows = 0; min = ''; max = ''; step = ''; dataset: Record<string, string> = {};
  children: ElementMock[] = []; attributes = new Map<string, string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  append(...children: ElementMock[]) { this.children.push(...children); }
  replaceChildren(...children: ElementMock[]) { this.children = children; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  focus() {}
}
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// A character whose own card voice is Drama 3 with no voice id: with a key it still cannot read with
// Drama 3 (no-voice-id fallback), so after saving she reads with the default voice (system). Saved
// config has default provider system and no Drama 3 key; the draft types the key in, not saved yet.
test('typing a key in the unsaved draft updates the audition label to the voice the press will play', async (t: TestContext) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementMock() } });
  const savedBase: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'system', apiHost: '', fishApiKey: '', fishVoiceId: '', introduced: true };
  let saved: TtsConfig = { ...savedBase };
  const card: CharacterVoice = { provider: 'fish', voiceId: '' };
  const fallback = new FishVoiceFallback();
  const previews: string[] = [];
  const controls = new EmotionalVoiceControls(new ElementMock() as unknown as HTMLElement, {
    getConfig: () => ({ ...saved }),
    getOwnCardVoice: () => card,
    getAuditionProvider: draft => providerAfterSave({ settings: { tts: saved }, draft, context: { characterId: 'c', modelPath: '' }, card: { id: 'c', voice: card }, fallback: value => fallback.peek(value) }),
    getContextKey: () => 'c:', getContextLabel: () => 'c',
    async onChange(value) { saved = { ...value }; },
    async onPreview() { previews.push(characterTtsConfig({ tts: saved }, { id: 'c', voice: card }, '').provider); },
    async onCharacterPreview() { previews.push(characterTtsConfig({ tts: saved }, { id: 'c', voice: card }, '').provider); },
    onStop() {}, onError(message) { assert.fail(message); },
  });
  t.after(() => {
    controls.dispose();
    if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document');
  });
  const root = (controls as unknown as { container: ElementMock }).container;
  const byId = (id: string): ElementMock => {
    const find = (node: ElementMock): ElementMock | undefined => node.id === id ? node : node.children.map(find).find(Boolean);
    const found = find(root); assert.ok(found, id); return found;
  };
  const button = byId('tts-preview');
  assert.equal(button.textContent, '保存并试听 Drama 3', 'no key yet: the press stops for setup, so the wanted voice is named');
  const fishKey = byId('tts-fish-key');
  fishKey.value = 'draft-key';
  fishKey.oninput?.();
  const draft = (controls as unknown as { formConfig(): TtsConfig }).formConfig();
  const expected = auditionButtonLabel(providerAfterSave({ settings: { tts: saved }, draft, context: { characterId: 'c', modelPath: '' }, card: { id: 'c', voice: card }, fallback: value => fallback.peek(value) }));
  assert.equal(expected, '保存并试听系统声音');
  assert.equal(button.textContent, expected, 'label after typing the unsaved key');
  button.onclick?.();
  await flush();
  assert.deepEqual(previews, ['system'], 'what pressing actually plays');
});
