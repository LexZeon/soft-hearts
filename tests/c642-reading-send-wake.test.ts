// c642 22 (docs/claude/2026-12-25-audit-c642-643-reading.md).
// A chat is sent while this window has no audio context yet (read-aloud turned on
// after startup, or the system voice raised from volume 0): SpeechWake.sent asks
// for the wake tone, but SharedAudioOutput.wake() drops the request because the
// context is still being built asynchronously (media-wake/sink). The context is
// built later with no wake tone; her first reply starts cold and waits the lead
// (or stays cold), though the send was meant to wake the output ahead of time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { SpeechWake } from '../src/voice/output-wake/speech-wake';

test('a send that builds the context in the background also starts the wake tone on it', async () => {
  let now = 0, handles = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers = { set(run: () => void, ms: number) { const id = ++handles; due.set(id, { at: now + ms, run }); return id; }, clear(id: unknown) { due.delete(id as number); } };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      due.delete(next[0]); now = Math.max(now, next[1].at); next[1].run();
    }
    now = end;
  };
  const made: number[] = [];
  const context = { state: 'running', currentTime: 0, destination: {}, baseLatency: 0, outputLatency: 0, resume: async () => {}, suspend: async () => {}, close: async () => {},
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }), createOscillator: () => ({ frequency: { value: 0 }, connect() {}, disconnect() {}, start() {}, stop() {} }), addEventListener() {} } as unknown as AudioContext;
  const media = { supported: true, wakeForBuild: () => new Promise<{ awake: boolean; at: string; release(): void }>(resolve => { timers.set(() => resolve({ awake: true, at: '', release() {} }), 50); }), wakeDevice: () => null, setSink() {}, reset() {}, hold: () => Promise.resolve(true), release() {} };
  let tones = 0;
  const audio = new SharedAudioOutput({ createContext: () => { made.push(now); return context; }, now: () => now, timers, visibility: null, media: media as never,
    wake: { start: () => { tones++; return { startedAt: 0, stop() {} }; } } });
  const wake = new SpeechWake({ audio, voice: () => ({ enabled: true, volume: 1 }), provider: () => 'bailian', previewing: () => false });
  wake.sent();
  advance(1_000);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(made.length, 1, 'the send built the context in the background');
  assert.ok(tones >= 1, `the wake tone asked for by the send is playing on the built context (tones ${tones})`);
  audio.dispose();
});
