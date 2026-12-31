import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { setSystemVoiceWishSource, setSpeechLanguage, type SystemVoiceWish } from '../src/voice/voice-language';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';

async function exercise(mode = 'allow') {
  const a: SystemVoiceWish = { gender: 'female', voiceURI: 'demo-A', rate: .9, pitch: .85, reading: [{ from: '样句', to: '甲音' }] };
  const b: SystemVoiceWish = { gender: 'female', voiceURI: 'demo-B', rate: 1.1, pitch: 1.15, reading: [{ from: '样句', to: '乙音' }] };
  let current: SystemVoiceWish | null = mode === 'empty' ? null : a;
  const sent: unknown[] = [];
  const prior = new Map(['speechSynthesis', 'SpeechSynthesisUtterance'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const));
  const voice = { enabled: true, voiceURI: 'demo-A', volume: 1, rate: 1 };
  let release!: (value: string | null) => void;
  const lease = new Promise<string | null>(resolve => { release = resolve; });
  const noop = () => {};
  const out = new VoiceOutput({
    getVoiceConfig: () => voice, getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }),
    api: { onSpeechEvent: () => noop, beginSpeechPlaybackActivity: () => lease, endSpeechPlaybackActivity: async () => {} },
    audio: { wake: noop, prewarm: noop, wakeHoldMs: () => 0 }, onSpeaking: noop, onError: noop, createId: () => 'test',
  } as any);
  try {
    Object.assign(globalThis, {
      SpeechSynthesisUtterance: class { constructor(public text: string) {} },
      speechSynthesis: {
        getVoices: () => ['demo-A', 'demo-B'].map(voiceURI => ({ voiceURI, name: voiceURI, lang: 'zh-CN' })),
        cancel: noop, speak(u: SpeechSynthesisUtterance) {
          sent.push([u.voice?.voiceURI, u.text, u.rate, u.pitch]);
          u.onstart?.({} as SpeechSynthesisEvent);
          queueMicrotask(() => u.onend?.({} as SpeechSynthesisEvent));
        },
      },
    });
    setSpeechLanguage('zh-CN');
    setSystemVoiceWishSource(() => current);
    const pending = out.preview('样句');
    current = b;
    a.reading![0].to = '已修改';
    if (mode === 'stop') out.stop();
    release(mode === 'deny' ? null : 'permit');
    if (mode === 'deny') await assert.rejects(pending, /未获授权/);
    else await pending;
    if (mode === 'allow') await out.speak('样句正文', voice);
    return sent;
  } finally {
    out.dispose();
    setSystemVoiceWishSource(() => null);
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
const prose = ["demo-B", "乙音正文", 1.1, 1.15];
test("an audition keeps the reader it was resolved with until dispatch, then releases it", async () => {
  assert.deepEqual(await exercise("allow"), [["demo-A", "甲音", .9, .85], prose]);
});
test("a captured null wish does not fall through to a later speaker", async () => {
  assert.deepEqual(await exercise("empty"), [["demo-A", "样句", 1, undefined]]);
});
test("a cancelled or refused audition stays silent", async () => {
  for (const mode of ["stop", "deny"]) assert.deepEqual(await exercise(mode), []);
});
