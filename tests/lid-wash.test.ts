// The orange on her lids (docs/claude/2026-12-30-eyelid-colour.md): the painted eye fold on the lash sheet fades as the lid comes down.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, ShaderMaterial, SkinnedMesh, SRGBColorSpace, Texture, Vector4 } from 'three';
import { loadFigureBody } from '../src/unbound/model/figure-body';
import { washOf } from '../src/unbound/model/lid-wash';
import { decodePng } from './helpers/soft-render';

const shader = () => ({ uniforms: {} as Record<string, { value: Vector4 }>,
  vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}', fragmentShader: '#include <common>\nvoid main() {\n#include <alphatest_fragment>\n}' });

/** A lash sheet of three vertices: the blink moves the first two, not the third. */
function face() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 1, 0, 0, 2, 0, 5, 5, 0]), 3));
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array([0, 0, 0, 0, 1.5, 0, 5, 5, 0]), 3)];
  const map = new Texture();
  const material = new ShaderMaterial(); (material as ShaderMaterial & { map: Texture }).map = map;
  const mesh = new SkinnedMesh(geometry, material);
  geometry.morphAttributes.position.push(geometry.morphAttributes.position[0].clone());
  mesh.morphTargetDictionary = { まばたき: 0, 笑い: 1 }; mesh.morphTargetInfluences = [0, 0];
  return { mesh, material };
}
const load = async (on: boolean) => {
  const made = face();
  await loadFigureBody('x.pmx', async () => ({ mesh: made.mesh, textures: Promise.resolve() }), { modelKey: 'k', on });
  // As MMDLoader does: the colour space is set when the image arrives, after the model was read.
  (made.material as ShaderMaterial & { map: Texture }).map.colorSpace = SRGBColorSpace;
  const built = shader();
  made.material.onBeforeCompile(built as never, null as never);
  const drawn = (closed: number, smiling = 0) => {
    made.mesh.morphTargetInfluences![0] = closed; made.mesh.morphTargetInfluences![1] = smiling;
    made.mesh.onBeforeRender(null as never, null as never, null as never, made.mesh.geometry, made.material, null as never);
    return built.uniforms.shLidAmount?.value.toArray();
  };
  return { ...made, built, drawn };
};

test('a loaded model: only the vertices the blink moves fade, gone by 0.4 closed', async () => {
  const { mesh, built, drawn } = await load(true);
  const moved = mesh.geometry.getAttribute('shLidMoved');
  assert.ok(moved, 'the lash sheet knows which vertices the lid moves');
  if (built.fragmentShader.includes('shWash')) assert.match(built.fragmentShader, /pow\(max\(diffuseColor\.rgb/u, 'judged on the colour as painted');
  assert.deepEqual([0, 1, 2].map(v => moved.getX(v)), [1, 1, 0]);
  assert.match(built.fragmentShader, /diffuseColor\.a \*= 1\.0 - vShLidWash \* shWash;\s*\}\s*#include <alphatest_fragment>/u);
  assert.match(built.vertexShader, /vShLidWash = clamp\(dot\(shLidMoved, shLidAmount\)/u);
  assert.deepEqual(drawn(0), [0, 0, 0, 0], 'an open eye is as before');
  assert.deepEqual(drawn(0.05), [0, 0, 0, 0], 'a trace of a smile on an open eye changes nothing');
  assert.ok(drawn(0.2)![0] > 0.25 && drawn(0.2)![0] < 0.5, 'part way, no jump');
  assert.deepEqual(drawn(0.4), [1, 0, 0, 0], 'on the way down the fold is already gone');
  assert.deepEqual(drawn(1), [1, 0, 0, 0]);
  assert.deepEqual(drawn(0, 0.2), [0, 0, 0, 0], 'her resting smile leaves the open eye as it is');
  assert.deepEqual(drawn(0, 1), [0, 0, 0, 1], 'a full smile closes the lid: the fold goes');
});

test('one material on two meshes is patched once (twice, its shader does not compile and the face is gone)', async () => {
  const first = face(), second = face();
  second.mesh.material = first.material;
  first.mesh.add(second.mesh);
  const { fadeLidWash } = await import('../src/unbound/model/lid-wash');
  fadeLidWash(slot => slot === 'blink' ? [first.mesh, second.mesh].map(mesh => ({ mesh, index: 0, weight: 1 })) : []);
  const built = shader();
  first.material.onBeforeCompile(built as never, null as never);
  assert.equal(built.vertexShader.match(/attribute vec4 shLidMoved;/gu)?.length, 1);
  assert.equal(built.fragmentShader.match(/float shWash =/gu)?.length, 1);
  assert.deepEqual(first.material.defaultAttributeValues.shLidMoved, [0, 0, 0, 0]);
});

test('闭眼修整 off leaves the file as it is', async () => {
  const { mesh, built } = await load(false);
  assert.equal(mesh.geometry.getAttribute('shLidMoved'), undefined);
  assert.doesNotMatch(built.fragmentShader, /shWash/u);
});

test('the painted fold fades; lashes, lines, light lashes and skin do not', () => {
  // Mumi's eyeline sheet: the pale warm fold (faint) and the dark lash share one texture.
  const sheet = decodePng(readFileSync('assets/bundled/mumi/tex/11_09.png'), 4096)!;
  let fold = 0, foldWash = 0, dark = 0, darkWash = 0;
  for (let i = 0; i < sheet.width * sheet.height; i++) {
    const [r, g, b, a] = [0, 1, 2, 3].map(c => sheet.rgba[i * 4 + c] / 255);
    if (a < 0.03) continue;
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (light > 0.6 && r - b > 0.1 && a < 0.5) { fold++; foldWash += washOf(r, g, b, a); }
    if (light < 0.3) { dark++; darkWash = Math.max(darkWash, washOf(r, g, b, a)); }
  }
  assert.ok(fold > 1000 && dark > 1000, `the sheet holds both (${fold}, ${dark})`);
  assert.ok(foldWash / fold > 0.95, `the fold fades (${(foldWash / fold).toFixed(2)})`);
  assert.equal(darkWash, 0, 'no dark lash texel changes');
  // One's pink fold is nearly solid in places (alpha up to 0.9).
  assert.ok(washOf(217 / 255, 185 / 255, 182 / 255, 0.9) > 0.99, 'a heavy pink fold fades too');
  assert.equal(washOf(215 / 255, 85 / 255, 120 / 255, 0.7), 0, 'a coloured liner stripe (a public sample model has one) stays');
  assert.equal(washOf(0.95, 0.85, 0.6, 1), 0, 'a blonde lash (solid) stays');
  assert.equal(washOf(0.97, 0.9, 0.86, 1), 0, 'skin (solid) stays');
  assert.equal(washOf(1, 1, 1, 0.4), 0, 'a faint white glint stays');
});
