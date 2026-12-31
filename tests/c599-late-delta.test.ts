// DeepSeek review c599, item 9 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix:
// Section 5 (late beats): an older reply that gave way to a newer one must not revive through a late 'delta'
// event. receive()'s delta path has no `gone` check, so a late delta from the old reply calls begin(oldId),
// revoking the newer reply's handed (not yet started) beats and making the old reply current again.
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
  const tilt = (from = 0) => Math.max(0, ...asked.slice(from).map(r => Math.abs((r.intent as { tilt?: number }).tilt ?? 0)));
  return { player, asked, run, tilt, cancels: () => cancelled };
}

test('a late delta of an older reply does not revoke the current reply\'s beats', () => {
  const s = stage();
  s.player.receive({ id: 'a', type: 'delta', text: '旧的一句', rev: 1 } as UnboundBubble);
  s.run(0.2);
  s.player.receive({ id: 'b', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } } as unknown as UnboundBubble);
  s.player.receive({ id: 'b', type: 'delta', text: '新的', rev: 1 } as UnboundBubble);
  s.run(1 / 60); // b's tilt is handed to the performer (starts 0.2 s on)
  const from = s.asked.length, cancels = s.cancels(), played = s.player.played.length;
  s.player.receive({ id: 'a', type: 'delta', text: '迟到的一段', rev: 2 } as UnboundBubble);
  s.run(1.2);
  assert.equal(s.cancels(), cancels, 'the older reply did not become current again');
  assert.ok(s.tilt(from) > 0.02, `the newer reply's tilt still plays (tilt ${s.tilt(from).toFixed(3)})`);
  assert.ok(!s.player.played.slice(played).includes('tilt'), 'nothing new was queued for the old reply');
});

test('a genuinely new reply that starts with a delta still becomes current, and its own beats then play', () => {
  const s = stage();
  s.player.receive({ id: 'a', type: 'delta', text: '旧的一句', rev: 1 } as UnboundBubble);
  s.player.receive({ id: 'b', type: 'delta', text: '新的', rev: 1 } as UnboundBubble); // a gave way to b
  s.run(0.2);
  const cancels = s.cancels();
  s.player.receive({ id: 'c', type: 'delta', text: '再新的', rev: 1 } as UnboundBubble);
  assert.equal(s.cancels(), cancels + 1, 'c began: b gave way');
  s.player.receive({ id: 'c', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } } as unknown as UnboundBubble);
  const from = s.asked.length;
  s.run(1.2);
  assert.ok(s.tilt(from) > 0.02, `c's tilt plays (tilt ${s.tilt(from).toFixed(3)})`);
  s.player.receive({ id: 'b', type: 'delta', text: '迟到', rev: 2 } as UnboundBubble);
  s.player.receive({ id: 'a', type: 'delta', text: '更迟', rev: 3 } as UnboundBubble);
  assert.equal(s.cancels(), cancels + 1, 'late pieces of a and b revive neither');
});
