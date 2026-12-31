/** Onto the desk and up from it, frame by frame on the page's own loop: what holds her hands, and what of her goes through the desk. All in cm. */
import { Box3, Matrix4, Vector3, type Mesh, type Object3D } from 'three';
import { UNITS_PER_M } from '../../src/unbound/figure';
import type { BedPose } from '../../shared/mood';
import type { SleepRig } from '../../src/stage/sleep-postures';
import { asleepPage, type AsleepModel } from './unbound-asleep-page';

export interface DeskFrame {
  t: number; p: number;
  /** Each wrist over the top of the desk (0: lying on it); null: it is not over the desk at all. */
  over: { Left: number | null; Right: number | null };
  /** Her hips and her knees over the floor; how far she stands from where her hips were a frame ago. */
  hips: number; knees: { Left: number; Right: number };
  /** The deepest any limb (her capsules, a little thinner) is in the desk's top or legs, and which. */
  through: number; what: string;
  joints: Record<string, Vector3>;
}
const JOINTS = ['head', 'wristLeft', 'wristRight', 'elbowLeft', 'elbowRight', 'kneeLeft', 'kneeRight', 'ankleLeft', 'ankleRight', 'lowerBody'] as const;

/** `phases`: seconds falling asleep, asleep, then awake again. */
export async function atTheDesk(model: AsleepModel, fps: number, [falls, sleeps, wakes]: readonly [number, number, number], depthM = 4.4, bed: readonly BedPose[] = ['desk', 'side']): Promise<{ down: DeskFrame[]; up: DeskFrame[]; choice: string }> {
  const page = await asleepPage(model, 'laptop', { depthM, bed }), cm = 100 / UNITS_PER_M, out = { down: [] as DeskFrame[], up: [] as DeskFrame[], choice: '' };
  try {
    for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
    const rigOf = () => (page.her.sleep.sleep as unknown as { rigCache?: { rig: SleepRig } }).rigCache?.rig;
    const read = (into: DeskFrame[], t: number, p: number) => {
      page.scene.updateMatrixWorld(true); const joints: Record<string, Vector3> = {}; for (const n of JOINTS) joints[n] = page.drawn(n)!.getWorldPosition(new Vector3()).multiplyScalar(cm);
      const frame: DeskFrame = { t, p, over: { Left: null, Right: null }, hips: joints.lowerBody.y, knees: { Left: joints.kneeLeft.y, Right: joints.kneeRight.y }, through: 0, what: '', joints };
      let desk: Object3D | null = null; page.scene.traverse(o => { if (o.name === 'sleep-desk') desk = o; }); const rig = rigOf();
      if (desk && (desk as Object3D).visible && rig) {
        const at = desk as Object3D, back = new Matrix4().copy(at.matrixWorld).invert(), size = at.getWorldScale(new Vector3()).x, boxes = at.children.map(c => { const g = (c as Mesh).geometry; g.computeBoundingBox(); return g.boundingBox!.clone(); }), slab = boxes[0], q = new Vector3();
        for (const side of ['Left', 'Right'] as const) { q.copy(joints[`wrist${side}`]).divideScalar(cm).applyMatrix4(back); if (q.x > slab.min.x && q.x < slab.max.x && q.z > slab.min.z && q.z < slab.max.z) frame.over[side] = (q.y - slab.max.y) * size * cm; }
        const inside = (b: Box3, v: Vector3) => Math.min(v.x - b.min.x, b.max.x - v.x, v.y - b.min.y, b.max.y - v.y, v.z - b.min.z, b.max.z - v.z);
        for (const c of rig.capsules) { if (c.segment.startsWith('hand')) continue; /* a hand lying flat is thinner than its capsule, a fist: tests/sleep-hand-rest.test.ts has it by what is drawn */ const bone = rig.bones[c.bone].bone, a = bone.localToWorld(c.a.clone().sub(rig.bones[c.bone].rest)).applyMatrix4(back), b = bone.localToWorld(c.b.clone().sub(rig.bones[c.bone].rest)).applyMatrix4(back), r = c.radius * 0.7 * bone.getWorldScale(new Vector3()).x / size;
          for (let k = 0; k <= 8; k++) for (const [n, box] of boxes.entries()) { const deep = (inside(box, q.copy(a).lerp(b, k / 8)) + r) * size * cm; if (deep > frame.through && inside(box, q) > -r) { frame.through = deep; frame.what = `${c.segment} in its ${n ? 'leg' : 'top'}`; } } }
      }
      into.push(frame);
    };
    for (let i = 0; i < fps * falls; i++) { const f = page.frame('falling-asleep', 1 / fps); out.choice = f.choice; if (f.progress > 0.001) read(out.down, f.t, f.progress); }
    for (let i = 0; i < fps * sleeps; i++) page.frame('asleep', 1 / fps);
    for (let i = 0; i < fps * wakes; i++) { const f = page.frame('awake', 1 / fps); read(out.up, f.t, f.progress); }
    return out;
  } finally { page.close(); }
}
/** The largest step no steady motion explains (mm). */
export function unexpected(frames: readonly DeskFrame[]): { mm: number; at: string } {
  let mm = 0, at = ''; for (let i = 2; i < frames.length; i++) for (const n of JOINTS) { const s = frames[i].joints[n].clone().add(frames[i - 2].joints[n]).addScaledVector(frames[i - 1].joints[n], -2).length() * 10; if (s > mm) { mm = s; at = `${n} p ${frames[i].p.toFixed(2)} ${frames[i].t.toFixed(2)} s`; } } return { mm, at };
}
