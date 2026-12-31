/**
 * What the still-pout fit (shared/behaviors/part-mix/pout-fit.ts, docs/claude/2026-12-01-pout-talk.md last section) must not touch: every expression that is not a pout,
 * a pout while she reads, and the way in and out of speech. Real window frame loop on Gene, Mumi and One. The "without the fit" run is the same rig whose mouth
 * is told it has no measured lips (the fit then changes nothing: the code as it was).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { max, min, poutRig, poutRun, type PoutModel } from './helpers/pout-talk-run';

const MODELS: readonly PoutModel[] = ['Gene', 'Mumi', 'One'];
const OTHERS = ['warm-smile', 'confirm-smile', 'laugh', 'shy', 'surprise', 'sly', 'content', 'yawn'] as const;

/** Every morph influence of every frame of a run, with the fit on or off. */
async function influencesOf(model: PoutModel, fps: number, scene: { talk: boolean; expression: string | null }, fit: boolean) {
  const frames = await poutRun(() => poutRig(model), fps, {
    ...scene, seconds: 4.2, talkFor: 2.4, shapes: false,
    each: (_t, k, rig) => { if (!fit && k === 0 && rig.body.mouth) (rig.body.mouth as unknown as { roundMouth: object }).roundMouth = { ...rig.body.mouth.roundMouth, lips: undefined }; },
  });
  return frames.map(f => f.influences);
}
/** How many frames differ by more than `tol` in any morph (0: bit for bit). */
function differs(a: Record<string, number>[], b: Record<string, number>[], tol = 0, from = 0, to = Infinity): number {
  let count = 0;
  for (let k = from; k < Math.min(a.length, b.length, to); k++) for (const name of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) if (Math.abs((a[k][name] ?? 0) - (b[k][name] ?? 0)) > tol) { count++; break; }
  return count;
}

for (const model of MODELS) {
  test(`${model}: every expression that is not a pout is the same frame for frame, with the fit or without it (silent and reading)`, async () => {
    for (const expression of OTHERS) for (const talk of [false, true]) {
      const on = await influencesOf(model, 60, { talk, expression }, true), off = await influencesOf(model, 60, { talk, expression }, false);
      assert.equal(differs(on, off), 0, `${expression} ${talk ? 'while reading' : 'silent'}`);
    }
  });
  test(`${model}: a pout while she reads is the same as before (speech fades the fit out), a silent one is fitted`, async () => {
    const readingOn = await influencesOf(model, 60, { talk: true, expression: 'pout' }, true), readingOff = await influencesOf(model, 60, { talk: true, expression: 'pout' }, false);
    assert.equal(differs(readingOn, readingOff, 0.002, Math.round(60 * 2.3), Math.round(60 * 3.2)), 0, 'the steady part of a pout while she reads (to a thousandth: the ease is never exactly 1)');
    const silentOn = await influencesOf(model, 60, { talk: false, expression: 'pout' }, true), silentOff = await influencesOf(model, 60, { talk: false, expression: 'pout' }, false);
    assert.ok(differs(silentOn, silentOff, 0.02) > 60, 'the silent pout is fitted');
  });
}

for (const model of MODELS) for (const fps of [60, 30]) {
  test(`${model}, ${fps} fps: from the silent pout into speech and back, the mouth changes continuously (R29)`, async () => {
    const scene = { seconds: 6.5, talkFrom: 2.5, talkFor: 1.6, shapes: false } as const;
    const pout = await poutRun(() => poutRig(model), fps, { ...scene, talk: true, expression: 'pout' }), plain = await poutRun(() => poutRig(model), fps, { ...scene, talk: true, expression: null });
    const worst = (frames: { gap: number }[]) => max(frames.slice(1).map((f, k) => Math.abs(f.gap - frames[k].gap)));
    assert.ok(worst(pout) <= worst(plain) * 1.2 + 1e-9, `the largest change in a frame ${worst(pout).toFixed(4)} (plain talking ${worst(plain).toFixed(4)})`);
    assert.ok(min(pout.map(f => f.gap)) >= 0 && max(pout.map(f => f.gap)) < 0.3 + 1e-6, 'never past the ceiling');
    // The weights themselves ease: no morph jumps more in a frame than 0.4 (at 60 fps), or than the same morph does in plain speech when
    // that is faster (a natural blink closes in about 70 ms, I-301: its steepest frame is a little over 0.4 at 60 fps, pout or not).
    const names = new Set(pout.flatMap(f => Object.keys(f.influences)));
    const stepOf = (frames: typeof pout, name: string) => { const series = frames.map(f => f.influences[name] ?? 0); return max(series.slice(1).map((v, k) => Math.abs(v - series[k]))); };
    for (const name of names) {
      const step = stepOf(pout, name), limit = Math.max(0.4 * 60 / fps, stepOf(plain, name));
      assert.ok(step <= limit + 1e-9, `${name} jumps ${step.toFixed(3)} in a frame (plain speech ${stepOf(plain, name).toFixed(3)})`);
    }
  });
}
