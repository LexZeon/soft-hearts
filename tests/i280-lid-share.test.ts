/**
 * I-280 (docs/claude/2026-12-05-one-close-eyes.md): the lid ceiling in closure, not in weights.
 *  - Pure: lidShapeShare reads how much of the opening a lid shape closes against the blink (upper lid drop + lower lid rise); 0 for a shape
 *    off the lids, at most 1. lidsUnderCeiling with shares: blink + share · shape ≤ ceiling, a full closure reaches it; `true` and `false`
 *    are the I-175 rule and "no overlap" as before.
 *  - The bundled models, through the engine's own reading (an MMD mesh's geometry; a VRM's face registered by its standard body): Gene's
 *    smile eyes are nearly a full shut eye (the I-175 rule was tuned on her, so she is as before within a few hundredths), One's are about
 *    half. On One a smile at 0.3 with a full closure asked shuts her eye at the middle of the lid with the share, and left a slit open with
 *    the old rule (the iris showed through every blink while she smiled).
 *  - I-281 step 3: the bundled One is her author's file again, whose blink sinks far past shut; she is read as every page loads her, after
 *    her lids are redrawn in memory at load (src/unbound/model/figure-body.ts), not as a copy reshaped by hand (I-280's, retired).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture, type Mesh, type Object3D } from 'three';
import { lidShapeShare, lidsUnderCeiling } from '../shared/behaviors/part-mix/lids-head';
import { LID_CLOSING, readLids, type LidClosingFace } from '../shared/behaviors/part-mix/lid-closing';
import { PART_MIX_KNOBS } from '../shared/behaviors/part-mix/knobs';
import { MORPH_ALIASES, normalizeProfileName, type MorphSlot } from '../shared/foundation/universal-skeleton';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { shutLidsAtClosingPoint } from '../src/unbound/model/lid-closing';
import { faceGeometryOf, type FaceGeometryView } from '../src/unbound/model/face-geometry';
import { loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

test('lidShapeShare: the share of the opening a shape closes against the blink', () => {
  // vertices 0..3: upper lid (the blink lowers them), 4..5: lower lid (raises them), 6: a small blink move under a fifth (not lid), 7: off the lid
  const blink = [-10, -8, -6, -3, 3, 2, -1, 0];
  const share = (shape: number[]) => lidShapeShare(blink.length, v => blink[v], v => shape[v]);
  assert.ok(close(share(blink.map(y => y / 2)), 0.5), 'half the blink is half a shut eye');
  assert.ok(close(share(blink), 1), 'the blink itself is a full share');
  // upper mean drop 6.75 (blink) vs 1.5 (shape); lower mean rise 2.5 vs 4: (1.5 + 4) / (6.75 + 2.5)
  assert.ok(close(share([-1.5, -1.5, -1.5, -1.5, 4, 4, 0, 0]), 5.5 / 9.25), 'a smile-eye shape: a little of the upper lid, more than the blink of the lower');
  assert.equal(share([0, 0, 0, 0, 0, 0, 0, -5]), 0, 'a shape off the lids shares nothing (the old "no overlap")');
  assert.equal(share(blink.map(y => y * 3)), 1, 'never more than a blink (the I-175 bound)');
  assert.equal(lidShapeShare(3, () => 0, () => -1), 0, 'a blink that moves nothing: no share');
  assert.ok(share(blink.map(y => -y)) === 0, 'a shape that opens the eye counts for nothing, not below 0');
});

test('lidsUnderCeiling with shares: blink + share · shape never passes the ceiling and a full closure reaches it; true and false as before', () => {
  assert.deepEqual(lidsUnderCeiling(1, 0.3, 0, PART_MIX_KNOBS, undefined, { smileEyes: 0.5, jitome: 0 }), { blink: 0.85, smileEyes: 0.3, jitome: 0 });
  assert.deepEqual(lidsUnderCeiling(1, 0.6, 0, PART_MIX_KNOBS, undefined, true), lidsUnderCeiling(1, 0.6, 0), 'true: every share 1 (I-175)');
  assert.deepEqual(lidsUnderCeiling(1, 0.6, 0.2, PART_MIX_KNOBS, undefined, { smileEyes: 0, jitome: 0 }), lidsUnderCeiling(1, 0.6, 0.2, PART_MIX_KNOBS, undefined, false), 'shares 0: nothing capped, as "no overlap"');
  for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) for (const k of [0, 0.25, 0.49, 0.97, 1]) {
    const c = a / 20, s = b / 20, j = (20 - b) / 40, out = lidsUnderCeiling(c, s, j, PART_MIX_KNOBS, undefined, { smileEyes: k, jitome: k / 2 });
    const closed = out.blink + Math.max(k * out.smileEyes, (k / 2) * out.jitome);
    assert.ok(closed <= PART_MIX_KNOBS.lidCeiling + 1e-12, `${c} ${s} ${k}`);
    if (c === 1) assert.ok(close(closed, PART_MIX_KNOBS.lidCeiling, 1e-12), 'a full closure shuts the eye exactly');
    assert.equal(out.smileEyes, s, 'the shapes are never moved');
  }
});

/** The share of a slot's morph against the blink, as the intent layer reads it (its own geometry or the registered face). */
function shareOn(mesh: { geometry?: unknown; morphTargetDictionary?: Record<string, number> }, slot: MorphSlot): number {
  const dictionary = mesh.morphTargetDictionary ?? {}, names = new Map(Object.entries(dictionary).map(([k, i]) => [normalizeProfileName(k), i]));
  const index = (s: MorphSlot) => { for (const alias of MORPH_ALIASES[s]) { const i = names.get(normalizeProfileName(alias)); if (i !== undefined) return i; } return -1; };
  const geometry = faceGeometryOf(mesh) as FaceGeometryView, base = geometry.getAttribute('position')!, b = index('blink'), s = index(slot);
  assert.ok(b >= 0 && s >= 0, `the model has a blink and ${slot}`);
  const mb = geometry.morphAttributes!.position![b], ms = geometry.morphAttributes!.position![s], rel = geometry.morphTargetsRelative === true;
  return lidShapeShare(base.count, v => mb.getY(v) - (rel ? 0 : base.getY(v)), v => ms.getY(v) - (rel ? 0 : base.getY(v)));
}

