/**
 * I-147 全身果冻, layer 3: the vertex-shader part (docs/claude/2026-11-17-whole-body-jelly.md). Our own code, written for this
 * project; the idea (push vertices by a radius and a falloff exponent, bounded) is from JiggleForge (GPL-3.0-only: ideas only, no
 * code or shader copied; ACKNOWLEDGEMENTS.md).
 *
 * Injected right after three's `skinning_vertex` (so `transformed` is the skinned position in mesh space): per vertex up to SLOTS
 * regions, each `offset[r] · mask · (1 - |position - centre[r]| / radius[r])^falloff[r]`, measured on the bind-pose position. When
 * the weights of a vertex's regions add up to more than 1 they are averaged, so no vertex moves further than the largest offset.
 *
 * That is the form for a mesh that is all of her (MMD). A model of many meshes (a VRM, soft-body.ts) takes the second form ('parts'): its
 * meshes may each have a space of their own and share a material, so nothing in a uniform may be in a mesh's space: how far a vertex is from
 * the centre comes with the vertex, the offset is in the world. Two attributes, as the first form (a draw has sixteen, the soft layer takes
 * seven): region + weight / 2 in one, the distances in the other.
 *
 * The patch is one stage of the material's compile hook (src/stage/deform/material-hook.ts owns the hook and the key; the soft layer is the
 * other stage); the jelly alone installs exactly the wrapper below, and unpatch() puts the material's own back exactly. A wrapper
 * captured by someone else meanwhile (the blush and tears layers clone materials and call the original's hook) turns itself
 * transparent once the patch is gone (`live` false), so after "off" no program carries the jelly code.
 */
