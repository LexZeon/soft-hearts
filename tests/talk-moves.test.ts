// Her talk moves, the pure half (shared/behaviors/talk-moves/): what she picks, how her mood and her character change it, when a stroke falls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bodyGoal, chooseTalkMove, handGoal, needsBoth, presence, strokeAt, talkManner, talkMoveSeconds, talkMovesFor, TALK_CALM, TALK_MOVES, TALK_MOVES_KNOBS, VoiceStrokes, type TalkMood, type TalkMove } from '../shared/behaviors/talk-moves';
import { TALK_SHAPES } from '../shared/behaviors/talk-moves/shapes';
import { chatGestureDurationMs } from '../electron/actions/chat-gesture';

const BOTH = { left: true, right: true }, INTENTS = ['explain', 'consider', 'upbeat'] as const, STYLE = { size: 1, speed: 1 };
const mood = (over: Partial<TalkMood>): TalkMood => ({ ...TALK_CALM, ...over });

test('two or more ways for each meaning; the same one is never done twice running; each fits the life of its cue', () => {
  for (const intent of INTENTS) {
    assert.ok(talkMovesFor(intent).length >= 2, intent);
    let last: string | null = null; const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const picked: { move: TalkMove } = chooseTalkMove(intent, TALK_CALM, last, () => (i * 0.37) % 1, BOTH)!;
      assert.notEqual(picked.move.id, last); assert.equal(picked.move.intent, intent); last = picked.move.id; seen.add(picked.move.id);
    }
    assert.equal(seen.size, talkMovesFor(intent).length, `${intent}: every one comes up`);
    for (const move of talkMovesFor(intent)) assert.ok(talkMoveSeconds(move) / TALK_MOVES_KNOBS.pace.low * 1000 <= chatGestureDurationMs(intent) + 1500, `${move.id}: the slowest she moves is over before the cue is withdrawn`);
  }
});

test('one whole arm: that arm, and nothing that needs two; no arm: no gesture', () => {
  for (const intent of INTENTS) for (let i = 0; i < 8; i++) {
    const picked = chooseTalkMove(intent, TALK_CALM, null, () => i / 8, { left: true, right: false });
    if (picked) { assert.equal(picked.side, 'left'); assert.equal(needsBoth(picked.move), false); }
  }
  assert.ok(chooseTalkMove('explain', TALK_CALM, null, () => 0, { left: true, right: false }));
  assert.equal(chooseTalkMove('upbeat', TALK_CALM, null, () => 0, { left: false, right: false }), null);
});

test('her mood and her way of moving: at her own baseline exactly as written; each state its own size, pace and closeness', () => {
  assert.deepEqual(talkManner(TALK_CALM, STYLE), { size: 1, pace: 1, close: 0 });
  const happy = talkManner(mood({ D: 0.8, E: 0.7, N: 0.5 }), STYLE), tense = talkManner(mood({ C: 0.8 }), STYLE), sleepy = talkManner(mood({ sleepy: 0.9 }), STYLE),
    low = talkManner(mood({ D: -0.7, E: -0.6 }), STYLE), close = talkManner(mood({ O: 0.8 }), STYLE);
  assert.ok(happy.size > 1.08 && happy.pace > 1.04, 'happy: larger and quicker');
  assert.ok(tense.size < 0.9 && tense.close > 0.03, 'tense: smaller, her hands nearer to her');
  assert.ok(sleepy.size < 0.9 && sleepy.pace <= 0.9, 'sleepy: small and slow');
  assert.ok(low.size < 0.95 && low.pace < 0.97, 'low: smaller and slower');
  assert.ok(close.close < -0.02, 'close to you: reaching a little further to you');
  assert.ok(talkManner(TALK_CALM, { size: 1.12, speed: 1.08 }).size > 1.1 && talkManner(TALK_CALM, { size: 0.85, speed: 0.92 }).pace < 0.93, 'a lively and a quiet character differ');
  assert.ok(talkManner(TALK_CALM, STYLE, 1.5).size > 1.1, 'the strength the reply was given counts');
  for (const wild of [mood({ D: 9, E: 9, N: 9 }), mood({ C: 9, sleepy: 9 }), mood({ D: NaN })]) { const m = talkManner(wild, { size: 9, speed: 0 }, NaN); assert.ok(m.size >= 0.72 && m.size <= 1.18 && m.pace >= 0.9 && m.pace <= 1.14, JSON.stringify(m)); }
});

