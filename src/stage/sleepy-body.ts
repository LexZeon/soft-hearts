/**
 * I-308 sample 「她在全屏里怎么去睡」, round 5: being sleepy, in her body, from when she is falling asleep until she kneels down
 * (docs/claude/2026-12-24-sleepy-way.md). What she is like comes in as a SleepyWay (shared/behaviors/going-to-bed/sleepy.ts); this draws it:
 * her back rounds and her shoulders fall, her arms leave whatever they did and hang by their own weight, her head sinks and comes up again,
 * her lids go with it, her weight goes from foot to foot, and on the way she may yawn.
 *
 * A layer over the frame's own pose and under the sleep body (window-sleep.ts runs it first): the sleep body eases from what it finds, so she
 * kneels down out of this slump. Everything is eased from where it is (minimum jerk), nothing starts or ends at speed. Any body: what is
 * missing (arms, a neck) is simply left out; where her arms hang is found from her own measurements (sleep-styles.ts restArms).
 */
import { Euler, Quaternion, Vector3, type Bone } from 'three';
import { MinJerk } from '../initiative';
import { sampleKeys } from '../mood';
import type { SleepyWay } from '../../shared/mood';
import { finished, forward, posedPoint, specRotations, type PostureSpec, type SleepRig, type SleepSlot } from './sleep-postures';
import { aimArm } from './sleep-reach';
import { restArms } from './sleep-styles';
import { heelUp } from './sleep-feet';
import { ArmsOnSkirt, wideOf } from './sleepy-arms';

