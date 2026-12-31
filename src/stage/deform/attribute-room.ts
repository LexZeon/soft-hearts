/**
 * Room for what our layers add to a material's shader (docs/claude/2026-12-28-whole-model.md).
 *
 * A graphics card gives one draw a fixed number of vertex attributes, sixteen on most. A shader that asks for more is refused as a whole, and that
 * part of her is not drawn at all: on 2026-12-28 a new layer on top of the others took Mumi's hair to seventeen and she stood there bald. The hair
 * pull takes one, the jelly two, the soft layer seven; a model takes five of its own, and a VRM up to five more (vertex colours, tangents, UV sets).
 *
 * So each layer asks here before it goes in: `fitted` gives its shader back when it fits, and null when it does not (the part is then drawn without
 * that layer). In the hook's order, so what is asked first stays: the pull on her hair, the jelly, the soft layer. The limit is the card's own.
 * What it cannot foresee, draw-whole.ts puts right: a material in `plain` takes no layer any more.
 */
import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';

/** What WebGL 2 promises at least (a renderer that does not say: tests). */
export const LEAST_ATTRIBUTES = 16;
const SLOTS: Readonly<Record<string, number>> = { mat2: 2, mat3: 3, mat4: 4 };

/** The attributes a source declares itself, in slots. One inside an #if is left out: MToon has one there that is never compiled, and it would cost her the soft layer. */
export function declaredSlots(vertexShader: string): number {
  let slots = 0, inside = 0;
  for (const [, mark, type, names] of vertexShader.matchAll(/^[ \t]*(?:(#[ \t]*(?:if|endif))|attribute\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]+);)/gm)) {
    if (mark) inside += mark.endsWith('endif') ? -1 : 1;
    else if (!inside) for (const name of names.split(',')) slots += (SLOTS[type] ?? 1) * Number(/\[\s*(\d+)\s*\]/.exec(name)?.[1] ?? 1);
  }
  return slots;
}

/**
 * The ones three puts in front of every shader (WebGLProgram's prefix), by what it is about to compile. Position, normal and the first UV set always:
 * a real card counts what is declared, drawn with or not (whole-model-check.ts, the second UV set only: sixteen in use and `uv` lying idle was refused).
 */
export function ownSlots(shader: object): number {
  const p = shader as Record<string, unknown>;
  return 3 + (p.skinning ? 2 : 0) + (p.vertexColors || p.vertexAlphas || p.instancingColor && !p.instancing ? 1 : 0) + (p.vertexTangents && !p.flatShading ? 1 : 0)
    + (p.vertexUv1s ? 1 : 0) + (p.vertexUv2s ? 1 : 0) + (p.vertexUv3s ? 1 : 0) + (p.instancing ? 4 : 0) + (p.instancing && p.instancingColor ? 1 : 0);
}

const plain = new WeakSet<Material>();
/** From now on none of our layers goes into this material's shader. False: it was so already. */
export function keepPlain(material: Material): boolean { if (plain.has(material)) return false; plain.add(material); return true; }
export const isPlain = (material: Material): boolean => plain.has(material);

const told = new Set<string>();
/** `changed` (a layer's own change of this shader) when the card can take it; else null: that part of her is drawn without the layer. */
export function fitted(material: Material, shader: WebGLProgramParametersWithUniforms, renderer: Pick<WebGLRenderer, 'capabilities'> | null, layer: string, changed: string | null): string | null {
  if (changed === null || isPlain(material)) return null;
  const most = (renderer?.capabilities as { maxAttributes?: number } | undefined)?.maxAttributes ?? LEAST_ATTRIBUTES, needs = ownSlots(shader) + declaredSlots(changed);
  if (needs <= most) return changed;
  const line = `[draw] ${material.name || material.type}: no room for ${layer} (${needs} of ${most} vertex attributes), drawn without it`;
  if (!told.has(line)) { told.add(line); console.warn(line); }
  return null;
}
