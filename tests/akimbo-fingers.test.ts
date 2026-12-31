// 叉腰 F3 (docs/claude/2026-12-08-akimbo-plan.md, DeepSeek AKIMBO review): while her hands rest on her waist, every finger lies on her,
// not in her and not in the air. Before the fix One's fingertips were 0.31–0.87 palm lengths inside her coat (all four, both hands): one
// fixed hand direction (down and back) cannot lie on a waist that widens into the hip. Now the hand is laid on her own surface
// (src/initiative/side-surface.ts) and each finger bends at its knuckle as her side under it leaves room.
// Measured on each frame as she is drawn on it (the harness's surfaceAt): comparing frames with her last pose read her sway as a drift.
//
// The bounds, in palm lengths (wrist → middle knuckle; a palm is about 8 cm on a grown body):
//  - not in her, on the bones: a fingertip bone (the finger's very end, at its skin) is outside her, ≥ 0; a finger's base (the knuckle
//    joint's centre, about 0.15 inside the skin of the palm) at least 0.05 off her surface;
//  - not in the air, on the bones again (AKIMBO7 F42): the fingertip bone within 0.3 of her surface and the finger's base within 0.7,
//    each on its own, so one fingertip cannot hang free while another vertex of that finger touches her. Measured maxima over the three
//    bundled models in the hold at 5–120 fps: tip One 0.277 (10 fps f90R), base One 0.663 (10 fps f90R), so 0.3 and 0.7 are the
//    measured limits, not widened to pass;
//  - not in the air, on the hand's own drawn mesh (tests/helpers/hand-gap.ts, akimbo round 7, DeepSeek AKIMBO6 F33/F34): each finger and
//    the thumb comes within 0.3 of her (about 2.4 cm at its nearest: touching her cloth, or over the hollow of her waist, not lifted off
//    her; the largest now is Gene's right little finger, 0.26; rolled by its glove's thick edge One's hung 0.31–0.33), the palm within 0.25. Measured on the mesh, not on the bones: a glove or a cuff rests the bones farther out (round 6), and the
//    round-six bounds took that allowance from the code under test (hand-thickness.ts) and gave the whole palm's to every finger, so
//    One's little finger hung 0.525 palm lengths off her and passed. Its mesh under her clothes is tests/akimbo-hand-under.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';
import { bodyContactFor } from '../shared/actions';
import { figureMesh, handGaps, HAND_PARTS, type HandGap } from './helpers/hand-gap';

// The hold as the contact's data has it (AKIMBO5 F29: the window stopped at f88, the data holds to f92, and only 60 fps was run).
const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];

const TIP = 0, BASE = 0.05, TIP_MOST = 0.3, BASE_MOST = 0.7, GAP = { palm: 0.25, digit: 0.3 } as const;

for (const fps of [60, 30, 10]) for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model} at ${fps} fps: every fingertip and finger base lies on her side through the hold, not in her, not in the air`, async () => {
    const every = Math.max(1, Math.round(fps / 15)), gaps = new Map<number, [HandGap, HandGap]>();
    const r = await runReview(model, fps, { contact: true, surfaceAt: f => f.source >= HOLD_FROM && f.source <= HOLD_TO && (f.i % every === 0 || f.source > HOLD_TO - 4) && f.contactWeight > 0.999,
      // ui-zh-ok: MMD bone names inside the model file, not interface text
      probe: (f, bone) => { if (f.surface) gaps.set(f.i, handGaps(figureMesh(bone('上半身')))); } });
    const held = r.frames.filter(f => f.surface);
    assert.ok(held.length >= 8, `measured ${held.length} frames of the hold`);
    assert.ok(held.some(f => f.source > HOLD_TO - 4), `the end of the hold is measured (to f${HOLD_TO})`);
    for (const f of held) for (const k of [0, 1] as const) for (let j = 0; j < 4; j++) {
      const tip = f.surface!.tips[k][j], base = f.surface!.bases[k][j], where = `${model} ${fps} fps f${f.source.toFixed(0)} side ${k} finger ${j}`;
      assert.ok(Number.isFinite(tip) && Number.isFinite(base), `${where}: measured`);
      assert.ok(tip >= TIP, `${where}: the fingertip is ${(-tip).toFixed(3)} palm lengths inside her`);
      assert.ok(base >= BASE, `${where}: the finger's base is ${base.toFixed(3)} palm lengths from her surface (into her)`);
      assert.ok(tip <= TIP_MOST, `${where}: the fingertip is ${tip.toFixed(3)} palm lengths off her (at most ${TIP_MOST})`);
      assert.ok(base <= BASE_MOST, `${where}: the finger's base is ${base.toFixed(3)} palm lengths off her (at most ${BASE_MOST})`);
    }
    assert.equal(gaps.size, held.length, 'the mesh measured on every measured frame');
    for (const f of held) for (const k of [0, 1] as const) for (const part of HAND_PARTS) {
      const { gap, count } = gaps.get(f.i)![k][part], off = gap / r.palm, most = part === 'palm' ? GAP.palm : GAP.digit;
      const where = `${model} ${fps} fps f${f.source.toFixed(0)} ${k ? 'right' : 'left'} ${part}`;
      assert.ok(count > 20, `${where}: its mesh found (${count} vertices)`);
      assert.ok(off <= most, `${where}: its own mesh is ${off.toFixed(3)} palm lengths off her at its nearest (at most ${most})`);
    }
    r.close();
  });
}

test('叉腰 without the contact on One (the clip as authored on another body): the fingertips are in her coat, which is what the contact is for', async () => {
  const r = await runReview('one', 60, { contact: false, surfaceAt: f => f.source >= 60 && f.source <= 80 && f.i % 6 === 0 });
  const tips = r.frames.filter(f => f.surface).flatMap(f => [...f.surface!.tips[0], ...f.surface!.tips[1]]);
  assert.ok(tips.length > 0 && Math.min(...tips) < -0.2, `the clip's own fingertips reach ${Math.min(...tips).toFixed(3)} palm lengths into her`);
  r.close();
});
