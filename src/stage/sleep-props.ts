/**
 * I-078 第 1 步: her pillow and small white desk. Original procedural geometry made here in code (no external asset, nothing
 * read from disk), sized from her own body by sleep-postures.ts (the pillow fills the gap from the floor to her head, the desk
 * top sits under her forearms).
 *
 * "Soft" without a physics solver (第 4 题): the pillow's top surface takes a dent where her head
 * rests; the dent's depth follows the head with a lightly under-damped spring, so when the head lifts or shifts the pillow
 * springs back with a small rebound. Both props fade in and out (opacity), never pop; hidden and their geometry kept while she
 * is awake, disposed with the model.
 */
import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, type Object3D } from 'three';
import { SLEEP_BODY_KNOBS } from '../../shared/behaviors/sleep-body/knobs';
import type { Block } from './sleep-styles';
import { restHairOn, type HairSurface } from './vrm-spring/hair-rest';

const PILLOW_GRID = 22;

/** A puffy pillow: top and bottom surfaces meeting at a seam, `width` × `depth`, `height` at the middle, its base at y = 0. */
export function pillowGeometry(width: number, depth: number, height: number): BufferGeometry {
  const n = PILLOW_GRID, side = (n + 1) * (n + 1), positions = new Float32Array(side * 2 * 3), indices: number[] = [];
  const puff = (u: number, v: number) => Math.pow(Math.max(0, 1 - Math.abs(u) ** 3.2), 0.42) * Math.pow(Math.max(0, 1 - Math.abs(v) ** 3.2), 0.42);
  for (let s = 0; s < 2; s++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const u = i / n * 2 - 1, v = j / n * 2 - 1, f = puff(u, v), at = (s * side + j * (n + 1) + i) * 3;
    positions[at] = u * width / 2 * (1 - 0.06 * f); positions[at + 1] = height * (0.5 + (s === 0 ? 0.5 : -0.5) * f); positions[at + 2] = v * depth / 2 * (1 - 0.06 * f);
  }
  for (let s = 0; s < 2; s++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = s * side + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    if (s === 0) indices.push(a, c, b, b, c, d); else indices.push(a, b, c, b, d, c);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.userData.base = positions.slice();
  return geometry;
}

/**
 * Dent the pillow's top surface at (x, z) (pillow-local) by `depth` with a gaussian of width `radius`; depth 0 restores it.
 * Returns whether anything changed.
 */
export function dentPillow(geometry: BufferGeometry, x: number, z: number, depth: number, radius: number): boolean {
  const base = geometry.userData.base as Float32Array | undefined, attribute = geometry.getAttribute('position') as BufferAttribute | undefined;
  if (!base || !attribute) return false;
  const positions = attribute.array as Float32Array, side = (PILLOW_GRID + 1) * (PILLOW_GRID + 1), r2 = Math.max(1e-6, radius * radius * 2);
  let changed = false;
  for (let k = 0; k < side; k++) {
    const at = k * 3, dx = base[at] - x, dz = base[at + 2] - z;
    const y = base[at + 1] - Math.max(0, depth) * Math.exp(-(dx * dx + dz * dz) / r2);
    if (Math.abs(positions[at + 1] - y) > 1e-6) { positions[at + 1] = y; changed = true; }
  }
  if (changed) { attribute.needsUpdate = true; geometry.computeVertexNormals(); }
  return changed;
}

/** A small white low desk: a slab top and four legs, `width` (her left-right) × `depth`, top at `height`. */
export function deskGeometry(width: number, depth: number, height: number): BufferGeometry[] {
  const top = Math.max(0.05, height * 0.09), leg = Math.max(0.08, Math.min(width, depth) * 0.06);
  const slab = new BoxGeometry(width, top, depth); slab.translate(0, height - top / 2, 0);
  const legs = [-1, 1].flatMap(sx => [-1, 1].map(sz => {
    const g = new BoxGeometry(leg, height - top, leg);
    g.translate(sx * (width / 2 - leg * 1.4), (height - top) / 2, sz * (depth / 2 - leg * 1.4));
    return g;
  }));
  return [slab, ...legs];
}

export interface PropPlan {
  pillow?: { center: { x: number; y: number; z: number }; width: number; depth: number; height: number; yaw: number; sink: number };
  /** `away`: how much farther (her front) it stands before she sits at it. */
  desk?: { center: { x: number; y: number; z: number }; width: number; depth: number; height: number; yaw: number; away?: number };
}
export interface PropFrame {
  /** 0..1 shown. */
  pillow: number;
  desk: number;
  /** 0..1 how much her head presses now (1 = the planned sink), and the contact point's slide (pillow-local x, model units). */
  press: number;
  pressX: number;
}

/** How far the desk still stands off at her progress `p` (0 standing, 1 seated, 2 asleep on it): away until her thighs are down, at her as she leans. */
export function deskAway(p: number, byHand = false): number { // `byHand`: only once her hands are on it, and with them (sleep-desk-way.ts)
  const u = Math.min(1, Math.max(0, byHand ? (p - 1.34) / 0.4 : (p - 0.94) / 0.42));
  return 1 - u * u * u * (u * (u * 6 - 15) + 10);
}

/** Underdamped spring for the dent depth: the pillow rebounds a little when the head leaves (ζ ≈ 0.45). */
class Rebound {
  x = 0; v = 0;
  step(target: number, omega: number, dt: number): number {
    const zeta = 0.45, steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) { const a = omega * omega * (target - this.x) - 2 * zeta * omega * this.v; this.v += a * h; this.x += this.v * h; }
    return this.x;
  }
}

