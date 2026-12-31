/**
 * Which of the head's large pieces her face's own morphs name, and which pieces join them into one face, for head-skin.ts on its 'anatomy'
 * path. Split out of head-skin.ts on 2026-12-20, round 2 (docs/claude/2026-12-20-face-skin-anchors.md "第二轮"; DeepSeek c606 section 3,
 * Codex T-1753 / T-1756 / T-1757 / T-1760 / T-1761).
 *
 * Round 1 let any large piece both morph families move vote, and gave every moved piece the face points. DeepSeek c606 showed what that lets
 * through on an uploaded model: morphs that move the hair or the whole head made a wig her face (89 mm off); a mouth's inside that a blink
 * also moves became her face (42 mm inside); a face split top and bottom lost its unmoved lower half, so the chin sat on the seam. Codex
 * T-1753 / T-1761: three mouth-moved points on an open shell gave the shell the chin (61 mm off, the palm 69 mm off at the end of a reach);
 * T-1756 / T-1760: taking only pieces both families move, or asking for a shared edge, drops a real chin (100 mm) once a face is split or
 * its halves are 0.01 mm apart. So:
 *  - A family that moves (nearly) all of a piece moves it whole: the teeth, the tongue, an eyeball, or the whole head or hair. That is no
 *    sign of her face's skin, which a mouth or a blink moves only in part (measured: 5–24 % of the face pieces of the bundled models; 43 %
 *    on an eye's surround that only the lids move). Its votes do not count (movesWhole). When nothing is left, the morphs give up.
 *  - Which pieces count as her face is decided in head-skin.ts by the shapes, as on the other paths, with the morphs saying what lies inside:
 *    a moved piece is not exempt from being worn over her face (only the pieces both families move are), and one of those is worn when
 *    another that is shaped like a face lies inside it in front.
 *  - Her face also takes in the unmoved large pieces that continue her face's surface along the front (`meetsFace`): a lower face or a
 *    chin cut from the moved piece. Not by a shared edge (T-1760): by meeting it, within the worn gap, in a neighbouring direction.
 */

/** Per piece root: its points' count, and how many of them the mouth's shapes and the blink shapes move. */
export interface Anatomy {
  /** The large pieces her face's morphs move (ANATOMY_MIN_POINTS or more points, either family). */
  pieces: ReadonlySet<number>;
  /** Of those, the ones both families move in part (each ANATOMY_MIN_POINTS or more, neither moving it whole). */
  both: ReadonlySet<number>;
}
/** A large piece is her face's own when her face's morphs move at least this many of its points (a stray vertex of a lock is not). */
export const ANATOMY_MIN_POINTS = 3;
/**
 * Whether a family moves every point of a piece (`moved` of its `size` points): the piece moves whole, not a face's skin in part (DeepSeek
 * c606 3.1, 3.2). A face's skin always keeps points a mouth or a blink leaves where they are (where it meets the neck, the ears, the scalp);
 * teeth, a tongue, an eyeball, a highlight, or a whole head or wig moved at once keep none. Measured: the bundled models' face pieces are
 * moved 5–24 % by each family, an eye's surround 43 % by the lids; teeth, eyeballs and their highlights 100 %; nothing in between.
 *
 * Round 3 (DeepSeek c607 #5, Codex T-1779 D27): until then a share, 90 % (RIGID_SHARE). A blink moving 95 % of a face's skin over a hidden
 * body voided her face's vote, and the anchors sank 10 mm onto the body; a mouth shape moving 172 of a flat inner sheet's 192 points kept
 * its vote and 173 did not. A share has an edge on both sides; "every point" has none: a piece moved all but one point votes, and what
 * keeps such a piece off her face is where it lies (head-skin.ts: inside her face, worn over it, or a flat thing inside a still piece).
 */
export const movesWhole = (moved: number, size: number): boolean => moved >= size;
/** movedPoints bits (face-evidence.ts): moved by the mouth's shapes, by the blink shapes. */
const LIPS = 1, LIDS = 2;

/**
 * Her face's own pieces, by the rig: the large pieces her mouth or blink morphs move (`pieces`), and those both families move in part
 * (`both`: her face's skin carries the lips and the lids). Codex T-1732: what an あ moves most is the teeth, and the mouth's inside moves as
 * much as her lips on VRoid faces, so neither the largest move nor the mouth alone can name her face; the lids alone move eye whites and
 * lines as well. None in `both` (a face split between the lips and the lids, blinks that only swap a texture, morphs that move whole pieces):
 * null, and the shapes decide.
 */