import { Vector2, Vector3, type Material, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { fitted } from '../deform/attribute-room';
import { giveUniforms } from '../deform/layer-uniforms';
import { STAGE_ORDER, addMaterialStage, removeMaterialStage, type MaterialStage } from '../deform/material-hook';
import { MAX_SOFT_REGIONS, SLOTS } from './soft-regions';

export const JELLY_REGION_ATTRIBUTE = 'shJellyRegion';
export const JELLY_WEIGHT_ATTRIBUTE = 'shJellyWeight';
/** The 'parts' form's: region + weight / 2 per slot (0: none), and how far from that region's centre. */
export const JELLY_PART_ATTRIBUTE = 'shJellyPart';
export const JELLY_FAR_ATTRIBUTE = 'shJellyFar';
export type JellyForm = 'mesh' | 'parts';
const MARK = '/* soft-hearts jelly v1 */';

export interface JellyUniforms {
  shJellyCenter: { value: Vector3[] };
  shJellyOffset: { value: Vector3[] };
  shJellyShape: { value: Vector2[] };
}

export function createJellyUniforms(): JellyUniforms {
  const fill = <T>(make: () => T) => Array.from({ length: MAX_SOFT_REGIONS }, make);
  return { shJellyCenter: { value: fill(() => new Vector3()) }, shJellyOffset: { value: fill(() => new Vector3()) }, shJellyShape: { value: fill(() => new Vector2(1, 1)) } };
}

/**
 * One uniforms object per mesh for its whole life. three keeps a program per cache key on each material and calls onBeforeCompile only
 * when that key has no program yet; the uniforms it binds are the ones that hook handed over THEN. A touch's SoftJelly is dropped when
 * it settles and the next touch builds a new one, so a fresh object per SoftJelly left the material bound to the first touch's values
 * (the second touch changed uniforms nobody read). Every SoftJelly of a mesh uses this one object instead, reset when it starts.
 */
const uniformsOfMesh = new WeakMap<object, JellyUniforms>();
export function jellyUniformsFor(owner: object): JellyUniforms {
  let uniforms = uniformsOfMesh.get(owner);
  if (!uniforms) uniformsOfMesh.set(owner, uniforms = createJellyUniforms());
  for (const offset of uniforms.shJellyOffset.value) offset.set(0, 0, 0);
  for (const shape of uniforms.shJellyShape.value) shape.set(1, 1);
  return uniforms;
}

const DECLARATIONS = `${MARK}
attribute vec3 ${JELLY_REGION_ATTRIBUTE};
attribute vec3 ${JELLY_WEIGHT_ATTRIBUTE};
uniform vec3 shJellyCenter[${MAX_SOFT_REGIONS}];
uniform vec3 shJellyOffset[${MAX_SOFT_REGIONS}];
uniform vec2 shJellyShape[${MAX_SOFT_REGIONS}];
`;
/** The jelly's own move, right after skinning (the soft layer's stage reads where it ends: ../deform/deform-shader.ts). */
export const JELLY_BODY = `
{
  vec3 shJellyMove = vec3(0.0);
  float shJellySum = 0.0;
  for (int i = 0; i < ${SLOTS}; i++) {
    float w = ${JELLY_WEIGHT_ATTRIBUTE}[i];
    if (w > 0.0) {
      int r = int(${JELLY_REGION_ATTRIBUTE}[i] + 0.5);
      vec2 shape = shJellyShape[r];
      float u = clamp(1.0 - distance(position, shJellyCenter[r]) / max(shape.x, 1e-5), 0.0, 1.0);
      float f = u > 0.0 ? w * pow(u, shape.y) : 0.0;
      shJellyMove += shJellyOffset[r] * f;
      shJellySum += f;
    }
  }
  transformed += shJellySum > 1.0 ? shJellyMove / shJellySum : shJellyMove;
}
`;

const PARTS_DECLARATIONS = `${MARK}
attribute vec3 ${JELLY_PART_ATTRIBUTE};
attribute vec3 ${JELLY_FAR_ATTRIBUTE};
uniform vec3 shJellyOffset[${MAX_SOFT_REGIONS}];
uniform vec2 shJellyShape[${MAX_SOFT_REGIONS}];
`;
/** The same move for a model of many meshes: the same falloff and average, the offset in the world. */
export const JELLY_PARTS_BODY = `
{
  vec3 shJellyMove = vec3(0.0);
  float shJellySum = 0.0;
  for (int i = 0; i < ${SLOTS}; i++) {
    float shJellySlot = floor(${JELLY_PART_ATTRIBUTE}[i]);
    float w = (${JELLY_PART_ATTRIBUTE}[i] - shJellySlot) * 2.0;
    if (w > 0.0) {
      int r = int(shJellySlot + 0.5);
      vec2 shape = shJellyShape[r];
      float u = clamp(1.0 - ${JELLY_FAR_ATTRIBUTE}[i] / max(shape.x, 1e-5), 0.0, 1.0);
      float f = u > 0.0 ? w * pow(u, shape.y) : 0.0;
      shJellyMove += shJellyOffset[r] * f;
      shJellySum += f;
    }
  }
  if (shJellySum > 0.0) transformed += inverse(mat3(modelMatrix)) * (shJellySum > 1.0 ? shJellyMove / shJellySum : shJellyMove);
}
`;
/** Every body the jelly may have put after skinning: the soft layer finds its place by them (../deform/deform-shader.ts). */
export const JELLY_BODIES: readonly string[] = [JELLY_BODY, JELLY_PARTS_BODY];
const FORMS: Record<JellyForm, { declare: string; body: string; key: string }> = {
  mesh: { declare: DECLARATIONS, body: JELLY_BODY, key: ':soft-hearts-jelly-v1' },
  parts: { declare: PARTS_DECLARATIONS, body: JELLY_PARTS_BODY, key: ':soft-hearts-jelly-v1-parts' },
};

/** The source change alone (tests read it): null when the shader lacks the hooks it needs. */
export function injectJelly(vertexShader: string, form: JellyForm = 'mesh'): string | null {
  if (vertexShader.includes(MARK)) return vertexShader;
  if (!vertexShader.includes('#include <skinning_vertex>') || !vertexShader.includes('#include <common>')) return null;
  return vertexShader.replace('#include <common>', `#include <common>\n${FORMS[form].declare}`)
    .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${FORMS[form].body}`);
}

interface Patched { material: Material; stage: MaterialStage }

export class JellyMaterialPatch {
  private readonly patched: Patched[] = [];
  private readonly seen = new WeakSet<Material>();
  /** Shared by every wrapper this patch made; false after unpatch(), so a captured wrapper does nothing. */
  private readonly state = { live: true };
  /** Materials whose shader lacked the hooks (no jelly there; nothing else changes). */
  unsupported = 0;

  constructor(private readonly uniforms: JellyUniforms, private readonly form: JellyForm = 'mesh') {}

  /** Patches every material not seen yet (cheap to call each frame: clones made by other layers are picked up). */
  ensure(materials: Material | Material[]): void {
    if (!this.state.live) return;
    for (const material of Array.isArray(materials) ? materials : [materials]) {
      if (!material || this.seen.has(material)) continue;
      this.seen.add(material);
      this.patch(material);
    }
  }

  /** Puts every patched material's own hook and key back; programs rebuild without the jelly code. */
  unpatch(): void {
    this.state.live = false;
    for (const { material, stage } of this.patched) removeMaterialStage(material, stage);
    this.patched.length = 0;
  }

  get count(): number { return this.patched.length; }

  private patch(material: Material): void {
    const { state, uniforms, form } = this, self = this;
    const stage: MaterialStage = {
      order: STAGE_ORDER.jelly,
      hook: previousHook => function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
        previousHook.call(this, shader, renderer);
        if (!state.live) return;
        const changed = fitted(this, shader, renderer, 'the jelly', injectJelly(shader.vertexShader, form));
        if (changed === null) { self.unsupported++; return; }
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = changed;
      },
      key: previousKey => function (this: Material) {
        const base = previousKey.call(this); if (state.live) giveUniforms(this, uniforms);
        return state.live ? `${base}${FORMS[form].key}` : base;
      },
    };
    this.patched.push({ material, stage });
    addMaterialStage(material, stage);
  }
}
