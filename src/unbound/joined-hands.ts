/**
 * Hands that are together stay together (docs/claude/2026-12-22-hand-in-hem.md).
 *
 * Her learned idle turns each arm on its own: it was measured on people whose arms hang free. Laid on a pose whose hands are clasped in front
 * of her (the stand she has when nothing else is picked) it pulled them up to 30 cm apart and pushed one into her clothes; and while she
 * listens the idle's clock stands still, so she stayed like that for the whole of your talk. So this reads the pose the motion has, on any
 * model: are her hands together, does a hand rest on her other arm. As far as they do:
 *  - her arms do not take the idle's turns one by one;
 *  - her joined hands move as one instead: by what the idle would have moved them on average, small, and never toward her body;
 *  - her joined hands do not sink into her when her trunk bends. They ride on her chest; the cloth in front of them rides on her hips and her
 *    waist. When she leans in, they are moved out by as much as they came nearer to either, measured against the same pose without the lean.
 *    (Cloth skinned between the two moves by something between the two, so no mesh has to be read.)
 *  - a look of hers may ask the pair somewhere (`pair`: up to her chest, to a side, held closer; window-wants.ts): the two go there as one, still holding
 *    each other, so no hand is ever left alone in the air. Hands that are apart in the motion do not come: there is nothing to carry.
 *  - or it may have one of them let go and take hold of her other arm instead (`hold`): that arm hangs, the hand lies on its sleeve below the elbow; or both let go and hang at her sides, small fists (`hang`: wide sleeves crossed before her are one white band).
 *    A hand by itself has the fingers of one (hand-curl.ts).
 *  - in a wide skirt that pose is inside the cloth from the start: they come out and up as one until they lie on it (hands-on-cloth.ts).
 * The hands keep their turn and their grip: both wrists get the same shift, the elbows give (two bones per arm).
 *
 * How far this holds is eased (a spring), so a gesture that takes a hand away, or puts it back, starts and ends without a step. Hands apart: it
 * is 0 and nothing is written. What writes her arms later (the arm reach, a held hand, a pull, the sleep body) goes over it as before.
 */
