/**
 * Two hands clasped before her lie on what she wears, not in it (docs/claude/2026-12-28-hands-over-skirt.md).
 *
 * The motion's hands are before a slim body. In a wide skirt that same pose is inside the cloth, from the first frame on: nothing that compares her with
 * the same pose (joined-hands.ts `lean`) can tell. So here is where the front of her clothes is (src/stage/cloth-front.ts: read once a model, from its own
 * shape), and where each joint of her hands is: as far as the pair is in it, it comes out and up, as one, until it lies on it.
 *  - Up as well as out: a skirt is narrower toward her waist, and a person's clasped hands lie there. How much of each is what moves her hands least
 *    without straightening an arm; a skirt no arm can reach round is met higher up.
 *  - The cloth is carried along by her waist, her hips and her legs, by as much as it is skinned to each; how it swings is left out.
 *  - Whether she wears such a skirt at all is told by the motion's own pose, before she leans or breathes: in it by more than a thumb's length of a slim
 *    body's clothes (`wide`), or nothing is written and a model in a sweater, a coat or a straight skirt is the same to the last bit.
 *  - Only as she stands: seated or lying, her skirt lies another way and other parts have her hands.
 */
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { FINGERS, FINGER_JOINTS, type FingerSlot } from '../../shared/foundation/universal-skeleton';
import { clothFrontOf, type ClothFront, type DrawnHand } from '../stage';
import { Spring } from './dynamics';
import { figureBone } from './model/figure-bones';

export const HANDS_ON_CLOTH = Object.freeze({
  // 用户可能怎么说：她的手插在裙子里 / 手悬在裙子前面够不着布 / 手举得太高了
  // 怎么调：over 是手离布多远（臂长），out 和 up 是往外伸、往上抬各有多"费劲"（哪个大就少用哪个），straight 是手臂伸到多直开始嫌远
  over: 0.004,
  /** How far in her clothes the motion's own pose has her hands (arm lengths): up to the first nothing is done (three bundled models and four others: up to 0.069), from the second on all of it (two wide skirts: 0.156 to 0.205). */
  wide: { from: 0.07, all: 0.09 },
  /** What she wears is told only by hands that lie before her as they do when she just stands: slower than this in the motion (arm lengths a second) for so long (s). A clap, a bow or a lean brings any hands to any clothes. */
  still: { slow: 0.05, long: 0.5 },
  /** … and with her trunk this upright on her hips in the motion (cosine). */
  upright: 0.995,
  /** How upright her thighs are (cosine) for her skirt to hang as it was built: a stride is, a seat is not. */
  standing: { all: 0.8, none: 0.6 },
  /** The place to lie is looked for this often (s); springs carry her there. */
  every: 0.1,
  /** It starts softly over this, and is all there over `whole` (arm lengths). */
  soft: 0.006, whole: 0.03,
  /** What a move costs (arm lengths squared): out, up; and an arm straighter than `straight` (its length), over `ease`. */
  out: 1.4, up: 1, straight: 0.92, ease: 0.02, reach: 60,
  /** How far her arm may go for it (its length), and how softly it gets there: never held out stiff. */
  arm: { reach: 0.98, ease: 0.03 },
  /** The places tried, going up (arm lengths), and how far apart in cost two of them still count alike. */
  step: 0.05, places: 10, alike: 0.002,
  /** Up all the way once the pair is this far in the cloth. */
  deep: 0.06,
  spring: { hz: 1.4, eased: true },
  /** Her hands together, for this: from a little before they hold each other (joined-hands.ts `joined`), so a gesture that brings them back does not leave them in her skirt; and how quickly it takes hold and lets go. */
  joined: { near: 0.75, far: 1.35 }, takes: { hz: 1.8, eased: true },
  /** How quickly her hands come back in as the cloth goes from them. */
  follows: { hz: 2 },
  /** How evenly the joints that touch share it (arm lengths). */
  touch: 0.008,
});

/** One of her hands: every joint she has under that wrist, parents first; `on`: whose turn it hangs from (−1: her wrist). */
interface Hand { joints: { bone: Bone; on: number; last: boolean }[]; at: Vector3[]; turn: Quaternion[] }
interface PosedHand { w: Vector3; hand: Vector3; tip: Vector3; wrist: Quaternion; s: Vector3 }
const smooth = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const outward = (x: number, k: number) => x <= 0 ? 0 : x < k ? x * x / (2 * k) : x - k / 2;

