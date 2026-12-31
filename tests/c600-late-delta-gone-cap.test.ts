// c600 item 3: the replies that gave way are all kept for the session; a late delta or late beats of one evicted from a short list used to revive it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import type { MotionRequest } from '../src/unbound/motion/generator';
import type { UnboundBubble } from '../shared/unbound/scene';

const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const home = { x: 0, z: -0.85 };
const gates = { shown: true, asleep: false, armsHeld: false };

function stage() {
  const asked: MotionRequest[] = [];
  const generator = { generate: (request: MotionRequest) => { asked.push(request); return { ...REST_TARGETS }; }, reset() {} };
  const body = { sense: {} as never, setPoseTargets() {} };
  let cancelled = 0;
  const player = new UnboundSpeechBeats(generator as never, () => { cancelled++; });
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) player.frame(1 / 60, lens, home, body, true, gates); };
  return { player, run, cancels: () => cancelled };
}

const delta = (id: string, text: string, rev = 1) => ({ id, type: 'delta', text, rev } as UnboundBubble);

test('a late delta of a reply evicted after 32 newer replies must not revive it or replace the current reply', () => {
  const s = stage();
  s.player.receive(delta('old', '旧的一句'));
  for (let i = 0; i < 40; i++) s.player.receive(delta(`r${i}`, '新的一句'));
  s.run(0.1);
  const cancels = s.cancels();
  s.player.receive(delta('old', '迟到的一段', 2));
  assert.equal(s.cancels(), cancels, 'the old reply revived: begin(old) called cancelled() and became current again');
});

test('late beats of a reply evicted after 32 newer replies must not revive it', () => {
  const s = stage();
  s.player.receive(delta('old', '旧的一句'));
  for (let i = 0; i < 40; i++) s.player.receive(delta(`r${i}`, '新的一句'));
  s.run(0.1);
  const cancels = s.cancels();
  s.player.receive({ id: 'old', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } } as unknown as UnboundBubble);
  assert.equal(s.cancels(), cancels, 'the old reply revived through late beats');
});

test('a new reply after many gone replies still starts, and a late piece of the one before it still revives nothing', () => {
  const s = stage();
  for (let i = 0; i < 100; i++) s.player.receive(delta(`r${i}`, '一句'));
  s.player.receive(delta('fresh', '新的'));
  s.run(0.1);
  const cancels = s.cancels();
  s.player.receive(delta('r99', '迟到', 2));
  s.player.receive(delta('r0', '迟到', 2));
  assert.equal(s.cancels(), cancels);
});
