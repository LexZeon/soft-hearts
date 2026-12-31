// DeepSeek c603 finding 1, Codex T-1651 group 31 and T-1662: the lower audition button names the voice the press will really play, and the
// first press and a second, unchanged press do the same thing. Label, preflight and playback all go through characterTtsConfig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EmotionalVoiceControls } from '../src/voice/EmotionalVoice';
import { auditionButtonLabel } from '../src/voice/audition-label';
import { providerAfterSave } from '../src/voice/audition-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { DEFAULT_TTS_CONFIG, type TtsProvider } from '../shared/voice/tts';
import type { CharacterVoice } from '../shared/foundation/character-voice';

const READY = { ...DEFAULT_TTS_CONFIG, apiKey: 'k', fishApiKey: 'k', apiHost: 'https://example.invalid', model: 'm', voice: 'v', fishVoiceId: 'f' };
const CONTEXT = { characterId: 'c', modelPath: '' };

function panel(saved: Partial<typeof DEFAULT_TTS_CONFIG> & { provider: TtsProvider }, draft: TtsProvider, card?: CharacterVoice, fallback = new FishVoiceFallback()) {
  const fields = 'host region model voice emotion instruction rate key fishKey fishVoice fishActing fishCap speed cloud fish preview panelPreview ownHint rateValue clearKey clearFishKey stop save'.split(' ');
  const base = { ...READY, ...saved };
  const controls = Object.assign(Object.create(EmotionalVoiceControls.prototype),
    Object.fromEntries(fields.map(key => [key, { value: '' }])), {
      busy: false, playback: { phase: 'idle' }, provider: { value: draft },
      options: {
        getOwnCardVoice: () => card,
        getConfig: () => ({ ...base, ownProvider: card && card.provider !== saved.provider ? card.provider : undefined, apiHost: '' }),
        getAuditionProvider: (form: never) => providerAfterSave({ settings: { tts: base as never }, draft: form, context: CONTEXT, card: card ? { id: 'c', voice: card } : { id: 'c' }, fallback: c => fallback.peek(c) }),
      },
    });
  controls.fishVoice.value = base.fishVoiceId ?? ''; controls.fishCap.value = String(base.fishMonthlyCapUsd ?? '');
  return controls as { applyAvailability(): void; setupIssue(config: unknown): string | null; formConfig(): never; preview: { textContent: string } };
}
const labelOf = (c: ReturnType<typeof panel>) => { c.applyAvailability(); return c.preview.textContent; };

test('the label names the voice that really speaks when the card voice cannot speak', () => {
  // Drama 3 with a key but no voice id: the resolver speaks the default voice, the press goes ahead.
  const noId: CharacterVoice = { provider: 'fish', voiceId: '' };
  const resolved = characterTtsConfig({ tts: { ...READY, provider: 'system' } as never }, { id: 'c', voice: noId }, '').provider;
  assert.equal(resolved, 'system');
  assert.equal(labelOf(panel({ provider: 'system', fishVoiceId: '' }, 'system', noId)), auditionButtonLabel('system'));
});

test('while Drama 3 is used up for the month the label names the voice that plays instead', () => {
  const fallback = new FishVoiceFallback(() => new Date('2026-12-15T00:00:00Z'));
  fallback.update({ month: '2026-12', bytes: 1, spentMicroUsd: 99_000_000 } as never);
  const label = labelOf(panel({ provider: 'fish', fishMonthlyCapUsd: 1 }, 'fish', undefined, fallback));
  const plain = labelOf(panel({ provider: 'fish', fishMonthlyCapUsd: 1 }, 'fish'));
  assert.equal(plain, auditionButtonLabel('fish'));
  assert.equal(label, auditionButtonLabel('instrument'));
});

test('peek answers what speaking would, without moving the latch', () => {
  const f = new FishVoiceFallback(() => new Date('2026-12-15T00:00:00Z'));
  f.update({ month: '2026-12', bytes: 1, spentMicroUsd: 99_000_000 } as never);
  const cfg = { ...READY, provider: 'fish' as const, fishMonthlyCapUsd: 1 };
  const peeked = f.peek(cfg).provider, spoken = f.speaking(cfg).provider;
  assert.equal(peeked, spoken);
  f.playback('playing');
  assert.equal(f.peek({ ...cfg, fishMonthlyCapUsd: 1000 }).provider, 'fish', 'the press stops the reading first, so the label follows the draft as a new reading would');
  assert.equal(f.speaking(cfg).provider, spoken, 'the running reading keeps its latch');
});

test('a card on Drama 3 equal to the saved default, the default edited to system: first and second press agree', () => {
  const card: CharacterVoice = { provider: 'fish', voiceId: 'f' };
  const noKey = { fishApiKey: '' };
  // First press: the form says system, the card still says Drama 3 (saved default is Drama 3, so ownProvider is empty).
  const first = panel({ provider: 'fish', ...noKey }, 'system', card);
  const firstIssue = first.setupIssue(first.formConfig());
  // Second press: after the save the default is system, so ownProvider is Drama 3 and the form is unchanged.
  const second = panel({ provider: 'system', ...noKey }, 'system', card);
  const secondIssue = second.setupIssue(second.formConfig());
  assert.ok(firstIssue, 'the first press stops for the missing Drama 3 key instead of saving and playing another voice');
  assert.equal(firstIssue, secondIssue);
  assert.equal(labelOf(first), auditionButtonLabel('fish'), 'it stops for setup, so the label still names the voice she wants');
});

test('the same holds for Bailian, and a follower of the default is judged by the draft default', () => {
  const card: CharacterVoice = { provider: 'bailian', voiceId: '' };
  const a = panel({ provider: 'bailian', apiKey: '' }, 'instrument', card), b = panel({ provider: 'instrument', apiKey: '' }, 'instrument', card);
  assert.ok(a.setupIssue(a.formConfig()));
  assert.equal(a.setupIssue(a.formConfig()), b.setupIssue(b.formConfig()));
  const follower = panel({ provider: 'bailian', apiKey: '' }, 'instrument');
  assert.equal(follower.setupIssue(follower.formConfig()), null);
  assert.equal(labelOf(follower), auditionButtonLabel('instrument'));
});
