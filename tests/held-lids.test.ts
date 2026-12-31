/**
 * Her eyes while she talks with an expression held (docs/claude/2026-12-21-eyes-shut-while-talking.md): a laugh and a content face shut her eyes
 * for their moment, then the eyes come back while the smile stays on her mouth. The rule alone, then the real frame loop of both stages on
 * the three bundled models, at 60 and 30 fps, with a made-up line.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { holdsBlinks, HeldLidsNow, mergeHeldLids, NO_HELD_LIDS, restingLids, smileRestOn, squeezeOpened, underHand } from '../shared/behaviors/part-mix/held-lids';
import { PART_MIX_KNOBS as K } from '../shared/behaviors/part-mix/knobs';
import { emptyShowcaseFace } from '../src/unbound/window-mode/window-expression';
import { faceSlots, heldLidsOf } from '../src/unbound/motion/showcase-motion';
import { layFace } from '../src/unbound/her/face-goals';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { EMPTY_CONTACT } from '../src/mood';
import { poutRig, type PoutModel } from './helpers/pout-talk-run';
import { TALK_FROM, talkEyesRun, type TalkFrame, type TalkStage } from './helpers/talk-eyes-run';

const near = (a: number, b: number, by = 1e-9) => Math.abs(a - b) <= by;

test('squeezed eyes: shut for the moment, then back, from still to still', () => {
  assert.ok(near(squeezeOpened(0.3 + K.squeezeHoldS, 0.3), 0));
  assert.ok(near(squeezeOpened(0.3 + K.squeezeHoldS + K.squeezeOpenS, 0.3), 1));
  let last = 0, most = 0;
  for (let t = 0; t < 4; t += 1 / 60) { const now = squeezeOpened(t, 0.3); assert.ok(now >= last - 1e-12, 'only opens'); most = Math.max(most, now - last); last = now; }
  assert.ok(most < 0.06, `no jump (${most.toFixed(3)} a frame)`);
});

test('a second laugh squeezes again, whatever the first one left open; two sources: whoever squeezes has the lids', () => {
  const now = new HeldLidsNow(); now.squeezes(1, 1); now.squeezes(0, 1);
  assert.deepEqual(now.read(0), { settled: 0, shut: 1, sly: 0 });
  const both = mergeHeldLids({ settled: 1, shut: 0, sly: 0 }, { settled: 0, shut: 0.8, sly: 0 })!;
  assert.ok(near(both.settled, 0.2) && both.shut === 0.8);
});

test('the resting eyes are a share of a shut eye: the same on every model that shuts, untouched where a smile never shut them', () => {
  const settled = { ...NO_HELD_LIDS, settled: 1 }, rest = (share: number, smileEyes = 1) => restingLids({ smileEyes, jitome: 0, blink: 0 }, settled, { smileEyes: share, jitome: 0 });
  for (const share of [0.75, 0.9, 0.97, 1.2]) assert.ok(near(share * rest(share).smileEyes, K.smileLidsRest), `share ${share}`);
  for (const share of [0.1, 0.3, 0.49]) assert.equal(rest(share).smileEyes, 1, `share ${share}: never shut, not opened`);
  for (let share = 0.05; share < 1.2; share += 0.05) assert.ok(smileRestOn(share) <= 0.5 + 1e-9, 'a held smile never rests past half shut');
  assert.equal(rest(0.97, 0.1).smileEyes, 0.1, 'a small smile is not closed further');
  assert.equal(restingLids({ smileEyes: 1, jitome: 0, blink: 1 }, settled, { smileEyes: 0.97, jitome: 0 }).blink, 1, 'eyes closed on purpose (a kiss, sleep) stay closed');
});

test('a sly look: half lids at one level on every model, with or without a half-lid shape', () => {
  for (const jitome of [0, 0.2, 0.6, 1]) {
    const out = restingLids({ smileEyes: 0, jitome: 0.57, blink: 0 }, { ...NO_HELD_LIDS, sly: 0.82 }, { smileEyes: 0.97, jitome });
    assert.ok(near(out.blink + jitome * out.jitome, K.slyLids), `share ${jitome}`);
  }
});

test('your hand on her face has her lids: a held smile does not open them under a pat', () => {
  assert.equal(underHand({ settled: 1, shut: 0, sly: 0 }, 1)!.settled, 0);
  const owner = { ...REST_TARGETS, heldLids: { settled: 1, shut: 0, sly: 0 } }, face = { expr: {}, exprNamed: {}, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null };
  assert.equal(layFace(owner, { ...face, handLids: 1 }).heldLids!.settled, 0);
  assert.equal(layFace(owner, { ...face, handLids: 0 }).heldLids!.settled, 1);
});

test('faces that close her eyes on purpose say nothing of held lids, and their closure is as asked', () => {
  for (const key of ['closed', 'half', 'yawn', 'shy', 'laugh'] as const) assert.equal(heldLidsOf({ ...emptyShowcaseFace(), [key]: 1 }), undefined, key);
  assert.equal(faceSlots({ ...emptyShowcaseFace(), closed: 1 }).blink, 1);
  assert.ok(near(faceSlots({ ...emptyShowcaseFace(), content: 1 }).blink!, 0.92), 'a content face nobody timed (a study page) shuts as before');
  assert.equal(holdsBlinks(undefined), false);
});

/** One made-up line: a laugh, a second laugh, a content face, a sly look; every word is held to the next. */
const LINE = { talkS: 19, beats: [{ at: 0.3, word: 'laugh' }, { at: 5, word: 'laugh' }, { at: 10, word: 'content' }, { at: 15, word: 'sly' }] };
const RUNS: readonly [PoutModel, TalkStage, number, 'calm' | 'happy'][] = [['Gene', 'full', 60, 'happy'], ['Gene', 'full', 30, 'calm'], ['Gene', 'window', 60, 'happy'], ['Gene', 'window', 30, 'calm'], ['Mumi', 'full', 30, 'happy'], ['Mumi', 'window', 30, 'happy'], ['One', 'full', 30, 'calm'], ['One', 'window', 30, 'calm']];
for (const [model, stage, fps, mood] of RUNS) test(`${model}, ${stage}, ${fps} fps: eyes shut for the laugh's moment, open while she goes on talking, no flutter`, async () => {
  const rig = await poutRig(model); let frames: TalkFrame[];
  try { frames = await talkEyesRun(rig, fps, { ...LINE, stage, mood, after: 3 }); } finally { rig.close(); }
  // Her lids without the natural blinks (those are crisp on purpose).
  const quiet = frames.filter((f, i) => f.natural < 0.01 && (frames[i - 1]?.natural ?? 0) < 0.01), between = (from: number, to: number) => quiet.filter(f => f.t >= TALK_FROM + from && f.t < TALK_FROM + to);
  const most = (list: readonly TalkFrame[]) => Math.max(...list.map(f => f.closure)), least = (list: readonly TalkFrame[]) => Math.min(...list.map(f => f.closure));
  const laughShuts = model !== 'One', contentShuts = stage === 'full';
  for (const [from, shuts] of [[0.3, laughShuts], [5, laughShuts], [10, contentShuts]] as const) {
    const all = frames.filter(f => f.t >= TALK_FROM + from && f.t < TALK_FROM + from + 4.6), shutS = all.filter(f => f.closure > 0.65 && f.natural < 0.01).length / fps;
    if (shuts) assert.ok(shutS > 0.7 && shutS < 1.6, `at ${from}: shut for ${shutS.toFixed(2)} s`); else assert.ok(shutS === 0, `at ${from}: nothing shut them before, nothing does now (${shutS.toFixed(2)} s)`);
    const rest = between(from + 3, from + 4.6), top = model === 'One' ? 0.5 : K.smileLidsRest + 0.02;
    assert.ok(most(rest) <= top && least(rest) > 0.1, `at ${from}: smiling and open (${least(rest).toFixed(2)}..${most(rest).toFixed(2)})`);
    assert.ok(Math.min(...rest.map(f => f.shapes.mouthSmile)) > 0.25, 'the smile stays on her mouth');
    // Her blinks go on over the opened eyes, and none right on the opening.
    const blink = all.find(f => f.natural > 0.05 && f.t > TALK_FROM + from + 1.2);
    assert.ok(blink, `at ${from}: she blinks again`);
    if (shuts) { const back = all.filter(f => f.t < blink!.t && f.closure < 0.34).at(-1), open = all.filter(f => f.t < blink!.t && f.closure > 0.34).at(-1)!; assert.ok(back && blink!.t - open.t > 0.3, `at ${from}: a blink ${(blink!.t - open.t).toFixed(2)} s after the opening`); }
  }
  // The small window never shut her eyes for a content face: its smile is in them from the start (seen with a calm mood, whose own smile eyes are none).
  if (!contentShuts && mood === 'calm') assert.ok(least(between(11.4, 11.7)) > 0.12, `content in the small window: smiling eyes from the start (${least(between(11.4, 11.7)).toFixed(2)})`);
  const sly = between(17, 19);
  assert.ok(near(most(sly), K.slyLids, 0.03) && near(least(sly), K.slyLids, 0.03), `sly: half lids (${least(sly).toFixed(2)}..${most(sly).toFixed(2)})`);
  const after = between(19.5, 21.9);
  assert.ok(most(after) <= K.slyLids + 0.03, `nothing shuts them again when she stops (${most(after).toFixed(2)})`);
  // Smooth: the opening is no quicker than the squeeze, which is as today.
  let up = 0, down = 0;
  for (let i = 1; i < frames.length; i++) if (frames[i].natural < 0.01 && frames[i - 1].natural < 0.01) { const d = (frames[i].closure - frames[i - 1].closure) * fps; up = Math.max(up, d); down = Math.max(down, -d); }
  console.log(`${model} ${stage} ${fps}: closing ${up.toFixed(2)}/s, opening ${down.toFixed(2)}/s`);
  assert.ok(up < 4.5 && down < 2.5, `closing ${up.toFixed(2)}/s, opening ${down.toFixed(2)}/s`);
});

