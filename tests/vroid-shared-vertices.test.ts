/**
 * docs/claude/2026-12-25-sleepy-way-round11.md: a VRoid model's hair is some seventy parts over one set of vertices. Reading her head took all of
 * them with every part, and a point of no triangle is a piece of its own: half a million pieces, each asked about each, and she never came (a real
 * AvatarSample_A, outside the repository). What a part does not draw is not hers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BufferAttribute, type BufferGeometry, type SkinnedMesh } from 'three';
import { UnboundFigure } from '../src/unbound/figure';
import { measureArmHead } from '../src/unbound/measured-arm-head';
import { StandardBody } from '../src/unbound/model/standard-body';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { inertTextures } from './helpers/unbound-vrm';

/** The part's own vertices only, in a geometry of its own. */
function ownVertices(part: SkinnedMesh): BufferGeometry {
  const g = part.geometry, index = g.getIndex()!, used = [...new Set(index.array as ArrayLike<number> as number[])].sort((a, b) => a - b), at = new Map(used.map((v, i) => [v, i])), out = g.clone();
  for (const [name, a] of Object.entries(g.attributes)) { const to = new Float32Array(used.length * a.itemSize); used.forEach((v, i) => { for (let k = 0; k < a.itemSize; k++) to[i * a.itemSize + k] = a.getComponent(v, k); }); out.setAttribute(name, new BufferAttribute(to, a.itemSize)); }
  for (const [name, list] of Object.entries(g.morphAttributes)) out.morphAttributes[name] = list!.map(a => { const to = new Float32Array(used.length * 3); used.forEach((v, i) => { for (let k = 0; k < 3; k++) to[i * 3 + k] = a.getComponent(v, k); }); return new BufferAttribute(to, 3); });
  out.setIndex([...(index.array as ArrayLike<number> as number[])].map(v => at.get(v)!)); return out;
}

test('parts that share one set of vertices read as the same head as parts with their own: what a part does not draw is not gathered', { timeout: 300_000 }, async () => {
  const body = StandardBody.of(await parseVrmModel(new Uint8Array(await readFile(new URL('../assets/bundled/one/one.vrm', import.meta.url))), { textureLoader: inertTextures, relaxArms: false }));
  const figure = new UnboundFigure(body.mesh, { xM: 0, depthM: 2 }), meshes = [...new Set(body.model.meshes as readonly SkinnedMesh[])];
  try {
    // Each part's triangles in thirds: over the part's whole set of vertices (as VRoid writes her hair), or over a set of its own.
    const thirds = (own: boolean) => meshes.flatMap(m => [0, 1, 2].map(k => {
      const part = m.clone(), g = m.geometry.clone();
      g.setIndex([...(m.geometry.getIndex()!.array as unknown as number[])].filter((_, i) => Math.floor(i / 3) % 3 === k)); g.clearGroups();
      part.geometry = g; if (own) part.geometry = ownVertices(part); return part;
    }));
    const read = (parts: readonly SkinnedMesh[]) => { const s = measureArmHead(body.mesh, figure.head!, { meshes: parts, bone: slot => body.model.bone(slot) as never })!; return { points: s.surface.points.length, chin: s.chin.toArray(), mouth: s.mouth.toArray(), center: s.center.toArray(), radius: [...s.radius] }; };
    const shared = thirds(false), spare = shared.reduce((n, m) => n + m.geometry.getAttribute('position').count - new Set(m.geometry.getIndex()!.array as unknown as number[]).size, 0);
    assert.ok(spare > 1000, `${spare} vertices some part does not draw`);
    const a = read(shared), b = read(thirds(true));
    assert.equal(a.points, b.points, 'points gathered'); assert.deepEqual(a, b);
  } finally { figure.dispose(); body.dispose(); }
});
