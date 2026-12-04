/**
 * A pout while she talks is seen (docs/claude/2026-12-01-pout-talk.md; a user report of the dev build: the pout was picked and held for the whole line, and nothing
 * of it could be seen while she read aloud). Before, everything of the pout that shows gave way to lip-sync (う, the puffed cheeks) and only a
 * pucker that hardly moves Gene's lips stayed; on the converted VRoid nothing stayed; on One the pucker is its う and the flap on top of it was
 * swallowed, so her mouth did not move at all.
 *  - the rules (part-mix): what is the pout's, how much of its う stays, the flap opens あ in the round mouth, nothing else changes;
 *  - the real window frame loop on Gene, Mumi and One at 60 and 30 fps: the round mouth is there while she reads, the lips keep opening and
 *    closing under the calibrated peak, the cheeks stay puffed (one share in all), no frame jumps more than plain talking does;
 *  - the soft layer off: the mouth all the same, the cheeks as before.
 * POUT_REPORT=1 prints the numbers. Pictures: scripts/dev/pout-talk-look.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { POUT_NAMED, POUT_NAMED_SHARE, mouthBaseOf, poutKeep, poutOf, poutPart, talkThroughMouth } from '../shared/behaviors/part-mix/mouth';
import { PART_MIX_KNOBS } from '../shared/behaviors/part-mix/knobs';
import { UnboundMouth } from '../src/unbound/mouth';
import { POUT_PUFF_SHARE, facePuff, puffTargets, type PuffInput } from '../src/stage/deform/puff/puff-drive';
import { faceNamed } from '../src/unbound/motion/showcase-motion';
import { WindowExpressions, emptyShowcaseFace } from '../src/unbound/window-mode/window-expression';
import { max, mean, min, poutRig, poutRun, type PoutFrame, type PoutModel } from './helpers/pout-talk-run';

const K = PART_MIX_KNOBS, REPORT = process.env.POUT_REPORT === '1';

// ---- the rules ---------------------------------------------------------------------------------------------------------------------

test('only a pout writes the pout\'s name, and its value says how full the pout is', () => {
  for (const key of ['confirm', 'warm', 'laugh', 'shy', 'surprise', 'sly', 'content', 'yawn'] as const) assert.equal(poutOf(faceNamed({ ...emptyShowcaseFace(), [key]: 1 })), 0, key);
  assert.equal(poutOf(faceNamed({ ...emptyShowcaseFace(), pout: 1 })), 1);
  assert.ok(Math.abs(poutOf(faceNamed({ ...emptyShowcaseFace(), pout: 0.5 })) - 0.5) < 1e-12);
  assert.equal(poutOf(null), 0);
  assert.equal(poutPart(0.7, 0), 0, 'a murmured う without a pout is not the pout\'s');
  assert.equal(poutPart(0.7, 0.4), 0.4);
});

test('how much of the pout\'s う stays: the knob, never past the roundest mouth nor past what leaves the flap its room', () => {
  assert.equal(poutKeep(0.8, Infinity), K.poutRoundTalk);
  assert.ok(Math.abs(poutKeep(2.2, Infinity) * 2.2 - K.poutRoundMost) < 1e-12, 'three shapes on one う: no more than the roundest');
  assert.ok(Math.abs(poutKeep(0.8, 0.2) * 0.8 - 0.2) < 1e-12, 'a う that gapes is held less');
  assert.equal(poutKeep(0.8, 0), 0);
});

test('a held round mouth: the flap opens あ; without one every share and amplitude is as it was', () => {
  const pout = { pucker: 0.9, smile: 0, strength: 0.9 };
  for (const openness of [null, { a: 1, i: 0.1, u: 0.79, e: 0.26, o: 1.17 }, { a: 1, i: 0, u: 0.59, e: 0.13, o: 1.21 }]) {
    const held = talkThroughMouth({ ...pout, round: { pout: 0.9, shown: 0.4 } }, () => true, K, openness);
    assert.equal(held.vowels.a, 1); assert.equal(held.vowels.u, 0); assert.equal(held.scale, K.mouthTalkThrough);
    const start = talkThroughMouth({ ...pout, round: { pout: 0, shown: 0 } }, () => true, K, openness);
    assert.deepEqual(start, talkThroughMouth(pout, () => true, K, openness), 'a pout of nothing is no round mouth');
    let last = start.vowels.u;
    for (let p = 0; p <= 0.9; p += 0.01) { const now = talkThroughMouth({ ...pout, round: { pout: p, shown: p / 2 } }, () => true, K, openness).vowels.u; assert.ok(Math.abs(now - last) < 0.06, 'continuous'); last = now; }
  }
  assert.equal(mouthBaseOf({ o: 0.2, u: 0.7 }).round, undefined, 'the base a face reads has none by itself');
});

test('the flap beside a round mouth: the two together peak at the calibrated opening, never past the ceiling, and it always moves', () => {
  const openness = { a: 1, i: 0.1, u: 0.8, e: 0.25, o: 1.2 };
  for (const fullGap of [0.2, 0.3, 0.42, 0.6]) for (const shown of [0, 0.2, 0.4, 0.7, 0.85]) {
    const influences = [0, 0, shown], mouth = new UnboundMouth(influences, 0, { u: 2 }, { gap: { openness, fullGap, pucker: 0 } });
    const face = { mouthBase: { pucker: 0.9, smile: 0, strength: 0.9, round: { pout: 0.9, shown } }, setMouthTalk() {} }, gaps: number[] = [];
    mouth.speaking(true);
    for (let k = 0; k < 180; k++) { mouth.restore(); mouth.apply(1 / 60, null, face); if (k > 60) gaps.push(fullGap * (influences[0] + openness.u * influences[2])); }
    assert.ok(max(gaps) <= K.flapGapCeiling + 1e-9 || openness.u * shown * fullGap > K.flapGapCeiling, `${fullGap} ${shown}: ${max(gaps).toFixed(3)}`);
    if (openness.u * shown <= mouth.roundMouth.limit * openness.u) {
      assert.ok(max(gaps) <= K.flapPeakGap + 0.02, `${fullGap} ${shown}: the peak ${max(gaps).toFixed(3)}`);
      assert.ok(max(gaps) - min(gaps) > 0.02, `${fullGap} ${shown}: it moves ${(max(gaps) - min(gaps)).toFixed(3)}`);
    }
    if (fullGap === 0.42 && shown === 0.4) assert.ok(Math.abs(mouth.lastReading.aa * fullGap - gaps.at(-1)!) < 1e-9, 'the reading counts the round mouth too');
  }
});

test('the window lets the pout\'s own う through (the figure keeps its share); every other opening gives way as before', () => {
  const w = new WindowExpressions();
  for (let k = 0; k < 120; k++) w.frame(1 / 60, true); // speaking: the mouth is not free
  const slots = { u: 0.9, a: 0.5 }, named: Record<string, number> = { [POUT_NAMED]: 0.5 * POUT_NAMED_SHARE, 'cheekPuff|x': 0.4, 'jawOpen|x': 0.3 };
  w.yieldMouth(slots, named);
  assert.ok(Math.abs(slots.u - 0.5) < 1e-4 && slots.a < 1e-4 && named['cheekPuff|x'] < 1e-4 && named['jawOpen|x'] < 1e-4, JSON.stringify({ slots, named }));
  const murmur = { u: 0.9 };
  w.yieldMouth(murmur, {});
  assert.ok(murmur.u < 1e-4, 'no pout: all of it');
});

test('the cheeks: what stays of a pout\'s puff while she speaks, and with an own shape only what that shape has let go', () => {
  const puff = (free: number, extra: Partial<PuffInput> = {}): PuffInput => ({ action: 0, pout: 1, chew: null, free, poutStay: 0.6, ...extra });
  assert.deepEqual(facePuff([0.2, 0.6], undefined, 0.5, 1), { pout: 0.6, chew: null, free: 0.5, poutStay: 1 });
  assert.deepEqual(facePuff([0.6], undefined, 0.5), { pout: 0.6, chew: null, free: 0.5 }, 'none asked: as before');
  assert.deepEqual(puffTargets(puff(1), false), { left: POUT_PUFF_SHARE, right: POUT_PUFF_SHARE });
  assert.ok(Math.abs(puffTargets(puff(0), false).left - 0.6 * POUT_PUFF_SHARE) < 1e-12, 'no shape of its own: the share that stays');
  assert.equal(puffTargets(puff(0, { poutStay: 0 }), false).left, 0, 'nothing stays: gives way as before');
  assert.equal(puffTargets({ ...puff(0), pout: 0, action: 1 }, false).left, 0, 'the cheek-puff action still gives way');
  // Its own cheekPuff (Gene), 2026-12-01 (still pout): the soft layer carries a pout's cheek on this model too, speaking or not (its own shape only pulls the corners of her mouth,
  // the face's outline hardly moves), the same share as on any model, and what speech asks of it (free, stay) is the same: no hand-over to fall between.
  for (const own of [0, 0.3, 0.64, 0.9]) for (let free = 0; free <= 1; free += 0.05) for (const stay of [0, 0.6, 1]) {
    const withOwn = puffTargets(puff(free, { poutStay: stay }), true, own).left, without = puffTargets(puff(free, { poutStay: stay }), false).left;
    assert.ok(Math.abs(withOwn - without) < 1e-12, `${own} ${free} ${stay}: ${withOwn} vs ${without}`);
  }
  assert.equal(puffTargets(puff(1), true, 0).left, POUT_PUFF_SHARE, 'still: one share');
  assert.ok(Math.abs(puffTargets(puff(0), true, 0.9).left - 0.6 * POUT_PUFF_SHARE) < 1e-12, 'speaking: what stays');
  assert.equal(puffTargets({ ...puff(1), pout: 0, action: 1 }, true).left, 0, 'the cheek-puff action is the own shape\'s alone');
});

// ---- the real frame loop -------------------------------------------------------------------------------------------------------------

const POUT_SECONDS = 5.6;
/** Where the round mouth shows on each model, and the least of it while she reads. */
const ROUND: Readonly<Record<PoutModel, readonly [string, number, number]>> = { Gene: ['う', 0.35, 0.5], Mumi: ['う', 0.6, 0.75], One: ['Fcl_MTH_U', 0.6, 0.75] };
const held = (frames: readonly PoutFrame[]) => frames.filter(f => f.t >= 2 && f.t < 4);
const steps = (frames: readonly PoutFrame[], get: (f: PoutFrame) => number) => max(frames.slice(1).map((f, i) => Math.abs(get(f) - get(frames[i]))));

