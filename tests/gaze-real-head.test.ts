// Her eyes compensate for the head she really has (docs/claude/2026-12-15-gaze-follows-real-head.md; Codex T-1262, T-1264, T-1268,
// T-1270, T-1295, T-1299, T-1303) and a one-eyed model's eye sits in its own slot (T-1265). Real frame loops, both stages, 60 and 30 fps,
// every synthetic rig (two eyes / one / none, with and without a neck, narrow and off-axis sockets), Gene with and without her stance
// clip, Mumi and One (VRM). Every eye is read on its own, its axis and (where drawn) its iris apart, against the same run with the fix
// switched off (the code before it): no eye anywhere may get worse, and the cases the fix is for must get much better.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EYES_AGAINST, EYE_REACH } from '../src/unbound/eyes-against';
import { UnboundFigure } from '../src/unbound/figure';
import { Director } from '../src/unbound/director/director';
import { PEEK_LENS } from '../src/unbound/director/peek-lens';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import { axisOffset, toHerFrame } from '../src/unbound/motion/lens-align';
import { planPeek } from '../shared/unbound/director';
import { POUT_SMILE, SLY_NOD, SYNTHETIC_RIGS, gazeRun, readings, syntheticRig, WINDOWS, type Cue, type GazeRun, type ModelName, type RigSpec } from './helpers/gaze-real-head-run';
import { beatPeaks, NOD_BEATS, windowGazeRun, type WindowGazeRun } from './helpers/gaze-window-run';
import { CURIOUS, laptopLens } from './helpers/unbound-peek';
import { ShowcasePerformer } from '../src/unbound/showcase/performer';
import { ShowcaseMotion, setShowcaseIdle } from '../src/unbound/motion/showcase-motion';
import { createLearnedIdle } from '../src/unbound/motion/learned-idle';

const SUBJECTS: [string, RigSpec | ModelName][] = [...Object.entries(SYNTHETIC_RIGS), ['gene', 'gene'], ['gene+stand', 'gene+stand'], ['mumi', 'mumi'], ['one', 'one']];
/** How much worse a reading may come out and still count as the same (deg): the probe's own rounding, well under anything visible. */
const SAME = 0.1;

async function before<T>(run: () => Promise<T>): Promise<T> {
  EYES_AGAINST.on = false; EYE_REACH.on = false;
  try { return await run(); } finally { EYES_AGAINST.on = true; EYE_REACH.on = true; }
}
const fixed = (n: number | null | undefined) => n === null || n === undefined ? '—' : n.toFixed(2);

/** Every reading of every eye of `after` no worse than `was`; returns the lines for the message. */
function noEyeWorse(was: GazeRun, after: GazeRun): string[] {
  const a = readings(was), b = readings(after), worse: string[] = [];
  for (const side of ['left', 'right'] as const) {
    const x = a[side], y = b[side];
    assert.equal(!!x, !!y, `${after.name}: the same eyes`);
    if (!x || !y) continue;
    WINDOWS.forEach(([from, to], w) => {
      if (y.axis[w] > x.axis[w] + SAME) worse.push(`${side} axis F${from}-${to} ${fixed(x.axis[w])}→${fixed(y.axis[w])}`);
      if (x.iris[w] !== null && y.iris[w]! > x.iris[w]! + SAME) worse.push(`${side} iris F${from}-${to} ${fixed(x.iris[w])}→${fixed(y.iris[w])}`);
    });
    if (y.looking < x.looking) worse.push(`${side} looking at you ${x.looking}→${y.looking} frames`);
    // Point 4: an eye that turns only part-way is never asked further past its hard limit than before.
    if (y.pastHard > x.pastHard + SAME) worse.push(`${side} past its hard limit ${fixed(x.pastHard)}°→${fixed(y.pastHard)}°`);
    // T-1303: an eye that now aims at you may show a little more lid (the lens sits above her eyes); it must never be newly half covered,
    // nor lose more than a tenth of its iris (the record has every number).
    WINDOWS.forEach(([from, to], w) => {
      const was = x.shown[w], now = y.shown[w];
      if (was !== null && now !== null && (now < was - 0.1 || (now < 0.5 && was >= 0.5))) worse.push(`${side} iris showing F${from}-${to} ${fixed(was)}→${fixed(now)}`);
    });
  }
  return worse;
}

