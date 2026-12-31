/**
 * A layer's own values stay with a material whichever of its shaders it is drawn with (docs/claude/2026-12-28-whole-model.md).
 *
 * three makes a new set of values for a built-in material (a VRM's plain glTF parts) at every compile, and keeps the last one when the material goes
 * back to a shader it has had: that one may never have heard of the layer. Her body stood still in the shape it had once a touch had come and gone.
 * three asks for the material's key each time just before it takes such a shader up, so a layer that is on says there what is its own.
 */
import type { Material } from 'three';

interface Drawer { properties: { has?(material: Material): boolean; get(material: Material): unknown } }
const drawers: WeakRef<Drawer>[] = [];
/** A renderer that draws her (draw-whole.ts). */
export function knowDrawer(renderer: Drawer): void {
  for (let i = drawers.length - 1; i >= 0; i--) if (!drawers[i].deref()) drawers.splice(i, 1);
  drawers.push(new WeakRef(renderer));
}

/** Called in a layer's key, while the layer is on. A material not drawn yet has no values: its first compile brings them. */
export function giveUniforms(material: Material, uniforms: object): void {
  for (const ref of drawers) {
    const renderer = ref.deref(); if (!renderer?.properties.has?.(material)) continue;
    const { uniforms: now } = renderer.properties.get(material) as { uniforms?: object }; if (now) Object.assign(now, uniforms);
  }
}