export interface SleepyInput {
  /** She is on her way to sleep and still up (or going down); null: she is not. */
  way: SleepyWay | null;
  /** How far down she is (the sleep body's progress: 0 standing, 1 kneeling): her head and her hands are its own from there. */
  progress: number;
  /** Her arms are wanted by something else (she speaks, she is touched). */
  armsBusy: boolean;
  /** She is walking to where she will sleep, facing you. */
  going?: boolean;
}
const DEG = Math.PI / 180, clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)), ease = (u: number) => { const t = clamp(u, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
/** At slump 1 (deg): forward bend of lower and upper trunk, shoulders down and forward; the arms' way of hanging (her front +z, outward x). */
const SLUMP = { lower: 9, upper: 11, neck: 7, shoulderDown: 9, shoulderIn: 9 } as const;
/** The head at the bottom of a nod (deg): neck and head, and how far it may fall to one side. */
const NOD = { neck: 17, head: 25, side: 11 } as const;
/** Her weight on one foot (deg at sway 1): trunk over it, head falling after it; swaying where she stands. */
const SWAY = { trunk: 8, turn: 6, head: 5, still: 3.4, stillHz: 0.21, /** Come to where she will sleep: her weight goes slowly from one foot to the other (Hz), her trunk well over it (deg), the other knee gives and its heel comes up this far (deg). */ there: 10.5, thereHz: 0.3, slack: 22 } as const;
/** Setting off backwards she looks where she is going first, over her shoulder (deg; when, s). */
const GLANCE = { head: 27, neck: 12, trunk: 14, down: 3, keys: [[0, 0], [0.55, 1], [1.05, 1], [1.75, 0]] as [number, number][] } as const;
/** Seated: her back round (deg at slump 1), her trunk going round as she sits (deg at sway 1), how often (Hz). */
const SEATED = { lower: 6, upper: 7, neck: 3, round: 4.2, hz: 0.19, /** Nodding off there: her trunk goes with her head, forward and to one side, and comes up with a start (deg). */ dip: 15, side: 9, nod: 46 } as const;
const HANG = { upper: [0.2, -1, 0.02], fore: [0.06, -1, 0.2] } as const;
/** Catching herself her lids come up by this share of how heavy they hang: never wide. */
const CATCHES = 0.08;
/** Slower than this (of her height a second) she is coming to a stop. */
const SLOWS = 0.135;
/** Slower than this her trunk already falls over the foot she is on, her feet still going: between the last steps she stood up straight and looked awake. */
const LEANS = 0.17, LEANING = 3.6;
const IN_S = 1.5, OUT_S = 1.1, ARMS_S = 0.7;
/** A yawn (s): her mouth opens wide and shuts, her eyes narrow, her shoulders come up with the breath and her head goes back a little (deg). No hand: before her face it read as anything but a yawn. */
const YAWN = { seconds: 3.6, mouth: [[0, 0], [0.7, 0.1], [1.7, 1], [2.5, 0.9], [3.4, 0], [3.6, 0]] as [number, number][], body: [[0, 0], [1.5, 1], [2.3, 0.9], [3.6, 0]] as [number, number][], shoulders: 13, head: 9, trunk: 5 } as const;
/** Seated she drops off step by step and comes up with a start: [how low her head goes, s, s it stays]. The next time she goes down she is not caught: she lies down out of it. */
const DROPS: readonly (readonly [number, number, number])[] = [[0.38, 0.3, 0.05], [0.68, 0.32, 0.05], [0.95, 0.36, 0.06], [0.36, 0.5, 0.06], [0.95, 1.1, 9]];

export class SleepyBody {
  private way: SleepyWay | null = null;
  private readonly on = new MinJerk(); private readonly arms = new MinJerk();
  /** Her head: 0 up .. 1 as low as it goes; which side it falls to. */
  private readonly head = new MinJerk(); private readonly tilt = new MinJerk(); private sinking = false; private wait = 0;
  /** Her weight: 1 on her left foot .. -1 on her right. */
  private weight = 0; private weightV = 0;
  /** That look back: how long ago it began (s), over which shoulder; done once a way. */
  private glance: { t: number; side: 1 | -1 } | null = null; private looked = false;
  private yawn: number | null = null; private yawnIn = 0;
  /** What is left of dropping off where she sits; null: she has not sat down yet. */
  private drops: (readonly [number, number, number])[] | null = null;
  private time = 0;
  /** She stands where she will sleep (0..1), and since when. */
  private there = 0; private thereT = 0;
  /** Her trunk and her head do before her feet (0..1). */
  private leans = 0; private leansV = 0;
  /** How fast she goes over the floor (of her height a second), whether she has set off, and where she was. */
  private speed = 0; private went = false; private was: Vector3 | null = null;
  /** Her hands out of a wide skirt as her arms hang (on her knees: sleep-ground.ts). */
  private readonly outs = new MinJerk(); private readonly hangs = new ArmsOnSkirt();

  constructor(private readonly random: () => number = Math.random) {}
  reset(): void { this.hangs.reset(); for (const v of [this.on, this.arms, this.outs, this.head, this.tilt]) v.snap(0); this.way = null; this.yawn = null; this.drops = null; this.weight = this.weightV = this.time = 0; this.sinking = false; this.wait = 0; this.glance = null; this.looked = false; this.there = this.leans = this.leansV = this.thereT = this.speed = 0; this.went = false; this.was = null; }
  get shows(): boolean { return this.on.x > 1e-4 || this.on.moving || this.outs.x > 1e-4; }
  /** 0..1 how sleepy she looks, how low her head is, how far into a yawn she is (tests, the developer view). */
  get state() { return { on: this.on.x, head: this.head.x, weight: this.weight, yawn: this.yawning, lids: this.lids, mouth: this.mouth }; }
  private get yawning(): number { return this.yawn === null ? 0 : sampleKeys(YAWN.body, this.yawn) * this.up; }
  private up = 1;
  /** Heavy while she goes down and sits; shut as she lies down (0..1), and they stay shut until her sleep itself has them: half open they made her look awake in her bed. */
  private laid = 0;
  /** How far her lids are shut by this (0..1): heavy, down with her head, hardly up as she catches herself, shut over a yawn. */
  get lids(): number {
    const way = this.way; if (!way) return 0;
    const nod = ease((this.head.x - way.left) / Math.max(0.1, 1 - way.left)), open = !this.sinking && this.head.moving ? CATCHES * Math.sin(Math.PI * clamp(1 - nod, 0, 1)) : 0;
    const low = way.lids * (1 - open), own = low + (way.lidsDown - low) * nod, at = own + (Math.max(own, 0.98) - own) * this.laid;
    return this.on.x * (at + (Math.max(at, 0.96) - at) * this.yawning);
  }
  /** 0..1: whatever she smiled about a moment ago, she is too sleepy for it. */
  get slack(): number { return this.on.x; }
  /** Her mouth over a yawn, 0..1. */
  get mouth(): number { return this.yawn === null ? 0 : this.on.x * this.up * sampleKeys(YAWN.mouth, this.yawn); }

  /** The clocks, once a frame, before her face reads `lids`. */
  step(dt: number, now: SleepyInput): void {
    const way = now.way;
    if (way && way !== this.way) { this.way = way; this.sinking = false; this.wait = 0.3; this.yawnIn = 1.6 + 0.8 * this.random(); this.drops = null; }
    const target = way ? 1 : 0;
    if (this.on.goal !== target) this.on.to(target, target ? IN_S : OUT_S);
    this.on.step(dt);
    if (!this.shows) { if (this.way && !way) this.reset(); return; }
    this.time += dt; this.up = 1 - ease(now.progress); this.laid = ease((now.progress - 1.1) / 0.6);
    const at = way && this.time > 0.6 && (!now.going || (this.went && this.speed < SLOWS * (this.there > 0.02 ? 1.8 : 1))) ? 1 : 0, slow = at || (way && now.going && this.went && this.speed < LEANS) ? 1 : 0; if (slow && !this.thereT && !this.sinking) { this.head.to(0.85, way!.sinkS * 0.8); this.sinking = true; this.wait = 0.2; } // she stops, and her head goes down with it
    for (let left = dt; left > 1e-6; left -= 1 / 120) { const h = Math.min(1 / 120, left); this.leansV += (LEANING ** 2 * (slow - this.leans) - 2 * LEANING * this.leansV) * h; this.leans += this.leansV * h; }
    this.thereT = slow || this.leans > 1e-3 ? this.thereT + dt : 0; this.there += (at - this.there) * (1 - Math.exp(-dt * 2.2));
    const armsTo = now.armsBusy ? 0 : 1;
    if (this.arms.goal !== armsTo) this.arms.to(armsTo, ARMS_S);
    this.arms.step(dt);
    const outTo = (way && armsTo) || this.arms.x * this.on.x > 0.02 ? 1 : 0; if (this.outs.goal !== outTo) this.outs.to(outTo, outTo ? 0.4 : 0.9); this.outs.step(dt); // called back, her hands stay out of her skirt until her arms are where they were
    if (this.glance && (this.glance.t += dt) >= GLANCE.keys[GLANCE.keys.length - 1][0]) this.glance = null;
    if (now.going && way && !this.looked && this.time > 0.15) { this.looked = true; this.glance = { t: 0, side: this.random() < 0.5 ? 1 : -1 }; }
    if (way && !this.drops && now.progress > 0.62 && now.progress < 1.05) { this.drops = [...DROPS]; this.head.to(way.left, 0.3); this.wait = 0; }
    if (!way || now.progress < 0.3) this.drops = null;
    this.nodOff(dt, this.way!);
    if (this.yawn !== null) { if ((this.yawn += dt) >= YAWN.seconds) { this.yawn = null; this.yawnIn = 5 + 4 * this.random(); } }
    else if (way?.yawns && now.progress < 0.02 && !now.armsBusy && (this.yawnIn -= dt) <= 0) this.yawn = 0;
  }
  /** Sinks slowly, a little uneven; hangs there a moment; catches herself, not quite up; again. */
  private nodOff(dt: number, way: SleepyWay): void {
    this.head.step(dt); this.tilt.step(dt);
    if (this.head.moving || (this.wait -= dt) > 0) return;
    const r = this.random();
    if (this.drops) { const next = this.drops.shift(); if (!next) return; const [to, s, stays] = next, slow = way.sinkS / 1.5; this.sinking = to > this.head.x; this.head.to(to, s * (this.sinking ? clamp(slow, 0.8, 1.25) : 1)); this.wait = stays; if (this.sinking) this.tilt.to(this.tilt.x + 0.5 * (r < 0.5 ? -1 : 1) * to, s * 1.2); return; }
    this.sinking = !this.sinking;
    if (this.sinking) { const s = way.sinkS * (0.75 + 0.6 * r); this.head.to(0.8 + 0.2 * this.random(), s); this.tilt.to((this.random() - 0.5) * 2, s * 1.15); this.wait = 0.15 + 0.5 * this.random(); }
    else { this.head.to(way.left * (0.75 + 0.5 * r), 0.5 + 0.25 * r); this.tilt.to(this.tilt.x * 0.3, 0.8); this.wait = 0.8 + 1.2 * this.random(); }
  }
  /** Written over the frame's pose; `remember` hears every bone first; */
  write(dt: number, rig: SleepRig, remember: (bone: Bone) => void): void {
    this.slumps(dt, rig, remember); if (this.way) this.hangs.write(dt, rig, skirtOf(rig) * this.outs.x, (_, bone) => remember(bone));
  }
  private slumps(dt: number, rig: SleepRig, remember: (bone: Bone) => void): void {
    const way = this.way, w = this.on.x;
    if (!way || !(w > 1e-4)) return;
    this.shiftWeight(dt, rig); this.goes(dt, rig);
    const q = new Quaternion(), e = new Euler(), touch = (_: number, bone: Bone) => remember(bone);
    const turn = (slot: SleepSlot, x: number, y: number, z: number) => {
      const i = rig.slot[slot]; if (i < 0) return;
      const bone = rig.bones[i].bone; remember(bone);
      bone.quaternion.multiply(q.setFromEuler(e.set(x * DEG, y * DEG, z * DEG, 'YXZ')));
    };
    const yawn = this.yawning * w, s = way.slump * w, still = Math.sin(2 * Math.PI * SWAY.stillHz * this.time) + 0.5 * Math.sin(2 * Math.PI * SWAY.stillHz * 0.57 * this.time + 1);
    const looks = this.glance ? sampleKeys(GLANCE.keys, this.glance.t) * this.up : 0;
    const there = this.there * w * Math.min(1.2, way.sway + 0.2), leans = this.leans * w * Math.min(1.2, way.sway + 0.2), foot = Math.sin(2 * Math.PI * SWAY.thereHz * this.thereT + 0.6) * (1 + 0.15 * still); // the first foot is always her left: which one it is nobody knows
    const over = -(SWAY.trunk * this.weight + SWAY.still * still * 0.5) * way.sway * w - SWAY.there * foot * leans, nod = this.head.x * way.nod * w * (1 - 0.75 * yawn) * (1 - 0.8 * looks), side = this.tilt.x * NOD.side * this.head.x * w * (1 - 0.8 * looks) * (1 + 0.9 * this.leans);
    const look = looks * w * (this.glance?.side ?? 0), round = SWAY.turn * this.weight * way.sway * w;
    const deeper = 1 + 0.35 * this.head.x + 0.55 * this.leans; // her back goes down a little with her head, and more once she hardly goes on: standing there straight she looked wide awake
    const hasNeck = rig.slot.neck >= 0;
    turn('upperBody', SLUMP.lower * s * deeper, (GLANCE.trunk * look + round) * 0.5, over * 0.55); turn('upperBody2', SLUMP.upper * s * deeper - YAWN.trunk * yawn, (GLANCE.trunk * look + round) * 0.5, over * 0.45);
    if (hasNeck) turn('neck', SLUMP.neck * s + NOD.neck * nod, GLANCE.neck * look - round * 0.4, side * 0.4 - over * 0.2);
    turn('head', (hasNeck ? 0 : NOD.neck * nod) + NOD.head * nod - YAWN.head * yawn + GLANCE.down * Math.abs(look), side * 0.5 + GLANCE.head * look - round * 0.4, side * 0.6 + over * SWAY.head / SWAY.trunk);
    const shrug = SLUMP.shoulderDown * s - YAWN.shoulders * yawn;
    turn('shoulderLeft', 0, -SLUMP.shoulderIn * s, -shrug); turn('shoulderRight', 0, SLUMP.shoulderIn * s, shrug);
    if (there * this.up > 1e-3) for (const [name, on] of [['Left', -foot], ['Right', foot]] as const) { const s = ease(on * 1.4) * there * this.up; heelUp(rig, name, SWAY.slack * s * DEG, remember); }
    const arms = w * this.arms.x;
    if (!(arms > 1e-4)) return;
    rig.mesh.updateMatrixWorld(true);
    const heading = rig.mesh.getWorldQuaternion(new Quaternion()), reach = hangingOf(rig), swing = -0.17 * this.weight * way.sway, drift = 0.04 * still;
    for (const name of ['Left', 'Right'] as const) {
      if (rig.slot[`arm${name}`] < 0 || rig.slot[`elbow${name}`] < 0) continue;
      for (const slot of [`armTwist${name}`, `wristTwist${name}`, `wrist${name}`] as const) { const i = rig.slot[slot]; if (i >= 0) { remember(rig.bones[i].bone); rig.bones[i].bone.quaternion.slerp(REST, arms); } }
      const side = name === 'Left' ? 1 : -1, dir = (v: readonly number[], k: number) => new Vector3(v[0], v[1], v[2]).normalize().add(new Vector3(0, 0, (side * swing + drift) * k)).normalize().applyQuaternion(heading);
      aimArm(rig, name, dir(reach[`arm${name}`]!, 1), dir(reach[`elbow${name}`]!, 1.6), arms, touch);
    }
  }
  /**
   * The same sleepiness once she sits (the sleep body has her whole pose there, so this goes over it): her back stays round, and her trunk goes
   * slowly round where she sits, never quite still. `progress` as the sleep body has it: gone again before she leans on her hand.
   */
  writeSeated(rig: SleepRig, remember: (bone: Bone) => void, progress: number): void {
    const way = this.way, w = this.on.x * ease(progress) * (1 - ease((progress - 1.04) / 0.26));
    if (!way || !(w > 1e-4)) return;
    const t = 2 * Math.PI * this.time, round = SEATED.round * way.sway * w, x = Math.sin(t * SEATED.hz) + 0.35 * Math.sin(t * SEATED.hz * 1.7 + 2), y = Math.cos(t * SEATED.hz * 0.93) + 0.3 * Math.sin(t * SEATED.hz * 2.1);
    const low = clamp((this.head.x - way.left) / Math.max(0.1, 1 - way.left), 0, 1), deep = way.nod * w * (low - 0.2), dip = SEATED.dip * deep, side = SEATED.side * way.nod * w * this.tilt.x * low;
    const turn = (slot: SleepSlot, a: number, b: number, c: number) => { const i = rig.slot[slot]; if (i < 0) return; const bone = rig.bones[i].bone; remember(bone); bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(a * DEG, b * DEG, c * DEG, 'YXZ'))); };
    const s = way.slump * w;
    turn('upperBody', SEATED.lower * s + 0.6 * (round * y + dip), 0, 0.6 * (round * x + side)); turn('upperBody2', SEATED.upper * s + 0.4 * (round * y + dip), 0, 0.4 * (round * x + side));
    turn(rig.slot.neck >= 0 ? 'neck' : 'head', SEATED.neck * s + SEATED.nod * 0.45 * deep, 0, 0.35 * round * x + 0.4 * side); turn('head', SEATED.nod * 0.55 * deep, 0, 0.4 * side);
    turn('shoulderLeft', 0, -SLUMP.shoulderIn * s, -SLUMP.shoulderDown * s); turn('shoulderRight', 0, SLUMP.shoulderIn * s, SLUMP.shoulderDown * s);
  }
  /** Her last step is a slow one: her stance begins with it, not once she has quite stopped. */
  private goes(dt: number, rig: SleepRig): void {
    const e = rig.mesh.matrixWorld.elements, c = rig.bones[rig.slot.center].bone.matrixWorld.elements, at = new Vector3(c[12], 0, c[14]), size = Math.hypot(e[0], e[1], e[2]) * rig.height;
    if (this.was && dt > 1e-6) this.speed += (at.distanceTo(this.was) / size / dt - this.speed) * (1 - Math.exp(-dt * 7)); this.was = at; if (this.speed > SLOWS * 1.3) this.went = true;
  }
  /** Which foot carries her, from her own ankles: the lower one. */
  private shiftWeight(dt: number, rig: SleepRig): void {
    const l = rig.slot.ankleLeft, r = rig.slot.ankleRight;
    let target = 0;
    if (l >= 0 && r >= 0) target = clamp((rig.bones[r].bone.matrixWorld.elements[13] - rig.bones[l].bone.matrixWorld.elements[13]) / (rig.height * 0.006), -1, 1);
    const k = 7.5; let left = dt;
    while (left > 1e-6) { const h = Math.min(1 / 120, left); this.weightV += (k * k * (target - this.weight) - 2 * k * this.weightV) * h; this.weight += this.weightV * h; left -= h; }
  }
}
const REST = new Quaternion();

