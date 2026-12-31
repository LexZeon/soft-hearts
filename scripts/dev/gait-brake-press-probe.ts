// The hard brake the C-571 record left open (docs/claude/2026-12-14-codex-t877-speed-change-steps.md, "另外发现的"): real Gene through her
// whole frame (UnboundFigure.frame: the gait, the contact owner's leg-reach guard and the soles), walking off at `speed` m/s toward a goal far
// ahead, and at `at` s the goal moved 14 cm to her side. Prints the guard's largest press on her hips (mm) and the largest single-frame drop of
// her hips (mm), per fps. Also the close moment's quick step in from standing (brisk, 0.55 m ahead at 1.3 m/s): the same two numbers.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/gait-brake-press-probe.ts
import { Vector3, type Bone } from 'three';
import { geneFigure } from '../../tests/helpers/unbound-gene';

const r2 = (v: number) => Math.round(v * 100) / 100;

async function brake(fps: number, knobs: { speedMps: number; stepLengthM?: number; brisk?: boolean }, at: number, move: (root: { x: number; z: number }) => { x: number; z: number }, seconds = 6) {
  const made = await geneFigure({ xM: 0, depthM: 8 }), figure = made.figure;
  try {
    figure.setGait({ stepLengthM: 0.3, ...knobs });
    for (let k = 0; k < fps; k++) figure.frame(k ? 1 / fps : 0);
    const s0 = figure.rootM;
    figure.followTo({ x: s0.x, z: s0.z + (at > 0 ? 12 : 0) });
    const hips = made.fixture.mesh.skeleton.bones.find((b: Bone) => b.name === '下半身')!, p = new Vector3();
    let press = 0, drop = 0, prev: number | null = null, moved = at <= 0;
    if (moved) { const r = figure.rootM; figure.followTo(move(r)); }
    for (let i = 0; i <= seconds * fps; i++) {
      if (!moved && i / fps >= at - 1e-9) { moved = true; const r = figure.rootM; figure.followTo(move(r)); }
      figure.frame(1 / fps);
      press = Math.max(press, figure.report!.reachDrop * 1000);
      made.fixture.mesh.updateMatrixWorld(true); hips.getWorldPosition(p);
      const y = p.y * 80; if (prev !== null) drop = Math.max(drop, prev - y); prev = y;
    }
    return { pressMm: r2(press), hipDropMm: r2(drop) };
  } finally { figure.dispose(); made.fixture.close(); }
}

for (const fps of [24, 30, 60]) {
  const side = await brake(fps, { speedMps: 1.4 }, 1.0, r => ({ x: r.x + 0.14, z: r.z }));
  const sideBrisk = await brake(fps, { speedMps: 1.4, brisk: true }, 1.0, r => ({ x: r.x + 0.14, z: r.z }));
  const stepIn = await brake(fps, { speedMps: 1.3, brisk: true }, 0, r => ({ x: r.x, z: r.z + 0.55 }), 4);
  const stepInSide = await brake(fps, { speedMps: 1.3, brisk: true }, 0, r => ({ x: r.x + 0.3, z: r.z + 0.45 }), 4);
  console.log(JSON.stringify({ fps, brake14cmSide: side, brake14cmSideBrisk: sideBrisk, stepIn055: stepIn, stepInDiagonal: stepInSide }));
}
