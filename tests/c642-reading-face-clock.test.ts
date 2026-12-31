// c642 21 (docs/claude/2026-12-25-audit-c642-643-reading.md): a device that wakes late with its clock standing still.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { SpeechFaceSender } from '../src/voice/face-timeline';
import type { SpeechFaceCue } from '../src/voice/speech-face/cues';

// Fake context and clock: the context's clock stands at 0 until `opensAt` on the wall, then runs with it, `burst` ms ahead at once.
// `slow`: no timer fires sooner than this (a busy machine, a throttled window).
async function firstSound(opensAt: number, burst = 0, slow = 0, snack = false) {
  let now = 0, handles = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers = { set(run: () => void, ms: number) { const id = ++handles; due.set(id, { at: now + Math.max(slow, ms), run }); return id; }, clear(id: unknown) { due.delete(id as number); } };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      due.delete(next[0]); now = Math.max(now, next[1].at); next[1].run();
    }
    now = end;
  };
  let startAt = -1;
  const context = {
    state: 'running' as AudioContextState, baseLatency: 0, outputLatency: 0, destination: {}, sampleRate: 48000,
    get currentTime() { return now < opensAt ? 0 : (now - opensAt + burst) / 1000; },
    resume: async () => {}, suspend: async () => {}, close: async () => {}, addEventListener() {}, removeEventListener() {},
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    createBuffer: (_c: number, frames: number, rate: number) => { const samples = new Float32Array(frames); return { duration: frames / rate, sampleRate: rate, getChannelData: () => samples }; },
    createBufferSource: () => ({ buffer: null, onended: null, connect() {}, disconnect() {}, start(at = 0) { startAt = at; }, stop() {} }),
  };
  const audio = new SharedAudioOutput({ createContext: () => context as unknown as AudioContext, now: () => now, timers, visibility: null, media: null, wake: false });
  // What a receiver of her mouth's data keeps: when each loudness sample is due; a 'hold' forgets what is due from its cut on.
  let kept: number[] = [], holds = 0;
  const face = new SpeechFaceSender({ now: () => now, timers: () => timers, emit: (cue: SpeechFaceCue) => {
    if (cue.kind === 'hold') { holds++; kept = kept.filter(at => at < now + cue.aheadMs); }
    else if (cue.kind === 'levels') cue.levels.forEach((_, i) => kept.push(now + cue.aheadMs + i * cue.stepMs));
  } });
  const player = new StreamingVoicePlayer({ output: audio, now: () => now, timers, onSpeaking() {},
    onLevels: levels => face.chunk('voice', `k${levels.tag}`, levels),
    onInterrupted: (stopped, ms) => face[stopped ? 'hold' : 'resume'](ms) });
  await player.begin('r', 1, 0);
  const samples = new Float32Array(24_000).fill(0.2); // one second of sound
  await player.acceptSamples('r', samples, 24_000);
  advance(2_000);
  // A snack at her mouth while the device is still opening: the pause and resume as VoiceOutput does them.
  if (snack) { face.hold(player.pause()); advance(500); face.resume(player.resume() ?? undefined); }
  await player.acceptSamples('r', samples, 24_000, 1); // the next sentence's PCM arrives while the device is still opening
  advance(opensAt + 500);
  const soundStarts = opensAt + startAt * 1000;
  player.stop(); audio.dispose();
  return { kept: kept.sort((a, b) => a - b), holds, soundStarts, opensAt };
}

test('a device that opens late: her mouth and face data is timed from when the sound really starts, later sentences too', async () => {
  const { kept, holds, opensAt } = await firstSound(13_000);
  const firstAt = opensAt + 100; // the first chunk's lead on the context clock
  assert.equal(holds, 1);
  assert.ok(Math.abs(kept[0] - firstAt) <= 300, `first loudness due at ${kept[0]}, sound at ${firstAt}`);
  assert.equal(kept.length, 50, 'two seconds of samples, none lost and none twice');
  assert.ok(Math.abs(kept.at(-1)! - (firstAt + 1960)) <= 300, `last due at ${kept.at(-1)}`);
});

test('a device that runs: nothing is held and nothing moves', async () => {
  const { kept, holds } = await firstSound(0);
  assert.equal(holds, 0);
  assert.ok(Math.abs(kept[0] - 100) <= 1);
});

test('the device opens between two looks (a late timer, a clock that jumps): what was held still goes out', async () => {
  for (const [burst, slow] of [[300, 0], [150, 0], [0, 250], [0, 1_000]]) {
    const { kept, holds, opensAt } = await firstSound(13_000, burst, slow);
    assert.equal(holds, 1, `burst ${burst} slow ${slow}`);
    assert.ok(kept.length >= 45, `burst ${burst} slow ${slow}: ${kept.length} samples kept`);
    assert.ok(Math.abs(kept[0] - (opensAt + 100 - burst)) <= 300 + slow, `burst ${burst} slow ${slow}: first at ${kept[0]}`);
  }
});

test('a snack at her mouth while the device still opens: her data is held again, not left early', async () => {
  const { kept, opensAt } = await firstSound(13_000, 0, 0, true);
  assert.equal(kept.length, 50, `${kept.length} samples kept`);
  assert.ok(Math.abs(kept[0] - (opensAt + 100)) <= 400, `first loudness due at ${kept[0]}`);
});
