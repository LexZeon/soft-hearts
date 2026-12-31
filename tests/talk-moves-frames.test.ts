// Her talk moves as drawn, on the companion window's real figure loop (tests/helpers/talk-moves-run.ts). The unexpected step is R29c's: how far a
// joint's turn in one frame departs from its turn in the frame before. The captured clips these replace had 2.86 degrees (explain) and 5.49
// (upbeat) at 30 frames a second on Gene.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Quaternion } from 'three';
import { TALK_MOVES, setTalkMovesOn } from '../shared/behaviors/talk-moves';
import { herView } from './helpers/mood-body-view';
import { talkRun } from './helpers/talk-moves-run';
import { surprises, DEG } from './helpers/unbound-window';
import { moodView, motionsStage } from './helpers/window-motions-stage';

const most = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), 0), jolt = (frames: Quaternion[][]) => most(surprises(frames).perFrame);
const LIMIT = { 60: 0.6, 30: 1.4 } as const;

for (const fps of [60, 30] as const) test(`every move at ${fps} frames a second: no unexpected step in her arms, body or fingers; it ends in her own motion`, async () => {
  for (const move of TALK_MOVES) {
    const r = await talkRun({ fps, move: move.id }), total = move.end + move.down;
    assert.ok(jolt(r.span(0, total + 0.4)) < LIMIT[fps], `${move.id}: ${jolt(r.span(0, total + 0.4)).toFixed(2)}`);
    assert.ok(jolt(r.fingerSpan(0, total + 0.4)) < LIMIT[fps], `${move.id} fingers`);
    assert.equal(r.states.at(-1)!.active, false); assert.equal(r.states.at(-1)!.weight, 0);
    const still = await talkRun({ fps, seconds: r.playAt + total + 0.6 }); // the same body with no gesture
    const apart = most(r.frames.at(-1)!.map((q, i) => q.angleTo(still.frames.at(-1)![i]) * DEG));
    assert.ok(apart < 1.5, `${move.id}: back in her own motion (${apart.toFixed(2)} degrees)`);
    assert.deepEqual(r.morphs, still.morphs, `${move.id}: nothing of her face or mouth`);
  }
});

test('let go at any moment: her hands go on at the speed they had and home, no jolt', async () => {
  for (const move of TALK_MOVES) for (const stopAt of [0.15, 0.45, 0.8, 1.3, 2.1, move.end + 0.3]) {
    const r = await talkRun({ fps: 60, move: move.id, stopAt, seconds: 1 + stopAt + 1.6 }), v = jolt(r.span(stopAt - 0.05, stopAt + 1.5));
    assert.ok(v < 0.6, `${move.id} let go at ${stopAt}: ${v.toFixed(2)}`);
    assert.equal(r.states.at(-1)!.active, false);
  }
});

test('one after another: the second begins where the first was', async () => {
  for (const [first, second, at] of [['offer', 'chin', 1.4], ['together', 'shape', 1.1], ['chin', 'yay', 2]] as const) {
    const r = await talkRun({ fps: 60, move: first, then: { move: second, at }, seconds: 1 + at + 1.5 });
    assert.ok(jolt(r.span(at - 0.05, at + 1.2)) < 0.6, `${first} then ${second}: ${jolt(r.span(at - 0.05, at + 1.2)).toFixed(2)}`);
    assert.equal(r.states.at(-1)!.id, 'b');
  }
});

test('another body (a VRM skeleton, T-pose arms, two fingers a hand): the same moves, both hands in front of her', async () => {
  for (const id of ['shape', 'together', 'chin'] as const) {
    const move = TALK_MOVES.find(m => m.id === id)!, r = await talkRun({ fps: 60, move: id, model: 'vrm' });
    assert.ok(jolt(r.span(0, move.end + move.down + 0.4)) < 2, `${id}: ${jolt(r.span(0, move.end + move.down + 0.4)).toFixed(2)}`);
    const held = r.hands[Math.round((r.playAt + 1.6) * 60)];
    assert.ok(held.every(p => p.z > 0), `${id}: ${held.map(p => p.z.toFixed(2))}`);
  }
});