for (const [scene, cues] of [['pout → warm smile', POUT_SMILE], ['look away, then back with a sly nod', SLY_NOD]] as [string, readonly Cue[]][]) {
  test(`full screen, ${scene}: no eye on any rig worse at 60 or 30 fps, and her eyes stay on you while her head comes round`, async () => {
    const worse: string[] = [], gains: Record<string, { was: GazeRun; now: GazeRun }> = {};
    for (const [name, what] of SUBJECTS) for (const fps of [60, 30] as const) {
      const label = `${scene} · ${name} · ${fps}`;
      const was = await before(() => gazeRun(label, what, fps, cues)), now = await gazeRun(label, what, fps, cues);
      worse.push(...noEyeWorse(was, now).map(line => `${label}: ${line}`));
      gains[`${name}|${fps}`] = { was, now };
    }
    assert.deepEqual(worse, [], worse.join('\n'));
    // What the fix is for, per eye (each eye that exists).
    const axis = (run: GazeRun, w: number) => Math.max(...(['left', 'right'] as const).map(s => readings(run)[s]?.axis[w] ?? 0));
    const iris = (run: GazeRun, w: number) => Math.max(...(['left', 'right'] as const).map(s => readings(run)[s]?.iris[w] ?? 0));
    for (const fps of [60, 30]) {
      if (cues === POUT_SMILE) {
        // T-1262 / T-1264 / T-1268: her head turns back from the pout while she smiles: the eyes were ~6–7° off you for half a second.
        for (const name of ['two eyes, no neck, wide', 'two eyes, neck, wide', 'right eye only, no neck', 'left eye only, neck', 'gene', 'mumi', 'one']) {
          const { was, now } = gains[`${name}|${fps}`];
          assert.ok(axis(was, 1) > 4.5 && axis(now, 1) < 1, `${name} ${fps}: the turn back ${fixed(axis(was, 1))}° → ${fixed(axis(now, 1))}° (< 1°)`);
        }
        // T-1268: with her stance clip playing (it hid the earlier candidate completely).
        const stand = gains[`gene+stand|${fps}`];
        assert.ok(axis(stand.was, 1) > 6 && axis(stand.now, 1) < 2.5, `gene with her stance ${fps}: ${fixed(axis(stand.was, 1))}° → ${fixed(axis(stand.now, 1))}°`);
        // T-1270: narrow and off-axis sockets, every eye better, judged by the iris that is drawn.
        for (const name of ['two eyes, narrow sockets', 'two eyes, off-axis']) {
          const { was, now } = gains[`${name}|${fps}`];
          assert.ok(iris(now, 1) < iris(was, 1) - 2, `${name} ${fps}: iris ${fixed(iris(was, 1))}° → ${fixed(iris(now, 1))}°`);
        }
      } else {
        // T-1299: the sly smile's nod (pitch): her eyes were lifted before her head went down.
        for (const name of ['two eyes, no neck, wide', 'gene+stand', 'mumi', 'one']) {
          const { was, now } = gains[`${name}|${fps}`];
          assert.ok(axis(now, 2) < axis(was, 2) - 0.5, `${name} ${fps}: the nod ${fixed(axis(was, 2))}° → ${fixed(axis(now, 2))}°`);
        }
      }
    }
  });
}