/** The props of one model: built lazily from a plan, faded and dented each frame through `frame`. */
/** What her pillow and her desk are drawn with. */
export const propMaterial = (color: number): MeshLambertMaterial => new MeshLambertMaterial({ color, transparent: true, opacity: 0, depthWrite: true });
export class SleepProps {
  readonly group = new Group();
  private pillow: Mesh | null = null;
  private desk: Group | null = null;
  private pillowAt: NonNullable<PropPlan['pillow']> | null = null;
  private pillowKey = '';
  private deskKey = '';
  private dent = new Rebound();
  private shown = { pillow: 0, desk: 0 };
  private readonly materials: MeshLambertMaterial[] = [];

  private surfaces: HairSurface[] = [];
  private surfaceKey = '';
  private deskAt: NonNullable<PropPlan['desk']> | null = null;
  private deskAway = 0;
  /** A night's own pose (I-308): its props are there, and gone, within a second, always at their own size. */
  quick = false;

  constructor(private readonly parent: Object3D, private readonly sleeper: object | null = null) { this.group.name = 'sleep-props'; parent.add(this.group); }

  /** Place (and re-size) the props for a plan; same plan → nothing rebuilt. */
  place(plan: PropPlan): void {
    const p = plan.pillow;
    this.pillowAt = p ?? null;
    if (p) {
      const key = [p.width, p.depth, p.height].map(v => v.toFixed(3)).join(',');
      if (key !== this.pillowKey) {
        this.pillowKey = key;
        if (this.pillow) { this.group.remove(this.pillow); this.pillow.geometry.dispose(); }
        this.pillow = new Mesh(pillowGeometry(p.width, p.depth, p.height), this.material(0xf2f5fb));
        this.pillow.name = 'sleep-pillow'; this.pillow.renderOrder = 1;
        this.group.add(this.pillow);
      }
      this.pillow!.position.set(p.center.x, p.center.y, p.center.z); this.pillow!.rotation.set(0, p.yaw, 0);
      this.pillow!.userData.sink = p.sink;
    }
    const d = plan.desk;
    if (d) {
      const key = [d.width, d.depth, d.height].map(v => v.toFixed(3)).join(',');
      if (key !== this.deskKey) {
        this.deskKey = key;
        if (this.desk) { this.group.remove(this.desk); this.desk.children.forEach(child => (child as Mesh).geometry.dispose()); }
        this.desk = new Group(); this.desk.name = 'sleep-desk';
        const material = this.material(0xfbfbfa);
        for (const geometry of deskGeometry(d.width, d.depth, d.height)) { const mesh = new Mesh(geometry, material); mesh.renderOrder = 1; this.desk.add(mesh); }
        this.group.add(this.desk);
      }
      this.deskAt = d; this.desk!.rotation.set(0, d.yaw, 0); this.drawUp();
    }
  }

  /** The desk comes up to her once she sits (0: at her; 1: still away) and goes back before she rises. */
  private drawUp(away = this.deskAway): void {
    this.deskAway = away;
    const d = this.deskAt, by = (d?.away ?? 0) * away;
    if (d) this.desk?.position.set(d.center.x + Math.sin(d.yaw) * by, d.center.y, d.center.z + Math.cos(d.yaw) * by);
  }

  private material(color: number): MeshLambertMaterial {
    const material = propMaterial(color);
    this.materials.push(material);
    return material;
  }

