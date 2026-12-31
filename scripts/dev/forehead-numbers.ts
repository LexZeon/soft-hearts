// I-278 (docs/claude/2026-12-23-forehead.md): her forehead against yours, measured in the real full-screen frame loop on the bundled models and the
// synthetic VRM, beside the kiss: where her forehead and her closed eyes are in the window while she holds, how near anything of her comes to the
// viewer's eye plane, and the largest unexpected step (R29) of her body, head and bones. Builds nothing, opens nothing.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/forehead-numbers.ts [--models Gene,VRM,Mumi,One] [--fps 60,30] [--kinds kiss,forehead]
import { boneSurprises, inWindow, max, pointSurprises, runArrival, type ArrivalModel } from '../../tests/helpers/unbound-arrival';
import { headPointNow, type HeadOffset } from '../../shared/unbound/arrival';

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(name); return (i > 0 ? process.argv[i + 1] : fallback).split(','); };
const FILES: Record<string, ArrivalModel> = { Gene: 'Gene', VRM: 'VRM', Mumi: { file: 'assets/bundled/mumi/model.pmx' }, One: { file: 'assets/bundled/one/one.vrm' } };
const r2 = (v: number | null | undefined) => v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
for (const name of arg('--models', 'Gene,VRM,Mumi,One')) for (const fps of arg('--fps', '60,30').map(Number)) for (const kind of arg('--kinds', 'kiss,forehead') as ('kiss' | 'forehead')[]) {
  const run = await runArrival(FILES[name] ?? { file: name }, fps, kind, { measureNear: true, ...(kind === 'forehead' ? { planPatch: { extras: ['nuzzle'], ...(process.argv.includes('--spot') ? { spot: { u: Number(arg('--spot', '0')[0]), v: Number(arg('--spot', '0')[1]) } } : {}) } } : {}) });
  const hold = run.frames.filter(f => f.phase === 'hold'), mid = hold[Math.floor(hold.length / 2)], t = run.target as { point?: HeadOffset | null } | null;
  const at = (p: { x: number; y: number; z: number } | null | undefined) => { if (!p || !mid) return null; const w = inWindow(mid.view, p); return [r2(w.u), r2(w.v), r2(w.depth)]; };
  const eyes = mid?.eyes, midEye = eyes?.left && eyes.right ? { x: (eyes.left.x + eyes.right.x) / 2, y: (eyes.left.y + eyes.right.y) / 2, z: (eyes.left.z + eyes.right.z) / 2 } : null;
  const near = run.frames.filter(f => f.nearest), pick = (test: RegExp) => run.boneNames.flatMap((n, i) => test.test(n) ? [i] : []);
  const phaseAt = (p: string) => r2(run.frames.find(f => f.phase === p)?.t);
  console.log(JSON.stringify({ name, fps, kind, arrived: run.target?.arrived, waitS: r2(run.target?.waitS), clipped: run.target?.clipped, distanceM: r2(run.target?.framedM ?? run.target?.distanceM), leanAt: phaseAt('lean'), holdAt: phaseAt('hold'), backAt: phaseAt('back'),
    point: t?.point && mid ? at(headPointNow(mid.eyes, t.point)) : null, eyes: at(midEye), mouth: at(mid?.mouth),
    nearestM: near.length ? r2(Math.min(...near.map(f => f.nearest!.view))) : null, nearPlaneGap: near.length ? r2(Math.min(...near.map(f => f.nearest!.view - f.nearM))) : null,
    rootCm: r2(max(pointSurprises(run.frames.map(f => f.root)))), headCm: r2(max(pointSurprises(run.frames.map(f => f.head)))),
    torsoDeg: r2(max(boneSurprises(run.frames, pick(/^(センター|上半身2?|首|頭)$/)))), }));
}
