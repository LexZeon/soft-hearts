/**
 * Where her clothes are just now (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md): the top of what is on her legs as it is
 * drawn, so a hand can lie on it. Lying down and getting up her skirt or coat is laid on her legs in the shader (`SettledCloth`, sleep-ground.ts),
 * and no bone knows where: a hand laid on her thigh was inside it.
 *
 *  - `settle`: the shader's own sum for one point of what hangs on her legs, on this side (the two are held together by tests/going-to-bed-lap.test.ts).
 *  - `ClothTop`: a few hundred points of it, posed as they are this frame, and how high they are at a place: a ball of a few centimetres rolled over
 *    them, so it goes round folds and edges smoothly and has no gap between two points.
 *
 * Any model: whatever is drawn outermost on her legs, a skirt, a coat, trousers or her skin. Reads only.
 */
import { Matrix4, Vector3, type BufferAttribute, type SkinnedMesh, type Vector4 } from 'three';
import { GROUND } from './sleep-ground-numbers';
import type { SleepRig } from './sleep-rig';

/** What the shader is given this frame (sleep-ground.ts, the same uniforms). */
export interface Settling { readonly lie: Vector4; readonly a: readonly Vector4[]; readonly b: readonly Vector4[] }
const clamp = (v: number) => Math.min(1, Math.max(0, v)), step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const near = [0, 0, 0], mid = [0, 0, 0], bends = [0, 0, 0, 0, 0];

/** One point of cloth on her legs (world, changed in place), as the shader draws it; `x`, `y`, `w`: that vertex's own shares. */
export function settle(p: Vector3, x: number, y: number, w: number, { lie, a, b }: Settling): void {
  const share = lie.y; if (!(share > 0) && !(lie.w > 0)) return;
  const wasX = p.x, wasY = p.y, wasZ = p.z, low = Math.max(0, -w) * share; let X = wasX, Y = wasY, Z = wasZ;
  if (y !== 0 || w > 0 || x > 0) {
    let least = 1e9, R = 0, along = 0, all = 1e-6, on = 0; mid[0] = mid[1] = mid[2] = 0;
    for (const k of [1, 3]) {
      const ux = b[k].x - a[k].x, uy = b[k].y - a[k].y, uz = b[k].z - a[k].z, vx = b[k + 1].x - a[k + 1].x, vy = b[k + 1].y - a[k + 1].y, vz = b[k + 1].z - a[k + 1].z;
      bends[k] = bends[k + 1] = step(0.02, 0.7, 1 - (ux * vx + uy * vy + uz * vz) / Math.max(1e-9, Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz))));
    }
    for (let i = 0; i < 5; i++) {
      const A = a[i], B = b[i]; if (!(A.w > 0)) continue;
      const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, t = clamp(((X - A.x) * dx + (Y - A.y) * dy + (Z - A.z) * dz) / Math.max(1e-9, dx * dx + dy * dy + dz * dz)), qx = A.x + dx * t, qy = A.y + dy * t, qz = A.z + dz * t;
      const upper = i === 0 || i === 1 || i === 3, o = Math.hypot(X - qx, Y - qy, Z - qz) / A.w + (upper ? 6 * low : 0), thick = Math.min(B.w, GROUND.round);
      if (o < least) { least = o; near[0] = qx; near[1] = qy; near[2] = qz; R = A.w * thick; on = i; along = i === 0 ? 0 : i === 1 || i === 3 ? step(0.2, 0.55, t) : 1; }
      if (i > 0) { const s = 1 / (1 + o * o * o * o), by = s * Math.max(0, 1 - thick / Math.max(o, 1e-3)) * (i === 1 || i === 3 ? step(0.1, 0.6, t) : 1) * bends[i]; all += s; mid[0] += by * (qx - X); mid[1] += by * (qy - Y); mid[2] += by * (qz - Z); }
    }
    if (y > 0) { const by = GROUND.tuck * y * lie.w; X += (near[0] - X) * by; Y += (near[1] - Y) * by; Z += (near[2] - Z) * by; }
    else { const by = GROUND.hug * x * share / all; X += mid[0] * by; Y += mid[1] * by; Z += mid[2] * by; }
    if (y < 0 && on > 0) { const dx = X - near[0], dy = Y - near[1], dz = Z - near[2], l = Math.hypot(dx, dy, dz), by = l > 1e-6 ? Math.max(0, R - l) * along * share / l : 0; X += dx * by; Y += dy * by; Z += dz * by; }
  }
  if (x > 0) {
    let top = lie.x;
    for (let i = 0; i < 5; i++) {
      const A = a[i], B = b[i]; if (!(A.w > 0)) continue;
      const dx = B.x - A.x, dz = B.z - A.z, l = dx * dx + dz * dz, t = l > 1e-9 ? clamp(((X - A.x) * dx + (Z - A.z) * dz) / l) : A.y > B.y ? 0 : 1, r = A.w * B.w, o = Math.hypot(X - A.x - dx * t, Z - A.z - dz * t) / r;
      top = Math.max(top, A.y + (B.y - A.y) * t + r * (1 - (o < 1 ? 0.6 * o * o : 1.2 * o - 0.6)) - (i === 0 || i === 1 || i === 3 ? low * A.w * 12 : 0));
    }
    Y -= Math.max(0, Y - top) * GROUND.sag * x;
  }
  const up = (Y - lie.x) / lie.z; Y = lie.x + lie.z * (up > 12 ? up : Math.log(1 + Math.exp(up)) + 0.02 * Math.min(0, up));
  p.set(X, wasY + (Y - wasY) * share, Z);
}

