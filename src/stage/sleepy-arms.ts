/**
 * Sleepy, her arms let go of what they did and hang (sleepy-body.ts): beside a wide skirt that is beside her legs, inside the cloth, and on the way there
 * from before her they went straight through it (I-308, docs/claude/2026-12-28-sleepy-way-round13.md). Where they hang is found from her body, and cloth
 * that hangs wide counts for little there: it gives way to an arm. A skirt that stands out by itself does not. So here is where the outside of it is, read
 * once from the drawn model and carried along by her hips and each leg, and each hand is brought out to it: straight out from her as she stands, and more
 * and more up as the thigh under it comes up, until she is on her knees and her hands are on her lap (sleep-hand-on-lap.ts).
 *
 * Only on a model whose arms would hang in it (`wideOf`): on any other nothing is written, to the last bit.
 */
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { softModelOf } from './deform/models';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import { drawnToRig } from './sleep-cloth';
import { clothTopOf, settle } from './sleep-cloth-top';
import { ON_LAP, wristTo } from './sleep-hand-on-lap';
import { forward, specRotations, type PostureSpec, type SleepRig } from './sleep-postures';

export const ON_SKIRT = Object.freeze({
  // 用户可能怎么说：她困了往后退的时候手插在裙子里 / 手离裙子太远像架着
  // 怎么调：off 是手和布之间留多少，soft 是多早开始慢慢让开（都是身高比例）
  off: 0.016, soft: 0.014,
  /** How far in it, all round the front, her fingers would hang (share of her height; − they are clear of it) before anything is done, and for all of it. Two wide skirts: 0.042 and up; five others: −0.025 and less. */
  wide: { from: -0.018, all: -0.006 }, fingers: 0.07,
  /** Walking, the skirt comes out with each step: her hands stay out over it (this long until they have come back by two thirds, s), and get there this quickly (Hz). */
  stay: 1.6, comes: 2.2,
  /** Going down there are no steps: her hands follow it as it is laid (s; Hz), and lie on it once it is: that near, felt with a ball that small, her forearm that much less than her hand (her height): it has her belly beside it. */
  follows: { stay: 0.2, comes: 4 }, lies: { off: 0.003, ball: 0.026, fore: 0.02 },
  /** `standsWide`: looked at this far under her hip joints (her height); none of it, and all of it (half her hips). */
  thigh: { from: 0.08, to: 0.12, wide: 2.3, all: 2.9 },
  /** The outside of it: a point this many ways round her, this high a row (share of her height), from this far over her hip joints down; the most one of them stands out over the usual of its row (a tail, a ribbon). */
  ways: 36, row: 0.02, above: 0.12, rows: 24, ridge: 1.35,
  /** The ball that is rolled over them, how softly one gives over to the next, and how many of them hold it at once. */
  ball: 0.045, even: 0.005, holds: 6,
  /** How upright the thigh is (cosine) for this to have her hand: all of it, and none of it: there she kneels, and it lies on her lap. */
  stands: { all: 0.45, none: 0.2 },
  /** This near the end of her reach her arm gives (her height). */
  slack: 0.02,
  /** Along her forearm and her hand, from the wrist (her height): what has to be outside. */
  along: [-0.05, 0, 0.05, 0.095],
});
/** Points of the outside, three numbers each (the figure's own space, at rest), and how much of each hangs on her left and her right leg. */
interface Outside { readonly at: Float32Array; readonly on: Float32Array; readonly mid: Vector3; readonly of: readonly Of[]; /** What the shader that lays it knows of each: once that is known. */ hems: Float32Array | null }
/** Where on the drawn model it is: three corners, how much of each. */
interface Of { readonly mesh: SkinnedMesh; readonly v: readonly number[]; readonly by: readonly number[] }
const known = new WeakMap<object, Outside | null>(), clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)), smooth = (u: number) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };

