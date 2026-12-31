/**
 * Her talk moves on her bones (README.md here; the moves themselves: shared/behaviors/talk-moves/). One move at a time, over her own motion at the
 * clip layer (../window-mode/window-clips.ts), exactly where the captured gestures were: the figure's breath, look, springs, feet, grants, hair
 * and skirt all ride on what this writes.
 *
 * A move gives places and directions in her chest's frame, in shares of her own arm; two springs in a row on every number carry her there (the
 * hand first, its turn a little softer, the fingers last), an analytic two-bone arm puts the elbow, and the whole is laid over her own motion by a
 * presence that rises from the shoulder out and falls the same way. So a hand never stops halfway in a pose nobody drew: smaller means
 * the places are nearer to where the hands rest, not that the pose is half blended.
 *
 * Any model: her arm's lengths and rest directions come from her own bones (hand-rig.ts), her front from her own surface (front.ts). No finger bones:
 * no finger shape, the rest as is. One whole arm: the moves that need one. None: her body and head alone.
 */
import { Euler, Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { RotationPath, type ChatGestureState } from '../../stage';
import { buildHandRig, solveTwoBoneArm, writeArm, type ArmScratch, type HandRig } from '../../initiative';
import { bodyGoal, drift, ease, handGoal, homeward, presence, strokeAt, TALK_MOVES_KNOBS, talkMoveSeconds, VoiceStrokes, type TalkManner, type TalkMove } from '../../../shared/behaviors/talk-moves';
import { Spring, substeps, type SpringSpec } from '../dynamics';
import { restPosition } from '../arm-reach-head';
import { figureBone } from '../model/figure-bones';
import { frontAt, readChin, readFront, type FrontSource } from './front';

const DEG = Math.PI / 180;
/** The springs of a hand's place, its turn, its elbow, its fingers, and of her body. */
const PLACE: SpringSpec = { hz: 3.1, zeta: 0.82, eased: true }, TURN: SpringSpec = { hz: 2.7, zeta: 0.78, eased: true }, ELBOW: SpringSpec = { hz: 3, eased: true },
  FINGERS: SpringSpec = { hz: 2.6, eased: true }, BODY: SpringSpec = { hz: 2.1, zeta: 0.9, eased: true };
/** The palm's own thickness and a little air between a hand and her clothes (arm lengths); how near to straight an arm may be. */
const CLEAR = 0.1, STRAIGHT = 0.965;
/** When each part of an arm has the move's place, seconds before (+) or after (−) the hand sets out: the shoulder first, the fingers last. */
const ORDER = Object.freeze({ shoulder: 0.1, upper: 0.05, elbow: 0, wrist: -0.06, fingers: -0.09, body: 0.12 });
/** A hand's place when the move is small is this near to where the hands rest (arm lengths: in front of her, low). */
const REST_AT = [0.12, -0.56, 0.4] as const;

/** Let go (her hand is wanted elsewhere, you type, the reply is gone): seconds until the arm is wholly her own motion's again; more for one still on its way up at full speed (it has to turn round); until the move's own clock stands. */
const HOME = 1.1, TURN_ROUND = 0.3, SLOW = 0.7;

interface Written { bone: Bone; base: Quaternion; applied: boolean }
/** One joint of one move: what lies under it this frame, and which way round it has gone. */
interface Joint { from: Quaternion; path: RotationPath }
interface Arm { rig: HandRig; side: 1 | -1; length: number; half: number }
interface HandSprings { at: Spring[]; fingers: Spring[]; palm: Spring[]; elbow: Spring[]; shape: Spring[] }
interface Playing { id: string; move: TalkMove; manner: TalkManner; lead: Arm | null; other: Arm | null; side: 1 | -1; t: number; seconds: number; hands: [HandSprings | null, HandSprings | null]; body: Spring[]; strokes: { t: number; hard: number }[]; beaten: number; joints: Map<Bone, Joint>; released: { s: number; at: number; over: number } | null }
export interface TalkPlay { id: string; move: TalkMove; side: 'left' | 'right'; manner: TalkManner }

const springs = (spec: SpringSpec, values: readonly number[]) => values.map(value => new Spring(spec, value));
const smoothMax = (a: number, b: number, k = 0.04) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.max(a, b) + h * h * k / 4; };