test('the size of a mood is seen, and the other hand may lead', async () => {
  const at = Math.round(2.6 * 60), apart = async (size: number, side: 'left' | 'right' = 'right') => { const r = await talkRun({ fps: 60, move: 'offer', side, manner: { size } }); return r.hands[at]; };
  const [small, large, left] = [await apart(0.75), await apart(1.15), await apart(1.15, 'left')];
  assert.ok(Math.abs(large[1].x) > Math.abs(small[1].x) * 1.15, `${small[1].x} ${large[1].x}`);
  assert.ok(Math.abs(left[0].x + large[1].x) < Math.abs(large[1].x) * 0.35, 'mirrored');
});

test('her voice moves the strokes: with a breath in it her hand beats after the breath, not where the written ones are', async () => {
  const y = async (voice?: (t: number) => number) => { const r = await talkRun({ fps: 60, move: 'offer', voice }); return r.hands.map(h => h[1].y); };
  const none = await y(t => t < 0.2 ? 0.3 : 0), spoken = await y(t => t < 0.2 || t > 2.3 ? 0.4 : 0), own = await y();
  const far = (a: number[], b: number[], from: number, to: number) => most(a.slice(Math.round((1 + from) * 60), Math.round((1 + to) * 60)).map((v, i) => Math.abs(v - b[Math.round((1 + from) * 60) + i])));
  assert.ok(far(own, none, 1.9, 2.3) > 0.1, 'no voice: the written stroke is there'); assert.ok(far(spoken, none, 1.9, 2.25) < 0.01, 'she has a voice: the hand rests in the breath');
  assert.ok(far(spoken, none, 2.4, 2.9) > 0.1, 'and beats as she goes on');
});

test('the switch: on, her own move plays and no file is asked for, never the same twice running; off, the host is asked for the clip as before', async () => {
  const cue = (id: string) => ({ id, intent: 'explain' as const, strength: 0.46, reason: 'test', at: 10_000, expiresAt: 17_500 });
  const s = await motionsStage(), asked: string[] = [];
  (s.motions as unknown as { host: { resolveChatGesture(id: string): Promise<never> } }).host.resolveChatGesture = async id => { asked.push(id); throw new Error('test'); };
  try {
    setTalkMovesOn(true); let last: string | null | undefined = null;
    for (const id of ['a', 'b', 'c', 'd']) {
      s.mood({ ...moodView('a', 't1', 'ka'), gesture: cue(id) });
      const now = s.motions.clips!.chat.getState(); assert.equal(now.id, id); assert.ok(now.move); assert.notEqual(now.move, last); last = now.move;
    }
    assert.deepEqual(asked, []);
    s.mood({ ...moodView('a', 't1', 'ka'), gesture: null });
    setTalkMovesOn(false); s.mood({ ...moodView('a', 't1', 'ka'), gesture: cue('e') }); await Promise.resolve();
    assert.deepEqual(asked, ['e']); assert.notEqual(s.motions.clips!.chat.getState().id, 'e');
  } finally { setTalkMovesOn(null); s.close(); }
});

test('what her mood does to the move she makes: tense, sleepy and happy differ from her usual; nothing is written back', async () => {
  const sizes: Record<string, { size: number; pace: number }> = {};
  setTalkMovesOn(true);
  try {
    for (const [name, values, A] of [['usual', {}, 0.2], ['tense', { C: 82 }, 0.2], ['happy', { D: 85, E: 80, N: 70 }, 0.2], ['sleepy', {}, 0.68]] as const) {
      const s = await motionsStage(), base = { ...herView({ values, A }), conversation: 'ka' }, before = structuredClone(base.snapshot);
      const seen: { size: number; pace: number }[] = [], play = s.motions.clips!.playTalk.bind(s.motions.clips!);
      s.motions.clips!.playTalk = input => { seen.push(input.manner); return play(input); };
      s.mood(base as never);
      s.mood({ ...base, gesture: { id: 'g', intent: 'explain', strength: 0.46, reason: 'test', at: 10_000, expiresAt: 17_500 } } as never);
      assert.equal(seen.length, 1, name); sizes[name] = seen[0]; assert.deepEqual(base.snapshot, before); s.close();
    }
  } finally { setTalkMovesOn(null); }
  assert.ok(Math.abs(sizes.usual.size - 1) < 0.02 && Math.abs(sizes.usual.pace - 1) < 0.02, JSON.stringify(sizes));
  assert.ok(sizes.tense.size < 0.93 && sizes.happy.size > 1.05 && sizes.sleepy.pace < 0.95, JSON.stringify(sizes));
});
