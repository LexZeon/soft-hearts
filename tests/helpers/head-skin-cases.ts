// Hair and pieces laid over a head, for the arm reach's face points (src/unbound/head-skin.ts). Rewritten in the repo's style from Codex
// T-1548 / T-1551 (2026-12-19, research on the bridge, read only): the head's own points and triangles are gathered as measureHead reads them
// (an MMD mesh's vertices with their head weight; a VRM's carried vertices from every part, as measured-arm-head.ts gathers them), then
// pieces are added in a copy and measureHead runs on it. Each anchor is reported by its distance to the head's own face skin (the triangles of
// the face material; every triangle of a synthetic sphere) and how far it moved from the plain head. Millimetres throughout.
import { Bone, BufferGeometry, Float32BufferAttribute, Matrix4, SkinnedMesh, Triangle, Vector3, type Material } from 'three';
import { measureHead, restPosition, type HeadShape } from '../../src/unbound/arm-reach-head';
import { measureArmHead, type ArmHeadSource } from '../../src/unbound/measured-arm-head';
import { MMD_UNIT_M } from '../../shared/unbound/world';

const MM = 0.001 / MMD_UNIT_M; // model units per millimetre

/**
 * What is laid over the head (all bound to the head bone, weight 1), Codex's cases by neutral names:
 *  - chip-out / strip-out / wide-out: beside each cheek, 22–26 mm out (wide: 65 mm across) and 25 mm forward, 4 mm tall (strip: 135 mm up);
 *  - stitched-out: chip-out, each joined to the cheek's own vertex by one triangle;
 *  - chip-front / strip-front: right in front of each cheek, 25 mm forward, 4 mm across, 4 (135) mm up;
 *  - grid-front / grid-wide: strip-front as a fine grid (4 mm cells, 5 mm rows), 4 (24) mm across;
 *  - stitched-near: a 4 × 5 mm piece 7 mm in front of each cheek, joined to its vertex by one triangle;
 *  - chin-chip / chin-strip / chin-stitched: under the chin, 25 mm lower and 20 mm forward, 4 (135) mm up, (joined to the chin's vertex);
 *  - side-chip: a 4 × 4 mm piece far out beside the jaw (125–129 mm out), where the side locks hang;
 *  - mouth-strip (ours, not Codex's): a lock hanging down her middle 20 mm in front of the mouth, 4 mm across, 135 mm up;
 *  - cheek-flush / chin-flush (ours): a 1 mm charm pressed onto the cheek's side (chin's underside), 0.2–1.2 mm out: closer than any lock
 *    floats, so only the size rule (T-1283) keeps it out.
 */
export type Overlay = 'plain' | 'chip-out' | 'strip-out' | 'wide-out' | 'stitched-out' | 'chip-front' | 'strip-front' | 'grid-front' | 'grid-wide'
  | 'stitched-near' | 'chin-chip' | 'chin-strip' | 'chin-stitched' | 'side-chip' | 'mouth-strip' | 'cheek-flush' | 'chin-flush';
export const OVERLAYS: readonly Overlay[] = ['plain', 'chip-out', 'strip-out', 'wide-out', 'stitched-out', 'chip-front', 'strip-front', 'grid-front', 'grid-wide',
  'stitched-near', 'chin-chip', 'chin-strip', 'chin-stitched', 'side-chip', 'mouth-strip', 'cheek-flush', 'chin-flush'];

export interface CaseOptions {
  /** Keep the model's materials and give each added piece its own (as a real model has them); false: one material, as Codex measured. */
  materials?: boolean;
  /** The eye bones measureHead may read: both (default), only her left, none. */
  eyes?: 'both' | 'left' | 'none';
  /** Measure through measured-arm-head.ts (a VRM's path: the pieces as one part, its materials as the geometry's groups) instead of measureHead. */
  measured?: boolean;
}
export interface CaseResult {
  shape: HeadShape;
  /** Cheek left, cheek right, chin, mouth: distance to the face skin, and how far each moved from the plain head (mm). */
  gap: number[]; moved: number[];
  /** How far out the side locks reach (mm, left and right): what the hand keeps outside of. */
  hairSide: [number, number];
}

/** A head to lay things over: its points as measureHead would gather them, its triangles and materials, its face skin. */
export class HeadCase {
  private readonly points: Vector3[] = [];
  private readonly weights: number[] = [];
  private readonly faces: number[] = [];
  private readonly materials: number[] = [];
  private readonly skin: Triangle[] = [];
  private readonly headIndex: number;
  private readonly rest: Vector3;
  readonly plain: HeadShape;

