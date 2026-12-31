/**
 * No part of a model disappears because of what we add to it (src/stage/deform/attribute-room.ts, draw-whole.ts; docs/claude/2026-12-28-whole-model.md).
 * Mumi and Gene stood bald in the real app on 2026-12-28: all the layers together asked for more vertex attributes than a graphics card has.
 * The card here is made up: it counts as a real one does, and refuses what is too much for it. scripts/dev/whole-model-check.ts asks a real one.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, Camera, Material, Scene, ShaderLib, type Mesh, type SkinnedMesh, type WebGLRenderer } from 'three';
import { drawOriginal, keepDrawPlace } from '../src/foundation/draw-order';
import { declaredSlots, isPlain, ownSlots } from '../src/stage/deform/attribute-room';
import { wholeRenderer } from '../src/stage/deform/draw-whole';
import { materialStages } from '../src/stage/deform/material-hook';
import { AT, CLOTH_MAP, ClothMap } from '../src/stage/sleep-cloth-map';
import { SettledCloth, injectSettled } from '../src/stage/sleep-ground';
import { JellyMaterialPatch, createJellyUniforms } from '../src/stage/jelly/soft-shader';
import { FILE_KINDS, layered, type FileKind, type Layered } from './helpers/layered-mesh';

type Shader = Parameters<Material['onBeforeCompile']>[0];
const LAYERS = { pull: 'attribute vec4 shHairShare', jelly: 'shJellyMove', soft: 'vec3 shDeformSum' };
const parametersOf = (kind: FileKind) => ({ skinning: true, ...(kind === 'vrm, coloured' ? { vertexColors: true } : kind === 'vrm, every extra' ? { vertexColors: true, vertexTangents: true, vertexUv1s: true, vertexUv2s: true } : {}) });
/** What three does with a material: its hook on its shader, and how many slots come of it. */
function compiled(one: Pick<Layered, 'material'>, kind: FileKind, says: number | null): { text: string; slots: number } {
  const from = kind === 'vrm, every extra' ? ShaderLib.standard : one.material as unknown as { vertexShader: string; fragmentShader: string };
  const shader = { vertexShader: from.vertexShader, fragmentShader: from.fragmentShader, uniforms: {}, ...parametersOf(kind) } as unknown as Shader;
  one.material.onBeforeCompile(shader, (says === null ? null : { capabilities: { maxAttributes: says } }) as never);
  return { text: shader.vertexShader, slots: ownSlots(shader) + declaredSlots(shader.vertexShader) };
}
const quiet = <R>(run: () => R): { value: R; lines: string[] } => {
  const { warn, error } = console, lines: string[] = []; console.warn = console.error = (...all: unknown[]) => { lines.push(all.map(String).join(' ')); };
  try { return { value: run(), lines }; } finally { console.warn = warn; console.error = error; }
};

test('everything of ours on one material at once fits a card of sixteen attributes: hair and skin, a PMX and a VRM', () => {
  for (const kind of FILE_KINDS) for (const hair of [true, false]) {
    const one = layered(kind, hair), { value: { text, slots } } = quiet(() => compiled(one, kind, 16));
    assert.ok(slots <= 16, `${kind}, ${hair ? 'hair' : 'skin'}: ${slots}`); assert.equal(text.includes(LAYERS.pull), hair);
    assert.ok(text.includes(LAYERS.jelly)); if (kind !== 'vrm, every extra') assert.ok(text.includes(LAYERS.soft), `${kind}: nothing is left out of a file as they usually are`);
    assert.equal(declaredSlots('attribute vec4 a, b[2];\n#if X\nattribute vec2 c;\n#endif\nattribute highp mat4 d;'), 7);
    // Her cloth on the floor she sleeps on comes last and takes none: it had two, and that was the seventeenth (sleep-cloth-map.ts).
    assert.equal(declaredSlots(injectSettled(text)!), declaredSlots(text)); assert.equal(declaredSlots(injectSettled(text, true)!), declaredSlots(text) + 1, 'one, only where meshes share a material');
    one.off();
  }
});

