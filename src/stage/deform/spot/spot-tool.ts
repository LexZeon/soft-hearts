/**
 * Tool "spot" (the soft layer's other half of "grab", docs/claude/2026-12-01-deform-spot.md): your hand on her body takes hold of the piece of
 * her you pressed (a sleeve, her clothes, a hand); that piece goes with your hand at once, its surroundings ever less, and her bones after it.
 *
 * Who goes how far: the spot's place is read AS THE BONES CARRY IT NOW (skin-pick.ts), the pull's own lean, swing and turn included, so what is
 * left between it and your hand is exactly what the bones have not gone. The soft part takes that, one to one at first, never past its limit;
 * at the limit the rest is the bones' alone, as without this tool. A press alone (a tap) dents the piece and it rings back.
 *
 * It only reads: what a press or a pull is, what it tells her, how she takes it and what her bones do are all where they were
 * (shared/behaviors/pull/, src/stage/pull/). What it does not take (a lock physics moves, her face, a foot, nothing under the pointer) is the
 * pull's and the jelly's as before: `takePress` says whether it took it, and one touch is one layer's.
 *
 * Four holds, as the pinch: a new press while an old spot still rings takes a hold of its own; a fifth is not taken.
 */
import { Vector3, Vector4 } from 'three';
import { defaultDeformKnobs, type DeformKnobs, type SpotKnobs } from '../../../../shared/stage/deform-tuning';
import { GrabSpring, INWARD, limited, springTo, type Vec3 } from '../grab/grab-spring';
import { foldRoom, gradients, movingTriangles } from '../grab/no-fold';
import { unproject } from '../grab/pinch-tool';
import { physicsOwned } from '../owned';
import type { PartMesh, PartSource, PartWeights } from '../parts/types';
import { CarriedPart } from '../space';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind, DeformView, HeadNow, SoftPress } from '../tool';
import { isCloth, spotField, spotMask, spotReach } from './place';
import { pickSkin, skinnedPoint, type SkinHit, type SkinSpot } from './skin-pick';

export const SPOT_HOLDS = 4;
/** A press whose nearest place is farther off than this (head widths) is not on her skin or clothes. */
const MISS = 0.15;
/** A place that gives less than this is not taken (the pull and the jelly have it as before). */
const LEAST_MASK = 0.34, LEAST_SHARE = 0.4;
/** A plain press: how far in it dents at its deepest (head widths), and how much it draws together around the spot. */
const DENT = 0.03, GATHER = 0.12;
/** Drawing together never takes more than this share of the limit. */
const GATHER_MOST = 0.35;
/** How fast a changed amount reaches what is held (1/s). */
const LIMIT_EASE = 10;
/** Gone: no larger than this (head widths) and slower than this (head widths a second). */
const STILL = 2e-4, STILL_SPEED = 4e-3;
/** She does it by herself: how far the made-up hand goes (head widths) and when (s). */
const TRIAL = Object.freeze({ out: 0.5, reachedS: 0.5, letGoS: 1.2 });

/** The hand's way from the spot → how far the spot goes: one to one at first, ever less, never past `limit`; into her only a share. `share`: what the spot itself takes of a move. */
export function spotTarget(hand: Vec3, out: Vec3, limit: number, share: number): Vec3 {
  if (![...hand, limit, share].every(Number.isFinite) || !(limit > 0) || !(share > 0)) return [0, 0, 0];
  const inward = Math.min(0, hand[0] * out[0] + hand[1] * out[1] + hand[2] * out[2]) * (1 - INWARD);
  const way: Vec3 = [hand[0] - inward * out[0], hand[1] - inward * out[1], hand[2] - inward * out[2]], length = Math.hypot(...way);
  if (!(length > 1e-12)) return [0, 0, 0];
  const k = limit * Math.tanh(length / (share * limit)) / length;
  return [way[0] * k, way[1] * k, way[2] * k];
}

interface Hold {
  spring: GrabSpring;
  /** The dent: 1 at a full press's deepest. */
  press: number; pressSpeed: number;
  grip: object | null;
  held: boolean;
  fresh: boolean;
  at: SkinSpot | null;
  rest: Vec3;
  out: Vec3;
  /** Into her: the dent's way (rest). */
  into: Vec3;
  bone: CarriedPart | null;
  /** The pressed point off the spot (CSS px): only for a press just past her edge. */
  aside: { x: number; y: number };
  cloth: boolean;
  limit: number;
  share: number;
  gather: number;
  grads: Float32Array;
}