export class TalkMovePlayer {
  private readonly written = new Map<Bone, Written>();
  private readonly arms: { left: Arm | null; right: Arm | null };
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  private readonly bones: { waist: Bone | null; chest: Bone | null; neck: Bone | null; head: Bone | null; centre: Bone | null };
  private readonly centreBase = new Vector3();
  private centreMoved = false;
  private readonly height: number;
  private current: Playing | null = null;
  /** The one before, on its way out under the current one. */
  private leaving: Playing | null = null;
  private weightNow = 0;
  private disposed = false;
  private readonly voice = new VoiceStrokes(TALK_MOVES_KNOBS.voice);
  private front: number[] | null = null;
  /** What she is heard saying now (her drawn mouth 0..1, whether she speaks); set each frame by the host. */
  heard: { open: number; speaking: boolean } = { open: 0, speaking: false };
  /** Her chin in her head bone's frame (units); null: not read. */
  private chin: Vector3 | null = null;
  private readonly s: ArmScratch = { q1: new Quaternion(), q2: new Quaternion(), q3: new Quaternion(), q4: new Quaternion(), v: new Vector3(), m1: new Matrix4(), m2: new Matrix4(), align: Array.from({ length: 6 }, () => new Vector3()) };
  private readonly v = Array.from({ length: 10 }, () => new Vector3());
  private readonly q = new Quaternion(); private readonly q2 = new Quaternion(); private readonly q3 = new Quaternion(); private readonly euler = new Euler();

  constructor(private readonly mesh: SkinnedMesh, private readonly source: () => FrontSource | null = () => null) {
    const find = (names: readonly string[]) => figureBone(mesh, names);
    const arm = (side: 'left' | 'right'): Arm | null => {
      const rig = buildHandRig(mesh, { side, find });
      if (!rig?.upper || !rig.elbow || !rig.wrist) return null;
      const length = rig.upperLength + rig.foreLength, half = Math.abs(restPosition(mesh, rig.upper).sub(restPosition(mesh, rig.chest)).dot(rig.out));
      return length > 1e-5 && Number.isFinite(length + half) ? { rig, side: side === 'left' ? 1 : -1, length, half } : null;
    };
    this.arms = { left: arm('left'), right: arm('right') };
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    const waist = find(['上半身']), chest = find(['上半身2']);
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    this.bones = { waist, chest: chest === waist ? null : chest, neck: find(['首']), head: find(['頭']), centre: find(['センター']) };
    if (this.bones.neck === this.bones.head) this.bones.neck = null;
    this.height = (this.arms.left ?? this.arms.right)?.rig.height ?? 20;
  }

  get can(): { left: boolean; right: boolean } { return { left: !!this.arms.left, right: !!this.arms.right }; }
  /** Reads her front ahead of the first move (idle time: every vertex once). Harmless when done. */
  prepare(): void {
    const arm = this.arms.left ?? this.arms.right;
    if (this.front || !arm || this.disposed) return;
    try {
      const source = this.source();
      this.front = readFront(this.mesh, arm.rig.chest, arm.rig.upper!, arm.length, arm.half, source);
      this.chin = this.bones.head && readChin(this.mesh, this.bones.head, arm.length, source);
    } catch { this.front ??= []; } // a model that cannot be read: the usual depths
  }

