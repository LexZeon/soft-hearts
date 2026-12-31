import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { auditionButtonLabel } from '../src/voice/audition-label';
import { providerAfterSave } from '../src/voice/audition-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';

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

// A Drama 3 reading is in progress when a budget push says this month's limit is now used up.
// The button label peeks through the playback latch (still Drama 3 because the reading in progress
// must finish in it), but pressing the button stops that reading first; the next reading starts
// from idle, re-resolves the exhausted cap and plays the instrument voice. Label and what plays
// disagree after the push.
test('after a budget push during a reading, the audition label names the voice the press really plays', async (t: TestContext) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new ElementMock() } });
  const saved: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'placeholder', fishVoiceId: 'demo', fishMonthlyCapUsd: 2, introduced: true };
  const fallback = new FishVoiceFallback();
  const played: string[] = [];
  let controls!: EmotionalVoiceControls;
  const resolveProvider = (): string => {
    const config = characterTtsConfig({ tts: saved }, undefined, '');
    return fallback.speaking(config).provider;
  };
  controls = new EmotionalVoiceControls(new ElementMock() as unknown as HTMLElement, {
    getConfig: () => ({ ...saved }),
    getAuditionProvider: draft => providerAfterSave({ settings: { tts: saved }, draft, context: { characterId: '', modelPath: '' }, card: null, fallback: value => fallback.peek(value) }),
    getFishBudget: () => fallback.view(),
    getContextKey: () => '', getContextLabel: () => '',
    async onChange(value) { Object.assign(saved, value); },
    async onPreview() { played.push(resolveProvider()); },
    async onCharacterPreview() { played.push(resolveProvider()); },
    onStop() { fallback.playback('idle'); controls.setPlaybackState({ phase: 'idle' }); },
    onError(message) { assert.fail(message); },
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
  // A Drama 3 reading started under the cap, then the budget push arrives while it is playing.
  fallback.playback('idle');
  assert.equal(fallback.speaking(characterTtsConfig({ tts: saved }, undefined, '')).provider, 'fish');
  fallback.playback('playing');
  fallback.update({ month: fishMonthKey(new Date()), bytes: 10, spentMicroUsd: 99_000_000 });
  controls.refreshBudget();
  const label = byId('tts-preview').textContent;
  byId('tts-preview').onclick?.();
  await flush();
  assert.deepEqual(played, ['instrument'], 'the press stops the reading and starts in the exhausted voice');
  assert.equal(label, auditionButtonLabel('instrument'));
});
