// c642 10 (docs/claude/2026-12-25-audit-c642-643-reading.md).
// The system speech engine ("system" voice) reports start, then never reports its
// end and keeps reporting speechSynthesis.speaking === true (the engine is wedged
// / dropped without events). SpeechOutput's safety floor only settles when the
// engine reports speaking=false; here the speak() promise never settles, so the
// reply's next sentence never gets asked for and the reading waits forever.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { SpeechOutput, SYSTEM_ENDED_SILENTLY_MS } from '../src/voice/speech';

class Utterance {
  voice: unknown = null; lang = ''; rate = 1; pitch = 1; volume = 1;
  onstart: (() => void) | null = null; onend: (() => void) | null = null;
  onerror: ((event?: { error: string }) => void) | null = null; onboundary: ((event?: { charIndex: number }) => void) | null = null;
  onpause: (() => void) | null = null; onresume: (() => void) | null = null;
  constructor(readonly text: string) {}
}

test('system voice: an utterance that started and then never reports its end is ended by a safety floor', async () => {
  let now = 0, handles = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers = { set(run: () => void, ms: number) { const id = ++handles; due.set(id, { at: now + Math.max(0, ms), run }); return id; }, clear(id: unknown) { due.delete(id as number); } };
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      due.delete(next[0]); now = Math.max(now, next[1].at); next[1].run(); await flush();
    }
    now = end; await flush();
  };
  const queued: Utterance[] = [];
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [{ voiceURI: 'zh', lang: 'zh-CN' }] as unknown as SpeechSynthesisVoice[],
    speak(u: Utterance) { queued.push(u); }, cancel() { synth.speaking = false; }, pause() {}, resume() {} };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'speechSynthesis'), beforeU = Object.getOwnPropertyDescriptor(globalThis, 'SpeechSynthesisUtterance');
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: Utterance });
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, writable: true, value: synth });
  const speech = new SpeechOutput(() => {}, { timers, now: () => now });
  try {
    let settled = false, failure = '';
    const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, volume: 1 };
    void speech.speak('第十句话在这里，一直等着。', voice).then(() => { settled = true; }, error => { settled = true; failure = String(error?.message ?? error); });
    await flush();
    assert.equal(queued.length, 1, 'the utterance was handed to the engine');
    synth.speaking = true;
    queued[0].onstart?.();
    await flush();
    // The sentence is over in a few seconds even at a slow pace; the engine is stuck.
    synth.speaking = true; // the engine keeps claiming it is still speaking, and never fires onend/onerror
    await advance(SYSTEM_ENDED_SILENTLY_MS * 6);
    assert.equal(settled, true, `speak() never settled (${now} ms later, failure: ${failure || 'none'})`);
  } finally {
    speech.dispose();
    if (before) Object.defineProperty(globalThis, 'speechSynthesis', before); else Reflect.deleteProperty(globalThis, 'speechSynthesis');
    if (beforeU) Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', beforeU); else Reflect.deleteProperty(globalThis, 'SpeechSynthesisUtterance');
  }
});
