/**
 * I-291: what a press on her hair takes hold of, on any model: her hair as it is drawn (every triangle of a hair material, physics bones or not),
 * how far each point of it is from where that hair is rooted, and the lock around a pressed point. Pure numbers; read only.
 *
 * Unit of everything here: her head's width. The space is her head's own (`HeadFrame`): x to a side, y up, z the way her face looks, 0 the middle
 * of the head, so it goes with her head and needs no pose.
 *
 *  - Built once per model (`HairStrands`), in slices between frames: hair points welded by place (seams and doubled faces are one point), then
 *    along the surface from each piece's root: the end nearest the crown.
 *  - A press (`lock`): the line the hair runs along through the pressed point, root to tip. A point near that line goes with the hand by how far
 *    along it lies (nothing at the root, all of it from the pressed point on) and less the farther beside it (the locks next to it follow a
 *    little). Below the hand a strand goes much as it does above, so it hangs from the hand and does not fold back.
 *  - A small thing sitting in her hair (a clip, a flower, a stud) goes whole with the hair under it. Her scalp, her face and what she wears never move.
 */
import { Matrix4, Vector3, type Bone, type Material, type Mesh, type SkinnedMesh } from 'three';
import { SKIN, corners, isHairMaterial, type HeadFrame } from './head-shape';
import { ROLE_EYE, ROLE_FACE_DETAIL, ROLE_HIGHLIGHT, ROLE_OVER_EYE, roleOfName } from './deform/parts/roles';

/** May this be something worn in her hair? Never her own face or eyes; where it sits decides the rest (`HairStrands.rides`). */
const mayRide = (m: Material): boolean => !SKIN.test(m.name) && !(roleOfName(m.name) & (ROLE_EYE | ROLE_FACE_DETAIL | ROLE_HIGHLIGHT | ROLE_OVER_EYE));
const ease = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** Points nearer than this are one point; roots: as near the crown as the piece's nearest, give or take this much. */
const WELD = .002, ROOT_BAND = .04;
/** Beside the line: all of the pull up to CORE, none from REACH on. */
const CORE = .05, REACH = .27;
/** Pressed this near its root, hair still gives a little. */
const SHORT = .08;
/** Below the hand a point goes by what its own hair does above it, however it curls away from the line; that fades over this length. */
const HANG = .3;
/** Past the end of the pressed strand, how far (head widths) longer hair in its line still goes along. */
const BELOW = .35;
/** From its root to the hand hair is drawn nearly straight, 0 to 1. */
const taut = (t: number): number => Math.min(1, Math.max(0, t)) ** 1.25;

/** A piece no larger than this goes whole with the hair it touches: [of a hair material, of another] (a big flower is half a head, corner to corner more; pieces of it that touch are one thing), and what touching is. */
const SMALL = [.3, .8], TOUCH = .06;

/** Added to `grip` of a piece that lies over the hair: it stays over it (toward the one who looks) however the hair beside it is drawn. */
export const OVER = 2;
/** Which share of the pull a point takes: `grip` moves with the hand, `tip` with the end that swings after it. */
export interface HairLock {
  /** Per mesh (as given), per vertex: grip, tip. Null: nothing of that mesh. */
  readonly shares: readonly (Float32Array | null)[];
  /** How far along the hair the press is (from its root), and how far the hand may take it. */
  readonly along: number; readonly limit: number;
}

export class HairStrands {
  /** Per mesh, per vertex: its welded point, or -1 (not hair). */
  private readonly pointOf: Int32Array[] = [];
  private readonly at: number[] = [];
  private fromRoot = new Float64Array(0);
  private before = new Int32Array(0);
  private start = new Int32Array(0);
  private near = new Int32Array(0);
  /** Small pieces: the hair points under each (nearest first), and which piece each point is of, or -1. */
  private readonly under: number[][] = [];
  /** The same pieces: does it lie on the outside of the hair it touches? */
  private readonly over: boolean[] = [];
  private on = new Int32Array(0);
  /** Hair points, nearest their root first. */
  private order = new Int32Array(0);
  /** Materials other than hair with something in her hair: they are drawn moved too. */
  readonly worn = new Set<Material>();
  private done = false;
  private readonly work: Generator<void>;

