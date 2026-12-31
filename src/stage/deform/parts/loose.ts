/**
 * The soft layer's parts, step 5: hair, skirts and cloth that NO physics bone moves (MMD rigid bodies, VRM springs). Those that
 * a physics bone moves are not here: the model already swings them.
 *
 * How: a piece is a connected part of the surface (welded points joined by triangles); its kind comes from the names of its materials,
 * its mesh and the bones that carry it (roles.ts); how loose each point is = how little of it physics carries (smoothed over the
 * surface); the fixed end is the piece's highest part (hair hangs from the scalp, a skirt from the waist), the free end its lowest.
 * A piece with no name that says what it is stays unnamed: it is not guessed at, except a skirt by its shape
 * (a piece on the hips that flares well out beyond the legs, `skirtByShape`), which is the least sure result and is told so.
 */
import { groupMean, groupRole, prepOf, smoothGroups, smoothstep, type Prep } from './prep';
import { ROLE_CLOTH, ROLE_HAIR, ROLE_SKIRT } from './roles';
import type { Found, LoosePart, PartFrame, PartSource, Xyz } from './types';

const cache = new WeakMap<PartSource, Found<readonly LoosePart[]>>();
const none = (why: string): Found<readonly LoosePart[]> => ({ part: null, sure: 0, why });
const KIND_NAME = { hair: '头发', skirt: '裙摆', cloth: '衣摆' } as const; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）

export function findLoose(source: PartSource): Found<readonly LoosePart[]> {
  let found = cache.get(source);
  if (!found) { found = computeLoose(prepOf(source)); cache.set(source, found); }
  return found;
}

/** The bone that carries a point most. */
function mainBone(prep: Prep, point: number): number {
  let best = 0;
  for (let k = 1; k < 4; k++) if (prep.weight[point * 4 + k] > prep.weight[point * 4 + best]) best = k;
  return prep.bone[point * 4 + best];
}

interface Piece { groups: number[]; kind: 'hair' | 'skirt' | 'cloth'; byShape: boolean }

function kindOf(role: number): 'hair' | 'skirt' | 'cloth' | null {
  return role & ROLE_HAIR ? 'hair' : role & ROLE_SKIRT ? 'skirt' : role & ROLE_CLOTH ? 'cloth' : null;
}

/** Connected pieces of the groups `take` accepts (all of one kind per piece). */
function pieces(prep: Prep, kindOfGroup: (g: number) => string | null): { groups: number[]; kind: string }[] {
  const seen = new Uint8Array(prep.groups), out: { groups: number[]; kind: string }[] = [];
  for (let g = 0; g < prep.groups; g++) {
    const kind = kindOfGroup(g);
    if (!kind || seen[g]) continue;
    const piece = [g]; seen[g] = 1;
    for (let k = 0; k < piece.length; k++) {
      for (let i = prep.adjStart[piece[k]]; i < prep.adjStart[piece[k] + 1]; i++) { const h = prep.adjList[i]; if (!seen[h] && kindOfGroup(h) === kind) { seen[h] = 1; piece.push(h); } }
    }
    out.push({ groups: piece, kind });
  }
  return out;
}