type Hangs = NonNullable<PostureSpec['reach']>;
/** 0..1: how much her hands have to be kept out of what she wears (0: on most models). */
export const skirtOf = (rig: SleepRig): number => wideOf(rig, hangingOf(rig));
const hung = new WeakMap<SleepRig, Hangs>();
/** Where this body's arms hang when they are let go: straight down, clear of her own hips and clothes. Once a body (sleep-ready.ts asks for it before she needs it). */
export function hangingOf(rig: SleepRig): Hangs {
  const had = hung.get(rig); if (had) return had;
  const m = (v: readonly [number, number, number]) => [-v[0], v[1], v[2]] as const;
  const spec: PostureSpec = { turn: { upperBody: [SLUMP.lower, 0, 0], upperBody2: [SLUMP.upper, 0, 0] }, reach: { armLeft: HANG.upper, elbowLeft: HANG.fore, armRight: m(HANG.upper), elbowRight: m(HANG.fore) } };
  const fk = forward(rig, specRotations(rig, spec)), laid = finished(restArms(rig, spec, new Quaternion(), fk, (bone, p) => posedPoint(rig, fk, bone, p), { floor: rig.floorY - rig.height, toYou: 0 }));
  const out = { ...spec.reach, ...laid.reach }; hung.set(rig, out); return out;
}
