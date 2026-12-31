// 2026-12-09 (I-286 step 5, user "行"): the free system voice builds this window's audio context at startup too, so the
// I-150 wake tone and the typing wake can reach a sleeping sound device before her first sentence (src/voice/output-wake/warm-at-start.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { warmOnSend, warmsAtStart } from '../src/voice/output-wake/warm-at-start';

test('the free system voice builds the context at startup, so the wake before she speaks has an output to play on', () => {
  assert.equal(warmsAtStart({ enabled: true, volume: 0.8 }, 'system'), true);
});

test('cloud voices build it as before (the volume does not matter: the voice itself plays on it)', () => {
  for (const provider of ['bailian', 'fish']) {
    assert.equal(warmsAtStart({ enabled: true, volume: 0.8 }, provider), true, provider);
    assert.equal(warmsAtStart({ enabled: true, volume: 0 }, provider), true, provider);
  }
});

test('nothing is built when nothing would play: read-aloud off, the system voice at volume 0, no readable config', () => {
  assert.equal(warmsAtStart({ enabled: false, volume: 0.8 }, 'system'), false);
  assert.equal(warmsAtStart({ enabled: false, volume: 0.8 }, 'bailian'), false);
  assert.equal(warmsAtStart({ enabled: true, volume: 0 }, 'system'), false); // VoiceOutput never asks for the wake at volume 0
  assert.equal(warmsAtStart({ enabled: true, volume: 0.8 }, null), false);
  assert.equal(warmsAtStart({ enabled: true, volume: 0.8 }, 'something-new'), false);
});

// 2026-12-09 (DeepSeek AKIMBO4 F20): the startup choice is made once; a send asks again, so read-aloud turned on (or the system
// voice raised from volume 0) after startup still gets a context before her reply.
test('a send builds the system voice\'s context wherever startup would have, and resumes a cloud voice as before', () => {
  assert.equal(warmOnSend({ enabled: true, volume: 0.8 }, 'system'), 'warm');
  assert.equal(warmOnSend({ enabled: true, volume: 0 }, 'system'), null);
  assert.equal(warmOnSend({ enabled: false, volume: 0.8 }, 'system'), null);
  assert.equal(warmOnSend({ enabled: true, volume: 0.8 }, null), null);
  assert.equal(warmOnSend({ enabled: true, volume: 0.8 }, 'something-new'), null);
  for (const provider of ['bailian', 'fish']) {
    assert.equal(warmOnSend({ enabled: true, volume: 0.8 }, provider), 'prewarm', provider);
    assert.equal(warmOnSend({ enabled: true, volume: 0 }, provider), 'prewarm', `${provider}: the volume does not matter`);
    // AKIMBO5 F30: the same answer as startup with read-aloud off (the send never asked then anyway).
    assert.equal(warmOnSend({ enabled: false, volume: 0.8 }, provider), null, `${provider}: read-aloud off`);
  }
});
