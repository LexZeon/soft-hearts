// c595 review: late host answers other than 'lighter' (close 'play' and go) are not gated by live(),
// so a failed/cancelled reply still records them after the fact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';

const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const home = { x: 0, z: -0.85 };
const body = { sense: null, setPoseTargets() {} };

test('a late "play" answer for a failed close beat does not count after its error', async () => {
  let answer!: (value: unknown) => void;
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, () => new Promise(resolve => { answer = resolve; }));
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'kiss', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true); // kiss due: asks the host
  player.receive({ type: 'error', id: 'now', text: '' }); // the reply fails
  const afterError = player.played.length;
  answer('play');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(player.played.length, afterError, `the failed reply's late "play" must be ignored: ${player.played.slice(afterError).join(', ')}`);
});

test('a late go answer for a cancelled reply does not count after the cancel', async () => {
  let answer!: (value: unknown) => void;
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, null, () => new Promise(resolve => { answer = resolve; }));
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'go-cursor', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true); // go asked
  player.cancel();
  const afterCancel = player.played.length;
  answer('go');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(player.played.length, afterCancel, `the cancelled reply's late go answer must be ignored: ${player.played.slice(afterCancel).join(', ')}`);
});

test('a late answer of any value for an old reply is ignored once the next reply began', async () => {
  for (const [word, value] of [['kiss', 'play'], ['kiss', 'lighter'], ['go-cursor', 'go'], ['go-cursor', 'stay']] as const) {
    let answer!: (value: unknown) => void;
    const wait = () => new Promise(resolve => { answer = resolve; });
    const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, wait, wait);
    player.receive({ type: 'beats', id: 'old', text: '', speechBeats: { beats: [{ word, at: 0 }] } });
    player.receive({ type: 'delta', id: 'old', text: 'a' });
    player.frame(1 / 60, lens, home, body, true);
    player.receive({ type: 'delta', id: 'next', text: 'b' }); // the next reply began
    const before = player.played.length;
    answer(value);
    await Promise.resolve(); await Promise.resolve();
    assert.equal(player.played.length, before, `${word} ${value}: ${player.played.slice(before).join(', ')}`);
  }
});

test('a live reply still records its host answers', async () => {
  const player = new UnboundSpeechBeats(new ProceduralGenerator(), () => {}, async () => 'play', async () => 'go');
  player.receive({ type: 'beats', id: 'now', text: '', speechBeats: { beats: [{ word: 'kiss', at: 0 }, { word: 'go-cursor', at: 0 }] } });
  player.receive({ type: 'delta', id: 'now', text: 'a' });
  player.frame(1 / 60, lens, home, body, true);
  await Promise.resolve(); await Promise.resolve();
  assert.ok(player.played.includes('kiss:play') && player.played.includes('go-cursor:go'), player.played.join(', '));
});