for (const model of ['Gene', 'Mumi', 'One'] as const) for (const fps of [60, 30]) {
  test(`${model}, ${fps} fps: pouting while she reads, the mouth is round and narrow, opens and closes, and her cheeks stay puffed`, async t => {
    const scene = { seconds: POUT_SECONDS, talkFor: 3, shapes: 15 };
    const plain = await poutRun(() => poutRig(model), fps, { ...scene, talk: true, expression: null }), both = await poutRun(() => poutRig(model), fps, { ...scene, talk: true, expression: 'pout' });
    const [name, least, most] = ROUND[model], u = held(both).map(f => f.influences[name] ?? 0), gaps = held(both).map(f => f.gap), plainGaps = held(plain).map(f => f.gap);
    assert.ok(min(u) > least && max(u) < most, `the round mouth while she reads: ${name} ${min(u).toFixed(3)}..${max(u).toFixed(3)}`);
    const width = mean(held(both).flatMap(f => f.shape?.mouthWidth ?? [])), plainWidth = mean(held(plain).flatMap(f => f.shape?.mouthWidth ?? []));
    assert.ok(width < 0.76 * plainWidth, `narrower than plain talking: ${width.toFixed(1)} of ${plainWidth.toFixed(1)} px`);
    // Lip-sync on top: it opens and closes, never less open than the floor, never past the calibrated peak.
    assert.ok(max(gaps) - min(gaps) > 0.03, `it keeps opening and closing (${min(gaps).toFixed(3)}..${max(gaps).toFixed(3)})`);
    assert.ok(min(gaps) > K.flapFloor * max(plainGaps) && max(gaps) < K.flapPeakGap + 0.015, `${min(gaps).toFixed(3)}..${max(gaps).toFixed(3)}`);
    assert.ok(max(both.map(f => f.gap)) <= Math.max(K.flapGapCeiling, max(both.filter(f => f.t < 1 || f.t > 4.6).map(f => f.gap))) + 1e-6, 'never past the ceiling on the way in or out');
    // R29: no frame changes the lips more than plain talking does, and the round mouth and the cheeks ease.
    const step = steps(both, f => f.gap), plainStep = steps(plain, f => f.gap);
    assert.ok(step <= plainStep * 1.2 /* the pout's own ease-in (shown 0.4 s before she speaks) still overlaps the first speaking frames: 2026-12-01 */, `the largest change in a frame ${step.toFixed(4)} (plain talking ${plainStep.toFixed(4)})`);
    assert.ok(steps(both, f => f.influences[name] ?? 0) < 0.075 * 60 / fps * (model === 'Gene' ? 1 : 2), 'う eases');
    // The cheeks: the soft layer carries them on every model (Gene's own shape lets go of her mouth while she speaks); one share, never dropped in between.
    const cheeks = both.map(f => f.puff?.left ?? 0), full = POUT_PUFF_SHARE * 0.91;
    const during = both.map((f, i) => [f, cheeks[i]] as const).filter(([f]) => f.t >= 2 && f.t < 4);
    assert.ok(min(during.map(([, c]) => c)) > K.poutPuffTalk * full * 0.97, `puffed while she reads (${min(during.map(([, c]) => c)).toFixed(3)})`);
    assert.ok(max(cheeks) <= full + 0.02, `one share in all (${max(cheeks).toFixed(3)} of ${full.toFixed(3)})`);
    if (model === 'Gene') {
      assert.ok(max(during.map(([f]) => f.influences.cheekPuff ?? 0)) < 1e-3, 'Gene\'s own cheekPuff (it pulls the corners of her mouth) lets go while she speaks');
      const handover = both.map((f, i) => [f.t, cheeks[i]] as const).filter(([at]) => at > 1.2 && at < POUT_SECONDS - 0.1).map(([, c]) => c);
      assert.ok(min(handover) > 0.45 * full, `handed over, not dropped (${min(handover).toFixed(3)})`);
    }
    assert.ok(steps(both, f => f.puff?.left ?? 0) < 0.09 * 60 / fps, `the puff eases (${steps(both, f => f.puff?.left ?? 0).toFixed(3)})`);
    if (REPORT) t.diagnostic(`width ${width.toFixed(1)} of ${plainWidth.toFixed(1)}, gap ${min(gaps).toFixed(3)}..${max(gaps).toFixed(3)} mean ${mean(gaps).toFixed(3)} (plain ${min(plainGaps).toFixed(3)}..${max(plainGaps).toFixed(3)} mean ${mean(plainGaps).toFixed(3)}), step ${step.toFixed(4)} (plain ${plainStep.toFixed(4)})`);
  });
}

test('the soft layer off: the round mouth all the same, the cheeks give way as before', async () => {
  const both = await poutRun(() => poutRig('Gene', false), 30, { seconds: 4, talk: true, expression: 'pout', shapes: false, talkFor: 3 });
  const while_ = both.filter(f => f.t >= 2 && f.t < 3.8);
  assert.ok(min(while_.map(f => f.influences['う'] ?? 0)) > 0.35);
  assert.ok(while_.every(f => f.puff === null && (f.influences.cheekPuff ?? 0) < 1e-3));
});