import { Quaternion, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { wholeArm } from '../../shared/foundation/bone-chain';
import { Spring } from './dynamics';
import { HandCurl, type HandShape } from './hand-curl';
import { OffLegs } from './hand-off-leg';
import { HANDS_ON_CLOTH, HandsOnCloth } from './hands-on-cloth';
import { figureBone } from './model/figure-bones';

export const JOINED_HANDS = Object.freeze({
  /**
   * Hands together: their lines (wrist to fingertips) this near each other is all of it, that far none. In her hand's own length: hands that hold
   * each other are as near as hands are thick, however long her arms are (clasped: up to 0.4; hanging beside her: from 1.4).
   */
  joined: { near: 0.5, far: 1.1 },
  /** A hand on her other arm: its middle this near the other arm's line, the same way. */
  resting: { near: 0.55, far: 1.1 },
  spring: { hz: 0.9, eased: true },
  /** Where a look asks the pair to go: how quickly, and the furthest of each (arm lengths; the tip in rad). */
  asked: { spring: { hz: 0.8, eased: true }, side: 0.16, up: 0.6, out: 0.25, tip: 1.2, hold: 1, hang: 1 },
  /** One hand on her other arm: how far up that forearm from its wrist (its share), how far out that arm goes toward hanging at her side (`hang`), when that one is there and when the other sets out (`turns`, of the way), how far before her and up it goes round on its way (forearm lengths), how thick a bare arm and her hand are. */
  hold: { at: 0.6, beside: 0.8, turns: { first: 0.75, after: 0.08 }, before: 0.24, over: 0.17, bare: 0.17, hand: 0.05, press: 0.8, clear: 0.8, spring: { hz: 0.33, eased: true }, round: 0.75, palm: 1.05, straight: 0.955, ease: 0.04 },
  /** An arm at her side: how long it hangs (of its length), how far out from under her shoulder, and how far behind (−) or before her (arm lengths). */
  hang: { long: 0.94, aside: 0.12, forth: -0.02, follows: 0.9 },
  /** An arm that goes there has its elbow's side by then from how it was bent, carried along (of the way). */
  turns: 0.3,
  /** The most the pair moves with the idle (arm lengths): to a side, up or down, away from her. */
  sway: { side: 0.035, up: 0.025, out: 0.03 },
  /** The pair follows the idle through this: the idle may throw an arm out faster than two hands together would go. */
  follow: { hz: 0.7, eased: true },
  /**
   * Out of her body's way as she leans: by all her hands came nearer, up to about `most` (arm lengths, reached over `ease`; a talk needs up to
   * 0.12 when she is calm, 0.17 when she is sad: her waist and chest bend more). The one bend it is given up for is the one that brings her face
   * to the screen to look at you: hands held out would go before her face, into your eyes. That is told by how far her upper body is asked to
   * lean (rad; a talk asks for up to 0.13 in any mood, the close look for 0.31), known before her body gets there; never by how far she does
   * bend, or hands would sink into her just when she bends most.
   */
  lean: { most: 0.24, ease: 0.06, asked: { near: 0.18, far: 0.26 }, spring: { hz: 2, eased: true } },
  /** The move out starts softly over this (arm lengths). */
  soft: 0.006,
  /** The arm is not pulled straighter than about this, and comes to it over `ease` (arm lengths). */
  reach: 0.99, ease: 0.02,
});

/** Her joined hands as one: to her left, up, away from her (arm lengths), and turned with the fingers up (rad). */
export interface PairAsk { side: number; up: number; out: number; tip: number; /** How far one hand has hold of her other arm (−1 … 1: + her left hand her right arm, − the other way round); absent: they hold each other. */ hold?: number; /** How far both let go and hang at her sides instead (0 … 1). */ hang?: number;
  /** How far her sleeve stands out about her forearm (its length; src/stage/worn.ts); absent: a bare arm. */ sleeve?: number; /** Her thigh the same way (hand-off-leg.ts); absent: a person's. */ thigh?: number }
type Read = (bone: Bone) => Quaternion;
interface Arm { upper: Bone; elbow: Bone; wrist: Bone; knuckle: Bone | null; /** The first and last knuckles, straight under her wrist: which way her palm faces. */ row: readonly [Bone, Bone] | null }
/** One arm as posed, in the frame of the bone both arms hang from. */
interface Posed { s: Vector3; e: Vector3; w: Vector3; hand: Vector3; tip: Vector3; upperParent: Quaternion; elbowParent: Quaternion; elbow: Quaternion; wristParent: Quaternion; wrist: Quaternion }
const posed = (): Posed => ({ s: new Vector3(), e: new Vector3(), w: new Vector3(), hand: new Vector3(), tip: new Vector3(), upperParent: new Quaternion(), elbowParent: new Quaternion(), elbow: new Quaternion(), wristParent: new Quaternion(), wrist: new Quaternion() });

const SIDES = [0, 1] as const;
const smooth = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const within = (x: number, { near, far }: { near: number; far: number }) => 1 - smooth((x - near) / (far - near));
/** x where it is positive, starting with no kink over `k`. */
const outward = (x: number, k: number) => x <= 0 ? 0 : x < k ? x * x / (2 * k) : x - k / 2;
const bend = (x: number, most: number) => most * Math.tanh(x / most);
const smaller = (a: number, b: number, w: number) => (a + b - Math.hypot(a - b, w)) / 2;
/** x up to about `most` (x itself well under it), 0 at 0, turning over `w`. */
const upTo = (x: number, most: number, w: number) => smaller(x, most, w) - smaller(0, most, w);
const chainUp = (from: Object3D | null, top: Object3D): Bone[] | null => { const out: Bone[] = []; for (let o = from; o !== top; o = o!.parent) { if (!(o as Bone | null)?.isBone) return null; out.push(o as Bone); } return out; };
const meeting = (a: Bone, b: Bone): Object3D | null => { const seen = new Set<Object3D>(); for (let o: Object3D | null = a.parent; o; o = o.parent) seen.add(o); for (let o: Object3D | null = b.parent; o; o = o.parent) if (seen.has(o)) return o; return null; };

function toSegment(p: Vector3, a: Vector3, b: Vector3, v: Vector3, w: Vector3): number {
  v.subVectors(b, a); const t = Math.min(1, Math.max(0, w.subVectors(p, a).dot(v) / Math.max(v.lengthSq(), 1e-12)));
  return w.addScaledVector(v, -t).length();
}

/** How near two lines (a to b, c to d) come to each other: an end against the other line, or where they cross. */
function betweenSegments(a: Vector3, b: Vector3, c: Vector3, d: Vector3, [u, v, w, x, y]: readonly Vector3[]): number {
  const ends = Math.min(toSegment(a, c, d, x, y), toSegment(b, c, d, x, y), toSegment(c, a, b, x, y), toSegment(d, a, b, x, y));
  u.subVectors(b, a); v.subVectors(d, c); w.subVectors(a, c);
  const uu = u.dot(u), uv = u.dot(v), vv = v.dot(v), uw = u.dot(w), vw = v.dot(w), det = uu * vv - uv * uv; if (det <= 1e-9 * uu * vv) return ends;
  const s = (uv * vw - vv * uw) / det, t = (uu * vw - uv * uw) / det;
  return s <= 0 || s >= 1 || t <= 0 || t >= 1 ? ends : Math.min(ends, w.addScaledVector(u, s).addScaledVector(v, -t).length());
}

export class JoinedHands {
  /** How far her hands are together (they move as one), and how far a hand of hers rests on her other arm or hand (no arm turns alone). */
  private readonly joinedSpring = new Spring(JOINED_HANDS.spring); private readonly restingSpring = new Spring(JOINED_HANDS.spring);
  /** 1 while no deep bend is asked of her. */
  private readonly upright = new Spring(JOINED_HANDS.lean.spring, 1);
  /** The pair's own drift (arm lengths): to a side, up, away from her. */
  private readonly drift = [0, 1, 2].map(() => new Spring(JOINED_HANDS.follow));
  private readonly wanted = (['side', 'up', 'out', 'tip', 'hold', 'hang'] as const).map(key => ({ key, spring: new Spring(key === 'hold' || key === 'hang' ? JOINED_HANDS.hold.spring : JOINED_HANDS.asked.spring) }));
  /** The tip as a turn in the arms' frame, about the pair's middle (`middle`); identity: none. */
  private readonly tipped = new Quaternion(); private readonly middle = new Vector3();
  private started = false;
  /** Away from her, up, and to her left, in the arms' frame (shift). */
  private readonly away = new Vector3(); private readonly upward = new Vector3(); private readonly leftward = new Vector3();
  private readonly each = [new Vector3(), new Vector3()] as const; private readonly held = Array.from({ length: 8 }, () => new Vector3());
  private sleeve = 0; private thigh = 0; private legs: OffLegs | null = null; private cloth: HandsOnCloth | null = null; private curl: HandCurl | null = null;
  /** What each hand's fingers do by itself, and how far. */
  private readonly shape: [{ as: HandShape; by: number }, { as: HandShape; by: number }] = [{ as: 'rest', by: 0 }, { as: 'rest', by: 0 }];
  /** Each hand's own turn as one of them takes hold (the arms' frame). */
  private readonly grip = [new Quaternion(), new Quaternion()] as const;
  /** How far each arm's elbow keeps to its own side as the arm goes far (0: as its upper arm points, which says nothing once the arm hangs along it: it turned over). */
  private readonly far: [number, number] = [0, 0];
  private readonly own = new Vector3(); private readonly size: readonly [number, number]; private readonly turnedWrist = new Quaternion();
  private readonly upperWas = [new Quaternion(), new Quaternion()] as const;
  private readonly pose = [posed(), posed()] as const; private readonly turned = [posed(), posed()] as const;
  private readonly v = Array.from({ length: 9 }, () => new Vector3()); private readonly q = Array.from({ length: 9 }, () => new Quaternion());

  private constructor(private readonly arms: readonly [Arm, Arm], private readonly root: Bone, private readonly rootChain: readonly Bone[], private readonly under: readonly { bone: Bone; chain: readonly Bone[] }[],
    private readonly chains: readonly { upper: readonly Bone[]; elbow: readonly Bone[]; wrist: readonly Bone[]; knuckle: readonly Bone[] }[], private readonly upperLength: readonly number[], private readonly foreLength: readonly number[]) { this.size = [upperLength[0] + foreLength[0], upperLength[1] + foreLength[1]]; }

  /** null: a model without two whole arms on one trunk (its arms move as before). */
  static of(mesh: SkinnedMesh): JoinedHands | null {
    const find = (...names: string[]) => figureBone(mesh, names), arms: Arm[] = [];
    for (const side of ['左', '右']) { // ui-zh-ok: MMD bone names inside the model file, not interface text
      const { upper, elbow, wrist } = wholeArm(mesh.skeleton.bones, { upper: find(`${side}腕`), elbow: find(`${side}ひじ`), wrist: find(`${side}手首`) }); // ui-zh-ok: MMD bone names inside the model file, not interface text
      if (!upper || !elbow || !wrist) return null;
      const knuckle = find(`${side}中指１`, `${side}中指1`); // ui-zh-ok: MMD bone names inside the model file, not interface text
      const first = find(`${side}人指１`, `${side}人指1`), last = find(`${side}小指１`, `${side}小指1`); // ui-zh-ok: MMD bone names inside the model file, not interface text
      arms.push({ upper, elbow, wrist, knuckle: knuckle && chainUp(knuckle, wrist) ? knuckle : null, row: first && last && first !== last && first.parent === wrist && last.parent === wrist ? [first, last] : null });
    }
    const root = meeting(arms[0].upper, arms[1].upper) as Bone | null, hips = find('下半身', 'lower_body', 'Hips'), waist = find('上半身', 'spine', 'Spine'); // ui-zh-ok: MMD bone names inside the model file, not interface text
    if (!root?.isBone) return null;
    const chains = arms.map(a => ({ upper: chainUp(a.upper.parent, root), elbow: chainUp(a.elbow.parent, a.upper), wrist: chainUp(a.wrist.parent, a.elbow), knuckle: a.knuckle ? chainUp(a.knuckle.parent, a.wrist) : [] }));
    if (chains.some(c => !c.upper || !c.elbow || !c.wrist || !c.knuckle)) return null;
    // The cloth's bones: her hips and her waist, each on one trunk with the arms. The top is where they meet.
    const below = [hips, waist].filter((b): b is Bone => !!b && b !== root);
    let top: Object3D | null = root.parent; for (const b of below) while (top && !chainUp(b, top)) top = top.parent;
    const rootChain = top ? chainUp(root, top) : null, under = top ? below.map(bone => ({ bone, chain: chainUp(bone, top!) })) : [];
    const length = (chain: readonly Bone[], bone: Bone) => { const p = bone.position.clone(); for (const b of chain) p.applyQuaternion(b.quaternion).add(b.position); return p.length(); };
    const upperLength = arms.map((a, i) => length(chains[i].elbow!, a.elbow)), foreLength = arms.map((a, i) => length(chains[i].wrist!, a.wrist));
    if ([...upperLength, ...foreLength].some(x => !(x > 1e-6))) return null;
    // A "knuckle" at the wrist (an odd rig or import) is no hand line, and every measure here is in hand lengths: as without fingers.
    arms.forEach((a, i) => { if (a.knuckle && !(length(chains[i].knuckle!, a.knuckle) > 0.1 * foreLength[i])) a.knuckle = null; });
    const hands = new JoinedHands(arms as [Arm, Arm], root, rootChain ?? [], rootChain && under.every(u => u.chain) ? under as { bone: Bone; chain: Bone[] }[] : [], chains as never, upperLength, foreLength);
    hands.legs = OffLegs.of(mesh, root); hands.curl = HandCurl.of(mesh); hands.cloth = HandsOnCloth.of(mesh, root, [arms[0].wrist, arms[1].wrist]); return hands;
  }

  get joined(): number { return this.joinedSpring.value; }
  get resting(): number { return this.restingSpring.value; }
  /** How far she is asked to lean (rad, forward +). */
  set lean(pitch: number) { this.upright.target = within(Number.isFinite(pitch) ? pitch : 0, JOINED_HANDS.lean.asked); }
  /** What a look asks of the pair (null: nothing; eased both ways). */
  set pair(ask: Readonly<PairAsk> | null | undefined) { if (ask) { this.sleeve = ask.sleeve ?? 0; this.thigh = ask.thigh ?? 0; } for (const { key, spring } of this.wanted) { const v = ask?.[key] ?? 0, most = JOINED_HANDS.asked[key]; spring.target = Number.isFinite(v) ? Math.min(most, Math.max(-most, v)) : 0; } }
  /** Where the pair is on its way now (tests, pictures). */
  get asked(): PairAsk { return Object.fromEntries(this.wanted.map(w => [w.key, w.spring.value])) as unknown as PairAsk; }
  advance(h: number): void { this.cloth?.advance(h); for (const w of this.wanted) w.spring.advance(h); this.upright.advance(h); this.joinedSpring.advance(h); this.restingSpring.advance(h); for (const s of this.drift) s.advance(h); }

  /** Before the idle's arm turns are written: the pose her hands have without them. */
  hold(): void {
    for (const i of SIDES) { this.upperWas[i].copy(this.arms[i].upper.quaternion); this.read(i, this.pose[i]); }
    const [l, r] = this.pose, [a, b] = this.v, hand = (l.w.distanceTo(l.tip) + r.w.distanceTo(r.tip)) / 2;
    const between = betweenSegments(l.w, l.tip, r.w, r.tip, this.v) / hand, joined = within(between, JOINED_HANDS.joined); this.cloth?.together(between);
    const on = (at: Vector3, arm: Posed) => Math.min(toSegment(at, arm.s, arm.e, a, b), toSegment(at, arm.e, arm.w, a, b), toSegment(at, arm.w, arm.hand, a, b)) / hand;
    const resting = Math.max(joined, within(Math.min(on(l.hand, r), on(r.hand, l)), JOINED_HANDS.resting));
    if (!this.started) { this.started = true; this.joinedSpring.reset(joined); this.restingSpring.reset(resting); }
    this.joinedSpring.target = joined; this.restingSpring.target = resting;
  }

  /**
   * After them: what she shows instead, as far as her hands are together. `motion`: a bone's turn as the motion has it (before any residual of
   * this frame), to tell how her trunk bends now. `turning`: the idle turned her arms this frame. `rotate` post-multiplies (and remembers),
   * as every residual; nothing to undo and nowhere to move: nothing is written.
   */
  apply(rotate: (bone: Bone, rotation: Quaternion) => void, motion: Read, turning: boolean): void {
    const cloth = this.cloth?.weight ?? 0, own = Math.min(1, Math.max(0, this.restingSpring.value)), rest = cloth ? 1 - (1 - own) * (1 - cloth) : own, joined = Math.min(1, Math.max(0, this.joinedSpring.value));
    if (joined <= 1e-4) for (const s of this.drift) s.target = 0;
    if (rest < 1e-4) return;
    const shift = this.v[8].set(0, 0, 0); this.tipped.identity();
    if (joined > 1e-4 || cloth) { this.shift(shift, motion); shift.multiplyScalar(joined); this.cloth?.settle(shift, this.pose, this.size, this.away, this.upward, this.tipped, this.middle, motion); this.keepReach(shift, cloth); }
    const hold = joined * this.wanted[4].spring.value, holds = Math.abs(hold) > 1e-5, hang = joined * Math.max(0, this.wanted[5].spring.value), hangs = hang > 1e-5;
    if (!turning && !holds && !hangs && shift.length() < 1e-9 * this.foreLength[0] && Math.abs(this.tipped.w) > 1 - 1e-12) return;
    for (const i of SIDES) { this.each[i].copy(shift); this.grip[i].identity(); this.far[i] = 0; this.shape[i].by = 0; }
    if (holds) this.take(hold > 0 ? 0 : 1, Math.abs(hold)); // still where one hand hands over to the other
    if (hangs) for (const i of SIDES) { this.beside(i, smooth(hang), 1); this.shape[i].as = 'fist'; }
    for (const i of SIDES) { this.write(i, this.each[i], rest, rotate); this.curl?.apply(i, this.shape[i].as, rest * this.shape[i].by, rotate); }
  }

  /** Arm `o` lets go and hangs at her side, `amount` of the way; `far`: how much of the way out there it goes. Straight down as the room has it, however she tips; before her thigh, not in it. */
  private beside(o: 0 | 1, amount: number, far: number): void {
    const H = JOINED_HANDS.hang, size = this.upperLength[o] + this.foreLength[o], [at, elbow, along, wrist, across, , fingers] = this.held, was = this.pose[o], to = this.each[o];
    at.copy(was.s).addScaledVector(this.upward, -H.long * size).addScaledVector(this.leftward, (o ? -1 : 1) * H.aside * size).addScaledVector(this.away, H.forth * size).sub(was.w).sub(to);
    to.addScaledVector(at, amount * far);
    if (this.legs) to.addScaledVector(this.away, smooth(1.3 * amount) * this.legs.push([at.copy(was.w).add(to), along.copy(was.hand).add(to), wrist.copy(was.tip).add(to)], this.away, this.thigh));
    this.shape[o].as = 'rest'; this.shape[o].by = amount; this.far[o] = Math.max(this.far[o], smooth(amount / JOINED_HANDS.turns)); this.bent(o, to, amount);
    // That hand hangs on from its arm, not in toward the other one it had.
    wrist.copy(was.w).add(to); this.elbowFor(o, wrist, elbow);
    across.subVectors(was.hand, was.w).normalize(); fingers.subVectors(wrist, elbow).normalize().multiplyScalar(H.follows).addScaledVector(across, 1 - H.follows).normalize(); this.grip[o].slerp(this.q[7].setFromUnitVectors(across, fingers), amount);
  }

  /** Hand `i` lets go and takes hold of her other arm, `way` of the way: that one goes first, to hang at her side a little; this one comes after it, round before it, and lies on its sleeve. Both at once went through each other. */
  private take(i: 0 | 1, way: number): void {
    const { first, after } = JOINED_HANDS.hold.turns, amount = smooth((way - after) / (1 - after));
    const o = 1 - i as 0 | 1, H = JOINED_HANDS.hold, [at, elbow, along, wrist, across, out, fingers, palm] = this.held, mine = this.pose[i], other = this.pose[o];
    this.beside(o, smooth(way / first), H.beside); wrist.copy(other.w).add(this.each[o]); this.elbowFor(o, wrist, elbow);
    along.subVectors(elbow, wrist); at.copy(wrist).addScaledVector(along, H.at); along.normalize();
    // Her palm on that forearm's outer front, as far out as its sleeve stands and her own hand is thick, her fingers round behind it.
    across.copy(this.leftward).multiplyScalar(o ? -1 : 1).addScaledVector(along, -across.dot(along)).normalize(); out.crossVectors(along, across); if (out.dot(this.away) < 0) out.negate();
    const round = H.round, c = Math.cos(round), s = Math.sin(round); fingers.copy(across).multiplyScalar(c).addScaledVector(out, -s); out.multiplyScalar(c).addScaledVector(across, s);
    at.addScaledVector(out, (H.bare + H.press * Math.max(0, this.sleeve - H.bare) + H.hand + H.clear * (1 - amount)) * this.foreLength[o]); // on the way there and back round its outside, not through it
    const long = mine.hand.distanceTo(mine.w), row = this.arms[i].row;
    if (row) {
      palm.subVectors(mine.hand, mine.w).normalize(); const turn = this.q[7].setFromUnitVectors(palm, fingers);
      // The back of her hand is up out of that sleeve: which way it faces now, by her knuckles (first to last, seen from her wrist).
      palm.subVectors(row[1].position, row[0].position).applyQuaternion(mine.wrist).cross(across.subVectors(mine.hand, mine.w)).multiplyScalar(i ? 1 : -1).applyQuaternion(turn); palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
      this.grip[i].slerp(this.q[6].setFromAxisAngle(fingers, Math.atan2(across.crossVectors(palm, out).dot(fingers), palm.dot(out))).multiply(turn), amount);
    } else fingers.subVectors(mine.hand, mine.w).normalize();
    at.sub(mine.w).addScaledVector(fingers, -H.palm * long);
    this.each[i].addScaledVector(at.sub(this.each[i]), amount).addScaledVector(this.away, 4 * amount * (1 - amount) * H.before * this.foreLength[i]).addScaledVector(this.upward, 4 * amount * (1 - amount) * H.over * this.foreLength[i]); this.shape[i].as = 'hold'; this.shape[i].by = amount; this.far[i] = smooth(amount / JOINED_HANDS.turns); this.bent(i, this.each[i], amount);
  }

  /** One arm as its bones stand now, in the frame of the bone both hang from. */
  private read(i: number, out: Posed): void {
    const a = this.arms[i], c = this.chains[i], q = out.upperParent.identity(), p = out.s.copy(a.upper.position);
    for (const b of c.upper) { p.applyQuaternion(b.quaternion).add(b.position); q.premultiply(b.quaternion); }
    const down = (from: Vector3, turn: Quaternion, chain: readonly Bone[], bone: Bone, at: Vector3) => { at.copy(bone.position); for (const b of chain) at.applyQuaternion(b.quaternion).add(b.position); at.applyQuaternion(turn).add(from); };
    const through = (turn: Quaternion, chain: readonly Bone[], to: Quaternion) => { to.copy(turn); for (let k = chain.length - 1; k >= 0; k--) to.multiply(chain[k].quaternion); };
    const upper = this.q[8].copy(q).multiply(a.upper.quaternion);
    down(p, upper, c.elbow, a.elbow, out.e); through(upper, c.elbow, out.elbowParent); out.elbow.copy(out.elbowParent).multiply(a.elbow.quaternion);
    down(out.e, out.elbow, c.wrist, a.wrist, out.w); through(out.elbow, c.wrist, out.wristParent); out.wrist.copy(out.wristParent).multiply(a.wrist.quaternion);
    if (a.knuckle) down(out.w, out.wrist, c.knuckle, a.knuckle, out.hand); else out.hand.subVectors(out.w, out.e).multiplyScalar(0.35).add(out.w); // no fingers: a person's hand, about two thirds of her forearm
    out.tip.subVectors(out.hand, out.w).add(out.hand);
  }

  /** The pair's shift (the arms' frame): out of her body as she bends, and the idle's own drift of both hands, small and never inward. */
  private shift(out: Vector3, motion: Read): void {
    const [a, b, n, side, up, drift, p] = this.v, size = (this.upperLength[0] + this.foreLength[0] + this.upperLength[1] + this.foreLength[1]) / 2, k = JOINED_HANDS.soft * size;
    // Which way is away from her: level, from between her shoulders to her hands, in the trunk's frame as the motion has it.
    const was = this.q[0].identity(), now = this.q[1].identity();
    for (const bone of this.rootChain) { was.premultiply(motion(bone)); now.premultiply(bone.quaternion); }
    n.set(0, 0, 0); for (const s of SIDES) n.add(this.pose[s].hand).sub(this.pose[s].s);
    n.multiplyScalar(0.5).applyQuaternion(was); n.y = 0; n.divideScalar(Math.sqrt(n.lengthSq() + (0.05 * size) ** 2));
    let sum = 0;
    for (const { bone, chain } of this.under) {
      // How far each point of her hands came nearer to this part of her: where it would be if it still sat on it, less where it is.
      const partWas = this.q[2].identity(), partNow = this.q[3].identity();
      for (const c of chain) { partWas.premultiply(motion(c)); partNow.premultiply(c.quaternion); }
      const pivot = this.place(bone.position, chain.slice(1), motion, this.v[7]), back = partNow.invert().premultiply(partWas);
      for (const s of SIDES) for (const point of [this.pose[s].w, this.pose[s].hand, this.pose[s].tip]) {
        const before = this.place(point, this.rootChain, motion, a), after = this.place(point, this.rootChain, null, b).sub(pivot).applyQuaternion(back).add(pivot);
        sum += outward(before.sub(after).dot(n), k) ** 8;
      }
    }
    const nearer = sum ** (1 / 8) / size, push = upTo(nearer, JOINED_HANDS.lean.most, JOINED_HANDS.lean.ease) * this.upright.value * size;
    // The idle's drift: both wrists' average.
    drift.set(0, 0, 0); for (const s of SIDES) { this.read(s, this.turned[s]); drift.add(this.turned[s].w).sub(this.pose[s].w); }
    drift.multiplyScalar(0.5).applyQuaternion(now);
    up.set(0, 1, 0); side.crossVectors(up, n);
    const { sway, soft } = JOINED_HANDS, [aside, above, away] = this.drift; drift.divideScalar(size);
    aside.target = bend(drift.dot(side), sway.side); above.target = bend(drift.y, sway.up); away.target = bend(outward(drift.dot(n), soft), sway.out);
    const [left, lift, forth, tip] = this.wanted.map(w => w.spring.value), joined = Math.min(1, Math.max(0, this.joinedSpring.value));
    p.copy(n).multiplyScalar(push + (away.value + forth) * size).addScaledVector(side, (aside.value + left) * size).addScaledVector(up, (above.value + lift) * size);
    now.invert(); out.copy(p).applyQuaternion(now); this.away.copy(n).normalize().applyQuaternion(now); this.upward.copy(up).applyQuaternion(now); this.leftward.copy(side).applyQuaternion(now);
    if (Math.abs(tip) > 1e-6) { // the pair turned about its own middle: fingers up, toward her
      this.tipped.setFromAxisAngle(side.applyQuaternion(now).normalize(), -tip * joined); this.middle.set(0, 0, 0); for (const s of SIDES) this.middle.add(this.pose[s].w).add(this.pose[s].hand); this.middle.multiplyScalar(0.25);
    }
  }
  /** A point of the arms' (or a part's) frame brought up `chain`, by the motion's turns or (null) the turns her bones have now. */
  private place(point: Vector3, chain: readonly Bone[], read: Read | null, out: Vector3): Vector3 {
    out.copy(point); for (const b of chain) out.applyQuaternion(read ? read(b) : b.quaternion).add(b.position); return out;
  }

  /** The same shift for both hands, less what would pull either arm straight (`cloth`: how far they lie on a wide skirt, where no arm is held out stiff). */
  private keepReach(shift: Vector3, cloth: number): void {
    const along = this.v[0], { reach, ease } = HANDS_ON_CLOTH.arm, most = JOINED_HANDS.reach + (reach - JOINED_HANDS.reach) * cloth, give = JOINED_HANDS.ease + (ease - JOINED_HANDS.ease) * cloth;
    for (const s of SIDES) {
      const { s: from, w } = this.pose[s], far = along.subVectors(w, from).length(), size = this.upperLength[s] + this.foreLength[s];
      const room = Math.max(0, most * size - far), soft = give * size;
      along.divideScalar(far || 1); const pull = shift.dot(along); shift.addScaledVector(along, upTo(pull, room, soft) - pull);
    }
  }

  /** One arm that went a long way round: never quite straight, from wherever it hangs (an elbow turns over there from one frame to the next). */
  private bent(i: 0 | 1, shift: Vector3, amount: number): void {
    const { s, w } = this.pose[i], size = this.upperLength[i] + this.foreLength[i], reach = this.v[0].copy(w).add(shift).sub(s), d = reach.length(), { straight, ease } = JOINED_HANDS.hold;
    shift.addScaledVector(reach.divideScalar(d || 1), (smaller(d, straight * size, ease * size) - d) * amount);
  }

  /** Which side her elbow is on (level with `dir`, shoulder to wrist): `u` her upper arm as it was. */
  private poleOf(i: 0 | 1, u: Vector3, dir: Vector3, out: Vector3): Vector3 {
    out.copy(u).addScaledVector(dir, -u.dot(dir)).normalize(); const k = this.far[i]; if (!(k > 0)) return out;
    const was = this.pose[i], [, , , , , along, side] = this.v; along.subVectors(was.w, was.s).normalize(); side.copy(u).addScaledVector(along, -u.dot(along)); if (side.lengthSq() < 1e-6) return out;
    side.normalize().applyQuaternion(this.q[8].setFromUnitVectors(along, dir)); return out.multiplyScalar(1 - k).addScaledVector(side, k).addScaledVector(dir, -out.dot(dir)).normalize();
  }

  /** Where her elbow is with that wrist at `wrist` (the arms' frame), its bend kept on the side it has. */
  private elbowFor(i: 0 | 1, wrist: Vector3, out: Vector3): Vector3 {
    const [u, , dir, pole] = this.v, was = this.pose[i], l1 = this.upperLength[i], l2 = this.foreLength[i];
    u.subVectors(was.e, was.s).normalize(); dir.subVectors(wrist, was.s); const d = Math.min(dir.length(), (l1 + l2) * 0.9999); dir.normalize(); this.poleOf(i, u, dir, pole);
    const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))); return out.copy(dir).multiplyScalar(cos * l1).addScaledVector(pole, Math.sqrt(1 - cos * cos) * l1).add(was.s);
  }

  /** One arm toward its own pose with the wrist moved by `shift` (its hand turned as it was), by `weight`, from the pose its bones have now. */
  private write(i: number, shift: Vector3, weight: number, rotate: (bone: Bone, rotation: Quaternion) => void): void {
    const [u, f, dir, pole, e] = this.v, [q0, q1, first, second] = this.q, was = this.pose[i], l1 = this.upperLength[i], l2 = this.foreLength[i], { upper, elbow, wrist } = this.arms[i];
    first.identity(); second.identity();
    const tips = Math.abs(this.tipped.w) < 1 - 1e-12;
    if (tips) shift = this.own.copy(was.w).sub(this.middle).applyQuaternion(this.tipped).add(this.middle).sub(was.w).add(shift);
    if (shift.lengthSq() > 1e-16) {
      u.subVectors(was.e, was.s).normalize(); f.subVectors(was.w, was.e).normalize();
      dir.copy(was.w).add(shift).sub(was.s); const d = Math.min(dir.length(), (l1 + l2) * 0.9999); dir.normalize();
      this.poleOf(i as 0 | 1, u, dir, pole);
      const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
      e.copy(dir).multiplyScalar(cos * l1).addScaledVector(pole, Math.sqrt(1 - cos * cos) * l1);
      first.setFromUnitVectors(u, pole.copy(e).normalize());
      second.setFromUnitVectors(f, dir.multiplyScalar(d).sub(e).normalize());
    }
    // Each turn is made in the arms' frame, then written in its bone's own.
    const goals: [Bone, Quaternion][] = [
      [upper, this.q[4].copy(was.upperParent).invert().multiply(first).multiply(was.upperParent).multiply(this.upperWas[i])],
      [elbow, this.q[5].copy(first).multiply(was.elbowParent).invert().multiply(second).multiply(was.elbow)],
      [wrist, this.q[6].copy(second).multiply(was.wristParent).invert().multiply(this.turnedWrist.copy(this.tipped).premultiply(this.grip[i as 0 | 1]).multiply(was.wrist))],
    ];
    // A clip's turns are 32-bit, a hair off unit length: slerp then takes two turns a tenth of a degree apart for one, and she would twitch by that.
    for (const [bone, goal] of goals) { q1.copy(bone.quaternion).normalize(); rotate(bone, q0.copy(q1).invert().multiply(q1.slerp(goal.normalize(), weight))); }
  }
}