function computeLoose(prep: Prep): Found<readonly LoosePart[]> {
  const { source } = prep;
  const phys = groupMean(prep, p => prep.physics[p]);
  const named = new Array<string | null>(prep.groups);
  for (let g = 0; g < prep.groups; g++) named[g] = kindOf(groupRole(prep, g));
  const all = pieces(prep, g => named[g]).map(p => ({ ...p, byShape: false }) as Piece).filter(p => p.groups.length >= 15);
  // A skirt by its shape, only if no skirt is named: unnamed pieces on the hips that flare out beyond the legs.
  if (!all.some(p => p.kind === 'skirt')) { const shaped = skirtByShape(prep, phys, named); if (shaped) all.push(shaped); }
  if (!all.length) return none('材质、网格和骨头的名字里都没有头发、裙摆、衣摆，形状上也认不出裙摆'); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  // How loose: how little a physics bone carries it, smoothed over the surface so a piece does not step where one bone ends.
  const free = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) free[g] = 1 - smoothstep(0.1, 0.5, phys[g]);
  const looseness = smoothGroups(prep, free, 2);
  const parts: LoosePart[] = [], p3: [number, number, number] = [0, 0, 0], notes: string[] = [];
  const kinds = ['hair', 'skirt', 'cloth'] as const;
  let sure = 1;
  for (const kind of kinds) {
    const mine = all.filter(p => p.kind === kind);
    if (!mine.length) continue;
    const weights = new Float32Array(prep.groups), hang = new Float32Array(prep.groups), carrier = new Map<number, number>();
    let count = 0, freeEnd = 0;
    for (const piece of mine) {
      // Hung from its top: the fixed end is the piece's highest part (how it is attached), the free end its lowest.
      const reach: { g: number; y: number }[] = [];
      for (const g of piece.groups) {
        if (!(looseness[g] > 0.05)) continue;
        prep.groupPos(g, p3);
        reach.push({ g, y: p3[1] });
        const bone = mainBone(prep, prep.memberList[prep.memberStart[g]]);
        carrier.set(bone, (carrier.get(bone) ?? 0) + looseness[g]);
      }
      if (reach.length < 15) continue;
      const sorted = reach.map(r => r.y).sort((a, b) => b - a);
      const top = sorted[Math.floor(0.05 * (sorted.length - 1))], bottom = sorted[Math.floor(0.95 * (sorted.length - 1))];
      if (!(top - bottom > prep.height * 0.01)) continue; // no length to hang: nothing to let go of
      for (const { g, y } of reach) { weights[g] = looseness[g]; hang[g] = looseness[g] * (1 - smoothstep(bottom, top, y)); }
      count += reach.length; freeEnd += reach.filter(r => r.y < top - 0.6 * (top - bottom)).length;
    }
    if (count < 15) { notes.push(`${KIND_NAME[kind]}：${mine.reduce((n, p) => n + p.groups.length, 0)} 个点都由物理骨带着，或贴着骨架没有自由端`); continue; } // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
    let owner = -1, most = -1;
    for (const [bone, share] of carrier) if (share > most) { most = share; owner = bone; }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let g = 0; g < prep.groups; g++) if (weights[g] > 0) { prep.groupPos(g, p3); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p3[k]); hi[k] = Math.max(hi[k], p3[k]); } }
    const frame: PartFrame = { bone: owner, origin: source.bones[owner].rest, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) };
    parts.push({ kind, frame, weights: prep.spread(weights), hang: prep.spread(hang) });
    notes.push(`${KIND_NAME[kind]}：${count} 个点没有物理骨（${freeEnd} 个靠近自由端）`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
    if (mine.some(p => p.byShape)) sure = Math.min(sure, 0.5);
  }
  // ui-zh-ok: the developer deform notes, Chinese only
  if (!parts.length) return none(notes.join('；'));
  // ui-zh-ok: the developer deform notes, Chinese only
  return { part: parts, sure, why: notes.join('；') };
}

/** An unnamed piece on the hips and the legs' tops that flares out beyond them: a skirt by shape alone (the least sure result here). */
function skirtByShape(prep: Prep, phys: Float32Array, named: (string | null)[]): Piece | null {
  const { source } = prep;
  const hips = source.bone('lowerBody'), legL = source.bone('legLeft'), legR = source.bone('legRight'), kneeL = source.bone('kneeLeft');
  if (hips < 0 || legL < 0 || legR < 0 || kneeL < 0) return null;
  const hipY = source.bones[hips].rest[1], half = Math.abs(source.bones[legL].rest[0] - source.bones[legR].rest[0]) / 2, kneeY = source.bones[kneeL].rest[1];
  if (!(half > prep.height * 0.01) || !(hipY - kneeY > prep.height * 0.05)) return null;
  const carried = prep.subtree(hips, new Set<number>([legL, legR, source.bone('upperBody'), source.bone('neck')]));
  const share = groupMean(prep, p => prep.weightOn(p, carried));
  const found = pieces(prep, g => (named[g] === null && phys[g] < 0.25 && share[g] > 0.6 ? 'shape' : null));
  const p3: [number, number, number] = [0, 0, 0];
  for (const piece of found) {
    if (piece.groups.length < 150) continue;
    const ys: number[] = [], rs: number[] = [];
    for (const g of piece.groups) { prep.groupPos(g, p3); ys.push(p3[1]); rs.push(Math.abs(p3[0] - (source.bones[legL].rest[0] + source.bones[legR].rest[0]) / 2)); }
    const sortedY = [...ys].sort((a, b) => a - b), cut = sortedY[Math.floor(0.3 * (sortedY.length - 1))];
    const lowR = rs.filter((_, i) => ys[i] <= cut).sort((a, b) => a - b);
    const top = sortedY[sortedY.length - 1], bottom = sortedY[0];
    // On the hips (top near the hip joint), reaching down past the thigh's top, and flaring clearly beyond the legs' width at its hem.
    if (Math.abs(top - hipY) < 0.25 * (hipY - kneeY) + 0.1 * prep.height && hipY - bottom > 0.25 * (hipY - kneeY) && lowR[Math.floor(0.9 * (lowR.length - 1))] > 2.2 * half)
      return { groups: piece.groups, kind: 'skirt', byShape: true };
  }
  return null;
}
