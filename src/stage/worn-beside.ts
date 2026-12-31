/**
 * How far what she wears stands out beside and before her, from her waist to below her knees (I-314): a hand let hang beside her has to lie on it, not in it. Read
 * once a model from its own shape (skirt, coat, trousers or bare legs alike), her arms and what hangs from her head left out. In her thighs' lengths, about the
 * middle between her hip joints: the same numbers on any skeleton that stands for her.
 */
import type { SkinnedMesh } from 'three';
import { softModelOf } from './deform/models';
import { softSourceOf } from './deform/find';
import { partSourceFromMmd } from './deform/parts/source';
import type { PartSource } from './deform/parts/types';
import { wornBy } from './worn';

/** Row i: heights from top − i·step down to top − (i + 1)·step. */
export interface Beside { readonly top: number; readonly step: number; readonly half: readonly number[]; readonly front: readonly number[] }
export const BESIDE = Object.freeze({ top: 0.6, step: 0.12, rows: 16, /** The outermost few points are a ribbon or a stray corner. */ share: 0.985 });

export function besideOf(source: PartSource): Beside | null {
  const bones = source.bones, at = (slot: Parameters<PartSource['bone']>[0]) => source.bone(slot), left = at('legLeft'), right = at('legRight'), knee = at('kneeLeft'), other = at('kneeRight'); if (Math.min(left, right, knee, other) < 0) return null;
  const L = bones[left].rest, R = bones[right].rest, mid = [0, 1, 2].map(k => (L[k] + R[k]) / 2), thigh = mid[1] - (bones[knee].rest[1] + bones[other].rest[1]) / 2; if (!(thigh > 0)) return null;
  const not = new Set([at('armLeft'), at('armRight'), at('shoulderLeft'), at('shoulderRight'), at('neck'), at('head')].filter(i => i >= 0));
  const hers = bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = bones[b].parent, n++) if (not.has(b)) return false; return true; });
  const K = BESIDE, xs: number[][] = Array.from({ length: K.rows }, () => []), zs: number[][] = Array.from({ length: K.rows }, () => []);
  for (const mesh of source.meshes) for (let v = 0; v < mesh.rest.length / 3; v++) {
    const row = Math.floor((K.top - (mesh.rest[v * 3 + 1] - mid[1]) / thigh) / K.step); if (!(row >= 0 && row < K.rows)) continue;
    let main = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + main]) main = k;
    if (!(mesh.weight[v * 4 + main] > 0) || !hers[mesh.bone[v * 4 + main]]) continue;
    const z = (mesh.rest[v * 3 + 2] - mid[2]) / thigh; if (z > -0.35) xs[row].push(Math.abs(mesh.rest[v * 3] - mid[0]) / thigh); if (z > 0) zs[row].push(z);
  }
  const outer = (list: number[]) => list.length < 8 ? 0 : list.sort((a, b) => a - b)[Math.floor(K.share * (list.length - 1))], half = xs.map(outer), front = zs.map(outer);
  for (const list of [half, front]) for (let i = 1; i < K.rows - 1; i++) if (!list[i]) list[i] = Math.min(list[i - 1], list[i + 1]) || Math.max(list[i - 1], list[i + 1]); // a long panel has no points in some rows
  return { top: K.top, step: K.step, half, front };
}
/** Between the rows; 0 above and below them. */
export function besideAt(list: readonly number[], beside: Beside, height: number): number {
  const at = (beside.top - height) / beside.step - 0.5, i = Math.floor(at), u = at - i, of = (k: number) => list[k] ?? 0; return of(i) * (1 - u) + of(i + 1) * u;
}
const known = new WeakMap<SkinnedMesh, Beside | null>();
/** The model this mesh is, or stands for (a VRM's standard skeleton). */
export function wornBeside(mesh: SkinnedMesh): Beside | null {
  let beside = known.get(mesh);
  if (beside === undefined) { beside = null; try { const loaded = softModelOf(mesh); beside = besideOf(loaded ? softSourceOf(loaded) : partSourceFromMmd(mesh)); } catch { /* an unreadable mesh: nothing to keep off */ } known.set(mesh, beside); }
  return beside;
}
/** What of it her two hands cannot go before her for: sleeves so wide that two of them crossed are one white band (I-312), a skirt that stands out so far in front that a hand held there is in it. */
export interface InTheWay { readonly sleeves: boolean; readonly skirt: boolean }
export const IN_THE_WAY = Object.freeze({ sleeve: 0.36, /** Her thighs' lengths out in front, so far below her hips. */ skirt: 0.55, below: 0.4 });
export const inTheWayOf = (sleeve: number, beside: Beside | null): InTheWay => ({ sleeves: sleeve > IN_THE_WAY.sleeve, skirt: !!beside && besideAt(beside.front, beside, -IN_THE_WAY.below) > IN_THE_WAY.skirt });
export const inTheWay = (mesh: SkinnedMesh): InTheWay => inTheWayOf(wornBy(mesh).sleeve, wornBeside(mesh));