/** Read once per model (null: it cannot be told). */
function outsideOf(rig: SleepRig): Outside | null {
  let out = known.get(rig.mesh); if (out === undefined) { try { out = measure(rig); } catch { out = null; } known.set(rig.mesh, out); } return out;
}
function measure(rig: SleepRig): Outside | null {
  const loaded = softModelOf(rig.mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(rig.mesh), place = drawnToRig(rig, source), { legLeft, legRight } = rig.slot; if (!place || legLeft < 0 || legRight < 0) return null;
  const K = ON_SKIRT, h = rig.height, mid = rig.bones[legLeft].rest.clone().add(rig.bones[legRight].rest).multiplyScalar(0.5), cells = K.ways * K.rows, p = new Vector3();
  const under = (tops: readonly number[]) => source.bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = source.bones[b].parent, n++) { const k = tops.indexOf(b); if (k >= 0) return k; } return -1; });
  const not = under((['armLeft', 'armRight', 'shoulderLeft', 'shoulderRight', 'neck', 'head'] as const).map(s => source.bone(s)).filter(i => i >= 0)), leg = under([source.bone('legLeft'), source.bone('legRight')]);
  const far = new Float64Array(cells), all = new Float32Array(cells * 3), on = new Float32Array(cells * 2), of: Of[] = [];
  for (const mesh of source.meshes) {
    const n = mesh.rest.length / 3, at = new Float32Array(mesh.rest.length), hers = new Uint8Array(n), by = new Float32Array(2 * n);
    for (let v = 0; v < n; v++) {
      let main = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + main]) main = k; if (!(mesh.weight[v * 4 + main] > 0) || not[mesh.bone[v * 4 + main]] >= 0) continue;
      hers[v] = 1; for (let k = 0; k < 4; k++) { const l = leg[mesh.bone[v * 4 + k]]; if (l >= 0) by[v * 2 + l] += mesh.weight[v * 4 + k]; } place(p.set(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2])).sub(mid).toArray(at, v * 3);
    }
    const put = (x: number, y: number, z: number, l: number, r: number, v: readonly number[], by: readonly number[]) => {
      const j = Math.floor((K.above - y / h) / K.row); if (j < 0 || j >= K.rows) return; const c = j * K.ways + Math.floor((Math.atan2(x, z) / Math.PI + 1) / 2 * K.ways) % K.ways, o = Math.hypot(x, z); if (o > far[c]) { far[c] = o; all.set([x, y, z], c * 3); on[c * 2] = l; on[c * 2 + 1] = r; of[c] = { mesh: mesh.mesh, v, by }; }
    };
    // Its corners, and points in it no farther apart than a row is high: a plain wide skirt is a few long triangles.
    const index = mesh.mesh.geometry.index, count = index ? index.count : n;
    for (let t = 0; t + 2 < count; t += 3) {
      const [a, b, c] = [0, 1, 2].map(k => (index ? index.getX(t + k) : t + k)); if (!hers[a] || !hers[b] || !hers[c]) continue; const [i, j, k] = [a * 3, b * 3, c * 3];
      const long = Math.max(...[[i, j], [j, k], [k, i]].map(([u, v]) => Math.hypot(at[u] - at[v], at[u + 1] - at[v + 1], at[u + 2] - at[v + 2]))), N = clamp(Math.ceil(long / (K.row * h)), 1, 24);
      for (let q = 0; q <= N; q++) for (let s = 0; s <= N - q; s++) { const u = q / N, w = s / N, r = 1 - u - w; put(at[i] * r + at[j] * u + at[k] * w, at[i + 1] * r + at[j + 1] * u + at[k + 1] * w, at[i + 2] * r + at[j + 2] * u + at[k + 2] * w, by[a * 2] * r + by[b * 2] * u + by[c * 2] * w, by[a * 2 + 1] * r + by[b * 2 + 1] * u + by[c * 2 + 1] * w, [a, b, c], [r, u, w]); }
    }
  }
  const points: number[] = [], shares: number[] = [], from: Of[] = [];
  for (let j = 0; j < K.rows; j++) {
    const row = [...far.subarray(j * K.ways, (j + 1) * K.ways)], most = row.slice().sort((a, b) => a - b)[K.ways >> 1] * K.ridge;
    row.forEach((o, i) => { if (!(o > 0)) return; const c = j * K.ways + i, in_ = Math.min(1, most / o); points.push(all[c * 3] * in_ + mid.x, all[c * 3 + 1] + mid.y, all[c * 3 + 2] * in_ + mid.z); shares.push(on[c * 2], on[c * 2 + 1]); from.push(of[c]); });
  }
  return points.length ? { at: Float32Array.from(points), on: Float32Array.from(shares), mid, of: from, hems: null } : null;
}