  /** `frame`: her head as measured (measureHead). Read from the hair as it was bound, so a pose or a swing meanwhile changes nothing. */
  constructor(private readonly meshes: readonly Mesh[], head: Bone, private readonly frame: HeadFrame) {
    const fromBone = new Matrix4().copy(frame.toBone).invert();
    this.work = this.build(meshes.map(mesh => {
      const skin = mesh as SkinnedMesh, slot = skin.isSkinnedMesh ? skin.skeleton.bones.indexOf(head) : -1;
      return new Matrix4().copy(fromBone).multiply(slot >= 0 ? new Matrix4().multiplyMatrices(skin.skeleton.boneInverses[slot], skin.bindMatrix)
        : new Matrix4().copy(head.matrixWorld).invert().multiply(mesh.matrixWorld));
    }));
  }
  get ready(): boolean { return this.done; }
  get points(): number { return this.at.length / 3; }

  /** Goes on for about `ms`; true once it is all there. */
  step(ms = 5): boolean {
    const until = performance.now() + ms;
    while (!this.done && performance.now() < until) if (this.work.next().done) this.done = true;
    return this.done;
  }
  finish(): void { while (!this.done) if (this.work.next().done) this.done = true; }

  private *build(into: readonly Matrix4[]): Generator<void> {
    let now: Material | null = null;
    const welded = new Map<number, number>(), v = new Vector3(), grid = (n: number) => Math.round(n / WELD) + 65536, edges: number[] = [];
    const goesOn: number[] = [], from: (Material | null)[] = [], laid: [Material, number][] = [];
    let n = 0;
    for (const [m, mesh] of this.meshes.entries()) {
      const { position } = mesh.geometry.attributes, own = new Int32Array(position.count).fill(-1), seen: number[] = [], as: (Material | null)[] = [];
      corners(mesh, (material, inferred) => {
        if (this.frame.islands) {
          if (!inferred) return false;
          this.worn.add(material); now = null; return true;
        }
        const hair = isHairMaterial(material);
        if (hair || mayRide(material)) { now = hair ? null : material; return true; }
        return false;
      }, i => { seen.push(i); as.push(now); }, this.frame.islands);
      for (const [k, i] of seen.entries()) if (own[i] === -1) {
        v.fromBufferAttribute(position, i).applyMatrix4(into[m]);
        // Worn things: only what is about her head at all (a piece that goes on past it is no hair clip).
        const key = as[k] && !(Math.abs(v.x) < 1 && Math.abs(v.z) < 1 && v.y > -.8) ? NaN : 2 * (grid(v.x) + 131072 * (grid(v.y) + 131072 * grid(v.z))) + (as[k] ? 1 : 0);
        let point = Number.isFinite(key) ? welded.get(key) : -2;
        if (point === undefined) { point = this.at.length / 3; welded.set(key, point); this.at.push(v.x, v.y, v.z); from.push(as[k]); }
        own[i] = point;
        if (as[k] && point >= 0) laid.push([as[k]!, point]); // two materials may share a point: each is drawn with it
        if (++n % 500 === 0) yield;
      }
      for (let k = 0; k + 2 < seen.length; k += 3) {
        const [a, b, c] = [own[seen[k]], own[seen[k + 1]], own[seen[k + 2]]];
        if (a >= 0 && b >= 0 && c >= 0) edges.push(a, b, b, c, c, a); else goesOn.push(...[a, b, c].filter(p => p >= 0));
        if ((k & 1535) === 0) yield;
      }
      this.pointOf.push(own);
      yield;
    }
    const count = this.points, start = this.start = new Int32Array(count + 1);
    for (const p of edges) start[p + 1]++;
    for (let i = 0; i < count; i++) start[i + 1] += start[i];
    const fill = start.slice(), near = this.near = new Int32Array(edges.length);
    for (let i = 0; i < edges.length; i += 2) { near[fill[edges[i]]++] = edges[i + 1]; near[fill[edges[i + 1]]++] = edges[i]; }
    yield;
    this.fromRoot = new Float64Array(count).fill(Infinity); this.before = new Int32Array(count).fill(-1);
    this.on = new Int32Array(count).fill(-1);
    const piece = new Int32Array(count).fill(-1), whole = new Set(goesOn), small: number[][] = [], rooted: number[] = [];
    for (let first = 0, id = 0; first < count; first++) if (piece[first] < 0) {
      const own = [first]; piece[first] = id++;
      for (let k = 0; k < own.length; k++) for (let i = start[own[k]]; i < start[own[k] + 1]; i++) if (piece[near[i]] < 0) { piece[near[i]] = piece[first]; own.push(near[i]); }
      const size = Math.hypot(...[0, 1, 2].map(axis => { let low = Infinity, high = -Infinity; for (const p of own) { const x = this.at[p * 3 + axis]; low = Math.min(low, x); high = Math.max(high, x); } return high - low; }));
      if (size < SMALL[from[first] ? 1 : 0] && !own.some(p => whole.has(p))) small.push(own);
      else if (!from[first]) { yield* this.walk(own); for (const p of own) rooted.push(p); }
    }
    for (const own of this.together(small, p => from[p])) {
      const worn = from[own[0]], { under, over } = this.touching(own, rooted, !!worn);
      if (under.length) { for (const p of own) this.on[p] = this.under.length; this.under.push(under); this.over.push(over); }
      else if (!worn) { yield* this.walk(own); for (const p of own) rooted.push(p); }
      yield;
    }
    for (const [material, p] of laid) if (this.on[p] >= 0) this.worn.add(material);
    this.order = Int32Array.from(rooted).sort((p, q) => this.fromRoot[p] - this.fromRoot[q]);
  }
  /** Worn pieces that touch are one thing (a flower's petals, their margins, its leaf), while they are small together. */
  private *together(pieces: readonly number[][], of: (point: number) => Material | null): Generator<number[]> {
    const boxes = pieces.map(own => { const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const p of own) for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], this.at[p * 3 + k]); box[k + 3] = Math.max(box[k + 3], this.at[p * 3 + k]); } return box; });
    const left = new Set(pieces.keys());
    for (const i of left) {
      left.delete(i);
      const own = pieces[i].slice(), kind = of(own[0]);
      let box = boxes[i];
      if (kind) for (let grown = true; grown;) {
        grown = false;
        for (const j of left) {
          const b = boxes[j], sum = box.map((x, k) => k < 3 ? Math.min(x, b[k]) : Math.max(x, b[k]));
          if (!of(pieces[j][0]) || [0, 1, 2].some(k => b[k] > box[k + 3] + .02 || box[k] > b[k + 3] + .02) || Math.hypot(sum[3] - sum[0], sum[4] - sum[1], sum[5] - sum[2]) > SMALL[1]) continue;
          left.delete(j); own.push(...pieces[j]); box = sum; grown = true;
        }
      }
      yield own;
    }
  }
  /** The hair a small piece sits on (points of it, nearest first; empty: none), and whether it lies over it. A worn one has to lie on the outside of it: what is under her hair is hers. */
  private touching(own: readonly number[], hair: readonly number[], worn: boolean): { under: number[]; over: boolean } {
    const out = (p: number) => Math.hypot(this.at[p * 3] / this.frame.half.x, this.at[p * 3 + 1] / this.frame.half.y, this.at[p * 3 + 2] / this.frame.half.z);
    const found = new Map<number, number>(), at = this.at, probes = own.filter((_, k) => k % Math.ceil(own.length / 48) === 0);
    // Only the hair in reach of it is measured: a detailed model has hundreds of such pieces and tens of thousands of hair points.
    const box = [0, 1, 2].map(axis => { let low = Infinity, high = -Infinity; for (const p of probes) { low = Math.min(low, at[p * 3 + axis]); high = Math.max(high, at[p * 3 + axis]); } return [low - TOUCH, high + TOUCH]; });
    const near = hair.filter(q => at[q * 3] > box[0][0] && at[q * 3] < box[0][1] && at[q * 3 + 1] > box[1][0] && at[q * 3 + 1] < box[1][1] && at[q * 3 + 2] > box[2][0] && at[q * 3 + 2] < box[2][1]);
    for (const p of probes) for (const q of near) { const d = this.apart(p, q); if (d < TOUCH && d < (found.get(q) ?? TOUCH)) found.set(q, d); }
    const all = [...found].sort((a, b) => a[1] - b[1]).map(f => f[0]);
    const middle = own.reduce((sum, p) => sum + out(p), 0) / own.length;
    if (worn && all.length && !(middle > 1.02 && middle > out(all[0]) - .03)) return { under: [], over: false };
    return { under: all, over: worn || middle > all.reduce((most, q) => Math.max(most, out(q)), 0) - .02 };
  }
  private crown(p: number): number { return Math.hypot(this.at[p * 3], this.at[p * 3 + 1] - .6, this.at[p * 3 + 2] + .08); }
  private apart(p: number, q: number): number { const a = this.at; return Math.hypot(a[p * 3] - a[q * 3], a[p * 3 + 1] - a[q * 3 + 1], a[p * 3 + 2] - a[q * 3 + 2]); }

  /** The shortest way along the surface from this piece's root to each of its points (a heap of [distance, point]). */
  private *walk(own: readonly number[]): Generator<void> {
    const heap: [number, number][] = [], push = (item: [number, number]) => {
      let i = heap.push(item) - 1;
      for (let up = (i - 1) >> 1; i > 0 && heap[up][0] > item[0]; i = up, up = (i - 1) >> 1) heap[i] = heap[up];
      heap[i] = item;
    }, pop = (): [number, number] => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; }
        heap[i] = last;
      }
      return top;
    };
    let top = own[0], n = 0;
    for (const p of own) if (this.crown(p) < this.crown(top)) top = p;
    // Its height too: a lock that hangs at one distance from the crown all the way down is still rooted at its upper end only.
    for (const p of own) if (this.crown(p) <= this.crown(top) + ROOT_BAND && this.at[p * 3 + 1] >= this.at[top * 3 + 1] - ROOT_BAND) { this.fromRoot[p] = 0; push([0, p]); }
    while (heap.length) {
      const [d, p] = pop();
      if (++n % 500 === 0) yield;
      if (d > this.fromRoot[p]) continue;
      for (let i = this.start[p]; i < this.start[p + 1]; i++) {
        const q = this.near[i], to = d + this.apart(p, q);
        if (to < this.fromRoot[q] - 1e-7) { this.fromRoot[q] = to; this.before[q] = p; push([to, q]); }
      }
    }
  }

  /** The line the hair runs along through `point`: places with how far along each is, root first. */
  private line(point: number): { x: number; y: number; z: number; s: number }[] {
    const up: number[] = [], down: number[] = [];
    for (let p = point; p >= 0; p = this.before[p]) up.push(p);
    for (let p = point; ;) {
      let next = -1;
      for (let i = this.start[p]; i < this.start[p + 1]; i++) if (this.fromRoot[this.near[i]] > (next < 0 ? this.fromRoot[p] : this.fromRoot[next])) next = this.near[i];
      if (next < 0) break;
      down.push(p = next);
    }
    const all = [...up.reverse(), ...down].map(p => ({ x: this.at[p * 3], y: this.at[p * 3 + 1], z: this.at[p * 3 + 2], s: this.fromRoot[p] }));
    return all.filter((p, i) => i === 0 || i === all.length - 1 || i === up.length - 1 || Math.floor(p.s / .04) !== Math.floor(all[i - 1].s / .04));
  }

  /** The lock at a pressed place: the triangle's vertices in `mesh` and how much of each. Null: not hair here. */
  lock(mesh: Mesh, vertices: readonly number[], share: Vector3): HairLock | null {
    this.finish();
    const own = this.pointOf[this.meshes.indexOf(mesh)], points = own && vertices.map(i => own[i] >= 0 && this.on[own[i]] >= 0 ? this.under[this.on[own[i]]][0] : own[i]);
    if (!points || points.some(p => !(p >= 0) || !Number.isFinite(this.fromRoot[p]))) return null;
    const parts = share.toArray(), along = points.reduce((sum, p, k) => sum + this.fromRoot[p] * parts[k], 0);
    const line = this.line(points[parts.indexOf(Math.max(...parts))]);
    // The pressed point itself is on the line (it lies between the triangle's corners).
    const hit = [0, 1, 2].map(axis => points.reduce((sum, p, k) => sum + this.at[p * 3 + axis] * parts[k], 0));
    const middle = Math.max(0, line.findIndex(p => p.s >= along));
    line.splice(middle, 0, { x: hit[0], y: hit[1], z: hit[2], s: along });
    // On from its end the way it hangs: a longer lock beside or under it is below the hand too, not beside the line.
    const last = line[line.length - 1], back = line.filter(p => p.s <= last.s - .3).at(-1) ?? line[0], run = Math.hypot(last.x - back.x, last.y - back.y, last.z - back.z);
    const held = Math.max(SHORT, along), end = Math.max(line[line.length - 1].s, along), swing = Math.max(.15, .9 * (end - along));
    if (run > .02) line.push({ x: last.x + (last.x - back.x) / run, y: last.y + (last.y - back.y) / run, z: last.z + (last.z - back.z) / run, s: last.s + 1 });
    const box = [0, 1, 2].map(axis => { const v = line.map(p => [p.x, p.y, p.z][axis]); return [Math.min(...v) - REACH, Math.max(...v) + REACH]; });
    const grip = new Float32Array(this.points), tip = new Float32Array(this.points);
    const give = (p: number, weight: number, s: number) => {
      const after = ease((s - along) / swing);
      grip[p] = weight * (1 - after); tip[p] = weight * after;
    };
    for (const p of this.order) {
      const x = this.at[p * 3], y = this.at[p * 3 + 1], z = this.at[p * 3 + 2];
      let flow = 0, all = 0; // what the points just above it, along its own hair, go by
      for (let i = this.start[p]; i < this.start[p + 1]; i++) {
        const q = this.near[i], drop = this.fromRoot[p] - this.fromRoot[q];
        if (drop > 1e-6) { const w = drop / this.apart(p, q); flow += w * w * (grip[q] + tip[q]) * Math.exp(-drop / HANG); all += w * w; }
      }
      if (all) flow /= all;
      if (flow < .004 && (x < box[0][0] || x > box[0][1] || y < box[1][0] || y > box[1][1] || z < box[2][0] || z > box[2][1])) continue;
      let best = Infinity, s = 0;
      for (let i = 0; i < line.length; i++) {
        const a = line[i], b = line[Math.min(i + 1, line.length - 1)], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, size = dx * dx + dy * dy + dz * dz;
        const t = size > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / size)) : 0;
        const d = (x - a.x - dx * t) ** 2 + (y - a.y - dy * t) ** 2 + (z - a.z - dz * t) ** 2;
        if (d < best) { best = d; s = a.s + (b.s - a.s) * t; }
      }
      const beside = Math.sqrt(best);
      // Its own root holds too: a deeper lock that only starts here does not come off with the one above it.
      const weight = ease(1 - (beside - CORE) / (REACH - CORE)) * taut(s / held) * (1 - ease((s - end) / BELOW)) * ease(this.fromRoot[p] / (.5 * held));
      give(p, s > along ? Math.max(weight, flow) : weight, s);
    }
    // Whole, and by the hair that goes farthest under it (but for a stray point): that hair would otherwise come through it.
    const most = this.under.map(points => points.slice().sort((a, b) => grip[a] + tip[a] - grip[b] - tip[b])[Math.floor(.95 * (points.length - 1))]);
    // A short tuft gives a little, a long lock goes with the hand: never more than hair of that length could without being torn.
    const limit = Math.min(.5, Math.max(.14, .1 + .55 * along));
    this.on.forEach((piece, p) => { if (piece >= 0) { grip[p] = grip[most[piece]]; tip[p] = tip[most[piece]]; if (this.over[piece] && grip[p] + tip[p] > 0) grip[p] += OVER; } });
    const shares = this.pointOf.map(map => {
      let out: Float32Array | null = null;
      map.forEach((p, i) => { if (p >= 0 && grip[p] + tip[p] > 0) { out ??= new Float32Array(map.length * 2); out[i * 2] = grip[p]; out[i * 2 + 1] = tip[p]; } });
      return out;
    });
    return shares.some(Boolean) ? { shares, along, limit } : null;
  }
}