for (const stage of ['window', 'full'] as const) test(`Gene, ${stage}: a pat while she talks and laughs keeps its own closed eyes, then she looks at you again`, async () => {
  const rig = await poutRig('Gene'); let frames: TalkFrame[];
  const hand = { ...EMPTY_CONTACT, contact: true, x: 0.2, y: 0.3 };
  try {
    frames = await talkEyesRun(rig, 30, { talkS: 12, beats: [{ at: 0.3, word: 'laugh' }], stage, mood: 'happy', before: (t, { rig: r, her }) => (her?.face ?? r.face).setContact(t >= 4 && t < 7.5 ? hand : EMPTY_CONTACT) });
  } finally { rig.close(); }
  const at = (from: number, to: number) => frames.filter(f => f.t >= from && f.t < to && f.natural < 0.01).map(f => f.closure);
  assert.ok(Math.max(...at(3.3, 3.9)) < 0.32, 'open before the hand');
  assert.ok(Math.min(...at(5.5, 7.4)) > 0.85, `under the hand her eyes are the pat's (${Math.min(...at(5.5, 7.4)).toFixed(2)})`);
  assert.ok(Math.max(...at(10.5, 12)) < 0.32, `and open again after it (${Math.max(...at(10.5, 12)).toFixed(2)})`);
});
