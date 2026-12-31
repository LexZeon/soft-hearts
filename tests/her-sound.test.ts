// When her sound begins and ends is written down in one place, and it always rings on for a moment (review c632, items 4 and 5,
// docs/claude/2026-12-24-review-c632-mic.md). Before, hanging up while the user talked over her left "she is speaking" on for good (the next call heard nothing
// until she had spoken once more), and two other endings forgot the moment after: her own last syllable counted as the user's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { echo, mic, mix, chunk, type Mic } from './helpers/call-mic';

/** In a call, she reads and the user talks over her: listening over her is open. */
const overHer = (m: Mic) => {
  m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.media.setSpeaking(true);
  for (let i = 0; i < 40; i++) m.feed(echo(i, 0.02, 0.035));
  for (let i = 0; i < 8; i++) m.feed(mix(echo(i, 0.02, 0.035), chunk(0.15, i + 3)));
  assert.equal(m.events.filter(type => type === 'barge-in').length, 1);
};

test('she stops while the user talks over her, and the user hangs up: the next call hears the user', async () => {
  await mic(async m => {
    overHer(m);
    m.media.setSpeaking(false);
    const ended = performance.now();
    m.media.setCall(null);
    assert.equal(m.media.herSoundUntil, ended + 200, 'her sound ended when she stopped, not never');
    m.feed(0.0005, 10); await m.settle();
    const before = m.signals.length;
    m.media.setCall(VOICE_CALL_KNOBS); m.feed(0.0005, 10); m.feed(0.15, 8); await m.settle();
    assert.deepEqual(m.signals.slice(before), ['speech-start']);
  });
});

test('hanging up while she still reads: her sound goes on until she stops, with the moment after', async () => {
  await mic(async m => {
    overHer(m); m.media.setCall(null);
    assert.equal(m.media.herSoundUntil, Infinity);
    m.media.setSpeaking(false); assert.equal(m.media.herSoundUntil, performance.now() + 200);
  }, false);
});

test('hanging up, or a call beginning, while her short sound rings: the moment after is still hers', async () => {
  for (const next of [null, VOICE_CALL_KNOBS]) await mic(async m => {
    m.media.setCall(next ? null : VOICE_CALL_KNOBS); m.media.setEchoGuard(true);
    m.media.setCall(next);
    assert.equal(m.media.herSoundUntil, performance.now() + 200);
    const at = performance.now(); m.feed(0.0005, 1); m.media.setEchoGuard(false); // the player says it stopped too
    assert.equal(m.media.herSoundUntil, at + 200, 'once');
  });
});

test('listening over her ends just after she did: her last syllable is not the start of a sentence of the user', async () => {
  await mic(async m => {
    overHer(m);
    // The user falls silent; she reads on, and stops just before the clip of the user's words is cut.
    const quiet = Math.ceil(VOICE_CALL_KNOBS.endpointSilenceMs / 64);
    let fed = 0;
    while (m.submits.length === 0 && fed < quiet + 4) {
      if (fed === quiet - 1) m.media.setSpeaking(false);
      m.feed(0.0005); fed++; await m.settle();
    }
    assert.equal(m.submits.length, 1);
    assert.ok(performance.now() < m.media.herSoundUntil && m.media.herSoundUntil < Infinity, `the moment after her: ${m.media.herSoundUntil - performance.now()}`);
    const starts = m.signals.filter(signal => signal === 'speech-start').length;
    m.feed(0.06); await m.settle(); // the end of her voice, still in the room
    assert.equal(m.signals.filter(signal => signal === 'speech-start').length, starts);
    m.feed(0.0005, 5); m.feed(0.15, 6); await m.settle();
    assert.equal(m.signals.filter(signal => signal === 'speech-start').length, starts + 1, 'and then the user is heard');
  });
});

test('「补充」 while she reads: her sound ended there, with the moment after', async () => {
  await mic(async m => {
    m.media.setSpeaking(true); m.feed(0.0005, 3);
    await m.media.startSpeaking();
    assert.equal(m.media.herSoundUntil, performance.now() + 200);
    m.media.setSpeaking(false); assert.equal(m.media.herSoundUntil, performance.now() + 200);
  }, false);
});

test('with 「打电话时更会听」: listening over her ended in the moment after her, and she reads the next sentence: talking over that one is heard too', async () => {
  await mic(async m => {
    (m.media as unknown as { options: { listensOver?: () => boolean } }).options.listensOver = () => true;
    overHer(m);
    const quiet = Math.ceil(VOICE_CALL_KNOBS.endpointSilenceMs / 64);
    for (let fed = 0; m.submits.length === 0 && fed < quiet + 4; fed++) { if (fed === quiet - 1) m.media.setSpeaking(false); m.feed(0.0005); await m.settle(); }
    assert.ok(performance.now() < m.media.herSoundUntil, 'still the moment after');
    m.media.setSpeaking(true);
    for (let i = 0; i < 20; i++) m.feed(echo(i, 0.02, 0.035));
    for (let i = 0; i < 8; i++) m.feed(mix(echo(i, 0.02, 0.035), chunk(0.15, i + 30)));
    assert.equal(m.events.filter(type => type === 'barge-in').length, 2);
  });
});