export function anatomyOf(moved: ArrayLike<number> | null | undefined, n: number, big: ReadonlySet<number>, root: (i: number) => number): Anatomy | null {
  if (!moved) return null;
  const hits = new Map<number, number[]>(), size = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const r = root(i);
    if (!big.has(r)) continue;
    size.set(r, (size.get(r) ?? 0) + 1);
    if (!moved[i]) continue;
    const k = hits.get(r) ?? [0, 0];
    if (moved[i] & LIPS) k[0]++;
    if (moved[i] & LIDS) k[1]++;
    hits.set(r, k);
  }
  const pieces = new Set([...hits].filter(([, k]) => k[0] + k[1] >= ANATOMY_MIN_POINTS).map(([r]) => r));
  // A family's votes on a piece it moves whole do not count.
  const votes = (r: number, k: number) => (movesWhole(k, size.get(r) ?? 0) ? 0 : k);
  const both = new Set([...hits].filter(([r, k]) => votes(r, k[0]) >= ANATOMY_MIN_POINTS && votes(r, k[1]) >= ANATOMY_MIN_POINTS).map(([r]) => r));
  return both.size ? { pieces, both } : null;
}

/** A piece's nearest and farthest surface from the head's middle, per direction bin (head-skin.ts lookFromMiddle). */
export interface Range { min: Float32Array; max: Float32Array }

/**
 * A piece continuing her face lies beside it: it covers less than this share of the front directions her face covers. A wig, a hood or a
 * head's base covers all of them (from a middle a long tail drags out of the head a wig no longer reads as worn: DeepSeek c605 2.3 with face
 * morphs); a lower face cut from the upper one only the row at the cut.
 */
export const BESIDE_SHARE = 0.5;
/**
 * Whether piece `own` continues her face's surface: it lies beside her face (BESIDE_SHARE), and in some front direction it covers, one of
 * `face`'s pieces covers that direction or a neighbouring one (bins `around` wide, `up` high) at a distance from the head's middle within
 * `gap` of its own (their nearest-to-farthest spans overlap, widened by `gap`). A lower face cut from the upper one meets it at the cut,
 * 0.01 or 0.5 mm apart alike; a shell over her face lies a worn gap outside it (and is worn, so never asked), the mouth's inside lies far
 * behind it, a lock below the chin meets it in no front direction.
 */
export function meetsFace(own: Range, face: readonly Range[], fronts: readonly number[], around: number, up: number, gap: number): boolean {
  // Beside her face, not over or under it: it covers under BESIDE_SHARE of the front directions her face covers.
  let faced = 0, shared = 0;
  for (const b of fronts) {
    if (!face.some(f => f.max[b] > -Infinity)) continue;
    faced++;
    if (own.max[b] > -Infinity) shared++;
  }
  if (!(shared < BESIDE_SHARE * faced)) return false;
  if (layered(own, face, fronts, around, up)) return false;
  return touchesFace(own, face, fronts, around, up, gap);
}

/**
 * Whether piece `own` touches her face's surface in front: in some front direction it covers, one of `face`'s pieces covers that direction or
 * a neighbouring one at a distance from the head's middle within `gap` of its own (meetsFace's test without its "beside", which the shapes'
 * paths do not ask: face anchors round 8). A piece passing into her head from below lies far inside her face's distance wherever it is in
 * front, and touches it nowhere.
 */
export function touchesFace(own: Range, face: readonly Range[], fronts: readonly number[], around: number, up: number, gap: number): boolean {
  for (const b of fronts) {
    if (!(own.max[b] > -Infinity)) continue;
    const u = Math.floor(b / around), a = b % around;
    for (let du = -1; du <= 1; du++) {
      if (u + du < 0 || u + du >= up) continue;
      for (let da = -1; da <= 1; da++) {
        const n = (u + du) * around + (a + da + around) % around;
        for (const f of face) if (f.max[n] > -Infinity && own.min[b] <= f.max[n] + gap && f.min[n] <= own.max[b] + gap) return true;
      }
    }
  }
  return false;
}

/**
 * Round 3 (DeepSeek c607 #2): whether piece `own` lies over or under her face rather than continuing it. A piece continuing her face
 * reaches directions her face does not (a chin below the cut, a side cut off), and shares with it only the row along their seam: every front
 * direction both cover borders (in a neighbouring bin) one that only `own` covers. A chin strap, a side fringe or a beard lying a millimetre
 * outside her skin covers only directions her face covers too, at about her face's distance: within the worn gap (1 % of the head's height,
 * 1.8 mm), so the gap alone let it in and the chin and the cheek sat on it (1–1.5 mm off her face). Not a distance or a share: which
 * directions it adds.
 */
export function layered(own: Range, face: readonly Range[], fronts: readonly number[], around: number, up: number): boolean {
  const onFace = (b: number) => face.some(f => f.max[b] > -Infinity), onOwn = (b: number) => own.max[b] > -Infinity;
  for (const b of fronts) {
    if (!onOwn(b) || !onFace(b)) continue;
    const u = Math.floor(b / around), a = b % around;
    let seam = false;
    for (let du = -1; du <= 1 && !seam; du++) {
      if (u + du < 0 || u + du >= up) continue;
      for (let da = -1; da <= 1 && !seam; da++) { const n = (u + du) * around + (a + da + around) % around; if (onOwn(n) && !onFace(n)) seam = true; }
    }
    if (!seam) return true;
  }
  return false;
}