test('a tense or sleepy her takes the smaller moves more often', () => {
  const small = (m: TalkMood) => { let n = 0; for (let i = 0; i < 200; i++) if (chooseTalkMove('explain', m, null, () => i / 200, BOTH)!.move.id === 'offer') n++; return n; };
  assert.ok(small(mood({ C: 0.9 })) > small(TALK_CALM) * 1.4, `${small(mood({ C: 0.9 }))} against ${small(TALK_CALM)}`);
});

test('every move starts and ends at nothing, and its goals never step', () => {
  for (const move of TALK_MOVES) {
    const total = talkMoveSeconds(move), zero = [...Object.values(bodyGoal(move, 0)).flat(), ...Object.values(bodyGoal(move, total + 0.2)).flat()];
    assert.ok(zero.every(v => Math.abs(v) < 0.02), `${move.id}: her body is back`);
    assert.equal(presence(move, 0), 0); assert.ok(presence(move, total) < 1e-9); assert.ok(presence(move, move.end - 0.05) > 0.999, `${move.id}: the hand is wholly there while it speaks, never half way`);
    for (const keys of [move.lead, move.other]) if (keys) for (let t = 0.02; t < total; t += 0.02) {
      const a = handGoal(keys, t - 0.02), b = handGoal(keys, t);
      assert.ok(Math.hypot(...a.at.map((v, i) => v - b.at[i])) < 0.05, `${move.id} at ${t.toFixed(2)}`);
      assert.ok(Math.hypot(...b.fingers) > 0.35 && Math.hypot(...b.palm) > 0.35, `${move.id} at ${t.toFixed(2)}: a direction never passes through nothing`);
    }
  }
  for (const shape of Object.values(TALK_SHAPES)) assert.ok(shape.length === 5 && shape.every(f => f.length === 3));
});

test('a stroke begins and ends at rest and goes its way once', () => {
  assert.equal(strokeAt(0), 0); assert.equal(strokeAt(2), 0); assert.ok(Math.abs(strokeAt(0.7799)) < 1e-3);
  let most = 0, step = 0; for (let t = 0.005; t < 0.9; t += 0.005) { most = Math.max(most, strokeAt(t)); step = Math.max(step, Math.abs(strokeAt(t) - strokeAt(t - 0.005))); }
  assert.ok(most > 0.9 && most < 1.1 && step < 0.07, `${most} ${step}`);
});

test('her voice: a new phrase after a breath and a word that stands out are strokes, not every syllable; silence is none', () => {
  const run = (open: (t: number) => number, fps = 60) => { const v = new VoiceStrokes(TALK_MOVES_KNOBS.voice), hits: number[] = []; for (let i = 0; i < fps * 6; i++) if (v.step(1 / fps, open(i / fps), true) > 0) hits.push(i / fps); return { hits, heard: v.heard }; };
  const talk = (t: number) => 0.3 + 0.12 * Math.sin(t * 2 * Math.PI * 5), breath = (t: number) => t > 2 && t < 2.6 ? 0 : talk(t), loud = (t: number) => talk(t) + (t > 4 && t < 4.3 ? 0.6 : 0);
  assert.deepEqual(run(() => 0), { hits: [], heard: false });
  assert.ok(run(talk).hits.length <= 2, `even talk: ${run(talk).hits}`);
  assert.ok(run(breath).hits.some(t => t > 2.55 && t < 2.8), `after the breath: ${run(breath).hits}`);
  assert.ok(run(loud).hits.some(t => t > 4 && t < 4.3), `on the word: ${run(loud).hits}`);
  assert.equal(run(loud, 30).hits.length, run(loud).hits.length, 'the same at 30 frames a second');
  const hits = run(t => (t * 3) % 1 < 0.5 ? 0.9 : 0).hits; for (let i = 1; i < hits.length; i++) assert.ok(hits[i] - hits[i - 1] > 0.8, 'never a drum');
});
