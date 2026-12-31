/**
 * The soft layer's shader stage (I-238 + I-256). Order inside the vertex shader, fixed here:
 *   skinning → remember where it ended (`shDeformBase`) → the jelly's own move (unchanged text, when it is on) → the tools that move by
 *   themselves, under their own limit → the tools a hand holds → the one soft limit on the sum → projection
 *   (MToon's outline pass reads the same `transformed`, so the outline goes with the skin) → what a hand pulled, counted as farther away.
 * Painted layers that remember where a pixel is on her face (the blush, the tears: a varying from `transformed`) read `shDeformBase` instead,
 * so a painted cheek is carried along with the skin and does not slide over it.
 *
 * One stage of the material's hook (material-hook.ts); off puts the hook and the key back exactly. Only values change after that: the key
 * names the installed tools, never a number.
 */
import type { IUniform, Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';
import { fitted } from './attribute-room';
import { giveUniforms } from './layer-uniforms';
import { STAGE_ORDER, addMaterialStage, removeMaterialStage, type MaterialStage } from './material-hook';
import { JELLY_BODIES } from '../jelly/soft-shader';
import type { DeformTool } from './tool';

const MARK = '/* soft-hearts deform v1 */';
const GLSL_TYPE = { 1: 'float', 2: 'vec2', 3: 'vec3', 4: 'vec4' } as const;
const SKINNING = '#include <skinning_vertex>', COMMON = '#include <common>', WORLDPOS = '#include <worldpos_vertex>';
/**
 * What a hand has pulled is drawn where it is but counted as this much farther from the camera (a multiple of how far it was pulled): skin
 * pulled out past a side lock stays behind it, whichever side you look from. At the end of main, so MToon's outline pass has it too.
 */
const BEHIND = 0.5;
/** What a hand pushes into her ('before') is drawn where it is but counted no farther than it was: what lies under it does not come through. */
const DEPTH = `
if (shDeformBack > 0.0 || shDeformKeep > 0.0) {
  float shDeformZ = (modelViewMatrix * vec4(transformed, 1.0)).z - ${BEHIND.toFixed(2)} * shDeformBack + shDeformKeep;
  gl_Position.z = (projectionMatrix[2][2] * shDeformZ + projectionMatrix[3][2]) / -shDeformZ * gl_Position.w;
}
`;
/** A painted layer's line: `vSomething = (someMatrix * vec4(transformed, 1.0)).xyz` (procedural-blush.ts, procedural-tears.ts). */
const PAINTED = /(\bv\w+ = \(\w+ \* vec4\()transformed(, 1\.0\)\))/g;

export type DeformUniforms = Record<string, IUniform>;
/** The limits' uniform (world units): x the total's knee, y its limit, z the limit of the tools that move by themselves. */
export const CAP_UNIFORM = 'shDeformCap';
/** The limit of the tools she acts with on purpose (world units); the 'always' tier's is CAP_UNIFORM.z. */
export const ACTED_UNIFORM = 'shDeformActed';

/** One tier's tools: their own sum, held to a limit of its own (the 'always' ones), added to the total. */
const tierBody = (tools: readonly DeformTool[], tier: DeformTool['tier']): string => {
  const own = tools.filter(tool => tool.tier === tier);
  if (!own.length) return '';
  const block = (tool: DeformTool) => `    {\n${tool.body}\n    }`, behind = own.filter(tool => tool.depth === 'behind'), rest = own.filter(tool => tool.depth !== 'behind');
  const capped = (limit: string) => `    float shDeformOwn = length(shDeformMove);
    if (shDeformOwn > 0.0) shDeformMove *= ${limit} * tanh(shDeformOwn / ${limit}) / shDeformOwn;
`;
  const limit = tier === 'always' ? capped(`${CAP_UNIFORM}.z`) : tier === 'acted' ? capped(ACTED_UNIFORM) : '';
  return `  {
    vec3 shDeformMove = vec3(0.0);
${behind.length ? `${behind.map(block).join('\n')}\n    shDeformBack += length(shDeformMove);\n` : ''}${rest.map(tool => tool.depth === 'before'
    ? `    vec3 shDeformWas${tool.name} = shDeformMove;\n${block(tool)}\n    shDeformKeep += max(0.0, -(viewMatrix * vec4(shDeformMove - shDeformWas${tool.name}, 0.0)).z);` : block(tool)).join('\n')}
${limit}    shDeformSum += shDeformMove;
  }
`;
};

export const deformKey = (tools: readonly DeformTool[]): string => `:soft-hearts-deform-v1-${tools.map(tool => tool.name).join('+')}`;

/** The source change alone (tests read it): null when the shader lacks the places it needs. */
export function injectDeform(vertexShader: string, tools: readonly DeformTool[]): string | null {
  if (vertexShader.includes(MARK)) return vertexShader.replace(PAINTED, "$1shDeformBase$2"); // a copy that already calls a patched hook
  if (!vertexShader.includes(SKINNING) || !vertexShader.includes(COMMON)) return null;
  const declare = `${MARK}
uniform vec3 ${CAP_UNIFORM};
uniform float ${ACTED_UNIFORM};
${tools.map(tool => `attribute ${GLSL_TYPE[tool.attribute.size]} ${tool.attribute.name};\n${tool.declare}`).join('\n')}
`;
  const base = '\nvec3 shDeformBase = transformed;\nfloat shDeformBack = 0.0;\nfloat shDeformKeep = 0.0;';
  const moves = `
{
  mat3 shDeformToWorld = mat3(modelMatrix);
  vec3 shDeformSum = shDeformToWorld * (transformed - shDeformBase);
${tierBody(tools, 'always')}${tierBody(tools, 'acted')}${tierBody(tools, 'held')}  float shDeformLength = length(shDeformSum);
  if (shDeformLength > ${CAP_UNIFORM}.x) {
    float shDeformRoom = max(${CAP_UNIFORM}.y - ${CAP_UNIFORM}.x, 1e-6);
    shDeformSum *= (${CAP_UNIFORM}.x + shDeformRoom * tanh((shDeformLength - ${CAP_UNIFORM}.x) / shDeformRoom)) / shDeformLength;
  }
  if (shDeformLength > 0.0) transformed = shDeformBase + inverse(shDeformToWorld) * shDeformSum;
}
`;
  const out = vertexShader.replace(COMMON, () => `${COMMON}\n${declare}`).replace(PAINTED, '$1shDeformBase$2').replace(WORLDPOS, () => `${DEPTH}${WORLDPOS}`);
  // The jelly's body follows skinning when it is on: the base goes before it, the tools after it.
  const jelly = JELLY_BODIES.find(body => out.includes(`${SKINNING}\n${body}`));
  return jelly ? out.replace(`${SKINNING}\n${jelly}`, () => `${SKINNING}${base}\n${jelly}${moves}`)
    : out.replace(SKINNING, () => `${SKINNING}${base}${moves}`);
}

/** The same limit in JS (tests; anything that wants to know what the shader shows). */
export function softCap(length: number, knee: number, limit: number): number {
  if (length <= knee) return length;
  const room = Math.max(limit - knee, 1e-6);
  return knee + room * Math.tanh((length - knee) / room);
}

export class DeformMaterialPatch {
  private readonly patched: { material: Material; stage: MaterialStage }[] = [];
  private readonly seen = new WeakSet<Material>();
  /** Shared by every wrapper; false after unpatch(), so a wrapper someone captured meanwhile (a blush or tears copy) does nothing. */
  private readonly state = { live: true };
  unsupported = 0;

  constructor(private readonly tools: readonly DeformTool[], private readonly uniforms: DeformUniforms) {}

  get count(): number { return this.patched.length; }

  ensure(material: Material | null | undefined): void {
    if (!this.state.live || !material || this.seen.has(material)) return;
    this.seen.add(material);
    const { state, tools, uniforms } = this, suffix = deformKey(tools), self = this;
    const stage: MaterialStage = {
      order: STAGE_ORDER.deform,
      hook: previousHook => function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
        previousHook.call(this, shader, renderer);
        if (!state.live) return;
        const changed = fitted(this, shader, renderer, 'the soft layer', injectDeform(shader.vertexShader, tools));
        if (changed === null) { self.unsupported++; return; }
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = changed;
      },
      key: previousKey => function (this: Material) {
        const base = previousKey.call(this); if (state.live) giveUniforms(this, uniforms);
        return state.live ? `${base}${suffix}` : base;
      },
    };
    this.patched.push({ material, stage });
    addMaterialStage(material, stage);
  }

  /** Every material back exactly as it was (under the jelly when that is still on). */
  unpatch(): void {
    this.state.live = false;
    for (const { material, stage } of this.patched) removeMaterialStage(material, stage);
    this.patched.length = 0;
  }
}
