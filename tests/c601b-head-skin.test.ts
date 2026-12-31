// Codex T-1548 / T-1551 (2026-12-19, research on the bridge, read only), the follow-up to DeepSeek c601 #5 (docs/claude/2026-12-19-deepseek-c601-fixes.md
// "后续"): the face points the arm reach aims at (cheeks, chin) stay on her skin when hair or a piece is laid over the head, for any rig.
// Before: a strip of hair 135 mm long in front of or beside the cheek, a wide or finely gridded lock, a strip under the chin all passed the
// size rule (T-1283), and the cheek or chin landed on them, 7–36 mm off her skin; with no eye bones One's cheek was her own hair (16 mm off);
// Mumi's cheek was a lock of her hair (Hair_00_HAIR, 14 mm out from her cheek). Now (src/unbound/head-skin.ts): a large piece worn over
// another is not skin, a point floating more than 1 % of the head's height off her face is passed over, and a piece in its own material is
// its own piece even when stitched to the face by a triangle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3, type Material, type SkinnedMesh } from 'three';
import { HeadCase, type CaseOptions, type Overlay } from './helpers/head-skin-cases';
import { mouthRig } from './helpers/mouth-cover-rig';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { withEyes } from './helpers/eye-declaration-vrm';
import { measureHead, restPosition } from '../src/unbound/arm-reach-head';
import { measureArmHead } from '../src/unbound/measured-arm-head';
import { softModelOf } from '../src/stage';
import { MMD_UNIT_M } from '../shared/unbound/world';

const MM = 0.001 / MMD_UNIT_M;
// ui-zh-ok: MMD bone names inside the model file, not interface text
const headOf = (mesh: SkinnedMesh) => mesh.skeleton.bones.find(b => b.name === '頭')!;
const sphere = (grid: [number, number]) => { const r = mouthRig({ R: 90, eye: 34, shoulder: 176, digit: 1, grid }); return new HeadCase(r.mesh, r.bone.head, null, null); };
let heads: Promise<[string, HeadCase][]> | null = null;
/** Gene (MMD), One (VRM, through its parts), a fine and a coarse sphere. */
function allHeads() {
  heads ??= (async () => {
    const gene = await loadPublicGeneForTargets();
    const one = await syntheticStandardBody('1.0', new Uint8Array(readFileSync(new URL('../assets/bundled/one/one.vrm', import.meta.url))));
    return [['Gene', new HeadCase(gene.mesh, headOf(gene.mesh), null, /顔/)], ['One', new HeadCase(one.mesh, headOf(one.mesh), softModelOf(one.mesh), /Face_00_SKIN/)],
      ['sphere48', sphere([48, 48])], ['sphere24', sphere([24, 16])]] as [string, HeadCase][];
  })();
  return heads;
}
/** Cheeks, chin and mouth within 0.05 mm of her skin (or of where the plain head has them), and on the real heads where the plain head has them. */
function onSkin(name: string, c: HeadCase, overlay: Overlay, options: CaseOptions = {}) {
  const plain = c.measure('plain', options), r = c.measure(overlay, options);
  for (const [k, what] of ['left cheek', 'right cheek', 'chin', 'mouth'].entries()) {
    assert.ok(r.gap[k] <= plain.gap[k] + 0.05, `${name} ${overlay} ${JSON.stringify(options)}: ${what} ${r.gap[k].toFixed(2)} mm off her skin (plain ${plain.gap[k].toFixed(2)})`);
    if (name === 'Gene' || name === 'One') assert.ok(r.moved[k] < 0.05, `${name} ${overlay}: ${what} moved ${r.moved[k].toFixed(2)} mm`);
  }
}

test('hair laid in front of, beside or under her face is never her cheek or chin, with or without materials to tell it apart', async () => {
  for (const [name, c] of await allHeads()) {
    for (const overlay of ['strip-out', 'wide-out', 'strip-front', 'grid-front', 'grid-wide', 'chin-strip', 'mouth-strip', 'chip-out', 'chip-front', 'chin-chip', 'cheek-flush', 'chin-flush'] as Overlay[]) {
      onSkin(name, c, overlay);
      onSkin(name, c, overlay, { materials: false });
    }
  }
});