export class HandsOnCloth {
  /** How far up her hands go to lie on it (arm lengths). */
  private readonly rise = new Spring(HANDS_ON_CLOTH.spring);
  /** How far she wears a skirt that wide. */
  private readonly wide = new Spring(HANDS_ON_CLOTH.spring); private fresh = true; private wait = 0;
  /** How far out (arm lengths): at once when the cloth comes nearer, by a spring when it goes, or hands a gesture lifts off it would be held on it to the last and then let go in one frame. */
  private readonly out = new Spring(HANDS_ON_CLOTH.follows);
  /** How near her hands are to each other now, and how far this holds. As a gesture takes them apart, what they were asked stays what it was, and lets go. */
  private reach = 1; private near = 0; private readonly holds = new Spring(HANDS_ON_CLOTH.takes); private frames = 0;
  /** Where her hands were on her in the motion when last looked at, and for how long they have lain there (s; −1: not looked yet; in the very first frame she comes up as she stands). */
  private readonly last = [new Vector3(), new Vector3()] as const; private calm = -1;
  /** The joints of both hands this frame, each where it would be on the model as it was built if the cloth before it carried it back there; which way up and out are for it; how thick she is there. */
  private readonly points: { at: Vector3; up: Vector3; out: Vector3; thick: number }[] = []; private n = 0;
  /** From the arms' frame to the model as it was built, by what carries the cloth (CLOTH_CARRIERS). */
  private readonly back = [0, 1, 2, 3].map(() => new Matrix4()); private readonly m = new Matrix4(); private readonly one = new Vector3(1, 1, 1);
  private readonly v = Array.from({ length: 4 }, () => new Vector3()); private readonly share = new Float64Array(4); private readonly needs: Float64Array;

  private constructor(private readonly front: ClothFront, private readonly hands: readonly [Hand, Hand], private readonly rootUp: readonly Bone[], private readonly hips: Part, private readonly waist: Part, private readonly legs: readonly Leg[], /** Straight up as she was built, in the arms' frame. */ private readonly trunkUp: Vector3) {
    const most = hands.reduce((n, h) => n + 2 * h.joints.length + 3, 0); for (let i = 0; i < most; i++) this.points.push({ at: new Vector3(), up: new Vector3(), out: new Vector3(), thick: 0 }); this.needs = new Float64Array(most);
  }

