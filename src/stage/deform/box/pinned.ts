/**
 * Tool "box", what is pinned on her without a skin of its own: a hairpin, a brooch, glasses (a plain mesh hung on one of her bones; One's rose).
 * The shader stage moves skinned vertices only, so such a thing would stay behind while the hair under it goes. It is drawn moved by what the
 * box does to the skin nearest to it, as one stiff piece: only while it is drawn (its world matrix is put back right after), so nothing else
 * ever sees it moved, and nothing is written to a bone. Off, its render hooks are exactly what they were.
 */
import { Box3, Vector3, type Bone, type Mesh, type Object3D } from 'three';
import { boneOf } from '../space';
import type { PartSource } from '../parts/types';
import type { BoxField } from './box-field';

/** One thing: where its middle is in its own space, which box's coordinates it is found by, and the weights of the skin under it (made on first use). */
interface Pinned { readonly mesh: Mesh; readonly middle: Vector3; readonly onHead: boolean; weights: readonly [number, number, number, number] | null; readonly move: Vector3 }
/** Farther than this from any skin (head widths) it is not on her. */
const NEAR = 0.6;

/** How the tool says what the box does: world → box coordinates, and the move (world) for a point with these weights. */
export interface PinnedPorts {
  /** The point's place at rest in model space, through that box as it is posed now. */
  rest(world: Vector3, onHead: boolean, out: Vector3): Vector3;
  move(world: Vector3, weights: readonly [number, number, number, number], out: Vector3): Vector3;
}

export class PinnedThings {
  private readonly things: Pinned[] = [];
  private hooks: { mesh: Mesh; before: unknown; after: unknown; own: [boolean, boolean] }[] = [];
  private readonly world = new Vector3();
  private readonly at = new Vector3();

  constructor(private readonly source: PartSource, private readonly field: BoxField) {
    const drawn = new Set<Object3D>(source.meshes.map(entry => entry.mesh)), head = boneOf(source, field.head.bone)?.bone ?? null, ours = new Set<Object3D>();
    for (const entry of source.meshes) for (const bone of entry.mesh.skeleton?.bones ?? []) ours.add(bone);
    source.root.traverse(object => {
      const mesh = object as Mesh & { isMesh?: boolean; isSkinnedMesh?: boolean };
      if (!mesh.isMesh || mesh.isSkinnedMesh || drawn.has(mesh) || !mesh.geometry?.getAttribute('position')) return;
      let hung = false, onHead = false;
      for (let up = mesh.parent; up; up = up.parent) { if ((up as Bone).isBone && ours.has(up)) hung = true; if (up === head) onHead = true; }
      if (!hung) return;
      const box = new Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as never);
      if (!box.isEmpty()) this.things.push({ mesh, middle: box.getCenter(new Vector3()), onHead, weights: null, move: new Vector3() });
    });
  }

  get count(): number { return this.things.length; }
  /** For tests: how far each is drawn from where it is (world). */
  get moves(): readonly Vector3[] { return this.things.map(thing => thing.move); }

  /** After the box's frame: where each goes, and the hooks on. */
  update(ports: PinnedPorts): void {
    for (const thing of this.things) {
      thing.mesh.updateWorldMatrix(true, false);
      this.world.copy(thing.middle).applyMatrix4(thing.mesh.matrixWorld);
      thing.weights ??= this.under(ports.rest(this.world, thing.onHead, this.at));
      ports.move(this.world, thing.weights, thing.move);
    }
    if (this.hooks.length || !this.things.length) return;
    for (const thing of this.things) {
      const { mesh, move } = thing, before = mesh.onBeforeRender, after = mesh.onAfterRender;
      let x = 0, y = 0, z = 0;
      this.hooks.push({ mesh, before, after, own: [Object.hasOwn(mesh, 'onBeforeRender'), Object.hasOwn(mesh, 'onAfterRender')] });
      mesh.onBeforeRender = function (...args) { before.apply(this, args); const e = mesh.matrixWorld.elements; x = e[12]; y = e[13]; z = e[14]; e[12] += move.x; e[13] += move.y; e[14] += move.z; };
      mesh.onAfterRender = function (...args) { const e = mesh.matrixWorld.elements; e[12] = x; e[13] = y; e[14] = z; after.apply(this, args); };
    }
  }

  /** Exactly as they were. */
  release(): void {
    for (const { mesh, before, after, own } of this.hooks) {
      const target = mesh as unknown as Record<string, unknown>;
      if (own[0]) target.onBeforeRender = before; else delete target.onBeforeRender;
      if (own[1]) target.onAfterRender = after; else delete target.onAfterRender;
    }
    this.hooks = [];
    for (const thing of this.things) thing.move.set(0, 0, 0);
  }

  /** The weights of the skin nearest to a rest point (none near: none). */
  private under(rest: Vector3): readonly [number, number, number, number] {
    let best = (NEAR * this.field.width) ** 2, found: readonly [number, number, number, number] = [0, 0, 0, 0];
    this.source.meshes.forEach((mesh, m) => {
      const w = this.field.attribute[m], p = mesh.rest;
      for (let v = 0; v < p.length / 3; v++) {
        const d = (p[v * 3] - rest.x) ** 2 + (p[v * 3 + 1] - rest.y) ** 2 + (p[v * 3 + 2] - rest.z) ** 2;
        if (d < best) { best = d; found = w ? [w[v * 4], w[v * 4 + 1], w[v * 4 + 2], w[v * 4 + 3]] : [0, 0, 0, 0]; }
      }
    });
    return found;
  }
}