/** How far each of `points` is still to go, that way, to lie on it; the most of them (− it is clear of it by so much); the first of them `less`. `at`: the outside as it is now. */
function short(rig: SleepRig, at: Float32Array, points: readonly Vector3[], way: Vector3, round: number = ON_SKIRT.ball, less = 0): number {
  const h = rig.height, ball = 2 * h * round, even = h * ON_SKIRT.even; let out = -Infinity, all = 0, most = -Infinity;
  const each = points.map((p, i) => {
    let top = -Infinity;
    for (let k = 0; k < at.length; k += 3) { const x = at[k] - p.x, y = at[k + 1] - p.y, z = at[k + 2] - p.z, up = x * way.x + y * way.y + z * way.z, v = up - (x * x + y * y + z * z - up * up) / ball; HIGH[k / 3] = v; if (v > top) top = v; }
    let sum = 0; for (let k = 0; k < at.length / 3; k++) if (HIGH[k] > top - 14 * even) sum += Math.exp((HIGH[k] - top) / even);
    const v = top + even * Math.log(sum / ON_SKIRT.holds) - (i ? 0 : less * h); if (v > most) most = v; return v;
  });
  for (const v of each) all += Math.exp((v - most) / (4 * even)); out = most + 4 * even * Math.log(all); return out;
}
const HIGH = new Float64Array(ON_SKIRT.ways * ON_SKIRT.rows);

const wides = new WeakMap<object, number>();
/** 0..1: how much of this is for her: whether arms that hang as `hang` says are in what she wears, whichever way round before her: wings, a tail or a bag are not a skirt. */
export function wideOf(rig: SleepRig, hang: NonNullable<PostureSpec['reach']>): number {
  const had = wides.get(rig.mesh); if (had !== undefined) return had;
  const it = outsideOf(rig), { fingers } = ON_SKIRT; let deep = -Infinity;
  if (it) {
    const fk = forward(rig, specRotations(rig, { reach: hang })), p = new Vector3(), way = new Vector3();
    for (const side of ['Left', 'Right'] as const) { const w = rig.slot[`wrist${side}`], e = rig.slot[`elbow${side}`]; if (w < 0 || e < 0) continue; const tip = fk.pos[w].clone().sub(fk.pos[e]).normalize().multiplyScalar(fingers * rig.height).add(fk.pos[w]), r = Math.hypot(tip.x - it.mid.x, tip.z - it.mid.z); let least = Infinity; for (let k = -6; k <= 6; k++) { way.set(Math.sin(k * Math.PI / 12), 0, Math.cos(k * Math.PI / 12)); least = Math.min(least, short(rig, it.at, [p.set(it.mid.x, tip.y, it.mid.z).addScaledVector(way, r)], way)); } deep = Math.max(deep, least / rig.height); }
  }
  const { from, all } = ON_SKIRT.wide, out = smooth((deep - from) / (all - from)); wides.set(rig.mesh, out); return out;
}

const stands = new WeakMap<object, number>();
/** 0..1: how far what she wears stands round her thighs, whatever her arms do (hung clear of two skirts at once they said there was none): in half the width of her hips; three wide skirts 3.2 and up, everything else under 2. For how it is laid and drawn (sleep-ground.ts). */
export function standsWide(rig: SleepRig): number {
  const had = stands.get(rig.mesh); if (had !== undefined) return had;
  const it = outsideOf(rig), { legLeft, legRight } = rig.slot, off: number[] = []; if (it) for (let i = 0; i < it.at.length; i += 3) { const down = (it.mid.y - it.at[i + 1]) / rig.height; if (down > ON_SKIRT.thigh.from && down < ON_SKIRT.thigh.to) off.push(Math.hypot(it.at[i] - it.mid.x, it.at[i + 2] - it.mid.z)); }
  const hips = it ? rig.bones[legLeft].rest.distanceTo(rig.bones[legRight].rest) / 2 : 0, out = off.length > ON_SKIRT.ways && hips > 0 ? smooth((off.sort((a, b) => a - b)[off.length >> 1] / hips - ON_SKIRT.thigh.wide) / (ON_SKIRT.thigh.all - ON_SKIRT.thigh.wide)) : 0; stands.set(rig.mesh, out); return out;
}

