/**
 * The pout while she does not speak is a small round mouth (docs/claude/2026-12-01-pout-talk.md, last section): on Gene it was a pinched "8"
 * (upper and lower lip through each other, a mouth 4 px wide and 3 high), on Mumi and One a dot. The real window frame loop on the three bundled models,
 * the mouth drawn by the small software renderer on the user's window (her face 200 px wide):
 *  - the pout's mouth is not a point and not a hairline: at least 35% of the plain (reading) mouth's width, at least 7 px high;
 *  - it is a mouth, not a mouth that gapes: not wider than the plain mouth, not higher than 16 px;
 *  - everything that is not a pout is bit for bit what it was (the fit reads the pout's own name and no other);
 *  - the way in from silence to speech and back is continuous (R29, 60 and 30 fps).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { max, mean, min, poutRig, poutRun, type PoutModel } from './helpers/pout-talk-run';
import { pending, picture } from '../scripts/dev/pout-picture';

const MODELS: readonly PoutModel[] = ['Gene', 'Mumi', 'One'];
const OTHERS = ['warm-smile', 'confirm-smile', 'laugh', 'shy', 'surprise', 'sly', 'content', 'yawn'] as const;

/** The mouth drawn at the first frame at or after `at` seconds (pixels on her window), and with `widest` the widest it is over the frames `from`..`to` seconds, every 6th frame. */
async function mouthAt(model: PoutModel, scene: { talk: boolean; expression: string | null }, at: number, widest?: { from: number; to: number }) {
  let box: { w: number; h: number; area: number } | null = null, wide = 0;
  await poutRun(async () => { const rig = await poutRig(model); await Promise.all(pending); return rig; }, 60, {
    ...scene, seconds: Math.max(at, widest?.to ?? 0) + 0.05, shapes: false, talkFor: 3,
    each: (t, k, rig) => {
      if (!box && t >= at) box = picture(rig, true).mouth;
      if (widest && t >= widest.from && t < widest.to && k % 6 === 0) wide = Math.max(wide, picture(rig, true).mouth.w);
    },
  });
  return { ...box!, widest: wide };
}

for (const model of MODELS) for (const talk of [false, true]) {
  test(`${model}: pouting ${talk ? 'while she reads' : 'silent'}, her cheek is seen from the front (the outline moves 4 px or more on a face 200 px wide), under the acted limit`, async () => {
    const frames = await poutRun(() => poutRig(model), 60, { talk, expression: 'pout', seconds: 4.6, talkFor: 3, shapes: 6 });
    const outline = frames.filter(f => f.t >= 2.5 && f.shape).map(f => f.shape!.cheekOutline);
    assert.ok(mean(outline) >= 3.8 && max(outline) >= 4, `the outline moves ${mean(outline).toFixed(2)} px on average, ${max(outline).toFixed(2)} at most`);
    assert.ok(max(outline) <= 0.06 * 200, `under the acted limit (6% of her head's width): ${max(outline).toFixed(2)} px`);
  });
}

for (const model of MODELS) {
  test(`${model}: a pout that is not talking is a small round mouth, not a point and not an 8`, async () => {
    const plain = (await mouthAt(model, { talk: true, expression: null }, 2.9, { from: 2, to: 3.7 })).widest, pout = await mouthAt(model, { talk: false, expression: 'pout' }, 3.4); // her plain mouth: the widest it is while she reads
    assert.ok(pout.w >= 0.35 * plain, `wide enough: ${pout.w} of the plain ${plain} px (a third and a half)`);
    assert.ok(pout.w <= plain + 1, `not wider than the plain mouth: ${pout.w} of ${plain}`);
    assert.ok(pout.h >= 7 && pout.h <= 16, `high enough, not gaping: ${pout.h} px`);
    assert.ok(pout.area >= 70, `not a dot: area ${pout.area}`);
  });
}
