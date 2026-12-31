/**
 * No part of a model disappears because of what we add to it (docs/claude/2026-12-28-whole-model.md), whatever model a person brings and whatever card
 * draws it. A shader the card refuses draws nothing: a head without hair. attribute-room.ts keeps to the limit we know of; this is for all the others.
 *
 * Every renderer that draws her is made through `wholeRenderer`. When a program fails, each material drawn with it takes our layers off (`keepPlain`:
 * they stay off for good), a copy the blush or the tears had put in its place goes back to the original's own shader if it fails even so, and the same
 * frame is drawn once more before anyone sees it. One line in the developer log says which part and why.
 */
import { Material, type Camera, type Mesh, type Object3D, type WebGLRenderer } from 'three';
import { drawOriginal } from '../../foundation/draw-order';
import { isPlain, keepPlain } from './attribute-room';
import { knowDrawer } from './layer-uniforms';
import { ownCacheKey, ownCompileHook, refreshStages, replaceOwn } from './material-hook';

type Programs = { currentProgram?: { program?: unknown }; programs?: Map<string, { program?: unknown }> };
type Drawer = Pick<WebGLRenderer, 'render' | 'debug'> & { properties: { has(material: Material): boolean; get(material: Material): unknown } };
/** Our layers off; still refused without them: the original's shader; then once more. */
const TRIES = 3;
const bare = new WeakSet<Material>();

/** One step back towards the model's own shader. False: there is nothing of ours on it (left). */
export function stepBack(material: Material): boolean {
  if (keepPlain(material)) { refreshStages(material); return true; }
  const original = drawOriginal(material); if (original === material || bare.has(material)) return false;
  bare.add(material); const hook = ownCompileHook(original), key = ownCacheKey(original);
  replaceOwn(material, (shader, renderer) => hook.call(material, shader, renderer), () => `${key.call(original)}:as-the-model-has-it`);
  return true;
}

/** Every material of a scene once. */
function materialsOf(scene: Object3D): Set<Material> {
  const found = new Set<Material>();
  scene.traverse(object => { for (const material of ([] as Material[]).concat((object as Mesh).material ?? [])) if (material instanceof Material) found.add(material); });
  return found;
}

/**
 * The card says no once a program, and three gives the same program to every part with the same shader, then and later: so what was refused is kept,
 * and as long as there is any, whatever is drawn with it is looked for after every frame, each part once a program.
 */
export function wholeRenderer<T extends Drawer>(renderer: T): T {
  const render = renderer.render.bind(renderer), refused = new Map<unknown, string>(), seen = new WeakMap<Material, WeakSet<object>>(), untold = new Set<unknown>();
  knowDrawer(renderer);
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    const why = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].map(line => line?.trim().slice(0, 300)).filter(Boolean).join(' | ');
    refused.set(program, why); untold.add(program);
  };
  /** True: some part of it is to be drawn another way now. */
  const mend = (scene: Object3D): boolean => {
    let again = false;
    for (const material of materialsOf(scene)) {
      const { currentProgram, programs } = renderer.properties.get(material) as Programs, had = seen.get(material) ?? new WeakSet<object>(); seen.set(material, had);
      for (const one of new Set([currentProgram, ...programs?.values() ?? []])) {
        const program = one?.program as object | undefined; if (!program || !refused.has(program) || had.has(program)) continue;
        had.add(program); untold.delete(program); const name = material.name || material.type, without = isPlain(material);
        if (stepBack(material)) { again = true; console.warn(`[draw] ${name}: the graphics card refused its shader; drawn as the model has it, without our layers. ${refused.get(program)}`); }
        else console.error(`[draw] ${name}: the graphics card refused its shader${without ? ' even without our layers' : ''}. ${refused.get(program)}`);
      }
    }
    for (const program of untold) console.error(`[draw] the graphics card refused the shader of something that is not in the scene. ${refused.get(program)}`);
    untold.clear(); return again;
  };
  renderer.render = (scene: Object3D, camera: Camera) => { for (let n = 0; n <= TRIES; n++) { render(scene, camera); if (!refused.size || !mend(scene)) break; } };
  return renderer;
}
