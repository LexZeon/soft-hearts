// c594 repro: T-963 drops `waiting` on an error for the current reply, but the
// same "not started yet" lists (`lighter`, `frameAsks`) are left behind and
// still play / get told after the reply failed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import type { FrameBeatAsk } from '../shared/unbound/close-moments';

const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const home = { x: 0, z: -0.85 };
const body = { sense: null, setPoseTargets() {} };

test('a lighter answer to the current reply\'s close beat is dropped by its error, not played after it', async () => {
  let answer!: (value: unknown) => void;
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, () => new Promise(resolve => { answer = resolve; }));
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'kiss', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true); // kiss is due: asks the host, waiting for the answer
  assert.ok(player.played.includes('kiss'));

  player.receive({ type: 'error', id: 'now', text: '' }); // the reply fails
  const afterError = player.played.length;
  answer('lighter'); // the host's late answer for the failed reply
  await Promise.resolve(); await Promise.resolve();
  player.frame(1 / 60, lens, home, body, true);
  assert.equal(player.played.length, afterError, `no beat of the failed reply may play after its error: ${player.played.slice(afterError).join(', ')}`);
});

test('a reached frame beat still waiting for quiet is not told to the host after the current reply errors', async () => {
  let quiet = false;
  const asks: FrameBeatAsk[] = [];
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, null, null, { ask: ask => { asks.push(ask); return true; }, quiet: () => quiet });
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'pause', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true); // pause reached, waits for quiet
  assert.equal(asks.length, 0);
  player.receive({ type: 'error', id: 'now', text: '' });
  quiet = true;
  player.frame(1 / 60, lens, home, body, true);
  assert.equal(asks.length, 0, `a frame beat of the failed reply must not be sent after its error: ${JSON.stringify(asks)}`);
});

test('the next reply keeps its beats when the old reply\'s error and late answer come after it began', async () => {
  let answer!: (value: unknown) => void;
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, () => new Promise(resolve => { answer = resolve; }));
  player.receive({ type: 'beats', id: 'old', text: '', speechBeats: { beats: [{ word: 'kiss', at: 0 }] } });
  player.receive({ type: 'delta', id: 'old', text: 'a' });
  player.frame(1 / 60, lens, home, body, true);
  player.receive({ type: 'delta', id: 'next', text: 'b' });
  player.receive({ type: 'beats', id: 'next', text: '', speechBeats: { beats: [{ word: 'smile-warm', at: 0 }] } });
  player.receive({ type: 'error', id: 'old', text: '' }); // late error of the old reply: leaves the next one alone
  answer('lighter');
  await Promise.resolve(); await Promise.resolve();
  const before = player.played.length;
  player.frame(1 / 60, lens, home, body, true);
  assert.ok(player.played.slice(before).includes('smile-warm'), `the next reply's beat plays: ${player.played.join(', ')}`);
  assert.ok(!player.played.includes('kiss>shy'), 'the old reply\'s lighter answer never plays');
});

test('a reply that errors after a beat started: that beat is not cut and a later reply plays normally', () => {
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {});
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'smile-warm', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true);
  assert.ok(player.played.includes('smile-warm'));
  player.receive({ type: 'error', id: 'now', text: '' });
  assert.equal(player.active, true, 'the started beat is still on her (it springs back by itself)');
  player.receive({ type: 'delta', id: 'two', text: 'b' });
  player.receive({ type: 'beats', id: 'two', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } });
  player.frame(1 / 60, lens, home, body, true);
  assert.ok(player.played.includes('tilt'));
});
