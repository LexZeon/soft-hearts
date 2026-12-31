import { limbChain } from '../../shared/foundation/bone-chain';
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { softModelOf } from '../stage';
import type { GiveRig, GiveStagePhase } from './give-performance';

/** The thumb and fingers on this side only. Cache the indices, never the posed vertices. */
function surface(owner: SkinnedMesh, wrist: Bone, side: GiveRig['side']) {
  const model = softModelOf(owner);
  const root = model ? model.bone(side === 'right' ? 'wristRight' : 'wristLeft') : wrist;
  const hand = new Set<Bone>();
  root?.traverse(node => { if ((node as Bone).isBone) hand.add(node as Bone); });
  return (model?.meshes ?? [owner]).flatMap(mesh => {
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!mesh.visible || !skinIndex || !skinWeight || !mesh.skeleton) return [];
    const ids: number[] = [];
    for (let i = 0; i < skinIndex.count; i++) {
      let weight = 0;
      for (let k = 0; k < 4; k++) if (hand.has(mesh.skeleton.bones[skinIndex.getComponent(i, k)])) weight += skinWeight.getComponent(i, k);
      if (weight > 0.5) ids.push(i);
    }
    if (!ids.length) return [];
    const map = new Map(ids.map((id, i) => [id, i]));
    const edges: number[] = [], index = mesh.geometry.index;
    for (let i = 0; i < (index?.count ?? skinIndex.count); i += 3) {
      const a = map.get(index ? index.getX(i) : i);
      const b = map.get(index ? index.getX(i + 1) : i + 1);
      const c = map.get(index ? index.getX(i + 2) : i + 2);
      if (a !== undefined && b !== undefined && c !== undefined) edges.push(a, b, b, c, c, a);
    }
    return [{ mesh, ids, edges, points: ids.map(() => new Vector3()) }];
  });
}

export class PalmCookie {
  readonly center = new Vector3();
  readonly rotation = new Quaternion();
  radius = 0;
  private skin: ReturnType<typeof surface> | null = null;
  private route: 'waiting' | 'palm' | 'original' = 'waiting';
  private stable = 0;
  private dt = 0;
  private blend = 0;
  get weight(): number { return this.blend * this.blend * (3 - 2 * this.blend); }

  private retiring = false;
  opacity = 1;

  retire(): void { this.retiring = this.route === 'palm'; }

  advance(dt: number, reach: number): void {
    if (this.retiring) {
      // Fade over the first fifth of the return stroke, even if the frame rate changes.
      const u = Math.min(1, Math.max(0, (reach - .8) / .2));
      this.opacity = Math.min(this.opacity, u * u * (3 - 2 * u));
    }
    this.dt = dt;
  }

  /** A single visible offer. If support never arrives, use the original route by hold.
   * Losing support after that can only move in one direction: back to the original. */
  place(rig: GiveRig, phase: GiveStagePhase): boolean {
    if (phase === 'taken') return true;
    if (this.retiring) {
      if (this.opacity <= .002) return false;
      this.sample(rig);
      return true;
    }
    if (this.route === 'original') {
      this.blend = Math.max(0, this.blend - this.dt / .3);
      return true;
    }
    if (this.sample(rig)) {
      this.stable += this.dt;
      if (this.stable >= .08) { this.route = 'palm'; this.blend = Math.min(1, this.blend + this.dt / .25); }
    } else {
      this.stable = 0;
      if (this.route === 'palm') this.route = 'original';
    }
    if (this.route === 'waiting' && phase === 'hold') this.route = 'original';
    return true;
  }

  private sample(rig: GiveRig): boolean {
    const { wrist, indexRoot, littleRoot, side } = rig;
    if (!wrist || !indexRoot || !littleRoot) return false;
    const bones = rig.owner.skeleton.bones;
    if (!limbChain(bones, wrist, indexRoot) || !limbChain(bones, wrist, littleRoot)) return false;
    const a = indexRoot.getWorldPosition(new Vector3()), b = littleRoot.getWorldPosition(new Vector3());
    const w = wrist.getWorldPosition(new Vector3()), along = a.clone().lerp(b, .5).sub(w);
    const length = along.length(), across = a.clone().sub(b);
    if (!(length > 1e-6 && across.length() > .15 * length)) return false;
    along.normalize();
    const normal = across.clone().cross(along).normalize().multiplyScalar(side === 'right' ? 1 : -1);
    const q = rig.chest.getWorldQuaternion(new Quaternion());
    if (!Number.isFinite(length) || normal.dot(rig.up.clone().applyQuaternion(q)) < .65 || along.dot(rig.fwd.clone().applyQuaternion(q)) < .6) return false;
    const right = normal.clone().cross(along).normalize();
    const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, normal, along));
    const radius = .52 * length;
    // Favour the fingers over the wrist: a cuff can also have wrist weights.
    const center = w.clone().addScaledVector(along, length * 1.32).addScaledVector(across, -.12);
    this.skin ??= surface(rig.owner, wrist, side);
    // Approximate the 24-sided bottom by its circumcircle. A finger can rise across
    // the edge even when the tip itself lies outside the cookie.
    const r2 = (.96 * radius) ** 2;
    const inv = rotation.clone().invert();
    let top = -Infinity;
    for (const { mesh, ids, edges, points } of this.skin) {
      for (let i = 0; i < ids.length; i++) {
        const p = mesh.getVertexPosition(ids[i], points[i]).applyMatrix4(mesh.matrixWorld).sub(center).applyQuaternion(inv);
        if (p.x * p.x + p.z * p.z <= r2 && p.y > top) top = p.y;
      }
      for (let i = 0; i < edges.length; i += 2) {
        const a = points[edges[i]], b = points[edges[i + 1]];
        if (a.y <= top && b.y <= top) continue;
        const x = b.x - a.x, z = b.z - a.z, len = x * x + z * z;
        if (!len) continue;
        const dot = a.x * x + a.z * z, disc = dot * dot - len * (a.x * a.x + a.z * a.z - r2);
        if (disc < 0) continue;
        const t = (-dot + (b.y > a.y ? 1 : -1) * Math.sqrt(disc)) / len;
        if (t >= 0 && t <= 1) top = Math.max(top, a.y + t * (b.y - a.y));
      }
    }
    if (!Number.isFinite(top) || Math.abs(top) > length * .55) return false;
    this.center.copy(center).addScaledVector(normal, top + .16 * radius);
    this.rotation.copy(rotation); this.radius = radius;
    return true;
  }
}