/** Shares of her height: a point of cloth this often; from how far off a hand it is looked at; the ball that is rolled over it; how softly one point gives over to the next. */
export const TOP = Object.freeze({ every: 0.01, reach: 0.16, ball: 0.028, soft: 0.0011, /** So many points hold it at once. */ holds: 4 });
/** `at`: the vertices of `mesh` that are looked at. */
export interface ClothPoints { readonly mesh: SkinnedMesh; readonly hem: BufferAttribute; readonly at: readonly number[] }

const tops = new WeakMap<SkinnedMesh, ClothTop>();
/** What is on her legs, while her cloth is being laid (null: nothing is, or this body cannot be read). */
export const clothTopOf = (rig: SleepRig): ClothTop | null => tops.get(rig.mesh) ?? null;

export class ClothTop {
  /** x, y, z of each point near by, in the figure's own space. */
  private readonly points: Float32Array;
  private readonly high: Float32Array;
  private count = 0;
  private readonly skinned: { mesh: SkinnedMesh; hem: BufferAttribute; at: readonly number[]; bones: Matrix4[] }[];

  constructor(private readonly rig: SleepRig, parts: readonly ClothPoints[], private readonly legs: () => Settling) {
    this.skinned = parts.filter(p => p.at.length).map(p => ({ ...p, bones: p.mesh.skeleton.bones.map(() => new Matrix4()) }));
    this.points = new Float32Array(3 * this.skinned.reduce((n, p) => n + p.at.length, 0));
    this.high = new Float32Array(this.points.length / 3);
    tops.set(rig.mesh, this);
  }
  /** What the shader has this frame, and what it knows of each vertex of `mesh` (sleepy-arms.ts asks about the outside of a wide skirt). */
  get settling(): Settling { return this.legs(); }
  hem(mesh: SkinnedMesh): BufferAttribute | null { return this.skinned.find(p => p.mesh === mesh)?.hem ?? null; }
  dispose(): void { if (tops.get(this.rig.mesh) === this) tops.delete(this.rig.mesh); }

  /** Poses what is near `at` (the figure's own space) as it will be drawn (a VRM's own bones are posed a moment later, so hers is a frame old: measured, it makes no difference to a hand). */
  frame(at: Vector3): void {
    const { rig } = this, reach = rig.height * TOP.reach, p = new Vector3(), v = new Vector3(), m = new Matrix4(), legs = this.legs(), home = m.clone().copy(rig.mesh.matrixWorld).invert(); this.count = 0;
    for (const { mesh, hem, at: which, bones } of this.skinned) {
      const g = mesh.geometry, place = g.getAttribute('position'), index = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight'), used = new Uint8Array(bones.length);
      for (const i of which) {
        v.fromBufferAttribute(place, i).applyMatrix4(mesh.bindMatrix); p.set(0, 0, 0); let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = weight.getComponent(i, k); if (!(w > 0)) continue; const b = index.getComponent(i, k), bone = bones[b];
          if (!used[b]) { used[b] = 1; bone.multiplyMatrices(mesh.skeleton.bones[b].matrixWorld, mesh.skeleton.boneInverses[b]); }
          const e = bone.elements; p.x += w * (e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12]); p.y += w * (e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]); p.z += w * (e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14]); sum += w;
        }
        if (!(sum > 0)) continue; p.divideScalar(sum); v.copy(p).applyMatrix4(home);
        if (Math.hypot(v.x - at.x, v.z - at.z) > reach * 1.6) continue;
        settle(p, hem.getX(i), hem.getY(i), hem.getW(i), legs); p.applyMatrix4(home);
        if (Math.hypot(p.x - at.x, p.z - at.z) > reach) continue;
        this.points[this.count * 3] = p.x; this.points[this.count * 3 + 1] = p.y; this.points[this.count++ * 3 + 2] = p.z;
      }
    }
  }
  /** How high it is there, in the figure's own space (−Infinity: there is none near). */
  top(x: number, z: number): number {
    const { points, high, count, rig } = this, soft = rig.height * TOP.soft, ball = 2 * rig.height * TOP.ball; let most = -Infinity;
    for (let i = 0, k = 0; i < count; i++, k += 3) { const dx = points[k] - x, dz = points[k + 2] - z, y = high[i] = points[k + 1] - (dx * dx + dz * dz) / ball; if (y > most) most = y; }
    if (!(most > -Infinity)) return most;
    let sum = 0; const low = most - soft * 14; for (let i = 0; i < count; i++) if (high[i] > low) sum += Math.exp((high[i] - most) / soft);
    return most + soft * Math.log(sum / TOP.holds);
  }
}
