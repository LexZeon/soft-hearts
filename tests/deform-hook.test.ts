/**
 * The one material hook (src/stage/deform/material-hook.ts) and the soft layer's stage in it (deform-shader.ts), next to the jelly's:
 *  - the jelly alone compiles byte for byte what it compiled before the soft layer existed, under the same cache key;
 *  - both on, in whichever order they came and go: skinning, the base, the jelly, the tools, the one limit; nothing lost when either leaves;
 *  - everything off: hook and key exactly as the material had them;
 *  - values never reach the key or the text (no recompile); MToon and MMD shaders both take it; painted layers stay on the skin.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { MeshBasicMaterial, MeshToonMaterial, ShaderLib, Vector3, type Material } from 'three';
import { MToonMaterial } from '@pixiv/three-vrm-materials-mtoon';
import { MMDToonShader } from 'three/examples/jsm/shaders/MMDToonShader.js';
import { JELLY_BODY, JELLY_PARTS_BODY, JellyMaterialPatch, createJellyUniforms, injectJelly } from '../src/stage/jelly/soft-shader';
import { DeformMaterialPatch, deformKey, injectDeform } from '../src/stage/deform/deform-shader';
import { materialStages } from '../src/stage/deform/material-hook';
import type { DeformTool } from '../src/stage/deform/tool';
import { PinchTool } from '../src/stage/deform/grab/pinch-tool';
import { deformModel } from './helpers/deform-model';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
type Shader = Parameters<Material['onBeforeCompile']>[0];
const compile = (material: Material, vertexShader = ShaderLib.phong.vertexShader) => {
  const shader = { vertexShader, fragmentShader: 'void main() {}', uniforms: {} } as unknown as Shader;
  material.onBeforeCompile(shader, null as never);
  return shader;
};
const tools = (): DeformTool[] => [PinchTool.make(deformModel().context)!];
const uniforms = { shDeformCap: { value: 1 } };

test('the jelly alone: the text and the key are byte for byte what they were before the soft layer', () => {
  // Recorded on f69f69be7, before src/stage/deform/ existed (2026-12-25: the hook hands over which form it is, and three's own key is the
  // hook's text; 2026-12-28: it asks first whether the card has room; the shader text, which is what is drawn, is the recorded one).
  const plain = new MeshBasicMaterial(), own = new MeshToonMaterial();
  own.customProgramCacheKey = () => 'own';
  const patch = new JellyMaterialPatch(createJellyUniforms());
  patch.ensure([plain, own]);
  assert.equal(plain.customProgramCacheKey(), 'function(shader,renderer){previousHook.call(this,shader,renderer);if(!state.live)return;const changed=fitted(this,shader,renderer,"the jelly",injectJelly(shader.vertexShader,form));if(changed===null){self.unsupported++;return}Object.assign(shader.uniforms,uniforms);shader.vertexShader=changed}:soft-hearts-jelly-v1');
  assert.equal(own.customProgramCacheKey(), 'own:soft-hearts-jelly-v1');
  assert.equal(sha(compile(plain).vertexShader), 'f781daad0896a6e0f5b69a314ad512965e7a09e2715fee50968d9487e4988223');
  assert.equal(sha(injectJelly('#include <common>\n#include <skinning_vertex>\n')!), 'bd2beab4214057d630b8bfcd80210936723a0f18c7b49dba7f4acbb13b4ddb9d');
  patch.unpatch();
});

for (const [form, body, name] of [['mesh', JELLY_BODY, 'v1'], ['parts', JELLY_PARTS_BODY, 'v1-parts']] as const) test(`both on (the jelly's ${form} form): skinning, the base, the jelly untouched, the tools, the limit, the projection; the same whichever came first`, () => {
  const texts: string[] = [], keys: string[] = [];
  for (const order of ['jelly first', 'soft layer first']) {
    const material = new MeshToonMaterial(), jelly = new JellyMaterialPatch(createJellyUniforms(), form), soft = new DeformMaterialPatch(tools(), uniforms);
    if (order === 'jelly first') { jelly.ensure(material); soft.ensure(material); } else { soft.ensure(material); jelly.ensure(material); }
    assert.equal(materialStages(material), 2);
    const shader = compile(material), text = shader.vertexShader;
    const at = (part: string) => { const i = text.indexOf(part); assert.ok(i >= 0, `${order}: ${part} is in the text`); return i; };
    assert.ok(text.includes(body), 'the jelly moves as it does alone');
    const places = [at('#include <skinning_vertex>'), at('vec3 shDeformBase = transformed;'), at('vec3 shJellyMove'), at('vec3 shDeformSum = '), at('shDeformGrabMove[0] * shDeformGrab[0]'), at('tanh('), at('#include <project_vertex>')];
    assert.deepEqual(places, [...places].sort((a, b) => a - b), order);
    assert.match(text, /if \(shDeformLength > shDeformCap\.x\) \{\s+float shDeformRoom = max\(shDeformCap\.y - shDeformCap\.x, 1e-6\);\s+shDeformSum \*= \(shDeformCap\.x \+ shDeformRoom \* tanh/, 'the one limit on the sum');
    assert.ok('shJellyOffset' in shader.uniforms && 'shDeformCap' in shader.uniforms);
    texts.push(text); keys.push(material.customProgramCacheKey());
    soft.unpatch(); jelly.unpatch();
  }
  assert.equal(texts[0], texts[1]); assert.equal(keys[0], keys[1]);
  assert.ok(keys[0].endsWith(`:soft-hearts-jelly-${name}:soft-hearts-deform-v1-grab`));
});

test('the jelly on a model of many meshes: the move is in the world, averaged where regions meet', () => {
  const text = injectJelly(ShaderLib.phong.vertexShader, 'parts')!;
  assert.match(text, /transformed \+= inverse\(mat3\(modelMatrix\)\) \* \(shJellySum > 1\.0 \? shJellyMove \/ shJellySum : shJellyMove\);/);
  assert.doesNotMatch(text, /shJellyRegion|shJellyCenter/, 'nothing in a mesh\'s own space');
});

test('either leaves first: the other stays exactly as it is alone; both gone: the material as it was', () => {
  for (const leaves of ['jelly', 'soft'] as const) for (const ownHook of [false, true]) {
    const material = new MeshToonMaterial(), before = { hook: material.onBeforeCompile, key: material.customProgramCacheKey };
    if (ownHook) { before.hook = material.onBeforeCompile = shader => { shader.fragmentShader = 'own'; }; before.key = material.customProgramCacheKey = () => 'own'; }
    const alone = ownHook ? new MeshToonMaterial() : new MeshToonMaterial();
    if (ownHook) { alone.onBeforeCompile = before.hook; alone.customProgramCacheKey = before.key; }
    const jelly = new JellyMaterialPatch(createJellyUniforms()), soft = new DeformMaterialPatch(tools(), uniforms);
    jelly.ensure(material); soft.ensure(material);
    const captured = material.onBeforeCompile, capturedKey = material.customProgramCacheKey; // a blush copy keeps these
    const version = material.version;
    (leaves === 'jelly' ? jelly : soft).unpatch();
    assert.ok(material.version > version, 'three is asked for the program that belongs to it now');
    const left = leaves === 'jelly' ? new DeformMaterialPatch(tools(), uniforms) : new JellyMaterialPatch(createJellyUniforms());
    left.ensure(alone);
    assert.equal(compile(material).vertexShader, compile(alone).vertexShader, `${leaves} left`);
    assert.equal(material.customProgramCacheKey(), alone.customProgramCacheKey());
    (leaves === 'jelly' ? soft : jelly).unpatch();
    assert.equal(Object.hasOwn(material, 'onBeforeCompile'), ownHook); assert.equal(Object.hasOwn(material, 'customProgramCacheKey'), ownHook);
    assert.equal(material.onBeforeCompile, before.hook); assert.equal(material.customProgramCacheKey, before.key);
    assert.equal(materialStages(material), 0);
    assert.equal(compile(material).vertexShader, ShaderLib.phong.vertexShader);
    const stale = { vertexShader: ShaderLib.phong.vertexShader, fragmentShader: '', uniforms: {} } as unknown as Shader;
    captured.call(material, stale, null as never);
    assert.equal(stale.vertexShader, ShaderLib.phong.vertexShader, 'a wrapper someone captured injects nothing any more');
    assert.equal(/soft-hearts/.test(capturedKey.call(material)), false);
  }
});

test('only values change: the key and the text name the tools, never a number; the uniforms are the same objects for every compile', () => {
  const model = deformModel(), tool = PinchTool.make(model.context)!, patch = new DeformMaterialPatch([tool], tool.uniforms);
  const material = new MeshToonMaterial(); patch.ensure(material);
  const key = material.customProgramCacheKey(), first = compile(material), version = material.version;
  tool.uniforms.shDeformGrabMove.value[0] = new Vector3(9, 9, 9); patch.ensure(material);
  assert.equal(material.customProgramCacheKey(), key); assert.equal(material.version, version, 'nothing asked three to compile again');
  const second = compile(material);
  assert.equal(second.vertexShader, first.vertexShader);
  assert.equal(second.uniforms.shDeformGrabMove, first.uniforms.shDeformGrabMove);
  assert.equal(deformKey([tool]), ':soft-hearts-deform-v1-grab');
  patch.unpatch();
});

test('MMD and MToon shaders take it, the outline pass reads the moved position; a shader without the places is left alone', () => {
  for (const [name, text] of [['MMD', MMDToonShader.vertexShader], ['MToon', new MToonMaterial().vertexShader]] as const) {
    const out = injectDeform(text, tools())!;
    assert.ok(out, name);
    assert.ok(out.indexOf('transformed = shDeformBase') < out.indexOf('#include <project_vertex>'), name);
    assert.equal(injectDeform(out, tools()), out, `${name}: idempotent`);
  }
  const mtoon = injectDeform(new MToonMaterial({ isOutline: true } as never).vertexShader, tools())!;
  assert.ok(mtoon.indexOf('outlineOffset + transformed') > mtoon.indexOf('transformed = shDeformBase'), 'the outline is drawn from the moved skin');
  for (const text of [MMDToonShader.vertexShader, mtoon]) {
    const out = injectDeform(text, tools())!, last = Math.max(...[...out.matchAll(/gl_Position = /g)].map(m => m.index!), out.indexOf('#include <project_vertex>'));
    assert.ok(out.indexOf('gl_Position.z = (projectionMatrix[2][2]') > last, 'what is pulled is counted as farther, after every gl_Position (the outline\'s too): it stays behind the side locks');
    assert.ok(out.includes('if (shDeformBack > 0.0 || shDeformKeep > 0.0)'), 'and only what is pulled');
  }
  assert.equal(injectDeform('void main() {}', tools()), null);
  const patch = new DeformMaterialPatch(tools(), uniforms), material = new MeshBasicMaterial(); patch.ensure(material);
  assert.equal(compile(material, 'void main() {}').vertexShader, 'void main() {}'); assert.equal(patch.unsupported, 1);
  patch.unpatch();
});

test('painted on the skin: what the blush and the tears read is where the vertex was, with and without a copy that already calls the hook', () => {
  const line = 'vShBlushHead = (shBlushMeshToHead * vec4(transformed, 1.0)).xyz;', painted = ShaderLib.phong.vertexShader.replace('#include <displacementmap_vertex>', `#include <displacementmap_vertex>\n${line}`);
  const moved = line.replace('transformed', 'shDeformBase');
  const out = injectDeform(painted, tools())!;
  assert.ok(out.includes(moved) && !out.includes(line));
  assert.ok(out.indexOf('vec3 shDeformBase') < out.indexOf(moved));
  const again = injectDeform(injectDeform(ShaderLib.phong.vertexShader, tools())!.replace('#include <displacementmap_vertex>', `#include <displacementmap_vertex>\n${line}`), tools())!;
  assert.ok(again.includes(moved) && again.split('vec3 shDeformBase').length === 2);
});