test('small window, a nod beat (sly, confirm-smile, content): no eye worse on any model or rig, and Gene and the wide rigs hold your eyes through it', async () => {
  const worse: string[] = [], runs: Record<string, [WindowGazeRun, WindowGazeRun]> = {};
  const subjects: [string, 'Gene' | 'Mumi' | 'One' | RigSpec][] = [['Gene', 'Gene'], ['Mumi', 'Mumi'], ['One', 'One'],
    ...Object.entries(SYNTHETIC_RIGS).filter(([, spec]) => spec.eyes !== 'none')];
  for (const [name, what] of subjects) for (const fps of [60, 30] as const) {
    const was = await before(() => windowGazeRun(name, what, fps)), now = await windowGazeRun(name, what, fps);
    runs[`${name}|${fps}`] = [was, now];
    const a = beatPeaks(was), b = beatPeaks(now);
    for (const side of ['left', 'right'] as const) b[side]?.forEach((v, i) => { if (v > a[side]![i] + SAME) worse.push(`${name} ${fps} ${side} ${NOD_BEATS[i]} ${fixed(a[side]![i])}→${fixed(v)}`); });
  }
  assert.deepEqual(worse, [], worse.join('\n'));
  for (const fps of [60, 30]) for (const name of ['Gene', 'One', 'two eyes, no neck, wide', 'right eye only, neck']) {
    const [was, now] = runs[`${name}|${fps}`], a = beatPeaks(was), b = beatPeaks(now), side = a.left ? 'left' : 'right';
    const content = NOD_BEATS.indexOf('content');
    assert.ok(b[side]![content] < a[side]![content] - 2, `${name} ${fps}: content's nod ${fixed(a[side]![content])}° → ${fixed(b[side]![content])}°`);
  }
});

test('T-1265: each eye in its own slot; a one-eyed model measures her eye line from its mirror; no eyes, no frame', () => {
  const senseOf = (spec: RigSpec) => {
    const { mesh } = syntheticRig(spec), figure = new UnboundFigure(mesh, { xM: 0, depthM: 0.85 });
    try { figure.frame(0); figure.frame(1 / 60); return { sense: figure.sense!, mesh }; } finally { figure.dispose(); }
  };
  const two = senseOf(SYNTHETIC_RIGS['two eyes, neck, wide']).sense;
  assert.ok(two.eyes.left && two.eyes.right && two.frame && two.oneEye === undefined);
  assert.ok(two.eyes.left.x > two.eyes.right.x, 'her left eye on her left (facing the camera: +x)');
  for (const side of ['left', 'right'] as const) {
    const { sense } = senseOf(SYNTHETIC_RIGS[side === 'left' ? 'left eye only, neck' : 'right eye only, neck']), other = side === 'left' ? 'right' : 'left';
    assert.equal(sense.eyes[other], null, `${side} only: nothing in the ${other} slot`);
    assert.ok(sense.eyes[side], `${side} only: its eye in its own slot`);
    // The same eye, the same place, as on the two-eyed rig.
    assert.ok(Math.hypot(sense.eyes[side]!.x - two.eyes[side]!.x, sense.eyes[side]!.y - two.eyes[side]!.y, sense.eyes[side]!.z - two.eyes[side]!.z) < 1e-6, `${side} only: where that eye is`);
    assert.equal(sense.oneEye, side);
    // Its frame: the real eye where the two-eyed rig has it, the other its mirror, so the same eye line as two eyes.
    for (const s of ['left', 'right'] as const) for (const k of ['x', 'y', 'z'] as const)
      assert.ok(Math.abs(sense.frame!.eyes[s][k] - two.frame!.eyes[s][k]) < 1e-4, `${side} only: frame ${s}.${k} ${sense.frame!.eyes[s][k]} vs ${two.frame!.eyes[s][k]}`);
  }
  const none = senseOf(SYNTHETIC_RIGS['no eyes, neck']).sense;
  assert.ok(!none.eyes.left && !none.eyes.right && none.frame === null && none.oneEye === undefined, 'no eyes: no frame, nothing to bring to the lens');
  // The eye line in her own frame still has its middle at her middle (the mirror is across her head, not the world).
  const h = two.head!, mid = toHerFrame({ x: h.x - two.root.x, y: h.y, z: h.z - two.root.z }, two.root.heading);
  assert.ok(Math.abs((two.frame!.eyes.left.x + two.frame!.eyes.right.x) / 2 - mid.x) < 1e-3);
});