test('a piece stitched to her face by one triangle is its own piece when it has its own material (an MMD material, a VRM part group)', async () => {
  for (const [name, c] of await allHeads()) for (const overlay of ['stitched-out', 'stitched-near', 'chin-stitched'] as Overlay[]) onSkin(name, c, overlay);
  // The VRM path: one part whose geometry carries the face and the stitched lock as two groups (measured-arm-head.ts).
  for (const c of [sphere([48, 48]), sphere([24, 16])]) for (const overlay of ['stitched-out', 'chin-stitched'] as Overlay[]) onSkin('sphere', c, overlay, { measured: true });
});

test('with no eye bones or one, her cheek is still her skin, and the side locks still keep the hand out', async () => {
  const [, one] = (await allHeads())[1];
  for (const eyes of ['none', 'left'] as const) for (const overlay of ['plain', 'strip-front'] as Overlay[]) {
    const r = one.measure(overlay, { eyes });
    assert.ok(Math.max(r.gap[0], r.gap[1], r.gap[2]) < 0.05, `One, eyes ${eyes}, ${overlay}: ${r.gap.map(v => v.toFixed(2))}`);
  }
  // A small piece far out beside her jaw is not her cheek. Face anchors round 6 (Codex T-1942): nor, hanging apart from her head, hair the
  // hand must go round (until then the hand kept outside it, and on Gene passed it 18 mm off; aimed at her cheek, 24 mm off): her side
  // width is the plain head's. A piece that passes into her head still widens it (head-skin-face-anchors-round6.test.ts).
  for (const [name, c] of await allHeads()) {
    const r = c.measure('side-chip'), plain = c.measure('plain');
    assert.ok(r.moved[0] < 0.05 && r.moved[1] < 0.05, `${name}: cheeks moved ${r.moved.slice(0, 2).map(v => v.toFixed(2))}`);
    assert.ok(Math.abs(r.hairSide[0] - plain.hairSide[0]) < 0.01, `${name}: side width ${r.hairSide[0].toFixed(1)} mm with the piece beside her jaw, ${plain.hairSide[0].toFixed(1)} mm without`);
  }
});

test("Mumi's cheeks are her face skin, not the locks of hair beside them", async () => {
  const { mesh } = await loadPmxForTargets(new URL('../assets/bundled/mumi/model.pmx', import.meta.url));
  const head = headOf(mesh), shape = measureHead(mesh, head)!, rest = restPosition(mesh, head);
  const g = mesh.geometry, pos = g.getAttribute('position'), index = g.getIndex()!, names = ([] as Material[]).concat(mesh.material).map(m => m.name);
  const materialAt = (p: Vector3) => {
    const at = p.clone().add(rest), q = new Vector3();
    let v = -1;
    for (let i = 0; i < pos.count && v < 0; i++) if (q.fromBufferAttribute(pos, i).distanceTo(at) < 1e-5) v = i;
    for (let t = 0; t < index.count; t++) if (index.getX(t) === v) return names[g.groups.find(o => t >= o.start && t < o.start + o.count)?.materialIndex ?? 0];
    return null;
  };
  for (const cheek of [shape.cheek.left, shape.cheek.right]) {
    assert.match(String(materialAt(cheek)), /Face_00_SKIN/);
    assert.ok(Math.abs(cheek.x) / MM < 80, `the cheek ${(Math.abs(cheek.x) / MM).toFixed(1)} mm out (her hair beside it: 86)`);
  }
});

test('One mapping one eye measures her head as the two-eyed one: the stand-in for the other eye is no eye height (Codex T-1550)', async () => {
  const measure = async (left: 'L' | '-', right: 'R' | '-') => {
    const { mesh } = await syntheticStandardBody('1.0', withEyes(new Uint8Array(readFileSync(new URL('../assets/bundled/one/one.vrm', import.meta.url))), left, right));
    return measureArmHead(mesh, headOf(mesh), softModelOf(mesh)!)!;
  };
  const both = await measure('L', 'R');
  for (const one of [await measure('-', 'R'), await measure('L', '-')]) {
    for (const [what, a, b] of [['left cheek', one.cheek.left, both.cheek.left], ['right cheek', one.cheek.right, both.cheek.right], ['chin', one.chin, both.chin], ['mouth', one.mouth, both.mouth]] as [string, Vector3, Vector3][]) {
      assert.ok(a.distanceTo(b) / MM < 0.5, `${what} ${(a.distanceTo(b) / MM).toFixed(2)} mm from the two-eyed head's`);
    }
  }
});

