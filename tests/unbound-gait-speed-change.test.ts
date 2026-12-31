// Codex T-871 / T-874 / T-877 (docs/claude/2026-12-14-codex-t877-speed-change-steps.md): her walking speed changed under way (slower,
// faster, a short dip, twice, a stop) made one foot step two or three times in a row while the other stayed behind, and the leg-reach
// guard pressed her hips down. The stride is now planned from the speed she actually has (src/unbound/gait-stride.ts StridePace), and
// a foot ahead of her hips while she walks is never "urgent" for being far (footUrgency). Pure gait first (fast, many cases), then the
// real Gene / One / Mumi through UnboundFigure.frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Gait, type GaitBody } from '../src/unbound/gait';
import { footUrgency, StridePace } from '../src/unbound/gait-stride';
import { UnboundFigure } from '../src/unbound/figure';
import { geneFigure } from './helpers/unbound-gene';
import { syntheticStandardBody } from './helpers/unbound-vrm';

// Gene's legs, measured (as tests/unbound-gait.test.ts); and the plain body of Codex's T-871 replay.
const GENE: GaitBody = { home: [{ x: 0.07, z: -0.013 }, { x: -0.068, z: -0.013 }], ankleHeight: 0.106, legLength: 0.733, hipHeight: 0.839,
  foot: { heel: 0.036, toe: 0.121, halfWidth: 0.036 }, toe: { forward: 0.121, drop: 0.106 } };
const PLAIN: GaitBody = { home: [{ x: 0.05, z: -0.013 }, { x: -0.05, z: -0.013 }], ankleHeight: 0.1, legLength: 0.74, hipHeight: 0.84,
  foot: { heel: 0.05, toe: 0.15, halfWidth: 0.04 }, toe: { forward: 0.11, drop: 0.1 } };

type Speeds = (t: number) => number;
interface Walk { steps: { frame: number; foot: number; forward: boolean }[]; behind: number; spread: number; seq: string }

/** A straight walk 12 m ahead; `speeds(t)` is her asked speed; `script` may change the goal. */
function walk(body: GaitBody, hz: number, speeds: Speeds, options: { step?: number; brisk?: boolean; seconds?: number; script?: (i: number, g: Gait) => void } = {}): Walk {
  const g = new Gait(body, { x: 0, z: 0, heading: 0 });
  g.setKnobs({ speedMps: speeds(0), stepLengthM: options.step ?? 0.3, brisk: options.brisk ?? false });
  g.setGoal(0, 12);
  const steps: Walk['steps'] = [];
  let behind = 0, spread = 0;
  for (let i = 0; i <= (options.seconds ?? 8) * hz; i++) {
    options.script?.(i, g);
    g.setKnobs({ speedMps: speeds(i / hz) });
    const before = g.stepCount; g.step(i ? 1 / hz : 0);
    const f = g.footStates, r = g.rootState;
    if (g.stepCount !== before) steps.push({ frame: i, foot: f[0].phase === 'swing' ? 0 : 1, forward: g.velocity.z > 0.05 });
    for (const k of [0, 1]) if (f[k].phase === 'planted') behind = Math.max(behind, r.z - f[k].z);
    if (f[0].phase === 'planted' && f[1].phase === 'planted') spread = Math.max(spread, Math.abs(f[0].z - f[1].z)); // stride: one foot ahead of the other
  }
  return { steps, behind, spread, seq: steps.map(s => `${s.frame}${s.foot ? 'R' : 'L'}`).join(' ') };
}
/** Steps of the same foot twice in a row while she still walks forward. */
const repeats = (w: Walk) => w.steps.filter((s, k) => k > 0 && s.forward && s.foot === w.steps[k - 1].foot).length;
const change = (from: number, to: number, at: number, until = Infinity): Speeds => t => t >= at && t < until ? to : from;

