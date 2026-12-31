// Codex T-1705 / T-1708 / T-1710 (2026-12-20, research on the bridge, read only; docs/claude/2026-12-20-deepseek-c604-fixes.md "兜帽"):
// the front worn rule (src/unbound/head-skin.ts, DeepSeek c603 #2) asked whether the piece lying inside another was centred within 20° of
// straight ahead. No place to look from made that one angle work for every model:
//  - from the covering piece's own middle (c604 #7), a real CC0 hooded model's face lay 20.3–20.9° below the tall hood's middle: the hood
//    was taken for her face, the chin landed on it (31.8 mm off her face), the cheeks pulled in to ±20.7 mm, the mouth moved 20.7 mm;
//  - a lowered mask inside an open shell needs about 21.6° (H34), while a closed piece behind the mouth over a lock below lies at 20.1°
//    (M23.1): no limit takes both. A hole or a seam in that piece does not tell it apart either (T-1710).
// Now the piece inside is asked what it is shaped like over its own front: a face is a sheet that bulges out; the inside of a mouth is a
// body (entered and left again) or, made as an open cup, hollowed toward the front. Synthetic heads, any model; the real hood when present.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { BufferGeometry, SkinnedMesh } from 'three';
import { MM, ballHead, faceAnchors, openUp, type Ball } from './helpers/head-balls';
import { measureHead } from '../src/unbound/arm-reach-head';
import { faceShaped, SHEET_HEAD, WORN_GAP_HEAD } from '../src/unbound/head-skin';

const R = 90;
const skin: Ball = { radius: R };
const mouthInside = (down: number): Ball => ({ radius: 30, at: [0, -down, 48], grid: [24, 16] });
const mouthCup = (down: number, radius = 30): Ball => ({ radius, at: [0, -down, 48], grid: [24, 16], keep: (_x, _y, z) => z < 0 });
const lockLow: Ball = { radius: 40, at: [0, -110, 0], grid: [24, 16] };
const lockLower: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] };
const lowMask = (down: number): Ball => ({ radius: R, at: [0, -down, 0], keep: (_x, _y, z) => z > 72 });
const openShell: Ball = { radius: 125, keep: (x, y, z) => !(z > 105 && Math.abs(x) < 30 && Math.abs(y + 24) < 34) };

/** Each anchor's distance (mm) from `middle`, by name. */
function radii(mesh: SkinnedMesh, head: Parameters<typeof measureHead>[1], middle: [number, number, number] = [0, 0, 0]) {
  return Object.entries(faceAnchors(measureHead(mesh, head)!)).map(([name, p]) => [name, Math.hypot(p.x / MM - middle[0], p.y / MM - middle[1], p.z / MM - middle[2])] as const);
}
function onFace(what: string, balls: Ball[], middle: [number, number, number] = [0, 0, 0], edit?: (g: BufferGeometry) => void) {
  const { mesh, head } = ballHead(balls);
  edit?.(mesh.geometry);
  for (const [name, r] of radii(mesh, head, middle)) assert.ok(Math.abs(r - R) < 1, `${what}: ${name} ${r.toFixed(1)} mm from her face's middle (her face: ${R} mm)`);
  mesh.geometry.dispose();
}

test('shaped like a face: a sheet bulging out; not a body, not a cup', () => {
  const H = 180, cap = (bulge: number) => Array.from({ length: 81 }, (_, i) => { const x = (i % 9) - 4, y = Math.floor(i / 9) - 4; return [x * 10, y * 10, 80 - bulge * (x * x + y * y)] as [number, number, number]; });
  assert.equal(faceShaped(cap(0.5), cap(0.5).map(() => 1), H), true, 'a face: thin, its middle ahead of its rim');
  // 2026-12-20 (DeepSeek c605 2.1, Codex T-1725): flat is not a face either; a face bulges out by more than WORN_GAP_HEAD of the head.
  assert.equal(faceShaped(cap(0), cap(0).map(() => 1), H), false, 'flat: a sheet, but not bulging out');
  assert.equal(faceShaped(cap(0.5), cap(0.5).map(() => 0.2 * H), H), false, 'a body: deep along most directions');
  assert.equal(faceShaped(cap(-0.5), cap(-0.5).map(() => 1), H), false, 'a cup: its middle behind its rim');
  // Along fewer than half of its directions deep (a nose, lips, a doubled rim) it is still a sheet.
  const some = cap(0.5).map((_, i) => (i < 40 ? 0.3 * H : 1));
  assert.equal(faceShaped(cap(0.5), some, H), true);
  assert.equal(faceShaped([], [], H), false, 'nothing inside');
  assert.ok(SHEET_HEAD > 0.03 && SHEET_HEAD < 0.15 && WORN_GAP_HEAD > 0 && WORN_GAP_HEAD < 0.02, 'the limits stay between what was measured (see head-skin.ts)');
});

