/**
 * The orange on her lids (docs/claude/2026-12-30-eyelid-colour.md): many faces (VRoid's among them) paint the open eye's fold as a faint,
 * warm wash on a see-through sheet with the lashes (the eyeline). The lid morph carries that sheet down, and the wash that read as a fold
 * above an open eye lands on the closed lid as an orange smear. A real fold smooths out as the lid closes, so the wash fades with the lid:
 * only texels that are see-through AND warm AND light AND pale (a shade of skin, not a coloured stripe of make-up or a coloured
 * lash), only on vertices a lid morph moves. It is gone by the time the lid is 0.4 closed:
 * what the owner sees is the lid on its way down, and a fade as slow as the lid left most of it there. Lashes and lines (solid or dark)
 * and the face's own skin (solid) never change. Her resting smile holds the smile-eyes morph at a little on wide-open eyes, so that
 * one fades only for a clear smile. An open eye is drawn exactly as before, and no file is touched: a vertex attribute and a few
 * shader lines in memory. Found from colour, never from a model's or a material's name.
 */
import { BufferAttribute, SRGBColorSpace, Vector4, type Material, type Mesh, type Texture } from 'three';
import type { BlinkBind } from './lid-closing';

/** The lid morphs that fold her lids, in the order of the attribute's four parts. */
export const WASH_SLOTS = ['blink', 'blinkLeft', 'blinkRight', 'smileEyes'] as const;
export type WashSlot = (typeof WASH_SLOTS)[number];

/** [from, to] of each ramp. light, warm, solid (alpha): on the texel as painted (sRGB, 0..1); closing: how far a blink or wink is in;
 *  smiling: how far the smile eyes are. */
export const WASH = { light: [0.3, 0.5], warm: [0.02, 0.08], solid: [0.92, 0.98], vivid: [0.32, 0.42], closing: [0.05, 0.4], smiling: [0.4, 0.9], moves: 0.2 } as const;

const ramp = ([from, to]: readonly [number, number], x: number) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
/** How much of a painted texel is fold wash (the shader's rule, for the tests). */
export function washOf(r: number, g: number, b: number, a: number): number {
  const most = Math.max(r, g, b), saturation = most > 0 ? (most - Math.min(r, g, b)) / most : 0;
  return ramp(WASH.light, 0.2126 * r + 0.7152 * g + 0.0722 * b) * ramp(WASH.warm, r - b) * (1 - ramp(WASH.solid, a)) * (1 - ramp(WASH.vivid, saturation));
}

const glsl = (pair: readonly [number, number]) => `${pair[0].toFixed(3)}, ${pair[1].toFixed(3)}`;
const fragment = (srgb: boolean) => `
{
  vec3 shWashColor = ${srgb ? 'pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2))' : 'diffuseColor.rgb'};
  float shWashMost = max(shWashColor.r, max(shWashColor.g, shWashColor.b));
  float shWashVivid = (shWashMost - min(shWashColor.r, min(shWashColor.g, shWashColor.b))) / max(shWashMost, 0.001);
  float shWash = smoothstep(${glsl(WASH.light)}, dot(shWashColor, vec3(0.2126, 0.7152, 0.0722))) * smoothstep(${glsl(WASH.warm)}, shWashColor.r - shWashColor.b)
    * (1.0 - smoothstep(${glsl(WASH.solid)}, diffuseColor.a / max(opacity, 0.001))) * (1.0 - smoothstep(${glsl(WASH.vivid)}, shWashVivid));
  diffuseColor.a *= 1.0 - vShLidWash * shWash;
}
#include <alphatest_fragment>`;

type Drawn = Mesh;
const mapOf = (material: Material): Texture | null => (material as Material & { map?: Texture | null }).map ?? null;

