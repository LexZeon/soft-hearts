import test from 'node:test';
import assert from 'node:assert/strict';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { mic, RATE } from './helpers/call-mic';

const n = 1365;
// Envelope only. The quiet leading syllable must be present exactly once, before the louder one.
async function heard(levels: number[], output: 'speakers' | 'headphones' = 'speakers', gap = -1, listens = false, stays = false) {
  const result: number[] = [];
  await mic(async m => {
    m.media.setCall(callKnobsFor(output));
    const quiet = new Float32Array(n);
    const put = (times: number) => { while (times-- > 0) m.feed(quiet); };
    m.media.setSpeaking(true); put(30);
    for (let i = 0; i < levels.length; i++) {
      if (i === gap) m.media.setSpeaking(false);
      if (i === gap + 2 && gap >= 0 && !stays) m.media.setSpeaking(true);
      const p = Float32Array.from({length:n},(_,j) => (j & 1 ? -1 : 1) * levels[i]!);
      p.set([1200 / 32768, -(i + 1) * 128 / 32768, -1200 / 32768]);
      m.feed(p);
    }
    put(26); m.media.setSpeaking(false); put(18);
    await m.settle(); await m.runTimers();
    for (const wav of m.submits) {
      const z = new Int16Array(wav.slice(44));
      for (let i = 0; i + 2 < z.length; i++) if (z[i] === 1200 && z[i + 2] === -1200) result.push(-z[i + 1]! / 128);
    }
  }, true, { listensOver: () => listens });
  return result;
}
test('over her voice: restore a soft first syllable before the trigger, once', async () => {
  assert.equal(RATE, 16000);
  assert.deepEqual(await heard([.018,.021,.017,.09,.08,.07,.06]), [1,2,3,4,5,6,7]);
});
test('over her voice: keep the two separated strong syllables of a sentence', async () => {
  assert.deepEqual(await heard([.022,.137,.056,.008,.021,.015,.022,.034,.034]), [1,2,3,4,5,6,7,8,9]);
});
test('over her voice: never let one short burst count as a sentence', async () => {
  assert.deepEqual(await heard([.021,.139,.009,.008,.017,.016,.009]), []);
});
test('over her voice: do not duplicate the leading blocks in the gap between her sentences', async () => {
  for (const listens of [true, false]) assert.deepEqual(await heard([.068,.05,.08,.09,.075,.065,.071], 'headphones', 1, listens), [1,2,3,4,5,6,7]);
});

test('end of her voice: two soft blocks travel once without contributing voiced time', async () => {
  for (const listens of [false, true]) for (const count of [2, 3]) {
    await mic(async m => {
      const n = 1600, block = (v: number) => Float32Array.from({ length: n }, (_, j) => j % 2 ? -v : v);
      const soft = [block(0.014), block(0.018)], hard = [block(0.10), block(0.11), block(0.12)].slice(0, count);
      const tag = 'listens=' + listens + ' strongMs=' + count * 100;
      m.media.setCall(callKnobsFor('speakers'));
      m.media.setSpeaking(true); m.feed(block(0), 20); // past onset and echo learning
      m.feed(soft[0]!); m.media.setSpeaking(false);
      m.feed(soft[1]!); m.feed(hard[0]!); // t=0,100 ms inside her 200 ms tail
      for (const x of hard.slice(1)) m.feed(x); // t=200 ms is the first ordinary listen
      m.feed(block(0), 20); await m.settle(); await m.runTimers();
      assert.equal(m.events.includes('barge-in'), false, tag);
      assert.equal(m.submits.length, count === 2 ? 0 : 1, tag);
      if (count === 2) return; // 200 ms alone never passes the 250 ms minimum
      const actual = new Int16Array(m.submits[0]!, 44);
      const want = Int16Array.from([...soft, ...hard].flatMap(x => Array.from(x)),
        v => Math.round(v * (v < 0 ? 32768 : 32767)));
      const first = actual.findIndex(v => v !== 0);
      assert.ok(first >= 0, tag);
      assert.ok(actual.subarray(first, first + want.length).every((v, i) => v === want[i])
        && actual.length >= first + want.length, tag + ' lost, changed or repeated samples');
      assert.ok(actual.subarray(first + want.length).every(v => v === 0), tag + ' repeated tail');
    }, true, { listensOver: () => listens });
  }
});

test('an explicit VAD rejection cannot turn into speech across the end of her voice', async () => {
  for (const listensOver of [true, false]) await mic(async m => {
    m.media.setCall(callKnobsFor('speakers'));
    const feed = async (level: number, count: number) => {
      for (let i = 0; i < count; i++) { m.feed(new Float32Array(1600).fill(level)); await m.settle(); }
    };
    m.media.setSpeaking(true); await feed(.001, 20);
    await feed(.095, 3); m.media.setSpeaking(false);
    await feed(.095, 2); await feed(.001, 18); await m.runTimers();
    assert.equal(m.events.includes('barge-in'), false);
    assert.equal(m.submits.length, 0, 'non-speech during the last 200 ms is still non-speech');
  }, true, { listensOver: () => listensOver, callVad: {
    ready: true, start() {}, stop() {}, probe: async () => [.001, .001],
  } });
});

test('the first VAD vote after her tail retains the soft onset only as context', async () => {
  for (const proceed of [true, false]) await mic(async m => {
    m.media.setCall(callKnobsFor('speakers'));
    const put = async (v: number) => { m.feed(new Float32Array(n).fill(v)); await m.settle(); };
    m.media.setSpeaking(true);
    for (let i = 0; i < 25; i++) await put(0);
    m.media.setSpeaking(false);
    await put(.001); await put(.022);
    await put(.124);
    if (proceed) for (let i = 0; i < 7; i++) await put(.061);
    for (let i = 0; i < 20; i++) await put(0);
    await m.runTimers();
    assert.equal(m.submits.length, proceed ? 1 : 0);
    if (proceed) {
      const pcm = new Int16Array(m.submits[0]!, 44);
      assert.equal(pcm.filter(x => x === Math.round(.022 * 32767)).length, n);
    }
  }, true, { listensOver: () => true, callVad: {
    ready: true, start() {}, stop() {}, probe: async samples => samples[0]! > .004 ? [.95,.95] : [.01,.01],
  } });
});

// A review of this change (2026-12-28): a word as short as 「停」 or 「死」 has a soft end, and is only just long enough with it.
test('a short word over the last of her voice is not dropped because it ends softly', async () => {
  for (const levels of [[.09, .07, .02], [.05, .08, .012]]) for (const listens of [false, true])
    assert.deepEqual(await heard(levels, 'speakers', 0, listens, true), [1, 2, 3], JSON.stringify({ levels, listens }));
});
