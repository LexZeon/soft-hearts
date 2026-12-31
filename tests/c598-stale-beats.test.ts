// c598 item 3 (DeepSeek review; docs/claude/2026-12-15-fullscreen-head-stacking.md): in full-screen, a late 'beats' event of an older reply
// (its final, its note, a last beat) used to start that old reply again: the current reply's beats handed to her performer were revoked and
// never played. A reply that already gave way stays gone; a reply never seen here still starts with its beats (they come before its words,
// and a performance-only reply has nothing but beats).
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
  // What her performer asks of the motion generator each frame (its showcase intent carries the head tilt it performs now).
  const asked: MotionRequest[] = [];
  const generator = { generate: (request: MotionRequest) => { asked.push(request); return { ...REST_TARGETS }; }, reset() {} };
  const body = { sense: {} as never, setPoseTargets() {} };
  let started = 0;
  const player = new UnboundSpeechBeats(generator as never, () => { started++; });
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) player.frame(1 / 60, lens, home, body, true, gates); };
  /** How far her performer tilted her head (rad) from request `from` on. */
  const tilt = (from = 0) => Math.max(0, ...asked.slice(from).map(r => Math.abs((r.intent as { tilt?: number }).tilt ?? 0)));
  return { player, asked, run, tilt, cancels: () => started };
}

const LATE: [string, UnboundBubble][] = [
  ['its final (performance only)', { id: 'a', type: 'beats', text: '', speechBeats: { beats: [], final: { performanceOnly: true, line: '', history: null } } as never }],
  ['its final (with words)', { id: 'a', type: 'beats', text: '', speechBeats: { beats: [], final: { performanceOnly: false, line: '', history: null } } as never }],
  ['its note', { id: 'a', type: 'beats', text: '', speechBeats: { note: '（她记了件事）' } as never }],
  ['a last beat of its own', { id: 'a', type: 'beats', text: '', speechBeats: { beats: [{ word: 'shy', at: 0 }] } }],
];

for (const [name, late] of LATE) for (const seen of [true, false]) {
  if (!seen && late.speechBeats?.beats?.length) continue; // a reply never seen here that brings beats is a new reply (the next test)
  test(`full-screen: an older reply's late beats event (${name}${seen ? '' : ', the old reply never shown here'}) leaves the new reply alone: its handed tilt still plays`, () => {
    const s = stage();
    if (seen) { s.player.receive({ id: 'a', type: 'delta', text: '旧的回复', rev: 1 }); s.run(0.2); } // else DeepSeek's repro: 'a' streamed before this page saw it
    s.player.receive({ id: 'b', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } });
    s.player.receive({ id: 'b', type: 'delta', text: '字', rev: 1 });
    s.run(1 / 60); // the tilt is handed to the performer (it starts 0.2 s on)
    const from = s.asked.length, cancels = s.cancels(), played = s.player.played.length;
    s.player.receive(late); // the old reply's event, out of order after the new one began
    assert.equal(s.cancels(), cancels, 'nothing of the new reply was cancelled');
    s.run(1.2);
    assert.ok(s.tilt(from) > 0.02, `the new reply's tilt plays (tilt up to ${s.tilt(from).toFixed(3)} rad)`);
    assert.ok(!s.player.played.slice(played).includes('shy'), `the old reply's late beat never plays: ${s.player.played.slice(played).join(', ')}`);
  });
}

test('full-screen: a new reply still starts with its beats before its words, and a performance-only reply (beats only) still plays', () => {
  const s = stage();
  s.player.receive({ id: 'a', type: 'delta', text: '先说一句', rev: 1 });
  s.run(0.5);
  s.player.receive({ id: 'b', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }] } }); // before b's first words
  s.player.receive({ id: 'b', type: 'delta', text: '嗯', rev: 1 });
  let from = s.asked.length;
  s.run(1.5);
  assert.ok(s.tilt(from) > 0.02, `b's tilt plays (${s.tilt(from).toFixed(3)} rad)`);
  s.run(4); // b's tilt is over
  s.player.receive({ id: 'c', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }], final: { performanceOnly: true, line: '（歪头）', history: null } } as never });
  from = s.asked.length;
  s.run(1.5);
  assert.ok(s.player.played.filter(word => word === 'tilt').length === 2 && s.tilt(from) > 0.02, `c, with nothing but beats, plays (${s.player.played.join(', ')})`);
});
