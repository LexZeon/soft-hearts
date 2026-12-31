import assert from 'node:assert/strict';
import test from 'node:test';
import { newSample } from '../src/senses/camera-frame';

test('one frame of the camera per id the host asked for: an id asked again, or a malformed one, takes no picture', () => {
  const seen = new Set<string>();
  assert.equal(newSample(seen, 'camera-1'), true);
  assert.equal(newSample(seen, 'camera-1'), false, 'the same request again');
  for (const id of ['', 'camera-', 'screen-1', 'camera-a b', `camera-${'x'.repeat(101)}`, 7, null, undefined]) assert.equal(newSample(seen, id), false, String(id));
  for (let i = 2; i < 400; i++) assert.equal(newSample(seen, `camera-${i}`), true);
  assert.equal(seen.size, 128, 'only the last ids are remembered');
  assert.equal(newSample(seen, 'camera-399'), false);
});
