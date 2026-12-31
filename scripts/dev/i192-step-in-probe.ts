// I-192 / I-203 step in (docs/claude/2026-12-14-i192-arrival-after-gait.md): the close moment's quick step in, measured in the real frame loop
// (tests/helpers/unbound-arrival.ts, the same run as tests/i192-arrival-models.test.ts). Per case: from where she begins to arrived (s), both eyes
// and her mouth in the window (first hold frame, worst through the hold), centring (|u| of the eyes' midpoint and the mouth through the hold),
// the steps of the step in, her heading and root at the hold against the stand point, the leg-reach guard's press (mm) and the largest
// single-frame drop of her hips (mm). `--trace` prints the lean frame by frame.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i192-step-in-probe.ts [--only Gene|VRM] [--kind kiss|hug] [--fps 60|30] [--trace]
import { Vector3, type Bone } from 'three';
import { closeFraming, type CloseFraming } from '../../tests/helpers/close-framing';
import { inWindow, runArrival, type ArrivalFrame } from '../../tests/helpers/unbound-arrival';
import type { UnboundFigure } from '../../src/unbound/figure';
import { faceAimNow } from '../../src/unbound/motion/arrive';

const args = process.argv.slice(2), opt = (k: string) => args.includes(k) ? args[args.indexOf(k) + 1] : null;
const only = opt('--only'), kindOnly = opt('--kind'), fpsOnly = opt('--fps') ? Number(opt('--fps')) : null, trace = args.includes('--trace');
const r = (v: number | null | undefined, d = 3) => v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d;

interface GaitPeek { rootState: { x: number; z: number; heading: number }; goalPoint: { x: number; z: number }; stepCount: number; velocity: { x: number; z: number }; pelvis: { lateral: number; forward: number; vertical: number } }