  /** null: her clothes cannot be read, or her arms and hips are not on one trunk. `root`: the bone both arms hang from. */
  static of(mesh: SkinnedMesh, root: Bone, wrists: readonly [Bone, Bone]): HandsOnCloth | null {
    const hips = figureBone(mesh, ['下半身', 'lower_body', 'Hips']), waist = figureBone(mesh, ['上半身', 'spine', 'Spine']); // ui-zh-ok: MMD bone names inside the model file, not interface text
    if (!mesh.geometry || !hips || !waist) return null;
    const up = (bone: Bone): Bone[] => { const out: Bone[] = []; for (let b: Bone | null = bone; b && (b as Bone).isBone; b = b.parent as Bone | null) out.push(b); return out; };
    const [r, h, w] = [root, hips, waist].map(up); if (h.at(-1) !== r.at(-1) || w.at(-1) !== r.at(-1)) return null;
    const built = (bone: Bone) => { const i = mesh.skeleton.bones.indexOf(bone), inverse = mesh.skeleton.boneInverses[i]; return inverse ? new Matrix4().copy(inverse).invert() : null; }, a = built(hips), b = built(waist), c = built(root); if (!a || !b || !c) return null;
    const own = (slot: FingerSlot) => figureBone(mesh, FINGER_BONES[slot]) as Bone | null;
    const front = clothFrontOf(mesh, model => (['Left', 'Right'] as const).map((side): DrawnHand => {
      const finger = (slot: FingerSlot) => (model ? model.finger(slot) : own(slot)) ?? null, pairs: [Bone, Bone][] = [];
      for (const name of FINGERS) { const joints = FINGER_JOINTS[name].map(n => finger(`${name}${n}${side}` as FingerSlot)); joints.forEach((bone, i) => { const next = joints[i + 1]; if (bone && next && name !== 'thumb') pairs.push([bone, next]); }); }
      const first = finger(`index1${side}` as FingerSlot), last = finger(`little1${side}` as FingerSlot);
      return { wrist: (model ? model.bone(`wrist${side}`) : wrists[side === 'Left' ? 0 : 1]) ?? null, fingers: pairs, row: first && last && first !== last ? [first, last] : null };
    }));
    if (!front) return null;
    const hands = (['Left', 'Right'] as const).map((side, s): Hand => {
      const joints: Hand['joints'] = [], index = new Map<Bone, number>([[wrists[s], -1]]);
      for (const name of FINGERS) for (const n of FINGER_JOINTS[name]) {
        // Down from her wrist, with whatever is between two joints; a finger that hangs from something else is not of this hand.
        const chain: Bone[] = []; let b = own(`${name}${n}${side}` as FingerSlot); while (b?.isBone && !index.has(b)) { chain.unshift(b); b = b.parent as Bone | null; }
        if (!b?.isBone || !chain.length) continue;
        for (const bone of chain) { const on = index.get(bone.parent as Bone)!; if (on >= 0) joints[on].last = false; index.set(bone, joints.length); joints.push({ bone, on, last: true }); }
      }
      return { joints, at: joints.map(() => new Vector3()), turn: joints.map(() => new Quaternion()) };
    }) as [Hand, Hand];
    const legs = ['左', '右'].flatMap((side): Leg[] => { const hip = figureBone(mesh, [`${side}足`]), knee = figureBone(mesh, [`${side}ひざ`]), as = hip && built(hip); return hip && knee && as && hip !== knee ? [{ hip, knee, hips, built: as }] : []; }); // ui-zh-ok: MMD bone names inside the model file, not interface text
    return new HandsOnCloth(front, hands, r, { up: h, built: a }, { up: w, built: b }, legs.length === 2 ? legs : [], new Vector3(0, 1, 0).transformDirection(c.invert()));
  }

  /** How far this holds now (0: nothing of it is written). */
  get weight(): number { const w = this.holds.value * this.wide.value; return w > 1e-5 ? Math.min(1, w) : 0; }
  advance(h: number): void { this.wait -= h; this.rise.advance(h); this.out.advance(h); this.wide.advance(h); this.holds.advance(h); }
  /** How near her hands are to each other in the pose the motion has (her hand's lengths). */
  together(apart: number): void { const { near, far } = HANDS_ON_CLOTH.joined; this.near = 1 - smooth((apart - near) / (far - near)); this.holds.target = this.near; if (!this.frames++) this.holds.reset(this.near); }

  /**
   * What `shift` (the arms' frame) still needs so that no joint of her clasped hands is in her clothes; added to it. `away` out from her, `upward` up;
   * `turned`: the pair's own turn about its middle (fingers up); `motion`: a bone's turn as the motion has it.
   */
  settle(shift: Vector3, pose: readonly [PosedHand, PosedHand], arms: readonly number[], away: Vector3, upward: Vector3, turned: Quaternion, middle: Vector3, motion: (bone: Bone) => Quaternion): void {
    const K = HANDS_ON_CLOTH, L = this.reach = (arms[0] + arms[1]) / 2, k = K.soft * L, look = this.near > 0 && this.wait <= 0; let told = false;
    if (look) { // hands that hold each other tell what she wears; as they part and come back it is what it was
      this.carry(motion); const over = K.every - this.wait, first = this.calm < 0; let far = 0;
      for (const i of [0, 1] as const) { const at = this.v[0].copy(pose[i].hand).applyMatrix4(this.back[1]); far = Math.max(far, first ? 0 : this.last[i].distanceTo(at)); this.last[i].copy(at); }
      const lies = this.near === 1 && far <= K.still.slow * L * over && this.v[0].copy(this.trunkUp).transformDirection(this.back[1]).y > K.upright;
      this.calm = !lies ? 0 : first ? this.frames === 1 ? K.still.long : 0 : this.calm + over; told = this.calm >= K.still.long; this.wait = K.every;
    }
    if (told) {
      this.gather(pose, NOWHERE, NO_TURN, middle, away, upward);
      this.wide.target = smooth((this.need(0, 0, L) / L - K.wide.from) / (K.wide.all - K.wide.from)) * this.standing(); if (this.fresh) { this.wide.reset(this.wide.target); if (this.frames > 1) this.holds.reset(0); } // told as they meet: from here on, not at once
    }
    if (this.wide.target === 0 && this.wide.value < 1e-6) { this.wide.reset(0); this.rise.reset(0); this.out.reset(0); this.fresh &&= !told; return; }
    if (this.near > 0) {
      this.carry(null); this.gather(pose, shift, turned, middle, away, upward);
      const here = this.need(0, 0, L);
      if (look) this.rise.target = here > 0 ? smooth(here / (K.deep * L)) * this.place(here, shift, pose, arms, away, upward, L) : 0;
      const out = () => { const deep = this.need(this.rise.value * L, Math.max(0, here), L); return (outward(deep, k) + (k / 2 + K.over * L) * smooth(deep / (K.whole * L))) / L; };
      if (this.fresh && told) { this.fresh = false; this.rise.reset(this.rise.target); this.out.reset(out()); this.gather(pose, shift, turned, middle, away, upward); this.out.reset(out()); } // where she comes up, and what carries the cloth there
      else this.out.target += (out() - this.out.target) * this.near;
    }
    const by = this.weight * L; shift.addScaledVector(upward, by * this.rise.value).addScaledVector(away, by * (this.out.value + outward(this.out.target - this.out.value, K.soft)));
  }