  play(input: TalkPlay): boolean {
    if (this.disposed || this.current?.id === input.id) return false;
    const lead = this.arms[input.side], other = input.move.other ? this.arms[input.side === 'left' ? 'right' : 'left'] : null;
    if (!lead && !this.bones.waist) return false;
    if (this.current && this.leaving) this.cancel(); // a third within the second: the clip layer has handed the pose to its bridge (canJoin)
    this.release(); this.leaving = this.current; this.prepare(); this.voice.reset();
    const pace = input.manner.pace, start = (keys: TalkMove['lead'] | null): HandSprings | null => {
      if (!keys) return null;
      const g = handGoal(keys, 0);
      return { at: springs(PLACE, g.at), fingers: springs(TURN, g.fingers), palm: springs(TURN, g.palm), elbow: springs(ELBOW, g.elbow), shape: springs(FINGERS, g.shape) };
    };
    this.current = { id: input.id, move: input.move, manner: input.manner, lead, other, side: input.side === 'left' ? 1 : -1, t: 0, seconds: talkMoveSeconds(input.move) / pace,
      hands: [start(input.move.lead), start(input.move.other)], body: springs(BODY, new Array(10).fill(0)), strokes: [], beaten: 0, joints: new Map(), released: null };
    return true;
  }
  /** Another move may begin over this one (one is leaving already: no). */
  get canJoin(): boolean { return !!this.current && !this.leaving; }
  /**
   * Let go at any moment: the move is not frozen and not cut. Its own clock runs down to a stand while each joint goes over to her own motion on one
   * curve that begins with the weight, speed and push it has just now (timeline.ts homeward), so a fast hand is not braked in a frame or two as by a
   * bridge from the shown pose. A move already on its way down is home as soon: it goes on.
   */
  release(): void {
    const now = this.current;
    if (!now || now.released || now.t >= now.move.end) return;
    if (now.t === 0) { this.current = null; return; } // not a frame of it was shown: it never was
    const rising = (presence(now.move, now.t + 0.01) - presence(now.move, now.t - 0.01)) / 0.02 * now.move.up / 1.875; // 1: the middle of the way up
    now.released = { s: 0, at: now.t, over: HOME + TURN_ROUND * Math.min(1, Math.max(0, rising)) };
  }

  restore(): void {
    for (const w of this.written.values()) if (w.applied) { w.bone.quaternion.copy(w.base); w.applied = false; }
    if (this.centreMoved) { this.bones.centre!.position.copy(this.centreBase); this.centreMoved = false; }
  }

  frame(delta: number, { blocked = false }: { blocked?: boolean } = {}): ChatGestureState {
    if (blocked || this.disposed) { this.cancel(); return this.getState(); }
    this.restore();
    const { count, h } = substeps(delta), over = (now: Playing) => now.t >= talkMoveSeconds(now.move) || (!!now.released && now.released.s >= now.released.over);
    for (let i = 0; i < count && delta > 0; i++) for (const now of [this.leaving, this.current]) if (now) this.step(now, h);
    if (this.leaving && over(this.leaving)) this.leaving = null;
    if (this.current && over(this.current)) this.current = null;
    if (!this.current && !this.leaving) { this.cancel(); return this.getState(); }
    for (const now of [this.leaving, this.current]) if (now) this.draw(now);
    return this.getState();
  }

  private step(now: Playing, h: number): void {
    if (now.released) now.released.s += h;
    const pace = now.manner.pace * (1 - ease((now.released?.s ?? 0) / SLOW));
    now.t += h * pace;
    const { move, manner } = now, t = now.t;
    // Her voice, once she is heard, says when; before that (and without a voice) the move's own small strokes do.
    const hard = now === this.current ? this.voice.step(h, this.heard.open, this.heard.speaking) : 0, open = !now.released && t > move.up * 0.9 && t < move.end - 0.25;
    if (hard > 0 && open) now.strokes.push({ t: 0, hard: hard * TALK_MOVES_KNOBS.voice.size });
    while (now.beaten < move.beats.length && t >= move.beats[now.beaten][0]) { if (!this.voice.heard) now.strokes.push({ t: 0, hard: move.beats[now.beaten][1] }); now.beaten++; }
    let stroke = 0;
    for (const s of now.strokes) { s.t += h * pace; stroke += strokeAt(s.t) * s.hard; }
    if (now.strokes.length && now.strokes[0].t > 1) now.strokes.shift();
    stroke = Math.max(-0.5, Math.min(1.2, stroke)) * manner.size;
    const alive = TALK_MOVES_KNOBS.alive;
    for (const [i, hand] of now.hands.entries()) {
      if (!hand) continue;
      const wander = (k: number) => drift(t, k + i * 7) * (i && move.stroke.other[1] > -0.02 ? 0.4 : 1); // a hand that only rests wanders less
      const keys = i ? move.other! : move.lead, goal = handGoal(keys, t), hit = i ? move.stroke.other : move.stroke.lead, chin = i === 0 && move.atChin === true;
      hand.at.forEach((s, k) => {
        const rest = chin ? goal.at[k] : REST_AT[k], wide = rest + (goal.at[k] - rest) * manner.size;
        s.target = wide + hit[k] * stroke - (k === 2 && !chin ? manner.close : 0) * (i ? 0.5 : 1) + wander(k) * alive.place / 100 * (chin ? 0.4 : 1); s.advance(h);
      });
      hand.fingers.forEach((s, k) => { s.target = goal.fingers[k] + wander(k + 3) * alive.turn / 100 - (k === 1 ? stroke * 0.12 : 0); s.advance(h); });
      hand.palm.forEach((s, k) => { s.target = goal.palm[k]; s.advance(h); });
      hand.elbow.forEach((s, k) => { s.target = goal.elbow[k]; s.advance(h); });
      hand.shape.forEach((s, k) => { s.target = goal.shape[k]; s.advance(h); });
    }
    const b = bodyGoal(move, t), row = [...b.chest, ...b.head, ...b.shoulders, ...b.hips];
    row[3] += move.stroke.nod * stroke; row[0] += move.stroke.nod * 0.25 * stroke;
    now.body.forEach((s, k) => { s.target = row[k] * manner.size; s.advance(h); });
  }