const a = new Vector3(), b = new Vector3();

export class SpotTool implements DeformTool {
  readonly name = 'spot';
  readonly tier = 'held';
  readonly depth = 'before';
  readonly local = true;
  readonly declare = `uniform vec3 shDeformSpotMove[${SPOT_HOLDS}];\nuniform vec4 shDeformSpotPress[${SPOT_HOLDS}];`;
  readonly body = `    vec3 shDeformSpotAt = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;
    shDeformMove += ${Array.from({ length: SPOT_HOLDS }, (_, i) => `shDeformSpot[${i}] * (shDeformSpotMove[${i}] + shDeformSpotPress[${i}].w * (shDeformSpotPress[${i}].xyz - shDeformSpotAt))`).join('\n      + ')};`;
  readonly uniforms: { shDeformSpotMove: { value: Vector3[] }; shDeformSpotPress: { value: Vector4[] } };
  readonly attribute: { name: string; size: 4; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  private readonly holds: Hold[];
  private readonly carried = new Map<number, CarriedPart | null>();
  private knobs: SpotKnobs = defaultDeformKnobs().spot;
  private trial: { grip: object; time: number; keep: boolean; side: 1 | -1 } | null = null;
  /** For the records: how long the last press took to find and weigh its piece (ms). */
  private pressMs = 0;

  static make({ source, parts, owned = physicsOwned(source) }: DeformContext): SpotTool | null {
    const head = parts.head.part;
    if (!head) return null;
    const mask = spotMask(source, owned);
    return mask.some(weights => weights?.some(w => w > LEAST_MASK)) ? new SpotTool(source, mask, head.frame.size) : null;
  }

  private constructor(private readonly source: PartSource, private readonly mask: PartWeights, private readonly width: number) {
    this.reach = mask;
    this.uniforms = { shDeformSpotMove: { value: Array.from({ length: SPOT_HOLDS }, () => new Vector3()) }, shDeformSpotPress: { value: Array.from({ length: SPOT_HOLDS }, () => new Vector4()) } };
    this.attribute = { name: 'shDeformSpot', size: 4, values: mask.map(weights => weights && new Float32Array(weights.length * SPOT_HOLDS)), version: 0 };
    this.holds = Array.from({ length: SPOT_HOLDS }, () => ({ spring: new GrabSpring(), press: 0, pressSpeed: 0, grip: null, held: false, fresh: false, at: null, rest: [0, 0, 0], out: [0, 0, 1], into: [0, 0, -1], bone: null, aside: { x: 0, y: 0 },
      cloth: false, limit: 0, share: 1, gather: 0, grads: new Float32Array(0) }));
  }

  private get meshes(): readonly PartMesh[] { return this.source.meshes; }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.spot; }

  /** A press on her: the piece under it is held, and dents a little. */
  takePress({ grip, view, x, y, strength }: SoftPress): boolean {
    if (!this.knobs.enabled || ![x, y].every(Number.isFinite) || !(view.width > 0) || !(view.height > 0)) return false;
    const started = performance.now();
    view.camera.updateWorldMatrix(true, false);
    const origin = new Vector3().setFromMatrixPosition(view.camera.matrixWorld), through = unproject(view, x, y, 1, new Vector3());
    if (!through) return false;
    const direction = through.sub(origin).normalize(), scale = a.setFromMatrixColumn(this.source.root.matrixWorld, 0).length() || 1;
    const hit = pickSkin(this.source, origin, direction, MISS * this.width * scale);
    const hold = hit && this.take(grip, hit);
    if (!hit || !hold) return false;
    skinnedPoint(this.meshes[hit.mesh].mesh, hit, b).project(view.camera);
    hold.aside = { x: x - (b.x + 1) / 2 * view.width, y: y - (1 - b.y) / 2 * view.height };
    const head = hold.bone!.now();
    if (head) { // in along her own surface, a little along your look
      const look = this.turn(direction, head), into: Vec3 = [0.3 * look[0] - 0.7 * hold.out[0], 0.3 * look[1] - 0.7 * hold.out[1], 0.3 * look[2] - 0.7 * hold.out[2]], size = Math.hypot(...into);
      if (size > 1e-6) hold.into = [into[0] / size, into[1] / size, into[2] / size];
    }
    this.kick(hold, strength * this.knobs.press);
    this.pressMs = performance.now() - started;
    this.trial = null;
    return true;
  }