  /** How far up to lie (arm lengths): every place up her front, by how far her hands go to it and how straight her arms get; the best of them, or between two as good. */
  private place(here: number, shift: Vector3, pose: readonly [PosedHand, PosedHand], arms: readonly number[], away: Vector3, upward: Vector3, L: number): number {
    const K = HANDS_ON_CLOTH, to = this.v[2]; let sum = 0, all = 0, least = Infinity, out = here;
    for (let i = 0; i < K.places; i++) {
      const up = i * K.step * L; out = this.need(up, out, L, 1); const forth = Math.max(0, out); let cost = K.out * (forth / L) ** 2 + K.up * (up / L) ** 2;
      for (const s of [0, 1] as const) cost += K.reach * outward(to.copy(pose[s].w).sub(pose[s].s).add(shift).addScaledVector(away, forth).addScaledVector(upward, up).length() / arms[s] - K.straight, K.ease) ** 2;
      COSTS[i] = cost; least = Math.min(least, cost);
    }
    for (let i = 0; i < K.places; i++) { const w = Math.exp((least - COSTS[i]) / K.alike); sum += w * i * K.step; all += w; }
    return sum / all;
  }

  /** 1 as she stands or walks, 0 seated or lying (her legs as last drawn: they are solved after her arms). */
  private standing(): number {
    const [a, b] = this.v, { all, none } = HANDS_ON_CLOTH.standing; let least = 1;
    for (const { hip, knee } of this.legs) { a.setFromMatrixPosition(hip.matrixWorld); b.setFromMatrixPosition(knee.matrixWorld).sub(a); const long = b.length(); if (long > 1e-6) least = Math.min(least, -b.y / long); }
    return smooth((least - none) / (all - none));
  }

  /** How far out (from where the motion has them, along `away`) her hands touch her clothes once they are `up`: − as far as they are before them. */
  private need(up: number, from: number, L: number, rounds = 3): number {
    const T = HANDS_ON_CLOTH.touch * L, { needs } = this; let out = Math.max(0, from);
    for (let round = 0; round < rounds; round++) {
      let top = -Infinity, sum = 0, all = 0;
      for (let i = 0; i < this.n; i++) {
        const p = this.points[i], need = (this.front.at(p.at.x + up * p.up.x + out * p.out.x, p.at.y + up * p.up.y + out * p.out.y) - p.at.z - up * p.up.z - out * p.out.z) / p.out.z + p.thick;
        needs[i] = need; if (need > top) top = need;
      }
      for (let i = 0; i < this.n; i++) { const w = Math.exp((needs[i] - top) / T); sum += w * needs[i]; all += w; }
      out += sum / all;
    }
    return out;
  }