/** On her knees her skirt is laid on her legs in the shader: `now` (her own space) as it is drawn. How far it is laid (0..1). */
function laid(rig: SleepRig, it: Outside, now: Float32Array, home: Matrix4): number {
  const top = clothTopOf(rig), given = top?.settling; if (!top || !given || !(given.lie.y > 0)) return 0;
  it.hems ??= Float32Array.from(it.of.flatMap(({ mesh, v, by }) => { const hem = top.hem(mesh); return hem ? [hem.getX, hem.getY, hem.getW].map(get => v.reduce((n, i, k) => n + get.call(hem, i) * by[k], 0)) : [0, 0, 0]; }));
  const like = { ...given, lie: given.lie.clone().setW(given.lie.y) }, p = new Vector3();
  for (let k = 0; k < now.length; k += 3) { settle(p.fromArray(now, k).applyMatrix4(rig.mesh.matrixWorld), it.hems[k], it.hems[k + 1], it.hems[k + 2], like); p.applyMatrix4(home).toArray(now, k); }
  return given.lie.y;
}

const NOW = new Float32Array(HIGH.length * 3), outward = (x: number, k: number) => x <= -k ? 0 : x < k ? (x + k) ** 2 / (4 * k) : x;
/** How far one hand is out: as far as the cloth last came, coming back slowly; there softly. And which way: a hand that swings close by her swings round her fast, and out there it was thrown about. */
class Out {
  private readonly way = new Vector3(); private readonly turns = new Vector3(); private seen = false;
  along(way: Vector3, dt: number): Vector3 {
    if (!this.seen) { this.seen = true; this.way.copy(way); return way; }
    const w = 2 * Math.PI * ON_SKIRT.comes; for (let left = dt; left > 1e-6; left -= 1 / 240) { const h = Math.min(1 / 240, left); this.turns.addScaledVector(way, w * w * h).addScaledVector(this.way, -w * w * h).multiplyScalar(1 / (1 + 2 * w * h)); this.way.addScaledVector(this.turns, h); }
    return this.way.lengthSq() > 1e-6 ? way.copy(this.way).normalize() : way;
  }
  private far = 0; private x = 0; private v = 0; private begun = false;
  to(need: number, dt: number, { stay, comes }: { readonly stay: number; readonly comes: number }): number {
    if (!this.begun) { this.begun = true; this.far = need; } // out from where it is
    const w = 2 * Math.PI * comes;
    for (let left = dt; left > 1e-6; left -= 1 / 240) { const h = Math.min(1 / 240, left); this.far = Math.max(need, this.far * Math.exp(-h / stay)); this.v += (w * w * (this.far - this.x) - 2 * w * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
}
/** Both hands, as they are posed now, out of her skirt. One for each time in a frame it is asked. */
export class ArmsOnSkirt {
  private readonly out = { Left: new Out(), Right: new Out() };
  /** By `share` of it. */
  write(dt: number, rig: SleepRig, share: number, touch: (index: number, bone: Bone) => void): void { if (!(share > 1e-4)) { this.reset(); return; } armsOnSkirt(rig, share, touch, side => ({ to: need => this.out[side].to(need, dt, this.pace), along: way => this.out[side].along(way, dt) })); }
  constructor(private readonly pace: { readonly stay: number; readonly comes: number } = ON_SKIRT) {}
  reset(): void { this.out.Left = new Out(); this.out.Right = new Out(); }
}
function armsOnSkirt(rig: SleepRig, share: number, touch: (index: number, bone: Bone) => void, held: (side: 'Left' | 'Right') => { to(need: number): number; along(way: Vector3): Vector3 }): void {
  const it = share > 1e-4 ? outsideOf(rig) : null, { lowerBody, legLeft, legRight } = rig.slot; if (!it || lowerBody < 0) return;
  rig.mesh.updateMatrixWorld(true); const home = new Matrix4().copy(rig.mesh.matrixWorld).invert(), at = (i: number) => rig.mesh.worldToLocal(rig.bones[i].bone.getWorldPosition(new Vector3()));
  const [H, L, R] = [lowerBody, legLeft, legRight].map(i => { const { bone, rest } = rig.bones[i]; return new Matrix4().makeTranslation(-rest.x, -rest.y, -rest.z).premultiply(bone.matrixWorld).premultiply(home).elements; }), n = it.at.length / 3, now = NOW.subarray(0, n * 3);
  for (let i = 0; i < n; i++) { const x = it.at[i * 3], y = it.at[i * 3 + 1], z = it.at[i * 3 + 2], l = it.on[i * 2], r = it.on[i * 2 + 1], m = 1 - l - r; for (let k = 0; k < 3; k++) { const e = (c: number) => m * H[c] + l * L[c] + r * R[c]; now[i * 3 + k] = e(k) * x + e(4 + k) * y + e(8 + k) * z + e(12 + k); } }
  const lies = laid(rig, it, now, home), off = (ON_SKIRT.off + (ON_SKIRT.lies.off - ON_SKIRT.off) * lies) * rig.height, soft = ON_SKIRT.soft * (1 - 0.7 * lies) * rig.height;
  const mid = at(legLeft).add(at(legRight)).multiplyScalar(0.5), toHer = rig.mesh.getWorldQuaternion(new Quaternion()).invert(), ahead = new Vector3(0, 0, 1).applyQuaternion(rig.bones[lowerBody].bone.getWorldQuaternion(new Quaternion())).applyQuaternion(toHer);
  for (const side of ['Left', 'Right'] as const) {
    const arm = rig.slot[`arm${side}`], elbow = rig.slot[`elbow${side}`], wrist = rig.slot[`wrist${side}`], knee = rig.slot[`knee${side}`]; if (arm < 0 || elbow < 0 || wrist < 0 || knee < 0) continue;
    const thigh = at(knee).sub(at(rig.slot[`leg${side}`])), up = -thigh.y / Math.max(1e-6, thigh.length()), by = share * smooth((up - ON_SKIRT.stands.none) / (ON_SKIRT.stands.all - ON_SKIRT.stands.none)); if (!(by > 1e-4)) continue;
    let done = 1; for (let round = 0; round < 2; round++) { // her arm is only so long: where it comes to is not quite where it was sent
      const W = at(wrist), E = at(elbow), hand = rig.restDir[`elbow${side}`]!.clone().applyQuaternion(rig.bones[wrist].bone.getWorldQuaternion(new Quaternion())).applyQuaternion(toHer), fore = W.clone().sub(E).normalize();
      const way = W.clone().sub(mid).setY(0); if (way.lengthSq() < 1e-9) way.copy(ahead).setY(0); way.normalize(); if (!round) held(side).along(way); const lifted = Math.sqrt(Math.max(0, 1 - Math.min(1, up) ** 2)) * smooth(way.dot(ahead)); way.multiplyScalar(Math.sqrt(1 - lifted * lifted)).setY(lifted);
      const need = short(rig, now, ON_SKIRT.along.map(s => W.clone().addScaledVector(s < 0 ? fore : hand, s * rig.height)), way, ON_SKIRT.ball + (ON_SKIRT.lies.ball - ON_SKIRT.ball) * lies, ON_SKIRT.lies.fore * lies) + off, asks = outward(need, soft), out = round ? asks * done : held(side).to(asks), go = out * by; if (!(go > 1e-6 * rig.height)) break; if (!round && asks > 0) done = Math.min(1, out / asks);
      const S = at(arm), straight = Math.min(1 - 1e-6, Math.max(ON_LAP.straight, W.distanceTo(S) / Math.max(1e-6, E.distanceTo(S) + W.distanceTo(E)))); // one that hangs straighter than that stays as it is
      const most = straight * (E.distanceTo(S) + W.distanceTo(E)), to = W.clone().addScaledVector(way, go).sub(S), far = to.length(), slack = ON_SKIRT.slack * rig.height; // out of reach and back within it, not from one frame to the next
      to.multiplyScalar(1 + (most - outward(most - far, slack) - far) / Math.max(1e-6, far) * Math.min(1, go / slack));
      wristTo(rig, side, to.add(S), touch, straight); rig.bones[arm].bone.updateWorldMatrix(false, true);
    }
  }
}
