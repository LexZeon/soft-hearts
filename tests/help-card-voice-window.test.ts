// docs/claude/2026-12-26-help-card-voice.md: in a call her reply can begin to sound while the user's next words are still being collected (they were
// going on: "我想……" "死"). The window used to throw those words away when her voice started, so they were never recognized, joined or read for danger.
// Synthetic audio only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { chunk, mic, wavSeconds } from './helpers/call-mic';

const QUIET = 0.0005, SPEECH = 0.15;

test('her reply starts in the pause right after the user\'s words, or over them: the words are still handed to recognition', async () => {
  for (const before of [4, 0]) await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS);
    m.feed(QUIET, 10);
    m.feed(SPEECH, 10);
    m.feed(QUIET, before);
    m.media.setSpeaking(true);
    m.feed(QUIET, 20);
    await m.settle();
    assert.equal(m.submits.length, 1, `her voice ${before ? 'in the pause' : 'over the words'}`);
    assert.ok(wavSeconds(m.submits[0]!) >= 0.6, 'the words before her voice are in it');
    assert.equal(m.signals.filter(signal => signal === 'speech-start').length, 1);
  });
});

test('between two sentences of hers what the user had begun is kept as well; outside a call the microphone drops it as before', async () => {
  await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS);
    m.feed(QUIET, 10);
    m.media.setSpeaking(true); m.feed(QUIET, 5); m.media.setSpeaking(false);
    m.feed(QUIET, 6); // past the tail: the gap before her next sentence
    for (let i = 0; i < 6; i++) m.feed(chunk(SPEECH, i + 1));
    m.media.setSpeaking(true);
    m.feed(QUIET, 20);
    await m.settle();
    assert.equal(m.submits.length, 1, 'never thrown away because she speaks on (docs/claude/2026-12-26-call-onset.md)');
  });
  await mic(async m => {
    m.feed(QUIET, 10); m.feed(SPEECH, 10);
    m.media.setSpeaking(true);
    m.feed(QUIET, 20);
    await m.settle();
    assert.equal(m.submits.length, 0, 'not a call');
  }, false);
});