function patch(material: Material, amount: { value: Vector4 }): void {
  // Asked when the shader is built, not when the model is read: an MMD texture is marked sRGB only once its image is in.
  const before = material.onBeforeCompile, key = material.customProgramCacheKey, srgb = () => mapOf(material)?.colorSpace === SRGBColorSpace;
  material.onBeforeCompile = function (this: Material, shader, renderer) {
    before.call(this, shader, renderer);
    // All or nothing: half of these lines would not compile, and a shader that does not compile draws no face.
    if (!['#include <common>', '#include <begin_vertex>'].every(at => shader.vertexShader.includes(at))
      || !['#include <common>', '#include <alphatest_fragment>'].every(at => shader.fragmentShader.includes(at))) return;
    shader.uniforms.shLidAmount = amount;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 shLidMoved;\nuniform vec4 shLidAmount;\nvarying float vShLidWash;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShLidWash = clamp(dot(shLidMoved, shLidAmount), 0.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShLidWash;')
      .replace('#include <alphatest_fragment>', fragment(srgb()));
  };
  // A mesh that shares this material but no lid moves has no attribute: nothing of it fades (the default would be 0,0,0,1).
  const shader = material as Material & { defaultAttributeValues?: Record<string, number[]> };
  if (shader.defaultAttributeValues) shader.defaultAttributeValues.shLidMoved = [0, 0, 0, 0];
  material.customProgramCacheKey = function (this: Material) { return `${key.call(this)}:soft-hearts-lid-wash-v1-${srgb() ? 's' : 'l'}`; };
}

/** Made once per load, after the lids are read (./figure-body.ts). `bindsOf`: the morph targets a slot moves (none: the model has none). */
export function fadeLidWash(bindsOf: (slot: WashSlot) => readonly BlinkBind[]): void {
  const meshes = new Map<Drawn, { index: number; weight: number; part: number }[]>();
  WASH_SLOTS.forEach((slot, part) => {
    for (const bind of bindsOf(slot)) {
      const mesh = bind.mesh as Drawn, list = meshes.get(mesh) ?? [];
      list.push({ index: bind.index, weight: bind.weight, part }); meshes.set(mesh, list);
    }
  });
  // One material often serves several meshes (a VRM 0.x face): patched once, or its shader declares everything twice and draws nothing.
  const amount = { value: new Vector4() }, patched = new Set<Material>();
  for (const [mesh, binds] of meshes) {
    const geometry = mesh.geometry, count = geometry.getAttribute('position')?.count ?? 0;
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter((m): m is Material => !!m && !!mapOf(m));
    if (!count || !materials.length) continue;
    const moved = new Float32Array(count * 4);
    for (const { index, part } of binds) {
      const delta = geometry.morphAttributes.position?.[index];
      if (!delta) continue;
      // Relative targets (glTF) are offsets; absolute ones (MMD) are places.
      const base = geometry.morphTargetsRelative ? null : geometry.getAttribute('position');
      const length = new Float32Array(count); let most = 0;
      for (let v = 0; v < count; v++) {
        length[v] = Math.hypot(delta.getX(v) - (base?.getX(v) ?? 0), delta.getY(v) - (base?.getY(v) ?? 0), delta.getZ(v) - (base?.getZ(v) ?? 0));
        most = Math.max(most, length[v]);
      }
      for (let v = 0; v < count; v++) if (most > 0 && length[v] > most * WASH.moves) moved[v * 4 + part] = 1;
    }
    geometry.setAttribute('shLidMoved', new BufferAttribute(moved, 4));
    for (const material of materials) if (!patched.has(material)) { patched.add(material); patch(material, amount); }
    const before = mesh.onBeforeRender;
    mesh.onBeforeRender = function (...args) {
      before.apply(this, args);
      const parts = [0, 0, 0, 0];
      for (const { index, weight, part } of binds) parts[part] = Math.max(parts[part], (mesh.morphTargetInfluences?.[index] ?? 0) / (weight || 1));
      amount.value.fromArray(parts.map((part, at) => ramp(at === WASH_SLOTS.indexOf('smileEyes') ? WASH.smiling : WASH.closing, part)));
      (args[4] as Material & { uniformsNeedUpdate?: boolean }).uniformsNeedUpdate = true;
    };
  }
}