test('bundled Gene: her smile eyes are nearly a full shut eye, so the lid rule tuned on her stays as it was', async () => {
  const gene = await loadPublicGeneForTargets();
  try {
    const smile = shareOn(gene.mesh, 'smileEyes');
    console.log(`Gene smile-eye share ${smile.toFixed(3)}`);
    assert.ok(smile >= 0.9 && smile <= 1, `Gene ${smile}`);
  } finally { gene.close(); }
});

test('bundled One: her smile eyes are about half a shut eye; smiling at 0.3 with a full closure asked shuts her eye with the share, a slit stayed open with the old rule', async () => {
  const loaded = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false });
  // As loadFigureBody does with 闭眼修整 on (the default): her lids redrawn first, then the standard body (whose face the shares are read off).
  const lids = shutLidsAtClosingPoint(slot => loaded.expression(slot));
  assert.equal(lids.blink.reshaped, true, `her author's blink sinks past shut and is redrawn at load (${lids.blink.why})`);
  const body = StandardBody.of(loaded);
  try {
    const share = shareOn(body.mesh, 'smileEyes');
    console.log(`One smile-eye share ${share.toFixed(3)} (read through the standard body's face)`);
    assert.ok(share > 0.35 && share < 0.6, `One ${share}`);
    // The middle of her eyes, read from the skin's own eye openings (no vertex numbers; DeepSeek C-474): each middle upper-margin vertex
    // where it lands after the blink and the smile, against the lower margin read at that x. Her author's lid slides 1.3 to 2.5 mm sideways
    // as it closes (the redraw keeps the slide), so a vertical pair would compare her lid with another point of the lower lid (it read
    // 0.32 mm open on a lid 0.30 mm past).
    let skin: Mesh | null = null;
    loaded.object.traverse((o: Object3D) => { const m = o as Mesh; if (!skin && m.isMesh && [m.material].flat().some(mat => /Face_00_SKIN/.test(mat?.name ?? ''))) skin = m; });
    assert.ok(skin, 'the face skin');
    const g = (skin as Mesh).geometry, pos = g.getAttribute('position'), dict = (skin as Mesh).morphTargetDictionary!;
    const close_ = g.morphAttributes.position[dict.Fcl_EYE_Close], joy = g.morphAttributes.position[dict.Fcl_EYE_Joy], rel = g.morphTargetsRelative === true;
    type Axis = 'getX' | 'getY';
    const offset = (shape: typeof close_, axis: Axis, v: number) => shape[axis](v) - (rel ? 0 : pos[axis](v));
    const moved = (axis: Axis, v: number, b: number, s: number) => pos[axis](v) + b * offset(close_, axis, v) + s * offset(joy, axis, v);
    const openings = readLids({ count: pos.count, index: g.index!.array, x: v => pos.getX(v), y: v => pos.getY(v), z: v => pos.getZ(v),
      blinkDy: v => offset(close_, 'getY', v) } satisfies LidClosingFace).openings;
    assert.ok(openings.length >= 2, `both eyes' openings read off her skin (${openings.length})`);
    const gapMm = (b: number, s: number) => {
      let worst = -Infinity;
      for (const o of openings) {
        const x0 = pos.getX(o.upper[0]), span = pos.getX(o.upper[o.upper.length - 1]) - x0;
        const l = o.lower.map(v => ({ x: moved('getX', v, b, s), y: moved('getY', v, b, s) })).sort((p, q) => p.x - q.x);
        const lowerAt = (x: number) => { let i = 1; while (i < l.length - 1 && l[i].x < x) i++; return l[i - 1].y + (x - l[i - 1].x) * (l[i].y - l[i - 1].y) / (l[i].x - l[i - 1].x); };
        for (const u of o.upper) {
          const at = (pos.getX(u) - x0) / span;
          if (at < LID_CLOSING.middleFrom || at > LID_CLOSING.middleTo) continue;
          worst = Math.max(worst, moved('getY', u, b, s) - lowerAt(moved('getX', u, b, s)));
        }
      }
      return 1000 * worst;
    };
    const now = lidsUnderCeiling(1, 0.3, 0, PART_MIX_KNOBS, undefined, { smileEyes: share, jitome: 0 }), before = lidsUnderCeiling(1, 0.3, 0);
    console.log(`One, smile 0.3 + closure 1: blink ${now.blink.toFixed(3)} gap ${gapMm(now.blink, 0.3).toFixed(2)} mm; old rule blink ${before.blink.toFixed(3)} gap ${gapMm(before.blink, 0.3).toFixed(2)} mm; a full blink alone ${gapMm(1, 0).toFixed(2)} mm`);
    // Her closed eyes are a full blink (I-281 step 1: the showcase face, the kiss and the hug write 1).
    assert.ok(gapMm(1, 0) <= 0 && gapMm(1, 0) > -1, `a full blink alone shuts her eye, just past (redrawn at load: ${gapMm(1, 0).toFixed(2)} mm)`);
    assert.ok(gapMm(now.blink, 0.3) <= 0.3, 'smiling: her eye shuts with the share');
    assert.ok(gapMm(before.blink, 0.3) > 1, 'with every share 1 the eye stayed open more than a millimetre');
  } finally { body.dispose(); }
  // Disposed, the body forgets where its face is read, like its capsules and soft model (DeepSeek C468-B): the mesh's own geometry again.
  assert.equal(faceGeometryOf(body.mesh), body.mesh.geometry, 'a disposed body no longer hands out its face');
});