test('Codex T-1708: a closed piece behind her mouth over a lock below never takes her face; a mask in an open shell or a wig always is her face', () => {
  for (const down of [23, 23.1, 24, 30]) onFace(`skin + mouth's inside ${down} mm down + lock below`, [skin, mouthInside(down), lockLow]);
  for (const down of [32, 34, 36]) onFace(`mask ${down} mm down in an open shell + lock below`, [lowMask(down), openShell, lockLower], [0, -down, 0]);
  for (const wig of [99, 117]) onFace(`mask in a ${wig} mm wig + lock below`, [lowMask(0), { radius: wig }, lockLower]);
});

test('Codex T-1710: an open edge does not make the inside of her mouth a face (one triangle out of its back, its seam opened)', () => {
  for (const mode of ['hole', 'seam'] as const) for (const down of [24, 30]) onFace(`skin + mouth's inside ${down} mm down (${mode}) + lock below`, [skin, mouthInside(down), lockLow], [0, 0, 0], openUp(mode));
  onFace('skin + mouth\'s inside 23 mm down (closed) + lock below', [skin, mouthInside(23), lockLow]);
});

test("the inside of her mouth made as an open cup (a sheet, hollowed toward the front) never takes her face", () => {
  for (const down of [10, 20, 30]) for (const below of [false, true]) onFace(`cup ${down} mm down${below ? ' + lock below' : ''}`, [skin, mouthCup(down), ...(below ? [lockLow] : [])]);
  onFace('a 40 mm cup', [skin, mouthCup(25, 40)]);
});

test('a tall hood whose own middle sits high above her face is not her face (the real hood, in synthetic form)', () => {
  // Her face: the front of a 90 mm ball. The hood: 120 mm out, stretched up 1.3 and 1.8 times about a middle 80 mm above hers, open in front
  // of her face. Seen from the hood's middle her face lies 23° and 33° down (before: cheeks 103.5 and 107.2 mm out, on the hood).
  for (const up of [1.3, 1.8]) {
    const hood: Ball = { radius: 120, at: [0, 80, -10], stretch: [1, up, 1.05], keep: (x, y, z) => !(z > 40 && Math.abs(x) < 60 && y > -70 && y < 0) };
    onFace(`hood stretched ${up}`, [{ radius: R, keep: (_x, _y, z) => z > 30 }, hood]);
  }
});

// The real model Codex measured: Kay Lousberg's KayKit "Rogue Hooded" VRM (CC0 1.0, shapeweld.com), never committed. Set HOODED_VRM to a
// copy of it to run this; the synthetic tests above always run.
const hooded = process.env.HOODED_VRM;
test('the real hooded model: cheeks, chin and mouth back where they were before c604 #7 (chin and mouth on her face, not the hood)', { skip: !hooded || !existsSync(hooded) ? 'HOODED_VRM not set' : false }, async () => {
  const bytes = new Uint8Array(readFileSync(hooded!));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '8e81cd8b5bbcf4104c977c8c0f1d207a8782023497ad5700a171c114dd053b65');
  const { syntheticStandardBody } = await import('./helpers/unbound-vrm');
  const { measureArmHead } = await import('../src/unbound/measured-arm-head');
  const { softModelOf } = await import('../src/stage');
  const body = await syntheticStandardBody('1.0', bytes), head = body.mesh.skeleton.bones.find(b => b.name === '頭')!; // ui-zh-ok: MMD bone name
  const shape = measureArmHead(body.mesh, head, softModelOf(body.mesh)!)!;
  assert.equal(shape.facePath, 'geometry', 'no eye bones, no face morphs: the shapes alone (2026-12-20)');
  // Codex T-1684 (base c6075b9ca, before c604 #7): mm, head-local.
  const before = { 'left cheek': [63.106, 224.22, 425.964], 'right cheek': [-63.068, 224.239, 425.964], chin: [0, -13.679, 239.582], mouth: [-5.091, 140.953, 434.952] };
  for (const [name, p] of Object.entries(faceAnchors(shape))) {
    const want = before[name as keyof typeof before], d = Math.hypot(p.x / MM - want[0], p.y / MM - want[1], p.z / MM - want[2]);
    assert.ok(d < 0.01, `${name}: ${d.toFixed(3)} mm from where it was before c604 #7`);
  }
});