  /** From the arms' frame to the model as it was built, by each part of her that may carry the cloth; her trunk as it is, or as the motion has it. */
  private carry(motion: ((bone: Bone) => Quaternion) | null): void {
    const place = (up: readonly Bone[], out: Matrix4) => { out.identity(); for (const b of up) out.premultiply(this.m.compose(b.position, motion ? motion(b) : b.quaternion, this.one)); return out; }, root = place(this.rootUp, ROOT), [waist, hips, ...legs] = this.back;
    waist.copy(place(this.waist.up, OWN)).invert().premultiply(this.waist.built).multiply(root); const inHips = place(this.hips.up, OWN).invert().multiply(root); hips.multiplyMatrices(this.hips.built, inHips);
    // Her legs are solved after her arms: as they were last drawn, seen from her hips.
    legs.forEach((leg, i) => { const l = this.legs[i]; if (l) leg.copy(l.hip.matrixWorld).invert().multiply(l.hips.matrixWorld).premultiply(l.built).multiply(inHips); else leg.copy(hips); });
  }

  /** Every joint of both hands where they would be with that shift. */
  private gather(pose: readonly [PosedHand, PosedHand], shift: Vector3, turned: Quaternion, middle: Vector3, away: Vector3, upward: Vector3): void {
    this.n = 0; const [p, , , q] = this.v, tips = Math.abs(turned.w) < 1 - 1e-12, L = this.reach, up = this.rise.value * L, out = this.out.value * L, { share, back } = this;
    const add = (at: Vector3, thick: number) => {
      p.copy(at); if (tips) p.sub(middle).applyQuaternion(turned).add(middle); p.add(shift);
      // What is before it carries it: told where it lies now, on her hips.
      q.copy(p).addScaledVector(upward, up).addScaledVector(away, out).applyMatrix4(back[1]); this.front.carried(q.x, q.y, share);
      const into = this.points[this.n++]; into.thick = thick; into.at.set(0, 0, 0); into.up.set(0, 0, 0); into.out.set(0, 0, 0);
      for (let k = 0; k < 4; k++) { const w = share[k]; if (w > 0) { into.at.addScaledVector(q.copy(p).applyMatrix4(back[k]), w); into.up.addScaledVector(q.copy(upward).transformDirection(back[k]), w); into.out.addScaledVector(q.copy(away).transformDirection(back[k]), w); } }
    };
    for (const s of [0, 1] as const) {
      const { joints, at, turn } = this.hands[s], { w, wrist, hand, tip } = pose[s], { finger, palm } = this.front; add(w, palm);
      if (!joints.length) { add(hand, palm); add(tip, finger); continue; }
      joints.forEach(({ bone, on, last }, i) => {
        const from = on < 0 ? w : at[on], q = on < 0 ? wrist : turn[on]; at[i].copy(bone.position).applyQuaternion(q).add(from); turn[i].copy(q).multiply(bone.quaternion);
        add(at[i], on < 0 ? palm : finger); if (last) add(this.v[2].subVectors(at[i], from).multiplyScalar(0.8).add(at[i]), finger); // her finger goes on past its last joint
      });
    }
  }
}

interface Part { readonly up: readonly Bone[]; readonly built: Matrix4 }
interface Leg { readonly hip: Bone; readonly knee: Bone; readonly hips: Bone; readonly built: Matrix4 }
const COSTS = new Float64Array(HANDS_ON_CLOTH.places), ROOT = new Matrix4(), OWN = new Matrix4(), NOWHERE = new Vector3(), NO_TURN = new Quaternion();
// ui-zh-ok: MMD bone names inside the model file, not interface text
const FINGER_ZH = { thumb: '親', index: '人', middle: '中', ring: '薬', little: '小' } as const;
/** Each finger joint by its MMD name (figureBone finds the others by what it stands for). */
const FINGER_BONES = Object.fromEntries((['Left', 'Right'] as const).flatMap(side => FINGERS.flatMap(name => FINGER_JOINTS[name].map(n =>
  [`${name}${n}${side}`, [String.fromCharCode(0xff10 + n), n].map(digit => `${side === 'Left' ? '左' : '右'}${FINGER_ZH[name]}指${digit}`)])))) as Record<FingerSlot, string[]>; // ui-zh-ok: MMD bone names inside the model file, not interface text