  private remember(bone: Bone): Written {
    let w = this.written.get(bone);
    if (!w) this.written.set(bone, w = { bone, base: new Quaternion(), applied: false });
    if (!w.applied) { w.base.copy(bone.quaternion); w.applied = true; }
    return w;
  }
  /** Turned in the bone's own frame over what her motion has (degrees). */
  private turn(bone: Bone | null, x: number, y: number, z: number): void {
    if (!bone || (!x && !y && !z)) return;
    this.remember(bone); bone.quaternion.multiply(this.q.setFromEuler(this.euler.set(x * DEG, y * DEG, z * DEG, 'YXZ')));
  }
  /** What lies under this move at a joint: her own motion, and the move before it while that one leaves. Read before the move writes there. */
  private under(now: Playing, bone: Bone): Joint {
    this.remember(bone);
    let joint = now.joints.get(bone);
    if (!joint) now.joints.set(bone, joint = { from: new Quaternion(), path: new RotationPath() });
    joint.from.copy(bone.quaternion);
    return joint;
  }

  /** How much of a joint is the move's now (`late`: the other hand sets out after the first). */
  private own(now: Playing, lead: number, late = 0): number {
    const r = now.released;
    return r ? homeward(t => presence(now.move, t - late, lead), r.at, now.manner.pace, r.s, r.over) : presence(now.move, now.t - late, lead);
  }
  private draw(now: Playing): void {
    const { move, side } = now, stays = 1 - ease((now.released?.s ?? 0) / (now.released?.over ?? 1)), b = now.body.map(s => s.value * stays), { waist, chest, neck, head, centre } = this.bones;
    this.weightNow = Math.max(this.own(now, ORDER.upper), this.own(now, ORDER.wrist));
    // Her body: already a way there and back (bodyGoal starts and ends at nothing).
    const split = chest ? 0.55 : 1;
    for (const [bone, part] of [[waist, split], [chest, 1 - split]] as const) this.turn(bone, b[0] * part, b[1] * side * part, -b[2] * side * part);
    const nod = neck ? 0.4 : 1;
    for (const [bone, part] of [[neck, nod], [head, neck ? 0.6 : 1]] as const) if (bone) this.turn(bone, b[3] * part, b[4] * side * part, -b[5] * side * part);
    if (centre && (b[8] || b[9])) { if (!this.centreMoved) this.centreBase.copy(centre.position); this.centreMoved = true; centre.position.x += b[8] * side * this.height / 1000; centre.position.y += b[9] * this.height / 1000; }
    for (const [i, arm] of [now.lead, now.other].entries()) {
      if (!arm) continue;
      const lift = b[6 + i]; // her shoulder comes up with the arm (a turn about her front: + on her left lifts it)
      if (arm.rig.shoulder) this.turn(arm.rig.shoulder, 0, 0, lift * arm.side);
      const hand = now.hands[i];
      if (hand) this.arm(now, arm, hand, i === 0 && move.atChin === true, i ? 0.06 : 0);
    }
  }