for (const hz of [60, 30]) {
  test(`${hz} fps: slowing from 0.70 to 0.45 m/s under way, at any moment of a step, her feet keep alternating and none is left far behind`, () => {
    for (const body of [GENE, PLAIN]) for (let k = 0; k < 26; k++) {
      const at = 2.45 + k * 0.016; // a whole step cycle (0.42 s) of change moments
      for (const [name, speeds] of [['sustained', change(0.7, 0.45, at)], ['short dip', change(0.7, 0.45, at, at + 0.25)],
        ['twice', (t: number) => t >= at && t < at + 0.65 ? 0.45 : t >= at + 0.65 && t < at + 1.25 ? 0.7 : t >= at + 1.25 ? 0.45 : 0.7]] as const) {
        const w = walk(body, hz, speeds);
        assert.equal(repeats(w), 0, `${name} at ${at.toFixed(3)} s: ${w.seq}`);
        assert.ok(w.spread < 0.32, `${name} at ${at.toFixed(3)} s: feet ${(w.spread * 1000).toFixed(0)} mm apart (steady: 285, up to 317 after a change; main: up to 630)`);
        assert.ok(w.behind < 0.26, `${name} at ${at.toFixed(3)} s: a planted foot ${(w.behind * 1000).toFixed(0)} mm behind her root (steady: 222)`);
      }
    }
  });

  test(`${hz} fps: speeding up (0.45 to 0.70, and 0.30 to 1.40) re-plans the stride from the speed she has: no foot steps twice`, () => {
    for (const body of [GENE, PLAIN]) for (let k = 0; k < 26; k++) {
      const at = 2.45 + k * 0.016;
      for (const [from, to] of [[0.45, 0.7], [0.3, 1.4]]) {
        const w = walk(body, hz, change(from, to, at));
        assert.equal(repeats(w), 0, `${from} -> ${to} at ${at.toFixed(3)} s: ${w.seq}`);
        if (to === 0.7) assert.ok(w.spread < 0.32, `${from} -> ${to} at ${at.toFixed(3)} s: feet ${(w.spread * 1000).toFixed(0)} mm apart`);
      }
    }
  });

  test(`${hz} fps: a hard slow-down with long steps (1.40 to 0.30 m/s, step 0.5 m): the front foot is not stepped again for being far ahead`, () => {
    for (let k = 0; k < 26; k++) {
      const at = 2.45 + k * 0.04;
      const w = walk(PLAIN, hz, change(1.4, 0.3, at), { step: 0.5, seconds: 10 });
      assert.equal(repeats(w), 0, `at ${at.toFixed(2)} s: ${w.seq}`);
    }
  });
}

test('at a constant speed her steps are exactly as before (the stride pace IS the asked speed)', () => {
  // Main 2e4af3e89, frame of each step at 60 and 30 Hz on Gene's legs, 0.70 m/s and 0.45 m/s.
  const seq = (hz: number, s: number) => walk(GENE, hz, () => s, { seconds: 6 }).seq;
  assert.equal(seq(60, 0.7), PINNED[0]);
  assert.equal(seq(30, 0.7), PINNED[1]);
  assert.equal(seq(60, 0.45), PINNED[2]);
});
const PINNED = ['21L 46R 70L 96R 121L 148R 173L 199R 224L 251R 276L 302R 327L 354R', '11L 23R 35L 48R 61L 74R 87L 100R 112L 126R 138L 151R 164L 177R',
  '24L 60R 99L 139R 178L 219R 258L 298R 337L'];

test('a turn at a constant speed with long brisk steps no longer steps the outer foot twice (24 fps)', () => {
  const w = walk(PLAIN, 24, () => 0.7, { step: 0.5, brisk: true, seconds: 10, script: (i, g) => { if (i === 0) g.setGoal(0, 4); if (i === 60) g.setGoal(3, g.rootState.z + 0.35); } });
  assert.equal(repeats(w), 0, w.seq);
});

test('a stop under way: she stops, and a same-foot step happens only when she turns back (she overshot a goal set where she was)', () => {
  for (const hz of [60, 30]) {
    const ahead = walk(GENE, hz, () => 0.7, { script: (i, g) => { if (i === Math.ceil(2.65 * hz)) g.setGoal(g.rootState.x, g.rootState.z + 0.4); } });
    assert.equal(repeats(ahead), 0, ahead.seq);
    const here = walk(GENE, hz, () => 0.7, { script: (i, g) => { if (i === Math.ceil(2.65 * hz)) g.setGoal(g.rootState.x, g.rootState.z); } });
    assert.equal(repeats(here), 0, here.seq); // the repeat that remains is counted as backward (her velocity is turning around)
  }
});