  /**
   * How far the hand drags (CSS px on `view`, in the screen's plane) before the piece this grip holds reaches its limit: the soft part's
   * length as drawn at the spot. What the pull counts as "pulling" starts past it (docs/claude/2026-12-01-soft-pull-strength.md).
   */
  span(grip: object, view: DeformView): number | null {
    const hold = this.holds.find(other => other.held && other.grip === grip), now = hold?.bone?.now();
    if (!hold || !hold.at || !now || !(hold.limit > 0) || !(view.width > 0) || !(view.height > 0)) return null;
    const e = now.toWorld.elements, world = hold.limit * Math.hypot(e[0], e[1], e[2]);
    view.camera.updateWorldMatrix(true, false);
    const right = a.setFromMatrixColumn(view.camera.matrixWorld, 0).normalize(), at = skinnedPoint(this.meshes[hold.at.mesh].mesh, hold.at, b);
    const from = at.clone().project(view.camera), to = at.addScaledVector(right, world).project(view.camera);
    const px = Math.hypot((to.x - from.x) / 2 * view.width, (to.y - from.y) / 2 * view.height);
    return Number.isFinite(px) && px > 0 ? px : null;
  }

  update(frame: DeformFrame): boolean {
    const trial = this.trial;
    if (trial && (!this.knobs.enabled || ((trial.time += frame.dt) > TRIAL.letGoS && !trial.keep))) this.trial = null;
    let showing = false;
    this.holds.forEach((hold, i) => {
      const mine = hold.held && this.knobs.enabled && !!hold.grip && (hold.grip === frame.pull?.grip || hold.grip === this.trial?.grip);
      if (hold.held && !mine) { hold.held = false; hold.fresh = true; hold.grip = null; }
      const move = this.uniforms.shDeformSpotMove.value[i], press = this.uniforms.shDeformSpotPress.value[i], now = hold.bone?.now() ?? null;
      if (!hold.at || !now || (!hold.held && this.still(hold))) { if (!hold.held) this.rest(hold); move.set(0, 0, 0); press.set(0, 0, 0, 0); return; }
      const limit = this.limitOf(hold); // a slider moved meanwhile: eased, never a jump
      hold.limit = hold.limit > 0 ? limit + (hold.limit - limit) * Math.exp(-LIMIT_EASE * Math.max(0, frame.dt)) : limit;
      const at = skinnedPoint(this.meshes[hold.at.mesh].mesh, hold.at, a);
      if (hold.held) {
        const hand = this.trial && hold.grip === this.trial.grip ? this.trialHand(this.trial) : this.hand(frame, hold, at, now);
        hold.spring.step(frame.dt, hand ? spotTarget(hand, hold.out, hold.limit, hold.share) : [0, 0, 0], this.knobs.hold, hold.fresh);
      } else hold.spring.step(frame.dt, [0, 0, 0], this.knobs.release, hold.fresh);
      if (frame.dt > 0) { hold.fresh = false; [hold.press, hold.pressSpeed] = springTo(hold.press, hold.pressSpeed, 0, 0, this.knobs.release, frame.dt); }
      if (!hold.held && this.still(hold)) this.rest(hold);
      const { local, gather } = this.shownOf(hold), e = now.toWorld.elements;
      move.set(e[0] * local[0] + e[4] * local[1] + e[8] * local[2], e[1] * local[0] + e[5] * local[1] + e[9] * local[2], e[2] * local[0] + e[6] * local[1] + e[10] * local[2]).multiplyScalar(frame.gain);
      skinnedPoint(this.meshes[hold.at.mesh].mesh, hold.at, b);
      press.set(b.x, b.y, b.z, gather * frame.gain);
      showing ||= hold.held || !this.still(hold);
    });
    return showing;
  }