  /** `source`: a VRM's standard body (its head is gathered from the model's own meshes). `face`: the face material's name (none: every triangle). */
  constructor(private readonly mesh: SkinnedMesh, private readonly head: Bone, source: ArmHeadSource | null, face: RegExp | null) {
    mesh.updateMatrixWorld(true);
    this.headIndex = mesh.skeleton.bones.indexOf(head);
    this.rest = restPosition(mesh, head);
    const inverse = mesh.matrixWorld.clone().invert(), headBone = source?.bone('head') ?? head;
    let material = 0;
    for (const part of new Set(source?.meshes ?? [mesh])) {
      const slot = part.skeleton.bones.indexOf(headBone);
      if (slot < 0) continue;
      const g = part.geometry, pos = g.getAttribute('position'), ids = g.getAttribute('skinIndex'), wts = g.getAttribute('skinWeight');
      const local = new Matrix4().multiplyMatrices(inverse, part.matrixWorld), at = new Int32Array(pos.count).fill(-1);
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < ids.itemSize; k++) if (ids.getComponent(i, k) === slot) w = Math.max(w, wts.getComponent(i, k));
        if (source && w <= 0.5) continue;
        const p = source ? part.getVertexPosition(i, new Vector3()).applyMatrix4(local) : new Vector3().fromBufferAttribute(pos, i);
        at[i] = this.points.length; this.points.push(new Vector3(Math.fround(p.x), Math.fround(p.y), Math.fround(p.z))); this.weights.push(w);
      }
      const index = g.getIndex()!, names = ([] as Material[]).concat(part.material);
      for (let t = 0; t + 2 < index.count; t += 3) {
        const a = at[index.getX(t)], b = at[index.getX(t + 1)], c = at[index.getX(t + 2)];
        if (Math.min(a, b, c) < 0 || Math.min(this.weights[a], this.weights[b], this.weights[c]) <= 0.5) continue;
        const group = g.groups.findIndex(o => t >= o.start && t < o.start + o.count), name = names[g.groups[group]?.materialIndex ?? 0]?.name ?? '';
        this.faces.push(a, b, c); this.materials.push(material + Math.max(0, group));
        if (!face || face.test(name)) this.skin.push(new Triangle(this.points[a], this.points[b], this.points[c]));
      }
      material += Math.max(1, g.groups.length);
    }
    this.plain = this.measure('plain').shape;
  }

  /** The head with `overlay` laid over it, measured. */
  measure(overlay: Overlay, options: CaseOptions = {}): CaseResult {
    const points = this.points.slice(), weights = this.weights.slice(), faces = this.faces.slice(), materials = this.materials.slice();
    const rest = this.rest, plain = this.plain as HeadShape | undefined;
    let next = 1000;
    const vertexAt = (p: Vector3) => points.findIndex((v, i) => i < this.points.length && this.weights[i] > 0.5 && v.distanceTo(p.clone().add(rest)) < 1e-6);
    /** A grid `across` × `up` mm in cells of `cell`, its lower middle at `origin` (head-local), optionally joined to `stitch`'s vertex. */
    const piece = (origin: Vector3, across: number, up: number, cell: [number, number], stitch: Vector3 | null = null) => {
      const start = points.length, nx = Math.max(1, Math.round(across / cell[0])), ny = Math.max(1, Math.round(up / cell[1])), material = next++;
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        points.push(origin.clone().add(new Vector3((i / nx - 0.5) * across * MM, (j / ny * up - 2) * MM, 0)).add(rest)); weights.push(1);
        if (i && j) { const k = points.length - 1; faces.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1); materials.push(material, material); }
      }
      if (stitch) { const v = vertexAt(stitch); if (v >= 0) { faces.push(start, start + 1, v); materials.push(material); } }
    };
    if (overlay !== 'plain') {
      const base = plain!;
      const eyes = ['左目', '右目'].map(n => this.mesh.skeleton.bones.find(b => b.name === n)).filter((b): b is Bone => !!b).map(b => restPosition(this.mesh, b).sub(rest));
      const eyeY = eyes.length ? eyes.reduce((s, e) => s + e.y, 0) / eyes.length : base.center.y, eyeZ = eyes.length ? eyes.reduce((s, e) => s + e.z, 0) / eyes.length : base.center.z;
      const y = base.chin.y + (eyeY - base.chin.y) * 0.4975, z = Math.max(eyeZ + 10 * MM, base.cheek.left.z + 25 * MM);
      const cheeks = [base.cheek.left, base.cheek.right] as const;
      if (overlay === 'chip-out' || overlay === 'strip-out' || overlay === 'wide-out' || overlay === 'stitched-out') {
        const across = overlay === 'wide-out' ? 65 : 4, up = overlay === 'strip-out' ? 135 : 4;
        cheeks.forEach((c, k) => { const s = k ? -1 : 1; piece(new Vector3(c.x + s * (26 - across / 2) * MM, y, z), across, up, [across, up], overlay === 'stitched-out' ? c : null); });
      } else if (overlay === 'chip-front' || overlay === 'strip-front') {
        for (const c of cheeks) piece(new Vector3(c.x, c.y, c.z + 25 * MM), 4, overlay === 'strip-front' ? 135 : 4, [4, overlay === 'strip-front' ? 135 : 4]);
      } else if (overlay === 'grid-front' || overlay === 'grid-wide') {
        for (const c of cheeks) piece(new Vector3(c.x, c.y, c.z + 25 * MM), overlay === 'grid-wide' ? 24 : 4, 135, [4, 5]);
      } else if (overlay === 'stitched-near') {
        for (const c of cheeks) piece(new Vector3(c.x, c.y, c.z + 7 * MM), 4, 5, [4, 5], c);
      } else if (overlay === 'chin-chip' || overlay === 'chin-strip' || overlay === 'chin-stitched') {
        const up = overlay === 'chin-strip' ? 135 : 4;
        piece(new Vector3(base.center.x, base.chin.y - 23 * MM, base.chin.z + 20 * MM), 4, up, [4, up], overlay === 'chin-stitched' ? base.chin : null);
      } else if (overlay === 'mouth-strip') {
        piece(new Vector3(base.mouth.x, base.mouth.y, base.mouth.z + 20 * MM), 4, 135, [4, 135]);
      } else if (overlay === 'cheek-flush') {
        cheeks.forEach((c, k) => piece(new Vector3(c.x + (k ? -1 : 1) * 0.7 * MM, c.y + 1.5 * MM, c.z), 1, 1, [1, 1]));
      } else if (overlay === 'chin-flush') {
        piece(new Vector3(base.chin.x, base.chin.y + 0.8 * MM, base.chin.z), 4, 1, [4, 1]);
      } else if (overlay === 'side-chip') {
        piece(new Vector3(127 * MM, y - 45 * MM, eyeZ + 10 * MM), 4, 4, [4, 4]);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(points.flatMap(v => v.toArray()), 3));
    g.setAttribute('skinIndex', new Float32BufferAttribute(weights.map(() => this.headIndex), 1));
    g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 1));
    g.setIndex(faces);
    if (options.materials !== false) for (let k = 0; k < materials.length;) { let end = k; while (end < materials.length && materials[end] === materials[k]) end++; g.addGroup(3 * k, 3 * (end - k), materials[k]); k = end; }
    const eyes = options.eyes ?? 'both';
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    const hidden = (n: string) => (eyes === 'none' && (n === '左目' || n === '右目')) || (eyes === 'left' && n === '右目');
    const skeleton = eyes === 'both' ? this.mesh.skeleton : { bones: this.mesh.skeleton.bones.map(b => (hidden(b.name) ? Object.assign(new Bone(), { name: '' }) : b)), boneInverses: this.mesh.skeleton.boneInverses };
    const shape = options.measured ? this.throughParts(g, hidden) : measureHead({ geometry: g, skeleton } as SkinnedMesh, this.head)!;
    g.dispose();
    const anchors = (s: HeadShape) => [s.cheek.left, s.cheek.right, s.chin, s.mouth];
    const near = new Vector3();
    const gap = anchors(shape).map(p => {
      const at = p.clone().add(rest);
      let best = Infinity;
      for (const t of this.skin) best = Math.min(best, at.distanceToSquared(t.closestPointToPoint(at, near)));
      return Math.sqrt(best) / MM;
    });
    const moved = plain ? anchors(shape).map((p, i) => p.distanceTo(anchors(plain)[i]) / MM) : [0, 0, 0, 0];
    return { shape, gap, moved, hairSide: [shape.hairSide.left / MM, shape.hairSide.right / MM] };
  }

  /** `g` as a VRM part bound to this skeleton at rest, measured as measured-arm-head.ts measures a VRM's head. */
  private throughParts(g: BufferGeometry, hidden: (name: string) => boolean): HeadShape {
    const count = g.getAttribute('position').count, weights = g.getAttribute('skinWeight');
    g.setAttribute('skinIndex', new Float32BufferAttribute(Array.from({ length: count }, () => [this.headIndex, 0, 0, 0]).flat(), 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, (_, i) => [weights.getX(i), 0, 0, 0]).flat(), 4));
    g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: count }, () => [0, 0, 1]).flat(), 3));
    const part = new SkinnedMesh(g);
    part.matrixWorld.copy(this.mesh.matrixWorld); part.matrixAutoUpdate = false; part.matrixWorldAutoUpdate = false;
    part.bind(this.mesh.skeleton, this.mesh.bindMatrix); this.mesh.skeleton.update();
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    const named = (n: string) => (hidden(n) ? null : this.mesh.skeleton.bones.find(b => b.name === n) ?? null);
    const shape = measureArmHead(this.mesh, this.head, { meshes: [part], bone: slot => (slot === 'head' ? this.head : named(slot === 'eyeLeft' ? '左目' : '右目')) });
    if (!shape) throw new Error('measured-arm-head measured nothing');
    return shape;
  }
}
