// I-298: her new model being built holds the window for a second or more; what the user says then still reaches it (src/senses/mic-reader.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIC_BLOCK } from '../src/senses/mic-reader';
import { busyMic } from './helpers/busy-mic';

test('sound from while the window was busy arrives whole, in order, in the usual blocks, with the time it really ended', async () => {
  const w = busyMic();
  try {
    await w.input.apply(w.descriptor()); await w.settle();
    w.say(1); await w.settle(); w.say(255); // one frame as usual, then about 2.5 seconds at once
    await w.settle();
    assert.deepEqual(w.pcm.map(block => block.first), Array.from({ length: 10 }, (_, i) => i * MIC_BLOCK));
    assert.ok(w.pcm.every(block => block.length === MIC_BLOCK && block.rate === 16000));
    for (let i = 1; i < w.pcm.length; i++) assert.ok(Math.abs(w.pcm[i].endedAt - w.pcm[i - 1].endedAt - 256) < 5);
    assert.equal(w.stats().scripts, 0); assert.ok(w.stats().bufferSize * 0.01 >= 10);
  } finally { await w.done(); }
});

test('off means off: what was kept and not read yet is dropped, and nothing kept from before a purpose was turned on is heard', async () => {
  const w = busyMic();
  try {
    await w.input.apply(w.descriptor()); await w.settle();
    w.say(100); void w.input.apply(w.descriptor({ chat: false, dance: true, revision: 2 }));
    await w.settle();
    assert.deepEqual(w.pcm, []); assert.equal(w.stats().cancelled, 1);
  } finally { await w.done(); }
  const o = busyMic(), ambient = { scopeId: 's', source: 'microphone', epoch: 1, captureId: 'm' } as never;
  try {
    await o.input.apply(o.descriptor({ chat: false, ambient })); await o.settle();
    o.say(100); // said while only the listening was on, not read yet
    void o.input.apply(o.descriptor({ chat: true, ambient, revision: 2 }));
    await o.settle(); assert.deepEqual(o.pcm, []);
    o.say(60); await o.settle();
    assert.ok(o.pcm.length >= 1);
  } finally { await o.done(); }
});

test('without such a reader, or when it fails, the microphone is read as before', async () => {
  for (const reader of ['none', 'fails'] as const) {
    const w = busyMic({ reader });
    try { await w.input.apply(w.descriptor()); await w.settle(); assert.equal(w.stats().scripts, 1, reader); assert.deepEqual(w.errors, []); }
    finally { await w.done(); }
  }
});
