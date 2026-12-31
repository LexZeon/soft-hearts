/**
 * How she goes to where she sleeps in full screen, frame by frame on the page's own loop (unbound-asleep-page.ts): how far she is turned from
 * you, the order her feet step in, what a standing foot does to the floor (her drawn shoe: how deep, how far it slides), how hard the
 * leg-reach guard presses her hips, how her speed and her head and hips move from frame to frame.
 */
import { Vector3, type SkinnedMesh } from 'three';
import { UNITS_PER_M } from '../../src/unbound/figure';
import { asleepPage, type AsleepModel, type AsleepScreenName } from './unbound-asleep-page';

export interface ToBed {
  /** Seconds until she is on her way down; the farthest she was turned from you (deg); seconds with her back to you (over 90 deg). */
  arrivedS: number; farthest: number; backS: number;
  /** Where she faced (deg from you) as she came to a stop. */
  atStop: number;
  order: string; twice: string[];
  /** A standing shoe under the floor, and above it (mm); how far it slid from where it was put down (mm). */
  sink: number; slip: number;
  press: number; topSpeed: number; hardest: number;
  /** The largest step no steady motion explains (|x(t+1) - 2x(t) + x(t-1)|, mm), of her head and hips, up to where she sits. */
  headStep: number; hipStep: number;
  steps: number; depth: number;
}

export async function toBed(kind: AsleepModel, on: AsleepScreenName, depthM: number, fps: number, seconds = 16, values?: { D: number; O: number; E: number; N: number; C: number }): Promise<ToBed> {
  const page = await asleepPage(kind, on, { depthM, values }), figure = page.figure, gait = () => (figure as unknown as { gait: import('../../src/unbound/gait').Gait }).gait;
  try {
    const dt = 1 / fps, tmp = new Vector3();
    for (let i = 0; i < Math.round(fps * 0.3); i++) page.frame('awake', dt);
    // Her shoes, once: the drawn vertices within 3 cm of the floor, by side.
    const meshes = page.meshes.map(mesh => ({ mesh, all: [...Array(mesh.geometry.attributes.position.count).keys()] }));
    const at = (mesh: SkinnedMesh, i: number) => { mesh.getVertexPosition(i, tmp); return tmp.applyMatrix4(mesh.matrixWorld); };
    const settle = () => { page.scene.updateMatrixWorld(true); for (const { mesh } of meshes) { mesh.updateMatrixWorld(true); mesh.skeleton?.update(); } };
    settle();
    let floor = Infinity; for (const { mesh, all } of meshes) for (const i of all) floor = Math.min(floor, at(mesh, i).y);
    const feet0 = gait().footStates.map(f => ({ x: f.x * UNITS_PER_M, z: f.z * UNITS_PER_M }));
    const shoes = [0, 1].map(k => meshes.flatMap(({ mesh, all }) => all.filter(i => { const p = at(mesh, i); return p.y - floor < 0.03 * UNITS_PER_M && Math.hypot(p.x - feet0[k].x, p.z - feet0[k].z) < Math.hypot(p.x - feet0[1 - k].x, p.z - feet0[1 - k].z) && Math.hypot(p.x - feet0[k].x, p.z - feet0[k].z) < 0.25 * UNITS_PER_M; }).map(i => ({ mesh, i }))));
    const thin = shoes.map(s => s.filter((_, n) => n % Math.max(1, Math.floor(s.length / 400)) === 0));
    const out: ToBed = { arrivedS: 0, farthest: 0, backS: 0, atStop: 0, order: '', twice: [], sink: 0, slip: 0, press: 0, topSpeed: 0, hardest: 0, headStep: 0, hipStep: 0, steps: 0, depth: 0 };
    const flying = [false, false], put: ({ x: number; z: number; v: number } | null)[] = [null, null], trail: Vector3[][] = [[], []];
    let before = { x: 0, z: 0 };
    const hips = page.hips;
    for (let i = 0; i < seconds * fps; i++) {
      const f = page.frame('falling-asleep', dt), g = gait(), r = g.rootState, v = g.velocity;
      if (f.progress > 0.02) break;
      const a = r.heading - Math.atan2(page.camera.position.x / UNITS_PER_M - r.x, page.camera.position.z / UNITS_PER_M - r.z), off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI;
      out.farthest = Math.max(out.farthest, off); if (off > 90) out.backS += dt;
      const speed = Math.hypot(v.x, v.z);
      if (speed > 0.05) { out.arrivedS = f.t; out.atStop = off; }
      out.topSpeed = Math.max(out.topSpeed, speed); out.hardest = Math.max(out.hardest, Math.hypot(v.x - before.x, v.z - before.z) / dt); before = v;
      out.press = Math.max(out.press, (figure.report?.reachDrop ?? 0) * 1000); out.depth = -r.z;
      settle();
      g.footStates.forEach((foot, k) => {
        if (foot.phase === 'swing') { if (!flying[k]) { out.order += 'LR'[k]; const n = out.order.length; if (n > 1 && out.order[n - 1] === out.order[n - 2]) out.twice.push(`${'LR'[k]} at ${f.t.toFixed(2)} s`); } flying[k] = true; put[k] = null; return; }
        flying[k] = false;
        let low = Infinity, lowAt = -1; thin[k].forEach(({ mesh, i: n }, m) => { const p = at(mesh, n); if (p.y < low) { low = p.y; lowAt = m; } });
        out.sink = Math.max(out.sink, (floor - low) / UNITS_PER_M * 1000);
        // One point of the ball of her shoe, held from the frame she stands on it.
        if (!put[k]) { let front = -Infinity, best = lowAt; thin[k].forEach(({ mesh, i: n }, m) => { const p = at(mesh, n), ahead = p.x * Math.sin(foot.yaw) + p.z * Math.cos(foot.yaw) - Math.abs(p.y - floor) * 8; if (ahead > front) { front = ahead; best = m; } }); const s = thin[k][best], p = at(s.mesh, s.i); put[k] = { x: p.x, z: p.z, v: best }; }
        else { const s = thin[k][put[k]!.v], p = at(s.mesh, s.i); out.slip = Math.max(out.slip, Math.hypot(p.x - put[k]!.x, p.z - put[k]!.z) / UNITS_PER_M * 1000); }
      });
      [figure.head!, hips].forEach((bone, k) => { const q = trail[k]; q.push(bone.getWorldPosition(new Vector3())); if (q.length > 3) q.shift(); if (q.length === 3) { const step = q[0].clone().add(q[2]).addScaledVector(q[1], -2).length() / UNITS_PER_M * 1000; if (k) out.hipStep = Math.max(out.hipStep, step); else out.headStep = Math.max(out.headStep, step); } });
    }
    out.steps = out.order.length;
    return out;
  } finally { page.close(); }
}