test('her cloth\'s numbers are found again by the number of the point, whichever mesh it is of; only meshes that share a material get an attribute', () => {
  const point = (count: number, from: number, size: number) => new BufferAttribute(Float32Array.from({ length: count * size }, (_, i) => from + i), size), own = new Material(), both = new Material();
  const parts = [own, both, both].map((material, m) => ({ mesh: { material, geometry: new BufferGeometry() } as unknown as SkinnedMesh, hem: point(700, 10_000 * (m + 1), 4), ...(m === 1 ? { worn: point(700, 50_000, 3) } : {}) })), map = new ClothMap(parts);
  const { width, data } = map.texture.image as unknown as { width: number; data: Float32Array }, texel = (at: number) => [...data.slice(((at % width) + Math.floor(at / width) * width) * 4, ((at % width) + Math.floor(at / width) * width) * 4 + 4)];
  assert.match(CLOTH_MAP, new RegExp(`ivec2\\(at % ${width}, at / ${width}\\)`)); assert.deepEqual(map.use(own), { shared: false, from: 0 }); assert.ok(parts.every(({ mesh }) => !mesh.geometry.getAttribute(AT)));
  assert.equal(map.use(both).shared, true); assert.ok(!parts[0].mesh.geometry.getAttribute(AT)); const at = parts[2].mesh.geometry.getAttribute(AT);
  assert.deepEqual(texel(at.getX(699) * 2), [699 * 4, 699 * 4 + 1, 699 * 4 + 2, 699 * 4 + 3].map(v => v + 30_000)); assert.deepEqual(texel(parts[1].mesh.geometry.getAttribute(AT).getX(5) * 2 + 1), [50_015, 50_016, 50_017, 0]); assert.deepEqual(texel(699 * 2)[0], 10_000 + 699 * 4);
  map.dispose(); assert.ok(parts.every(({ mesh }) => !mesh.geometry.getAttribute(AT)));
});

test('what three declares is counted, used or not, as the card does; what it does not declare is not', () => {
  const base = { skinning: true, vertexColors: true, vertexTangents: true, vertexUv1s: true };
  assert.equal(ownSlots({ ...base, mapUv: 'uv1' }), 8, 'the first UV set lies idle and takes its place all the same'); assert.equal(ownSlots({ ...base, instancing: true, instancingMorph: true }), 12, 'morphs are a texture');
  assert.equal(ownSlots({ ...base, flatShading: true }), 7, 'drawn flat, no tangents');
});

// A material of three's own gets a new set of values at every compile, and keeps the last one when it goes back to a shader it has had.
test('back to a shader it has had, a glTF material has the layers\' own values again', () => {
  const one = layered('vrm, every extra', false), given = createJellyUniforms(), jelly = new JellyMaterialPatch(given, 'parts'), had: { uniforms: Record<string, unknown> } = { uniforms: {} };
  wholeRenderer({ debug: {}, render() {}, properties: { has: (m: Material) => m === one.material, get: () => had } } as unknown as WebGLRenderer);
  one.off(); one.material.customProgramCacheKey(); assert.deepEqual(had.uniforms, {}, 'no layer, nothing');
  jelly.ensure(one.material); one.material.customProgramCacheKey(); for (const [name, value] of Object.entries(given)) assert.equal(had.uniforms[name], value, name);
  const soft = layered('vrm, every extra', true), kept = had.uniforms = {} as Record<string, unknown>; wholeRenderer({ debug: {}, render() {}, properties: { has: (m: Material) => m === soft.material, get: () => had } } as unknown as WebGLRenderer);
  soft.material.customProgramCacheKey(); assert.ok('shDeformCap' in kept && 'shJellyOffset' in kept && 'shHairMove' in kept); soft.off(); jelly.unpatch();
  // Her cloth on the floor as she sleeps: the same layer's rule.
  const cloth = layered('vrm, every extra', false), own = { shLie: { value: 1 } }, lain = had.uniforms = {} as Record<string, unknown>; wholeRenderer({ debug: {}, render() {}, properties: { has: (m: Material) => m === cloth.material, get: () => had } } as unknown as WebGLRenderer);
  SettledCloth.prototype.ensure.call({ live: true, meshes: [cloth], stages: new Map(), uniforms: own, map: { texture: 'cloth', use: () => ({ shared: false, from: 0 }) } } as unknown as SettledCloth);
  cloth.material.customProgramCacheKey(); assert.equal(lain.shLie, own.shLie); assert.ok('shCloth' in lain && 'shClothFrom' in lain); cloth.off();
});

