// I-252 (decisions 2-17): in the Unbound permission bundle, 「和她一起听」 with only the rhythm kept (no words, both purposes off) reads as on,
// so the bundle does not keep opening it while she is out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleFactsFrom } from '../electron/unbound/permission-bundle';

const base = { microphone: false, screen: false, systemAudio: { music: false, movie: false } };

test('rhythm-only system audio reads as 一起听 on in the bundle', () => {
  assert.equal(bundleFactsFrom({ ...base, systemAudioRhythmOnly: true }).listen, true);
});

test('nothing on is still off; music or movie still count; the other items are untouched', () => {
  assert.equal(bundleFactsFrom(base).listen, false);
  assert.equal(bundleFactsFrom({ ...base, systemAudioRhythmOnly: false }).listen, false);
  assert.equal(bundleFactsFrom({ ...base, systemAudio: { music: true, movie: false } }).listen, true);
  const facts = bundleFactsFrom({ ...base, systemAudioRhythmOnly: true });
  assert.deepEqual([facts.camera, facts.images, facts.microphone, facts.screen, facts.face], [false, false, false, false, false]);
});