test('T-1265: a one-eyed model peeks with its own eye, as close as a two-eyed one; a model with no eyes does not start', () => {
  const peek = (spec: RigSpec) => {
    const { mesh } = syntheticRig(spec), figure = new UnboundFigure(mesh, { xM: 0.25, depthM: 1.2 }), lens = laptopLens(), world = { lens, home: { x: 0.25, z: -1.2 } };
    const reports: { phase: string; cancelled?: string }[] = [], director = new Director([PEEK_LENS], new ProceduralGenerator(), r => reports.push(r as never));
    let r = 0.37; const random = () => { r = (r * 9301 + 49297) % 233280 / 233280; return r; };
    const off = { left: Infinity, right: Infinity };
    try {
      for (let f = 0; f <= 60 * 14; f++) {
        if (f === 30) director.command({ type: 'start', id: 'peek', plan: planPeek(CURIOUS, random), trial: false, armAfterMs: 0 }, world);
        director.frame(f ? 1 / 60 : 0, world, figure); figure.frame(f ? 1 / 60 : 0);
        if (director.phase === 'hold') for (const s of ['left', 'right'] as const) { const e = figure.sense!.eyes[s]; if (e) off[s] = Math.min(off[s], axisOffset(lens, e).off); }
      }
    } finally { figure.dispose(); }
    return { phases: reports.map(x => x.phase), cancelled: reports.find(x => x.cancelled)?.cancelled ?? null, off };
  };
  const two = peek(SYNTHETIC_RIGS['two eyes, neck, wide']), best = Math.min(two.off.left, two.off.right);
  assert.ok(two.phases.includes('hold'), `two eyes: ${two.phases.join(' > ')}`);
  for (const side of ['left', 'right'] as const) {
    const one = peek(SYNTHETIC_RIGS[side === 'left' ? 'left eye only, neck' : 'right eye only, neck']);
    assert.ok(one.phases.includes('hold') && !one.cancelled, `${side} only: ${one.phases.join(' > ')} ${one.cancelled ?? ''}`);
    assert.ok(one.off[side] <= best + 0.01, `${side} only: its own eye ${(one.off[side] * 100).toFixed(1)} cm off the axis (two eyes: ${(best * 100).toFixed(1)})`);
  }
  const none = peek(SYNTHETIC_RIGS['no eyes, neck']);
  assert.equal(none.cancelled, 'timeout'); assert.ok(!none.phases.includes('lean'));
});

test('full screen with the learned idle laid on (the showcase page): the declared posture is all of what was taken out of the look', () => {
  const lens = laptopLens(), p = new ShowcasePerformer({ x: 0, z: -1 }, 0.5, 0.3, 'standing');
  for (let i = 0; i < 60; i++) p.frame(1 / 30, lens);
  const base = p.frame(1 / 30, lens).intent;
  setShowcaseIdle(() => createLearnedIdle({ heightM: 1.6, activation: 0.9, seed: 3 }));
  try {
    const run = (weight: number) => {
      const motion = new ShowcaseMotion(), intent = { ...base, idle: { weight, activation: 0.9, arms: { left: 1, right: 1 } } };
      let out = motion.generate(intent, 1 / 30, { head: null, root: { heading: 0 } });
      for (let i = 0; i < 60; i++) out = motion.generate(intent, 1 / 30, { head: null, root: { heading: 0 } });
      const a = out.eyesAgainst!, sum = (k: 'yaw' | 'pitch') => out.eyes[k] + a.torso[k] + a.neck[k] + a.head[k];
      return { yaw: sum('yaw'), pitch: sum('pitch'), turn: Math.abs(out.head.yaw) + Math.abs(out.neck.yaw) + Math.abs(out.torso.yaw) };
    };
    const still = run(0), idle = run(1);
    assert.ok(Math.abs(idle.turn - still.turn) > 0.002, 'the idle turns her posture');
    // The look and the declared posture together are the same look with or without the idle.
    assert.ok(Math.abs(idle.yaw - still.yaw) < 1e-9 && Math.abs(idle.pitch - still.pitch) < 1e-9, `look ${still.yaw} / ${still.pitch} vs ${idle.yaw} / ${idle.pitch}`);
  } finally { setShowcaseIdle(null); }
});