test('footUrgency: walking, a foot far AHEAD is not urgent for its distance; behind or across is; standing, any offset is', () => {
  const walkZ = { ux: 0, uz: 1 }, threshold = 0.18;
  const ahead = footUrgency({ ex: 0, ez: 0.3 }, threshold, walkZ);
  assert.equal(ahead.score, 0); assert.equal(ahead.stale, 0); assert.equal(ahead.error, 0.3);
  const behind = footUrgency({ ex: 0, ez: -0.3 }, threshold, walkZ);
  assert.ok(Math.abs(behind.stale - 0.3) < 1e-12 && Math.abs(behind.score - 0.3 / threshold) < 1e-12);
  const across = footUrgency({ ex: 0.2, ez: 0.3 }, threshold, walkZ);
  assert.ok(Math.abs(across.stale - 0.2) < 1e-12, 'the sideways part her walking does not undo still counts');
  const standing = footUrgency({ ex: 0, ez: 0.3 }, threshold, null);
  assert.equal(standing.stale, 0.3);
});

test('StridePace: standing it takes a new speed at once; under way it moves no faster than her body and never plans below her own speed', () => {
  const p = new StridePace({ hz: 1.2, eased: true }, 0.7);
  p.advance(1 / 120, 0.45, false);
  assert.equal(p.pace(0), 0.45, 'standing: the new wish at once');
  p.advance(1 / 120, 0.7, true);
  assert.ok(p.pace(0) > 0.45 && p.pace(0) < 0.46, `under way it eases: ${p.pace(0)}`);
  assert.equal(p.pace(1.1), 1.1, 'never below the speed she has');
  for (let i = 0; i < 2400; i++) p.advance(1 / 120, 0.7, true);
  assert.equal(p.pace(0), 0.7, 'settled: exactly the wish again');
});

// ---- the real models, through the figure's frame loop ------------------------------------------------------------------------------

async function realWalk(model: 'Gene' | 'One' | 'Mumi', fps: number, speeds: Speeds) {
  let figure: UnboundFigure, present = (_: number) => {}, close: () => void;
  if (model === 'One') {
    const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile('assets/bundled/one/one.vrm')));
    figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 8 });
    present = dt => standard.present(dt); close = () => figure.dispose();
  } else {
    const made = await geneFigure({ xM: 0, depthM: 8, ...(model === 'Mumi' ? { modelPath: 'assets/bundled/mumi/model.pmx' } : {}) });
    figure = made.figure; close = () => { made.figure.dispose(); made.fixture.close(); };
  }
  try {
    figure.setBreath(0.5);
    figure.setGait({ speedMps: speeds(0), stepLengthM: 0.3 });
    for (let k = 0; k < fps; k++) { figure.frame(k ? 1 / fps : 0); present(k ? 1 / fps : 0); }
    const start = figure.rootM;
    figure.followTo({ x: start.x, z: start.z + 3.6 });
    let guard = 0, last = speeds(0), steps = figure.report!.steps, prevFoot = -1, same = 0;
    const feet = () => (figure as unknown as { gait: Gait }).gait.footStates;
    for (let i = 0; i <= 6 * fps; i++) {
      const s = speeds(i / fps);
      if (s !== last) { figure.setGait({ speedMps: s }); last = s; } // the scene's walk, as refreshLoadedFigure hands it (figure-scene.ts applyBody)
      figure.frame(1 / fps); present(1 / fps);
      guard = Math.max(guard, figure.report!.reachDrop * 1000);
      if (figure.report!.steps !== steps) { steps = figure.report!.steps; const f = feet().findIndex(x => x.phase === 'swing'); if (f === prevFoot && figure.walking) same++; prevFoot = f; } // a settle step once she stands may repeat
    }
    return { guard, same };
  } finally { close(); }
}

for (const [model, fps, name, speeds, mainGuard] of [
  ['Gene', 60, 'slowed to 0.45 m/s', change(0.7, 0.45, 2.65), 73.49],
  ['Mumi', 60, 'slowed for a quarter second', change(0.7, 0.45, 2.63, 2.88), 143.44],
  ['One', 30, 'slowed for a quarter second', change(0.7, 0.45, 2.63, 2.88), 126.07],
] as const) {
  test(`real ${model} at ${fps} fps, ${name} under way: her feet alternate and the leg-reach guard does not press her hips (main: ${mainGuard} mm)`, async () => {
    const r = await realWalk(model, fps, speeds);
    assert.equal(r.same, 0, 'no foot steps twice in a row');
    assert.ok(r.guard < 3, `guard press ${r.guard.toFixed(2)} mm (a steady walk: about 1 mm)`);
  });
}
