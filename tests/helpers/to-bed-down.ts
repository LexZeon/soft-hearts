/** Lying down into one of tonight's poses on the page's own frame loop: the largest step no steady motion explains, frame by frame, of her head, hands and feet (mm) and of the bones that turn most (deg). */
import { Quaternion, Vector3 } from 'three';
import { UNITS_PER_M } from '../../src/unbound/figure';
import type { BedPose } from '../../shared/mood';
import { asleepPage, type AsleepModel } from './unbound-asleep-page';

const PARTS = ['head', 'wristLeft', 'wristRight', 'ankleLeft', 'ankleRight'] as const, TURNS = ['upperBody', 'upperBody2', 'neck', 'head', 'armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'legLeft', 'legRight'] as const;
export interface Down { choice: string; moveMm: number; turnDeg: number; atMove: string; atTurn: string; progress: number; lowMm: number }

export async function goesDown(kind: AsleepModel, bed: readonly BedPose[] | undefined, depthM: number, fps: number, seconds = 24, xM?: number): Promise<Down> {
  const page = await asleepPage(kind, 'laptop', { depthM, bed, ...(xM === undefined ? {} : { xM }) });
  try {
    for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
    const out: Down = { choice: '', moveMm: 0, turnDeg: 0, atMove: '', atTurn: '', progress: 0, lowMm: 0 }, places = PARTS.map(() => [] as Vector3[]), turns = TURNS.map(() => [] as Quaternion[]);
    for (let i = 0; i < fps * seconds; i++) {
      const f = page.frame(f0(i / fps), 1 / fps); out.choice = f.choice; out.progress = f.progress; page.scene.updateMatrixWorld(true);
      PARTS.forEach((name, k) => { const b = page.drawn(name); if (!b) return; const q = places[k]; q.push(b.getWorldPosition(new Vector3())); if (q.length > 3) q.shift(); if (q.length === 3) { const mm = q[0].clone().add(q[2]).addScaledVector(q[1], -2).length() / UNITS_PER_M * 1000; if (mm > out.moveMm) { out.moveMm = mm; out.atMove = `${name} ${f.t.toFixed(2)} s p ${f.progress.toFixed(2)}`; } } });
      TURNS.forEach((name, k) => { const b = page.drawn(name); if (!b) return; const q = turns[k]; q.push(b.quaternion.clone()); if (q.length > 3) q.shift(); if (q.length === 3) { const was = q[0].clone().invert().multiply(q[1]), next = q[1].clone().multiply(was), deg = next.angleTo(q[2]) * 180 / Math.PI; if (deg > out.turnDeg) { out.turnDeg = deg; out.atTurn = `${name} ${f.t.toFixed(2)} s p ${f.progress.toFixed(2)}`; } } });
      out.lowMm = Math.min(out.lowMm, ...places.map(q => (q.at(-1)?.y ?? 0) / UNITS_PER_M * 1000));
    }
    return out;
  } finally { page.close(); }
}
const f0 = (t: number) => t < 21 ? 'falling-asleep' as const : 'asleep' as const;
