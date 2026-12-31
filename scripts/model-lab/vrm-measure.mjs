// Measures where a VRM's head and neck sit, read straight from the file (no Electron, no network, writes nothing).
// Why: a model can look right in a front still and wrong the moment it moves (I-282, Hotaru v4: head set back ~3 cm, a thin
// stick of a neck, the head pivot too close to the eyes). These numbers catch that before the model is ever loaded; compare them
// with a model that already moves well in soft hearts. Lessons: docs/claude/2026-12-06-i282-modeling-lessons.md.
// Usage, from the repository root:  node scripts/model-lab/vrm-measure.mjs <file.vrm> [--parts]
// "forward" is toward the viewer for both VRM 0.x (faces -Z) and 1.0 (faces +Z); lengths are metres in the rest pose.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('usage: node scripts/model-lab/vrm-measure.mjs <file.vrm> [--parts]'); process.exit(2); }
const bytes = readFileSync(file);
if (bytes.readUInt32LE(0) !== 0x46546c67) { console.error('not a binary glTF (.vrm / .glb) file'); process.exit(2); }
const jsonLength = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
const bin = bytes.subarray(20 + jsonLength + 8);
const version = gltf.extensions?.VRMC_vrm ? '1.0' : '0.x', forward = version === '1.0' ? 1 : -1;

// Humanoid bones by node.
const humanByNode = new Map(), nodeByHuman = {};
if (gltf.extensions?.VRMC_vrm) for (const [name, bone] of Object.entries(gltf.extensions.VRMC_vrm.humanoid.humanBones)) { humanByNode.set(bone.node, name); nodeByHuman[name] = bone.node; }
else for (const bone of gltf.extensions?.VRM?.humanoid?.humanBones ?? []) { humanByNode.set(bone.node, bone.bone); nodeByHuman[bone.bone] = bone.node; }
const parent = new Map();
gltf.nodes.forEach((node, index) => (node.children ?? []).forEach(child => parent.set(child, index)));

