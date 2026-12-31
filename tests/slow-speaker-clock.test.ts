// The second half of the way of her voice's clock to the microphone (docs/claude/2026-12-30-slow-speaker.md); the first is in
// tests/slow-speaker-guards.test.ts. In a file of its own: the stand-ins of two files that import the same page do not live in one process.
import assert from 'node:assert/strict';
import test from 'node:test';
import { anything, importStubbed } from './helpers/stubbed-wiring';

test('the reading client hands her voice\'s clock on to the microphone it opens', async () => {
  let atMic: { speakerClock?(): number | null } = {};
  const { AudioReadingClient } = await importStubbed('src/voice/AudioReadingClient.ts', { with: { MicrophoneInput: class { constructor(options: typeof atMic) { atMic = options; } } } });
  new AudioReadingClient(null, Object.assign(anything(), { owner: 'controls', speakerClock: () => 11 }));
  assert.equal(atMic.speakerClock?.(), 11);
});
