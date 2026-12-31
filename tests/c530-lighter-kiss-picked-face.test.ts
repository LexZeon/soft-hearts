// DeepSeek c530 item 2: the lighter kiss is a shy smile (an expression word). The kiss itself is not an expression word, so it passes the gate
// when it falls due; only the recheck at the moment the smile starts (speechBeatMayStart(stage.word)) keeps a face the user picked by hand.
// Before this test, deleting that recheck failed nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { REST_TARGETS, type MotionRequest } from '../src/unbound/motion/generator';
import type { UnboundBubble } from '../shared/unbound/scene';
import { laptopLens } from './helpers/unbound-peek';

const generator = () => ({ generate: (_r: MotionRequest) => ({ ...REST_TARGETS }), reset() {} }) as never;
const say = (p: UnboundSpeechBeats, word: string) => {
  p.receive({ id: 'r1', type: 'beats', speechBeats: { beats: [{ word, at: 0 }] } } as unknown as UnboundBubble);
  p.receive({ id: 'r1', type: 'delta', text: '好呀，亲一下。', rev: 1 } as UnboundBubble);
};
const run = (gates: { shown: boolean; asleep: boolean; armsHeld: boolean; faceOwned?: boolean }) => {
  const p = new UnboundSpeechBeats(generator(), () => {}, () => 'lighter');
  say(p, 'kiss');
  for (let k = 0; k < 30; k++) p.frame(1 / 60, laptopLens(), { x: 0, z: -0.85 }, { sense: {} as never, setPoseTargets() {} }, true, gates);
  return p.played;
};

test('the lighter kiss (a shy smile) does not start over a face the user picked by hand; the kiss is still asked and answered', () => {
  assert.deepEqual(run({ shown: true, asleep: false, armsHeld: false, faceOwned: true }), ['kiss', 'kiss:lighter']);
});

test('control: with no picked face the lighter kiss plays its shy smile', () => {
  assert.deepEqual(run({ shown: true, asleep: false, armsHeld: false }), ['kiss', 'kiss:lighter', 'kiss>shy']);
});