// World positions of the humanoid bones (row-major 4x4 from glTF TRS or matrix).
const multiply = (a, b) => { const out = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) out[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return out; };
function local(node) {
  if (node.matrix) { const m = node.matrix; return [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]]; }
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0], [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, tx,
    2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, ty,
    2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, tz,
    0, 0, 0, 1];
}
function world(index) { let m = local(gltf.nodes[index]); for (let p = parent.get(index); p !== undefined; p = parent.get(p)) m = multiply(local(gltf.nodes[p]), m); return [m[3], m[7], m[11]]; }
const at = {};
for (const name of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftEye', 'rightEye', 'leftUpperArm', 'rightUpperArm', 'leftFoot', 'leftToes']) if (nodeByHuman[name] !== undefined) at[name] = world(nodeByHuman[name]);
if (!at.head || !at.neck || !at.hips) { console.error('the file has no hips, neck or head bone'); process.exit(1); }
const fwd = name => at[name] ? at[name][2] * forward : NaN, up = name => at[name] ? at[name][1] : NaN;
const chestName = at.upperChest ? 'upperChest' : 'chest';

// Rest-pose vertices grouped by the humanoid bone that weighs most on them.
const COMPONENT = { 5121: [1, 'getUint8'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
function read(index) {
  const accessor = gltf.accessors[index], bufferView = gltf.bufferViews[accessor.bufferView], [size, getter] = COMPONENT[accessor.componentType] ?? [];
  const width = WIDTH[accessor.type], out = new Float64Array(accessor.count * width);
  if (!getter) return out;
  const stride = bufferView.byteStride || size * width, base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const scale = accessor.normalized ? (size === 1 ? 255 : size === 2 ? 65535 : 1) : 1;
  for (let i = 0; i < accessor.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = view[getter](base + i * stride + k * size, true) / scale;
  return out;
}
const humanOf = node => { let p = node; while (p !== undefined && !humanByNode.has(p)) p = parent.get(p); return p === undefined ? 'other' : humanByNode.get(p); };
const parts = new Map(), neckSurfaces = new Map();
let floor = Infinity;
for (const node of gltf.nodes) {
  if (node.mesh === undefined || node.skin === undefined) continue;
  const joints = gltf.skins[node.skin].joints, meshName = gltf.meshes[node.mesh].name ?? `mesh${node.mesh}`;
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    const { POSITION, JOINTS_0, WEIGHTS_0 } = primitive.attributes;
    if (POSITION === undefined || JOINTS_0 === undefined || WEIGHTS_0 === undefined) continue;
    const P = read(POSITION), J = read(JOINTS_0), W = read(WEIGHTS_0), surface = `${meshName} / ${gltf.materials?.[primitive.material]?.name ?? `material${primitive.material}`}`;
    for (let i = 0; i < P.length / 3; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2] * forward;
      floor = Math.min(floor, y);
      let best = 0, weight = -1;
      for (let k = 0; k < 4; k++) if (W[i * 4 + k] > weight) { weight = W[i * 4 + k]; best = J[i * 4 + k]; }
      const bone = humanOf(joints[best]);
      let s = parts.get(bone);
      if (!s) parts.set(bone, s = { n: 0, xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, zMin: Infinity, zMax: -Infinity });
      if (bone === 'neck') { const t = neckSurfaces.get(surface) ?? { n: 0, xMin: Infinity, xMax: -Infinity }; t.n++; t.xMin = Math.min(t.xMin, x); t.xMax = Math.max(t.xMax, x); neckSurfaces.set(surface, t); }
      s.n++; s.xMin = Math.min(s.xMin, x); s.xMax = Math.max(s.xMax, x); s.yMin = Math.min(s.yMin, y); s.yMax = Math.max(s.yMax, y); s.zMin = Math.min(s.zMin, z); s.zMax = Math.max(s.zMax, z);
    }
  }
}

const cm = value => Number.isFinite(value) ? `${(value * 100).toFixed(1)} cm` : 'n/a';
const deg = value => Number.isFinite(value) ? `${value.toFixed(1)}°` : 'n/a';
const tilt = (from, to) => Math.atan2(fwd(to) - fwd(from), up(to) - up(from)) * 180 / Math.PI;
const neckSkin = parts.get('neck'), faceSkin = parts.get('head'), chestSkin = parts.get(chestName);
console.log(`== ${file} (VRM ${version})`);
console.log(`height (skin, floor to top)          ${cm(Math.max(...[...parts.values()].map(s => s.yMax)) - floor)}`);
console.log(`neck length (neck bone -> head bone) ${cm(Math.hypot(...[0, 1, 2].map(i => at.head[i] - at.neck[i])))}`);
console.log(`neck-weighted width, all surfaces    ${cm(neckSkin ? neckSkin.xMax - neckSkin.xMin : NaN)}`);
// A collar weighted to the neck widens the total; the narrowest big surface is usually the neck's own skin.
for (const [surface, t] of [...neckSurfaces].filter(([, t]) => t.n >= 50).sort((a, b) => (a[1].xMax - a[1].xMin) - (b[1].xMax - b[1].xMin)))
  console.log(`  ${cm(t.xMax - t.xMin).padStart(8)}  ${String(t.n).padStart(5)} vertices  ${surface}`);
console.log(`face front behind ${chestName} front     ${cm(faceSkin && chestSkin ? chestSkin.zMax - faceSkin.zMax : NaN)}`);
console.log(`head bone forward of the ankle       ${cm(fwd('head') - fwd('leftFoot'))}`);
console.log(`head bone forward of the hips        ${cm(fwd('head') - fwd('hips'))}`);
// Plumb line in side view: the head bone sits at the skull base, close below the ear canal; a natural stance keeps
// ear, shoulder joint, hip and ankle on one vertical line (2026-12-07: Hotaru v5 matched a reference model and still looked pulled back).
const shoulders = (fwd('leftUpperArm') + fwd('rightUpperArm')) / 2;
console.log(`head bone forward of the shoulders  ${cm(fwd('head') - shoulders)}`);
console.log(`shoulders forward of the hips        ${cm(shoulders - fwd('hips'))}`);
console.log(`${chestName} -> neck tilt (+ forward)   ${deg(tilt(chestName, 'neck'))}`);
if (at.leftEye) console.log(`eyes forward of / above head bone    ${cm(fwd('leftEye') - fwd('head'))} / ${cm(up('leftEye') - up('head'))}`);
else console.log('eyes forward of / above head bone    n/a (no eye bones)');
if (process.argv.includes('--parts')) {
  console.log('-- skin by dominant humanoid bone (from the floor up; z + toward the viewer)');
  for (const [bone, s] of [...parts].sort((a, b) => b[1].yMax - a[1].yMax))
    console.log(`${bone.padEnd(22)} n ${String(s.n).padStart(6)}  y ${(s.yMin - floor).toFixed(3)}..${(s.yMax - floor).toFixed(3)}  z ${s.zMin.toFixed(3)}..${s.zMax.toFixed(3)}  width ${(s.xMax - s.xMin).toFixed(3)}`);
}
