/**
 * Wrist round 3 numbers (docs/claude/2026-12-20-one-wrist-one-owner.md, 第三轮): the real ArmReach holding a hand at her cheek on the bundled
 * models (Gene, Mumi) and on synthetic ball heads after Codex's cases, left and right, 30 and 60 fps (plus 120 and uneven steps on one case),
 * then let go. Per case: wrist path, peak speed, nearest hand segment to her own triangles (signed, mm), crossing frames, the push's peak and
 * when, the push left at 3 s, the arm's largest unexpected step, and how far the wrist is from the 60 fps run at the same times.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/wrist3a-probe.ts [filter] > out.json
 *
 * Read only (assets/bundled); nothing is written. The same file runs against an older tree (it uses only ArmReach's public calls).
 */
import { Quaternion, Vector3, type SkinnedMesh } from 'three';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../../tests/public-gene-fixture';
import { apartAtSameTimes, armSurpriseDeg, at, ballRig, faceMorphs, pathLength, peakSpeed, runReach, type ReachRun, type ReachScript } from '../../tests/helpers/wrist3a-run';
import type { Ball } from '../../tests/helpers/head-balls';
import type { HandPose } from '../../src/unbound/arm-reach';

const filter = process.argv[2] ?? '';
const hold = (pose: HandPose, until: number): ReachScript['target'] => t => (t <= until + 1e-9 ? { pose, weight: 1, wave: 0 } : null);
const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
const leftHole = (x: number, y: number, z: number) => !(x > 20 && y > -55 && y < -30 && z > 42);

interface Case { name: string; mesh: () => Promise<SkinnedMesh>; pose: HandPose; sides: ('left' | 'right')[]; head?: Quaternion; seconds?: number; until?: number }
const balls = (list: Ball[], eyes: [number, number, number]) => async () => ballRig(faceMorphs(list, 1), eyes);
const yaw = (deg: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), deg * Math.PI / 180);
const cases: Case[] = [
  { name: 'gene', mesh: async () => (await loadPublicGeneForTargets()).mesh, pose: 'cheek', sides: ['left', 'right'] },
  { name: 'mumi', mesh: async () => (await loadPmxForTargets(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url))).mesh, pose: 'cheek', sides: ['left', 'right'] },
  { name: 'ball-eyes-ahead', mesh: balls([cap(90), { radius: 94 }], [28, 4, 87]), pose: 'cheek', sides: ['right'] },
  { name: 'ball-w99', mesh: balls([cap(90), { radius: 99 }], [28, 4, 68]), pose: 'cheek', sides: ['right'] },
  { name: 'ball-hole-left', mesh: balls([cap(90), { radius: 94, keep: leftHole }], [28, 4, 87]), pose: 'cheek', sides: ['left', 'right'] },
  { name: 'ball-yaw-back', mesh: balls([cap(90), { radius: 94 }], [28, 4, 87]), pose: 'cheek-back', sides: ['right', 'left'], head: yaw(-20) },
  { name: 'ball-yaw-palm', mesh: balls([cap(90), { radius: 94 }], [28, 4, 87]), pose: 'cheek', sides: ['right', 'left'], head: yaw(-20) },
];

/** How often a series turns between going up and going down. */
function turns(v: number[]): number { let n = 0, last = 0; for (let i = 1; i < v.length; i++) { const d = Math.sign(v[i] - v[i - 1]); if (d && last && d !== last) n++; if (d) last = d; } return n; }

function summary(r: ReachRun, ref: ReachRun | null) {
  const held = r.frames.filter(x => x.pose !== null);
  const peak = r.frames.reduce((m, x) => (x.push > m.push ? x : m), r.frames[0]);
  const near = r.frames.reduce((m, x) => (x.segment < m.segment ? x : m), r.frames[0]);
  return {
    path: +pathLength(r).toFixed(2), speed: +peakSpeed(r).toFixed(1), surprise: +armSurpriseDeg(r).toFixed(3),
    nearest: +near.segment.toFixed(2), nearestAt: +near.t.toFixed(3), crossings: r.frames.filter(x => x.crossing).length,
    pushPeak: +peak.push.toFixed(2), pushPeakAt: +peak.t.toFixed(3), pushAt3: +at(r, 3).push.toFixed(2), segmentAt3: +at(r, 3).segment.toFixed(2),
    segmentEnd: +at(r, 4.5).segment.toFixed(2), written: held.length,
    vs60: ref ? +apartAtSameTimes(r, ref).toFixed(2) : 0,
    // Step 3 (Codex T-1835): does the yield shake while the hand is held? The arm's unexpected step and how often the push turns between growing and easing.
    holdSurprise: +armSurpriseDeg(r, 1.5, 4.5).toFixed(3), pushTurns: turns(r.frames.map(x => x.push)),
  };
}

const out: Record<string, unknown> = {};
for (const c of cases) {
  if (filter && !c.name.includes(filter)) continue;
  for (const side of c.sides) {
    const runs: Record<string, ReachRun> = {};
    const go = async (label: string, fps: number, dt?: (f: number) => number) => {
      const mesh = await c.mesh();
      runs[label] = runReach(mesh, side, fps, c.seconds ?? 6, { target: hold(c.pose, c.until ?? 4.5), head: c.head, dt });
      mesh.geometry.dispose();
    };
    await go('60', 60); await go('30', 30);
    if (c.name === 'ball-hole-left' && side === 'left') {
      await go('120', 120);
      await go('30-120', 48, f => (f % 2 ? 1 / 30 : 1 / 120));
      await go('60-drop', 60, f => (f === 70 ? 4 / 60 : f === 90 ? 6 / 60 : 1 / 60));
    }
    for (const [label, r] of Object.entries(runs)) out[`${c.name} ${side} ${label}`] = summary(r, label === '60' ? null : runs['60']);
  }
}
console.log(JSON.stringify(out, null, 1));
