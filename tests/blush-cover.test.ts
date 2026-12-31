// A patch the model draws over its own cheeks hides a blush painted on the face skin: found by its shape on any model, painted too when asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, ShaderLib, ShaderMaterial, Skeleton, SkinnedMesh, type WebGLRenderer } from 'three';
import { cheekCovers } from '../src/stage/blush-cover';
import { ProceduralBlush, type BlushAnchors } from '../src/stage/procedural-blush';
import { WindowBlush } from '../src/unbound/window-mode/window-blush';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';

const material = (name: string) => { return new ShaderMaterial({ name, vertexShader: ShaderLib.phong.vertexShader, fragmentShader: `varying vec3 vViewPosition;\n${ShaderLib.phong.fragmentShader}`, uniforms: {} }); };
/** A square sheet (5 × 5 points) round each of these centres. */
function sheets(centres: number[][], w: number, h: number) {
  const at: number[] = [], tri: number[] = [];
  for (const [cx, cy, cz] of centres) { const o = at.length / 3; for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) at.push(cx + (x / 2 - 1) * w, cy + (y / 2 - 1) * h, cz);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const a = o + y * 5 + x; tri.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); } }
  return { at, tri };
}
const anchors: BlushAnchors = { leftEye: [-0.5, 0, 0], rightEye: [0.5, 0, 0], mouth: [0, -0.9, 0.1], leftCheek: [-0.6, -0.45, 0.1], rightCheek: [0.6, -0.45, 0.1], leftNormal: [0, 0, 1], rightNormal: [0, 0, 1],
  forward: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0], eyeDistance: 1, boneEyeDistance: 1, eyeReference: 'main-eye-geometry', mouthEstimated: false, surfaceSource: 'named-face', materialIndices: [0] };
const both = (dy = 0, z = 0.1) => [[-0.6, -0.45 + dy, z], [0.6, -0.45 + dy, z]];
function head(parts: Record<string, ReturnType<typeof sheets>>) {
  const g = new BufferGeometry(), at: number[] = [], tri: number[] = []; let k = 0;
  for (const p of Object.values(parts)) { const o = at.length / 3; g.addGroup(tri.length, p.tri.length, k++); at.push(...p.at); tri.push(...p.tri.map(v => v + o)); }
  const n = at.length / 3; g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setIndex(tri);
  g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => i % 3 === 2 ? 1 : 0), 3));
  g.setAttribute('skinIndex', new Float32BufferAttribute(new Array(n * 4).fill(0), 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
  const bone = new Bone(); bone.name = '頭'; const mesh = new SkinnedMesh(g, Object.keys(parts).map(material)); mesh.add(bone); mesh.bind(new Skeleton([bone])); mesh.updateMatrixWorld(true); return { mesh, bone };
}
const PARTS = () => ({ face: sheets([[0, -0.4, 0.1]], 1.2, 1.2), hair: sheets([[0, 0.4, 0.3]], 1.6, 2), lines: sheets(both(0, 0.13), 0.08, 0.2), patch: sheets(both(0, 0.12), 0.45, 0.3), under: sheets(both(0, 0), 0.4, 0.3), eyes: sheets([[-0.5, 0, 0.1], [0.5, 0, 0.1]], 0.3, 0.2) });
const amounts = (mesh: SkinnedMesh) => (mesh.material as ShaderMaterial[]).map(m => { const shader = { vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, uniforms: {} as Record<string, { value: unknown }> };
  m.onBeforeCompile(shader as never, {} as WebGLRenderer); return shader.uniforms.shBlushAmount?.value; });

test('a patch over both cheeks is found by its shape; hair, thin lines, what lies under the skin and the eyes are not', () => {
  const { mesh, bone } = head(PARTS());
  assert.deepEqual(cheekCovers(mesh, bone, anchors), [3]);
});

test('the patch takes the colour only when asked, and gives its material back', () => {
  const { mesh, bone } = head(PARTS()), before = mesh.material;
  const blush = new ProceduralBlush(bone, anchors, mesh, cheekCovers(mesh, bone, anchors));
  assert.ok(blush.supported, blush.reason);
  blush.update(0.8, 50); assert.deepEqual(amounts(mesh), [0.8, undefined, undefined, 0, undefined, undefined], 'as it always was');
  blush.update(0.8, 50, undefined, true); assert.deepEqual(amounts(mesh), [0.8, undefined, undefined, 0.8, undefined, undefined], 'seen');
  blush.update(0, 50, undefined, true); assert.deepEqual(amounts(mesh), [0, undefined, undefined, 0, undefined, undefined]);
  blush.dispose(); assert.equal(mesh.material, before);
});

test('a patch whose shader turns out not to take the colour never costs her the blush on her face', () => {
  const { mesh, bone } = head(PARTS()), patch = (mesh.material as ShaderMaterial[])[3];
  patch.onBeforeCompile = shader => { shader.fragmentShader = 'void main() {}'; };
  const blush = new ProceduralBlush(bone, anchors, mesh, cheekCovers(mesh, bone, anchors));
  blush.update(0.8, 50); assert.deepEqual(amounts(mesh), [0.8, undefined, undefined, undefined, undefined, undefined]);
  assert.ok(blush.supported, blush.reason); assert.equal(blush.getState().amount, 0.8); blush.dispose();
});

test('in the window the patch always takes the colour, whether or not the visible moods are on', () => {
  const { mesh, bone } = head(PARTS()), eyes = [-0.5, 0.5].map(x => { const b = new Bone(); b.position.set(x, 0, 0); bone.add(b); return b; }); mesh.updateMatrixWorld(true);
  const blush = new WindowBlush(mesh, bone, eyes);
  assert.ok(blush.build(null, true), blush.reason);
  const over = () => (blush as unknown as { effect: ProceduralBlush }).effect.getState();
  try {
    assert.ok(over().materialIndices.includes(3), 'the patch is known');
    setMoodShowOn(false); blush.update(0.8, 50); assert.ok(over().amount > 0); assert.equal(over().overCovers, over().amount, 'her everyday blush is seen too');
    setMoodShowOn(true); blush.update(0.8, 50); assert.equal(over().overCovers, over().amount);
  } finally { setMoodShowOn(null); blush.dispose(); }
});