  private arm(now: Playing, arm: Arm, hand: HandSprings, atChin: boolean, late: number): void {
    const { rig, side, length } = arm, own = (lead: number) => this.own(now, lead, late);
    if (!(own(ORDER.upper) > 1e-5) && !(own(ORDER.fingers) > 1e-5)) return;
    const [shoulder, goal, U, F, H, P, K, pole, up, w] = this.v, chestQ = rig.chest.getWorldQuaternion(this.q2);
    const scale = this.mesh.getWorldScale(w).y || 1, dir = (out: Vector3, s: readonly Spring[]) => out.set(s[0].value * side, s[1].value, s[2].value).applyQuaternion(chestQ);
    rig.upper!.getWorldPosition(shoulder);
    let x = hand.at[0].value, y = hand.at[1].value, z = hand.at[2].value;
    if (atChin) {
      // Her own chin, in her chest's frame, from the middle between her shoulders.
      const head = this.bones.head, chin = this.chin;
      goal.set(0, chin ? 0 : 0.02 * length, chin ? 0 : 0.17 * length); if (chin) goal.copy(chin);
      if (head) goal.applyMatrix4(head.matrixWorld).sub(shoulder).applyQuaternion(this.q3.copy(chestQ).invert()).divideScalar(length * scale); else goal.set(0, 0.2, 0.17);
      x += goal.x * side + arm.half / length; y += goal.y; z += goal.z;
    }
    if (this.front?.length) z = smoothMax(z, frontAt(this.front, y) + CLEAR);
    goal.set((x * length - arm.half) * side, y * length, z * length).multiplyScalar(scale).applyQuaternion(chestQ);
    const l1 = rig.upperLength * scale, l2 = rig.foreLength * scale, far = goal.length(), d = Math.min(STRAIGHT * (l1 + l2), Math.max(Math.abs(l1 - l2) * 1.05, far));
    if (!(far > 1e-6)) return;
    goal.multiplyScalar(d / far);
    solveTwoBoneArm(w.copy(goal).divideScalar(d), goal, d, l1, l2, dir(pole, hand.elbow).normalize(), U, F, up.set(0, 1, 0).applyQuaternion(chestQ));
    K.crossVectors(U, F).normalize();
    dir(H, hand.fingers).normalize(); dir(P, hand.palm); P.addScaledVector(H, -P.dot(H)).normalize();
    // The whole arm as the move has it first, then each joint of it laid over her own motion in its own frame. Worked out against a half blended
    // parent, a forearm and a hand chase a direction in the room and may pass a half turn on the way: one frame of a spinning elbow.
    writeArm(rig, U, K, F, H, P, 1, (bone, local) => { this.under(now, bone); bone.quaternion.copy(local); }, this.s);
    for (const [bone, lead] of [[rig.upper, ORDER.upper], [rig.elbow, ORDER.elbow], [rig.twist, ORDER.wrist], [rig.wrist, ORDER.wrist]] as const)
      if (bone) { const { from, path } = now.joints.get(bone)!; path.blend(from, bone.quaternion, own(lead), bone.quaternion); }
    const fingers = own(ORDER.fingers);
    for (const joint of rig.joints) {
      const n = (FINGER_ROW[joint.finger] * 3 + Math.min(2, joint.index)) * 2;
      const { from, path } = this.under(now, joint.bone);
      path.blend(from, this.q.setFromAxisAngle(joint.spread, hand.shape[n + 1].value * DEG).multiply(this.q3.setFromAxisAngle(joint.curl, hand.shape[n].value * DEG)), fingers, joint.bone.quaternion);
    }
  }

  cancel(): void {
    this.restore(); this.current = this.leaving = null; this.weightNow = 0;
  }

  getState(): ChatGestureState & { move: string | null } {
    const now = this.current ?? this.leaving;
    return { active: !!now, id: now?.id ?? null, move: now?.move.id ?? null, phase: !now ? 'idle' : now.t > now.move.end || now.released ? 'fading' : 'playing', elapsedMs: now ? now.t / now.manner.pace * 1000 : 0,
      durationMs: (now?.seconds ?? 0) * 1000, weight: now ? this.weightNow : 0,
      trackNames: now ? [...[...this.written.values()].map(w => `.bones[${w.bone.name}].quaternion`), ...(this.bones.centre ? [`.bones[${this.bones.centre.name}].position`] : [])] : [] };
  }
  dispose(): void { if (this.disposed) return; this.cancel(); this.disposed = true; this.written.clear(); }
}
const FINGER_ROW = { thumb: 0, index: 1, middle: 2, ring: 3, little: 4 } as const;