  tryOut(side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.trial || this.holds.some(hold => hold.held)) return false;
    const at = this.trialPlace(side);
    if (!at) return false;
    const grip = {};
    if (!this.take(grip, at)) return false;
    this.trial = { grip, time: 0, keep, side };
    return true;
  }

  cut(drop: boolean): void {
    if (drop) this.trial = null;
    for (const hold of this.holds) {
      this.rest(hold);
      if (drop && hold.held) { hold.held = false; hold.grip = null; } // dropped until the next press
    }
    for (const move of this.uniforms.shDeformSpotMove.value) move.set(0, 0, 0);
    for (const press of this.uniforms.shDeformSpotPress.value) press.set(0, 0, 0, 0);
  }

  /** For the lab and tests: the farthest hold as a share of its limit, how many are held and ringing, and how full the held spot is. */
  state(): Record<string, number> {
    const live = this.holds.filter(hold => hold.held || !this.still(hold));
    return { held: this.holds.filter(hold => hold.held).length, ringing: live.filter(hold => !hold.held).length, share: Math.max(0, ...live.map(hold => hold.share)), limit: Math.max(0, ...live.map(hold => hold.limit)) / this.width,
      pulled: Math.max(0, ...live.map(hold => hold.limit > 0 ? Math.hypot(...this.shownOf(hold).local) / hold.limit : 0)), pressed: Math.max(0, ...live.map(hold => Math.abs(hold.press))), pressMs: this.pressMs };
  }
  /** What each hold shows: its move (model units, the carrying bone's rest frame) and how much is drawn together (tests). */
  shown(): { local: Vec3; gather: number; share: number; limit: number; out: Vec3; at: SkinSpot | null }[] { return this.holds.map(hold => ({ ...this.shownOf(hold), share: hold.share, limit: hold.limit, out: hold.out, at: hold.at })); }

  private limitOf(hold: Hold): number { return this.knobs.amount * (hold.cloth ? this.knobs.cloth : 1) * this.width; }
  private still(hold: Hold): boolean { return hold.spring.still(this.width) && Math.abs(hold.press) * DENT < STILL && Math.abs(hold.pressSpeed) * DENT < STILL_SPEED; }
  private rest(hold: Hold): void { hold.spring.reset(); hold.press = 0; hold.pressSpeed = 0; hold.fresh = true; }

  /** The move and the drawing together as drawn: both under the one limit, and only as far as no triangle turns over. */
  private shownOf(hold: Hold): { local: Vec3; gather: number } {
    const most = hold.gather > 0 ? Math.min(GATHER, GATHER_MOST * hold.limit / hold.gather) : 0, gather = most * Math.tanh(hold.press);
    const dent = DENT * this.width * hold.press, raw: Vec3 = [0, 1, 2].map(k => hold.spring.x[k] + dent * hold.into[k]) as Vec3;
    const move = limited(raw, Math.max(0, hold.limit - Math.abs(gather) * hold.gather)), room = foldRoom(move, hold.grads);
    return { local: [move[0] * room, move[1] * room, move[2] * room], gather };
  }

  /** The kick that makes a dent `strength` deep at its deepest, with the spring it then rings on. */
  private kick(hold: Hold, strength: number): void {
    const z = this.knobs.release.damping, w = 2 * Math.PI * this.knobs.release.hz;
    if (!(strength > 0)) return;
    const s = Math.sqrt(Math.max(1e-6, 1 - z * z)), peak = z < 1 ? Math.exp(-z / s * Math.acos(Math.min(1, z))) : Math.exp(-1);
    hold.pressSpeed += Math.min(2, strength) * w / peak;
  }

  /** Where the hand is from the spot as the bones carry it now, in the carrying bone's rest frame (model units). */
  private hand(frame: DeformFrame, hold: Hold, at: Vector3, now: HeadNow): Vec3 | null {
    const view: DeformView | null = frame.view, pull = frame.pull;
    if (!view || !pull || !Number.isFinite(pull.x + pull.y)) return null;
    view.camera.updateWorldMatrix(true, false);
    const depth = -b.copy(at).applyMatrix4(view.camera.matrixWorldInverse).z;
    if (!unproject(view, pull.x - hold.aside.x, pull.y - hold.aside.y, depth, b)) return null;
    return this.turn(b.sub(at), now);
  }
  /** A world direction in the bone's rest frame (its scale too). */
  private turn(d: Vector3, now: HeadNow): Vec3 {
    const e = now.fromWorld.elements;
    return [e[0] * d.x + e[4] * d.y + e[8] * d.z, e[1] * d.x + e[5] * d.y + e[9] * d.z, e[2] * d.x + e[6] * d.y + e[10] * d.z];
  }

  private trialHand(trial: { time: number; side: 1 | -1 }): Vec3 {
    const u = Math.min(1, trial.time / TRIAL.reachedS), out = TRIAL.out * this.width * u * u * (3 - 2 * u);
    return [trial.side * 0.8 * out, -0.4 * out, 0.4 * out];
  }
  /** For her own trial: the front of the sleeve between her shoulder and elbow on that side, else any place in front of her chest that gives. */
  private trialPlace(side: 1 | -1): SkinHit | null {
    const bone = (slot: Parameters<PartSource['bone']>[0]) => { const i = this.source.bone(slot); return i >= 0 ? this.source.bones[i].rest : null; };
    const arm = bone(side > 0 ? 'armLeft' : 'armRight'), elbow = bone(side > 0 ? 'elbowLeft' : 'elbowRight'), chest = bone('upperBody2') ?? bone('upperBody');
    const from = arm && elbow ? [0, 1, 2].map(k => 0.4 * arm[k] + 0.6 * elbow[k]) : chest;
    if (!from) return null;
    const want = [from[0], from[1], from[2] + 0.4 * this.width];
    let best: SkinHit | null = null, least = Infinity;
    this.mask.forEach((weights, m) => {
      const index = this.meshes[m].mesh.geometry.index, rest = this.meshes[m].rest;
      if (!weights) return;
      for (let i = 0; i + 2 < (index ? index.count : weights.length); i += 3) {
        const v = index ? index.getX(i) : i;
        if (weights[v] < 0.9) continue;
        const d = Math.hypot(rest[v * 3] - want[0], rest[v * 3 + 1] - want[1], rest[v * 3 + 2] - want[2]);
        if (d < least) { least = d; best = { mesh: m, vertices: [v, index ? index.getX(i + 1) : i + 1, index ? index.getX(i + 2) : i + 2], shares: [1, 0, 0], rest: [rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]], normal: [0, 0, 1], distance: 0 }; }
      }
    });
    return best;
  }

  /** A place is held: a hold of its own, with its own piece and weights. Null: it does not give (or every hold still rings). */
  private take(grip: object, hit: SkinHit): Hold | null {
    const hold = this.holds.find(other => !other.held && this.still(other));
    const weights = this.mask[hit.mesh];
    if (!hold || !weights || hit.vertices.reduce((sum, v, k) => sum + hit.shares[k] * weights[v], 0) < LEAST_MASK) return null;
    const bone = this.boneAt(hit);
    if (!bone) return null;
    const cloth = isCloth(this.source, hit.mesh, hit.vertices[0]), amount = this.knobs.amount * (cloth ? this.knobs.cloth : 1);
    const found = spotField(this.source, this.mask, hit, spotReach(amount, this.width, this.knobs.reach), this.width);
    if (!found || found.share < LEAST_SHARE) return null;
    const slot = this.holds.indexOf(hold), grads: number[] = [];
    this.attribute.values.forEach((values, m) => {
      const own = found.field[m];
      if (!values) return;
      for (let v = 0; v < values.length / SPOT_HOLDS; v++) values[v * SPOT_HOLDS + slot] = own?.[v] ?? 0;
      if (own) gradients(this.meshes[m].rest, movingTriangles(this.meshes[m].mesh.geometry.index, own.length, own), v => own[v], amount * this.width, this.width, grads);
    });
    this.attribute.version++;
    this.rest(hold);
    Object.assign(hold, { grip, held: true, at: { mesh: hit.mesh, vertices: hit.vertices, shares: hit.shares }, rest: hit.rest, out: hit.normal, into: hit.normal.map(n => -n) as Vec3, bone, aside: { x: 0, y: 0 }, cloth, limit: 0, share: found.share, gather: found.gather, grads: Float32Array.from(grads) });
    hold.limit = this.limitOf(hold);
    return hold;
  }

  /** The bone that carries most of the place. */
  private boneAt(hit: SkinSpot): CarriedPart | null {
    const mesh = this.meshes[hit.mesh], share = new Map<number, number>();
    hit.vertices.forEach((v, i) => { for (let k = 0; k < 4; k++) if (mesh.weight[v * 4 + k] > 0) share.set(mesh.bone[v * 4 + k], (share.get(mesh.bone[v * 4 + k]) ?? 0) + hit.shares[i] * mesh.weight[v * 4 + k]); });
    const best = [...share].reduce<[number, number] | null>((most, entry) => most && most[1] >= entry[1] ? most : entry, null);
    if (!best) return null;
    if (!this.carried.has(best[0])) this.carried.set(best[0], CarriedPart.of(this.source, best[0], this.width));
    return this.carried.get(best[0])!;
  }
}

export const SPOT_KIND: DeformToolKind = {
  name: 'spot',
  missing: ({ parts }) => parts.head.part ? null : 'no-head',
  make: context => SpotTool.make(context),
};