test('the limit is what the card says: what does not fit is left out, the last first, and said once', () => {
  const at = (most: number) => { const one = layered('pmx', true), { value, lines } = quiet(() => { compiled(one, 'pmx', most); return compiled(one, 'pmx', most); }); one.off(); return { ...value, lines }; };
  const all = at(15), less = at(14), least = at(6), none = at(5);
  assert.ok(all.slots === 15 && Object.values(LAYERS).every(part => all.text.includes(part)) && !all.lines.length);
  assert.ok(less.text.includes(LAYERS.jelly) && !less.text.includes(LAYERS.soft)); assert.equal(less.lines.length, 1); assert.match(less.lines[0], /no room for the soft layer \(15 of 14/);
  assert.ok(least.text.includes(LAYERS.pull) && !least.text.includes(LAYERS.jelly)); assert.ok(!Object.values(LAYERS).some(part => none.text.includes(part)));
});

/** A card that refuses what is too much for it, whatever it says of itself; three's order of things: a program per key, the hook first, checked at its first use. */
function madeUpCard(kind: FileKind, room: number, broken: (text: string) => boolean = () => false) {
  const programs = new Map<string, { program: object; ok: boolean }>(), known = new Map<Material, { version: number; currentProgram?: { program: object } }>(), drawn: string[][] = []; let refused = 0;
  const gl = { getProgramInfoLog: () => 'Too many attributes', getShaderInfoLog: () => '' };
  const renderer = { debug: { checkShaderErrors: false, onShaderError: null as null | ((...all: unknown[]) => void) }, properties: { get: (m: Material) => known.get(m) ?? {} },
    render(scene: Scene, _camera: Camera) {
      const parts: string[] = []; drawn.push(parts);
      scene.traverse(object => { const material = (object as Mesh).material as Material | undefined; if (!material) return;
        let own = known.get(material); if (!own || own.version !== material.version) {
          const key = material.customProgramCacheKey(), { text, slots } = compiled({ material }, kind, 16), fresh = !programs.has(key);
          if (fresh) programs.set(key, { program: { key }, ok: slots <= room && !broken(text) });
          own = { version: material.version, currentProgram: programs.get(key)! }; known.set(material, own);
          if (fresh && !programs.get(key)!.ok) { refused++; renderer.debug.onShaderError?.(gl, programs.get(key)!.program, {}, {}); }
        }
        if ([...programs.values()].find(p => p === own.currentProgram)!.ok) parts.push(material.name); });
    } };
  return { renderer: wholeRenderer(renderer as unknown as WebGLRenderer), drawn, refused: () => refused };
}

test('a card that refuses it all the same draws that part as the model has it, in the very same frame, and says so', () => {
  for (const kind of FILE_KINDS) {
    const hair = layered(kind, true), skin = layered(kind, false), scene = new Scene().add(hair.mesh, skin.mesh), room = kind === 'vrm, every extra' ? 10 : 8, card = madeUpCard(kind, room), camera = new Camera();
    const lines = quiet(() => { card.renderer.render(scene, camera); }).lines.filter(line => line.includes('refused')); // what has no room is said once a run, here or before
    assert.deepEqual(card.drawn.at(-1), ['髪', '肌'], `${kind}: all of her, before anyone has seen a frame`); assert.equal(card.drawn.length as number, 2); // ui-zh-ok: MMD material names
    assert.equal(lines.length, 2); assert.match(lines[0], /\[draw\] 髪: the graphics card refused its shader; drawn as the model has it, without our layers\. Too many attributes/); // ui-zh-ok: MMD material names
    assert.ok(isPlain(hair.material) && isPlain(skin.material)); const before = card.refused();
    quiet(() => { for (let i = 0; i < 5; i++) { if (i === 2) hair.material.needsUpdate = true; card.renderer.render(scene, camera); } });
    assert.ok(card.refused() === before && card.drawn.length === 7 && card.drawn.every((parts, i) => i === 0 || parts.length === 2), 'it stays drawn, once a frame');
    hair.off(); skin.off(); assert.equal(materialStages(hair.material), 0);
    quiet(() => card.renderer.render(scene, camera)); assert.equal(card.drawn.at(-1)!.length, 2, 'and when the layers go');
  }
});

// Read by Codex, 2026-12-28: the card says no once a program; whatever took the same program after that stayed away for good.
test('several parts drawn with one shader the card refuses all come back, in the same frame, and so does one that joins them later', () => {
  const parts = [1, 2, 3].map(n => { const one = layered('pmx', true); one.material.name = `hair ${n}`; return one; }), scene = new Scene().add(parts[0].mesh, parts[1].mesh), card = madeUpCard('pmx', 8), camera = new Camera();
  const first = quiet(() => card.renderer.render(scene, camera)).lines.filter(line => line.includes('refused'));
  assert.deepEqual(card.drawn.at(-1), ['hair 1', 'hair 2']); assert.ok(card.drawn.length <= 3 && first.some(line => line.includes('hair 1')) && first.some(line => line.includes('hair 2')));
  scene.add(parts[2].mesh); quiet(() => card.renderer.render(scene, camera)); assert.deepEqual(card.drawn.at(-1), ['hair 1', 'hair 2', 'hair 3']);
  const before = card.drawn.length, still = quiet(() => { for (let i = 0; i < 5; i++) card.renderer.render(scene, camera); }).lines; assert.ok(card.drawn.length === before + 5 && !still.length, 'then once a frame, and nothing more is said');
  parts.forEach(one => one.off());
});

test('a copy the blush put in its place, refused for what the blush adds, gives way to the model\'s own shader', () => {
  const one = layered('pmx', false), original = one.material, copy = original.clone(), prior = original.onBeforeCompile, key = original.customProgramCacheKey;
  copy.name = original.name; copy.onBeforeCompile = (shader, renderer) => { prior.call(copy, shader, renderer); shader.vertexShader += '\n/* blush */'; }; copy.customProgramCacheKey = () => `${key.call(original)}:blush`;
  keepDrawPlace(copy, original); assert.equal(drawOriginal(copy), original); (one.mesh as SkinnedMesh).material = copy;
  const card = madeUpCard('pmx', 16, text => text.includes('/* blush */')), scene = new Scene().add(one.mesh);
  quiet(() => card.renderer.render(scene, new Camera())); assert.deepEqual(card.drawn.at(-1), [original.name]); assert.equal(card.drawn.length, 3);
  // A touch puts the jelly on and takes it off again, the soft layer is switched: each puts the hooks together anew.
  const jelly = new JellyMaterialPatch(createJellyUniforms()), draw = () => { quiet(() => card.renderer.render(scene, new Camera())); assert.deepEqual(card.drawn.at(-1), [original.name]); };
  jelly.ensure(copy); draw(); jelly.unpatch(); draw(); one.off(); draw();
});

test('a shader that is broken in the model itself is tried a few times and no more, and said once a try', () => {
  const one = layered('vrm', false), card = madeUpCard('vrm', 16, () => true), scene = new Scene().add(one.mesh);
  const { lines } = quiet(() => { for (let i = 0; i < 4; i++) card.renderer.render(scene, new Camera()); });
  assert.equal(card.refused(), 2); assert.ok(card.drawn.length <= 6); assert.match(lines.at(-1)!, /even without our layers/); one.off();
});