async function one(model: 'Gene' | 'VRM', kind: 'kiss' | 'hug', fps: number) {
  const framings: CloseFraming[] = [], rows: string[] = [];
  let press = 0, pressLean = 0, hipDropLean = 0, hipPrev: number | null = null, hipDrop = 0, hipDropAt = 0, stepsAtLean: number | null = null, stepsAtHold: number | null = null;
  let leanAt: number | null = null, holdAt: number | null = null, holdRoot: { x: number; z: number; heading: number } | null = null, goal: { x: number; z: number } | null = null;
  let hips: Bone | null = null; const p = new Vector3();
  const run = await runArrival(model, fps, kind, { inspect: (frame: ArrivalFrame, mesh, _camera, figure: UnboundFigure) => {
    hips ??= mesh.skeleton.bones.find(b => b.name === '下半身') ?? null;
    const gait = (figure as unknown as { gait: GaitPeek | null }).gait, report = figure.report;
    if (report) { press = Math.max(press, report.reachDrop * 1000); if (frame.phase === 'lean') pressLean = Math.max(pressLean, report.reachDrop * 1000); }
    if (hips) { hips.getWorldPosition(p); const y = p.y / 12.5 * 1000; if (hipPrev !== null && hipPrev - y > hipDrop) { hipDrop = hipPrev - y; hipDropAt = frame.t; } if (hipPrev !== null && frame.phase === 'lean') hipDropLean = Math.max(hipDropLean, hipPrev - y); hipPrev = y; }
    if (frame.phase && frame.phase !== 'notice') framings.push(closeFraming(frame, figure.sense?.face ?? null, figure.sense?.root.heading ?? 0));
    if (frame.phase === 'lean' && leanAt === null) { leanAt = frame.t; stepsAtLean = gait?.stepCount ?? null; goal = gait?.goalPoint ?? null; }
    if (frame.phase === 'hold' && holdAt === null) { holdAt = frame.t; stepsAtHold = gait?.stepCount ?? null; holdRoot = gait?.rootState ?? null; goal = gait?.goalPoint ?? goal; }
    if (trace && (frame.phase === 'lean' || (frame.phase === 'hold' && holdAt !== null && frame.t - holdAt < 1))) {
      const mid = frame.eyes.left && frame.eyes.right ? { x: (frame.eyes.left.x + frame.eyes.right.x) / 2, y: (frame.eyes.left.y + frame.eyes.right.y) / 2, z: (frame.eyes.left.z + frame.eyes.right.z) / 2 } : null;
      const aimX = figure.sense?.face && mid ? (faceAimNow(frame.eyes, figure.sense.face.mouthDropM * 0.5)?.x ?? null) : null;
      const w = mid ? inWindow(frame.view, mid) : null, s = gait?.rootState, v = gait?.velocity, g = gait?.goalPoint;
      rows.push(`${r(frame.t, 3)} ${frame.phase} root ${r(s?.x)},${r(s?.z)} hd ${r(s?.heading)} v ${r(v ? Math.hypot(v.x, v.z) : null)} goal ${r(g?.x)},${r(g?.z)} steps ${gait?.stepCount} eyes u ${r(w?.u)} v ${r(w?.v)} d ${r(w?.depth)} cam ${r(frame.view.camera.x)},${r(frame.view.camera.y)} gaitLat ${r(gait?.pelvis.lateral, 4)} hipLat ${r(figure.sense?.offsets.lateral, 4)} come ${r(figure.sense?.gaitToCome?.lateral, 4)},${r(figure.sense?.gaitToCome?.forward, 4)} midX ${r(mid?.x, 4)} aimX ${r(aimX, 4)} press ${r((figure.report?.reachDrop ?? 0) * 1000, 2)} ear ${framings.at(-1)?.ear?.join(",")} eyesF ${framings.at(-1)?.eyes?.join(",")} mouthF ${framings.at(-1)?.mouth?.join(",")} hipF ${r(figure.sense?.offsets.forward, 3)} mv ${figure.sense?.moving ? 1 : 0}${figure.sense?.stepping ? "S" : ""} toe ${r((gait as unknown as { tiptoeValue: number } | null)?.tiptoeValue, 3)} up ${r(figure.sense?.offsets.up, 4)}`);
    }
  } });
  const hold = framings.filter(f => f.phase === 'hold');
  const vals = (get: (f: CloseFraming) => number | null | undefined) => hold.map(get).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const holdFrames = run.frames.filter(f => f.phase === 'hold');
  const worst = (f: ArrivalFrame) => Math.max(...[f.eyes.left, f.eyes.right, f.mouth].map(q => q ? Math.max(Math.abs(inWindow(f.view, q).u), Math.abs(inWindow(f.view, q).v)) : Infinity));
  const out = {
    case: `${model} ${kind} ${fps}`, arriveS: r(holdAt !== null && leanAt !== null ? holdAt - leanAt : null, 3),
    firstHold: r(holdFrames.length ? worst(holdFrames[0]) : null), holdWorst: r(Math.max(...holdFrames.map(worst))),
    eyesU: r(Math.max(...vals(f => Math.abs(f.eyes?.[0] ?? NaN)))), mouthU: r(Math.max(...vals(f => Math.abs(f.mouth?.[0] ?? NaN)))),
    eyesUMin: r(Math.min(...vals(f => f.eyes?.[0]))), stepsIn: stepsAtHold !== null && stepsAtLean !== null ? stepsAtHold - stepsAtLean : null,
    holdRoot: holdRoot ? [r(holdRoot.x), r(holdRoot.z), r(holdRoot.heading)] : null, stand: goal ? [r(goal.x), r(goal.z)] : null,
    pressMm: r(press, 2), pressLeanMm: r(pressLean, 2), hipDropLeanMm: r(hipDropLean, 2), hipDropMm: r(hipDrop, 2), hipDropAt: r(hipDropAt, 2),
  };
  console.log(JSON.stringify(out));
  if (trace) console.log(rows.join('\n'));
}

for (const model of ['Gene', 'VRM'] as const) for (const kind of ['kiss', 'hug'] as const) for (const fps of [60, 30]) {
  if ((only && only !== model) || (kindOnly && kindOnly !== kind) || (fpsOnly && fpsOnly !== fps)) continue;
  await one(model, kind, fps);
}