  /** One frame: fade toward the wanted visibility (pillow / desk 0..1) and dent the pillow by the head's press. */
  frame(delta: number, want: { pillow: number; desk: number; press: number; pressX: number; pressZ?: number; deskAway?: number }): PropFrame {
    if (want.deskAway !== undefined && want.deskAway !== this.deskAway) this.drawUp(want.deskAway);
    const dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0, k = SLEEP_BODY_KNOBS.props;
    const rate = dt / Math.max(0.05, k.fadeSeconds);
    for (const key of ['pillow', 'desk'] as const) {
      const target = Math.min(1, Math.max(0, want[key]));
      const now = this.shown[key];
      // Smooth (eased) fade: the step shrinks near both ends.
      this.shown[key] = now < target ? Math.min(target, now + rate * (0.25 + Math.sin(Math.PI * Math.min(1, now)) * 1.2))
        : Math.max(target, now - rate * (0.25 + Math.sin(Math.PI * Math.min(1, now)) * 1.2));
    }
    const fade = (object: Object3D | null, shown: number) => { // half there one sees her through it, so not for long; growing and shrinking instead, it was a toy desk
      if (!object) return;
      const u = Math.min(1, Math.max(0, (shown - 0.1) / 0.8)), value = this.quick ? u * u * (3 - 2 * u) : shown;
      object.visible = value > 0.002;
      object.traverse(child => { const m = (child as Mesh).material as MeshLambertMaterial | undefined; if (m && 'opacity' in m) { m.opacity = value; m.transparent = value < 0.999; } });
    };
    fade(this.pillow, this.shown.pillow); fade(this.desk, this.shown.desk);
    this.holdHair();
    const sink = (this.pillow?.userData.sink as number | undefined) ?? 0;
    const depth = this.dent.step(Math.max(0, want.press) * sink, k.rebound, dt);
    if (this.pillow && this.pillow.visible) {
      const r = sink / Math.max(1e-3, k.softness);
      dentPillow(this.pillow.geometry, want.pressX, want.pressZ ?? 0, depth, r * 0.9);
    }
    return { pillow: this.shown.pillow, desk: this.shown.desk, press: sink > 0 ? depth / sink : 0, pressX: want.pressX };
  }

  /** What her hair comes to rest on: the shown desk's top, the shown pillow's, and the floor they stand on. */
  private holdHair(): void {
    if (!this.sleeper) return;
    const shown = [this.desk, this.pillow].filter((object): object is Group | Mesh => !!object?.visible);
    const key = shown.map(object => { object.updateMatrixWorld(true); return object.matrixWorld.elements.map(v => v.toFixed(3)).join(); }).join('|');
    if (key === this.surfaceKey) return;
    this.surfaceKey = key;
    this.surfaces = shown.flatMap(object => {
      const top = (object === this.desk ? object.children[0] : object) as Mesh;
      top.updateMatrixWorld(true); top.geometry.computeBoundingBox();
      const box = top.geometry.boundingBox!, matrix = object.matrixWorld.clone(), floor = object.matrixWorld.clone();
      return [
        { matrix, inverse: matrix.clone().invert(), halfX: (box.max.x - box.min.x) / 2, halfZ: (box.max.z - box.min.z) / 2, top: object === this.desk ? box.max.y : box.max.y * 0.7, solid: object === this.pillow },
        { matrix: floor, inverse: floor.clone().invert(), halfX: Infinity, halfZ: Infinity, top: 0 },
      ];
    });
    restHairOn(this.sleeper, this.surfaces, this.quick);
  }

  /** The props' corners in world space while shown (the stray-pixel sentinel's reach must include them). */
  corners(): { x: number; y: number; z: number }[] {
    const out: { x: number; y: number; z: number }[] = [];
    for (const object of [this.pillow, this.desk]) {
      if (!object?.visible) continue;
      object.updateMatrixWorld(true);
      object.traverse(child => {
        const geometry = (child as Mesh).geometry as BufferGeometry | undefined;
        if (!geometry) return;
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
          const e = child.matrixWorld.elements;
          out.push({ x: e[0] * x + e[4] * y + e[8] * z + e[12], y: e[1] * x + e[5] * y + e[9] * z + e[13], z: e[2] * x + e[6] * y + e[10] * z + e[14] });
        }
      });
    }
    return out;
  }

  /** What of it stands on the floor now, as blocks, and how much each shows (sleep-ground.ts). */
  blocks(): { block: Block; desk: boolean; shown: number }[] {
    const out: { block: Block; desk: boolean; shown: number }[] = [], add = (object: Object3D | null, at: Omit<Block, 'center'> | null | undefined, shown: number, desk: boolean) => { if (object?.visible && at && shown > 0.01) out.push({ block: { ...at, center: object.position }, desk, shown }); };
    add(this.pillow, this.pillowAt, this.shown.pillow, false); add(this.desk, this.deskAt, this.shown.desk, true);
    return out;
  }
  get state() { return { pillow: this.shown.pillow, desk: this.shown.desk, dent: this.dent.x }; }

  dispose(): void {
    this.parent.remove(this.group);
    this.pillow?.geometry.dispose();
    this.desk?.children.forEach(child => (child as Mesh).geometry.dispose());
    for (const m of this.materials) m.dispose();
    this.pillow = this.desk = null;
    if (this.sleeper) restHairOn(this.sleeper, []);
  }
}
