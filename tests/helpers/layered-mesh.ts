/**
 * One small mesh with everything of ours on its material at once, as the app has it (docs/claude/2026-12-28-whole-model.md): the hair pull, the
 * jelly, the soft layer with every tool it has. Materials as the two kinds of file bring them: MMD's, a VRM's MToon, bare or with vertex
 * colours, and a glTF material as a VRM may also have it, with all a file can bring: colours, tangents, two more UV sets. For tests/draw-whole.test.ts (counted) and scripts/dev/whole-model-check.ts (on a real graphics card).
 */
import { MToonMaterial } from '@pixiv/three-vrm-materials-mtoon';
import { Bone, BufferAttribute, DataTexture, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Skeleton, SkinnedMesh, UniformsUtils, Vector3, type Material } from 'three';
import { MMDToonShader } from 'three/examples/jsm/shaders/MMDToonShader.js';
import { DeformMaterialPatch } from '../../src/stage/deform/deform-shader';
import { TOOLS } from '../../src/stage/deform/soft-layer';
import type { DeformTool } from '../../src/stage/deform/tool';
import { HairPullDraw } from '../../src/stage/hair-pull-shader';
import { SKULL_H, SKULL_W } from '../../src/stage/head-shape';
import { JellyMaterialPatch, createJellyUniforms } from '../../src/stage/jelly/soft-shader';

export type FileKind = 'pmx' | 'vrm' | 'vrm, coloured' | 'vrm, every extra';
export const FILE_KINDS: readonly FileKind[] = ['pmx', 'vrm', 'vrm, coloured', 'vrm, every extra'];

const white = (): DataTexture => { const t = new DataTexture(new Uint8Array([255, 255, 255, 255])); t.needsUpdate = true; return t; };
export function materialOf(kind: FileKind, name: string): Material {
  let made: Material;
  if (kind === 'pmx') {
    const own = new ShaderMaterial({ uniforms: UniformsUtils.clone(MMDToonShader.uniforms), vertexShader: MMDToonShader.vertexShader, fragmentShader: MMDToonShader.fragmentShader, lights: true });
    own.uniforms.diffuse.value.setRGB(1, 1, 1); own.uniforms.emissive?.value.setRGB(1, 1, 1); made = own;
  } else if (kind === 'vrm, every extra') {
    const own = new MeshStandardMaterial({ emissive: 0xffffff, vertexColors: true, map: white(), normalMap: white(), emissiveMap: white() }); own.map!.channel = 1; own.emissiveMap!.channel = 2; made = own;
  } else { const own = new MToonMaterial(); own.emissive.setRGB(1, 1, 1); own.vertexColors = kind === 'vrm, coloured'; made = own; }
  made.name = name; return made;
}
/** The soft layer's tools as far as a shader knows them: each one's vertex attribute, and a sum that needs it. */
const tools = (count: number): DeformTool[] => TOOLS.map((kind, i) => ({ name: kind.name, tier: 'held', declare: i ? '' : 'uniform vec3 shDeformTestPush;', uniforms: {}, attribute: { name: `shDeformTest${i}`, size: 4, values: [new Float32Array(count * 4)], version: 1 },
  body: `shDeformMove += shDeformTest${i}.xyz${i ? '' : ' + shDeformTestPush'};` }) as unknown as DeformTool);

/** `push`: what the soft layer's first tool moves all of it by. */
export interface Layered { mesh: SkinnedMesh; material: Material; push: { value: Vector3 }; off(): void }
/** `hair`: it is a hair material (the pull is on it). */
export function layered(kind: FileKind, hair: boolean, on: { jelly?: boolean } = {}): Layered {
  const geometry = new PlaneGeometry(2, 2), count = geometry.attributes.position.count, fill = (name: string, size: number, v: number[]) => geometry.setAttribute(name, new BufferAttribute(Float32Array.from({ length: count * size }, (_, i) => v[i % size]), size));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4), 4)); fill('skinWeight', 4, [1, 0, 0, 0]);
  if (kind === 'vrm, coloured' || kind === 'vrm, every extra') fill('color', 3, [1, 1, 1]);
  if (kind === 'vrm, every extra') { fill('tangent', 4, [1, 0, 0, 1]); fill('uv1', 2, [0.5, 0.5]); fill('uv2', 2, [0.5, 0.5]); }
  const material = materialOf(kind, hair ? '髪' : '肌'), mesh = new SkinnedMesh(geometry, material), bone = new Bone(); // ui-zh-ok: MMD material names
  mesh.add(bone); mesh.bind(new Skeleton([bone])); mesh.frustumCulled = false;
  const form = kind === 'pmx' ? 'mesh' : 'parts', jelly = new JellyMaterialPatch(createJellyUniforms(), form), own = tools(count), push = { value: new Vector3() }, soft = new DeformMaterialPatch(own, { shDeformCap: { value: [1, 2, 0.1] }, shDeformActed: { value: 0.2 }, shDeformTestPush: push } as never);
  const pull = hair ? new HairPullDraw([mesh], new Float32Array(SKULL_W * SKULL_H).fill(1)) : null;
  if (on.jelly ?? true) jelly.ensure(material); soft.ensure(material);
  for (const { attribute } of own) geometry.setAttribute(attribute.name, new BufferAttribute(attribute.values[0]!, attribute.size));
  return { mesh, material, push, off: () => { pull?.dispose(); jelly.unpatch(); soft.unpatch(); } };
}
