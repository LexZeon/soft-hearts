// DeepSeek c603 #2 and #3 (docs/claude/2026-12-20-deepseek-c603-fixes.md "head, mouth, thumb"): a head whose skin is only a cap in front,
// with a shell of hair (a wig, a helmet) wrapping the whole head 10 % further out.
//  - #2: the shell was not worn (the cap backs only a small share of the directions it covers; the rest look out from an empty middle), so it
//    covered the most front directions and was taken for her face: cheeks, chin and mouth all landed on it, 1.1 R from the middle.
//  - #3: with the face read right (a cap covering the whole front), the mouth still took the frontmost point of its band, the shell 1.1 R out:
//    unlike the cheeks and the chin it never asked whether that point floats off her face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Uint32BufferAttribute } from 'three';
import { measureHead } from '../src/unbound/arm-reach-head';
import { MMD_UNIT_M } from '../shared/unbound/world';

const MM = 0.001 / MMD_UNIT_M;
const R = 90 * MM; // the face's radius

/** A latitude-longitude sphere of `radius`, keeping the points `keep` accepts and the cells whose corners it kept. */
function shell(radius: number, keep: (x: number, y: number, z: number) => boolean, nx = 72, ny = 48) {
  const pts: { x: number; y: number; z: number; ui: number; uj: number }[] = [];
  for (let j = 0; j <= ny; j++) {
    const phi = Math.PI * j / ny, y = radius * Math.cos(phi);
    for (let i = 0; i < nx; i++) {
      const th = 2 * Math.PI * i / nx, x = radius * Math.sin(phi) * Math.sin(th), z = radius * Math.sin(phi) * Math.cos(th);
      if (keep(x, y, z)) pts.push({ x, y, z, ui: i, uj: j });
    }
  }
  const map = new Map<number, number>(pts.map((p, i) => [p.uj * 1000 + p.ui, i])), tris: number[] = [];
  const key = (j: number, i: number) => j * 1000 + ((i % nx + nx) % nx);
  for (const p of pts) {
    const a = map.get(key(p.uj, p.ui)), b = map.get(key(p.uj + 1, p.ui)), c = map.get(key(p.uj + 1, p.ui + 1)), d = map.get(key(p.uj, p.ui + 1));
    if (a !== undefined && b !== undefined && c !== undefined) tris.push(a, b, c);
    if (a !== undefined && c !== undefined && d !== undefined) tris.push(a, c, d);
  }
  return { pts: pts.map(({ x, y, z }) => ({ x, y, z })), tris };
}

/**
 * A head whose skin is the front cap z > capZ × R (its own material), with a whole shell at `shellAt` × R in another (none: no shell);
 * `inside`: a closed ball of that radius (mm) behind her mouth, in a third material (a large mouth's inside).
 */
function measured(capZ: number, shellAt: number | null = 1.1, materials = true, inside = 0) {
  const skin = shell(R, (x, y, z) => z > capZ * R);
  const outer = shellAt === null ? { pts: [], tris: [] } : shell(R * shellAt, () => true);
  const ball = inside ? shell(inside * MM, () => true, 24, 16) : { pts: [], tris: [] };
  const hair = { pts: [...outer.pts, ...ball.pts.map(p => ({ x: p.x, y: p.y - 30 * MM, z: p.z + 48 * MM }))], tris: [...outer.tris, ...ball.tris.map(i => i + outer.pts.length)] };
  const pts = [...skin.pts, ...hair.pts], tris = [...skin.tris, ...hair.tris.map(i => i + skin.pts.length)];
  const mats = [...skin.tris.map(() => 0), ...outer.tris.map(() => 1), ...ball.tris.map(() => 2)];
  const positions: number[] = [], normals: number[] = [];
  for (const p of pts) {
    positions.push(p.x, p.y, p.z);
    const l = Math.hypot(p.x, p.y, p.z);
    normals.push(p.x / l, p.y / l, p.z / l);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setIndex(new Uint32BufferAttribute(tris, 1));
  const head = new Bone(); head.name = '頭'; // ui-zh-ok: MMD bone name inside a model
  const mesh = new SkinnedMesh(g); mesh.add(head);
  g.setAttribute('skinIndex', new Float32BufferAttribute(Array(pts.length).fill(0), 1));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Array(pts.length).fill(1), 1));
  if (materials) for (let k = 0; k < mats.length;) {
    let end = k;
    while (end < mats.length && mats[end] === mats[k]) end++;
    g.addGroup(3 * k, 3 * (end - k), mats[k]);
    k = end;
  }
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton([head]));
  return measureHead(mesh, head)!;
}
const anchors = (shape: ReturnType<typeof measured>) => ({ 'left cheek': shape.cheek.left, 'right cheek': shape.cheek.right, chin: shape.chin, mouth: shape.mouth });

test('a shell of hair over a face that is only a cap in front is not her face: cheeks, chin and mouth stay on the skin', () => {
  for (const capZ of [0.8, 0.6]) for (const shellAt of [1.1, 1.3]) {
    for (const [name, p] of Object.entries(anchors(measured(capZ, shellAt)))) {
      assert.ok(p.length() <= R * 1.01, `cap ${capZ}, shell ${shellAt}: ${name} on the shell, ${(p.length() / R).toFixed(3)} R from the middle (skin 1.000 R)`);
    }
  }
});

test('the mouth passes over a point floating in front of her face, as the cheeks and the chin do', () => {
  // The cap z > 0.3 R covers the whole front: her face is the skin; the shell still lies 0.1 R in front of the mouth.
  for (const shellAt of [1.1, 1.3]) {
    for (const [name, p] of Object.entries(anchors(measured(0.3, shellAt)))) {
      assert.ok(p.length() <= R * 1.01, `shell ${shellAt}: ${name} ${(p.length() / R).toFixed(3)} R from the middle (skin 1.000 R)`);
    }
  }
});

test('without the shell (or with nothing to tell the pieces apart by) the cap reads as before', () => {
  for (const capZ of [0.8, 0.3]) {
    const plain = anchors(measured(capZ, null)), split = anchors(measured(capZ, null, false));
    for (const [name, p] of Object.entries(plain)) {
      assert.ok(Math.abs(p.length() - R) < R * 0.01, `cap ${capZ}: ${name} on the skin (${(p.length() / R).toFixed(3)} R)`);
      assert.ok(p.distanceTo(split[name as keyof typeof split]) < 1e-9, `cap ${capZ}: ${name} with or without materials`);
    }
  }
});

test('a large closed piece inside her face behind the mouth (40–60 mm across) does not take her face', () => {
  // Her skin a whole ball (face and scalp one piece, as many models have them); the piece lies wholly inside it where both are, over 17 %,
  // 27 % and 34 % of the front her skin covers (a 95 mm mask: 29 %), but it is a body, not a sheet like a face (head-skin.ts faceShaped;
  // until 2026-12-20: centred 30° below straight ahead): the skin stays her face.
  for (const radius of [20, 25, 30]) {
    const plain = anchors(measured(-2, null)), withInside = anchors(measured(-2, null, true, radius));
    for (const [name, p] of Object.entries(withInside)) {
      assert.ok(p.distanceTo(plain[name as keyof typeof plain]) < 1e-9, `inside ${radius} mm: ${name} moved ${(p.distanceTo(plain[name as keyof typeof plain]) / MM).toFixed(2)} mm`);
    }
  }
});
