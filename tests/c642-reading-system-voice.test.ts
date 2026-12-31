// c642 8 (docs/claude/2026-12-25-audit-c642-643-reading.md): her voice edited while she reads applies from the next reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { setSystemVoiceWishSource, type SystemVoiceWish } from '../src/voice/voice-language';

const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
class FakeUtterance {
  voice: { voiceURI: string; lang: string } | null = null;
  lang = ''; rate = 1; pitch = 1; volume = 1;
  onstart: (() => void) | null = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; onboundary: (() => void) | null = null;
  constructor(readonly text: string) {}
}

test('a system-voice reply keeps the voice, pace and reading map it started with; the next reply takes the new ones', async t => {
  const voices = [{ voiceURI: 'voice-a', lang: 'zh-CN', name: 'Voice A' }, { voiceURI: 'voice-b', lang: 'zh-CN', name: 'Voice B' }];
  const said: FakeUtterance[] = [];
  const saved = ['speechSynthesis', 'SpeechSynthesisUtterance'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  t.after(() => {
    for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
    setSystemVoiceWishSource(() => null);
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: FakeUtterance });
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, writable: true, value: { getVoices: () => voices, cancel() {}, speak: (u: FakeUtterance) => { said.push(u); } } });
  const before: SystemVoiceWish = { gender: 'female', voiceURI: 'voice-a', reading: [{ from: 'One', to: 'A' }] };
  const after: SystemVoiceWish = { gender: 'female', voiceURI: 'voice-b', rate: 1.5, reading: [{ from: 'One', to: 'B' }] };
  setSystemVoiceWishSource(() => before);
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, rate: 1 };
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent() { return () => {}; } },
    onSpeaking() {}, onError(message) { assert.fail(message); },
  });
  t.after(() => output.dispose());
  const speak = async (reply: NonNullable<ReturnType<VoiceOutput['openReply']>>, replyId: string, segmentIndex: number, text: string) => {
    const done = reply.append(text, { replyId, segmentIndex });
    await flush();
    const utterance = said.at(-1)!;
    utterance.onstart?.(); utterance.onend?.(); await done; await flush();
    return [utterance.text, utterance.voice?.voiceURI, utterance.rate];
  };
  const reply = output.openReply(voice, 'r1')!;
  assert.deepEqual(await speak(reply, 'r1', 0, 'One，第一句。'), ['A，第一句。', 'voice-a', 1]);
  setSystemVoiceWishSource(() => after);
  assert.deepEqual(await speak(reply, 'r1', 1, 'One，第二句。'), ['A，第二句。', 'voice-a', 1]);
  assert.deepEqual(await speak(output.openReply(voice, 'r2')!, 'r2', 0, 'One，第三句。'), ['B，第三句。', 'voice-b', 1.5]);
});
