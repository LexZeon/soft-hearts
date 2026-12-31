/**
 * Her weight while you drag her small window (I-308 prototype, off by default; shared/behaviors/window-inertia/, docs/claude/
 * 2026-12-23-window-inertia.md): the window's place comes from the page (src/wiring/window-inertia-wiring.ts), her hips, chest and head are
 * left behind and swing past, her knees take her weight when she stops, her hair gets the push, and a quick yank shows on her face.
 *
 * It lays no goals for her body: her springs would swallow the timing. It is the last thing that carries her body before her feet are solved
 * (figure.setRide), so her feet stay where they are and her knees bend by the model's own leg IK. Every bone goes through `remember`.
 * Whoever holds her body wins: its share is eased out and back (`free`). Sizes are shares of her own height and joint angles.
 */
import { Quaternion, Vector3, type Bone, type PerspectiveCamera, type SkinnedMesh } from 'three';
import { inertiaFeel, pullOf, WINDOW_INERTIA_KNOBS as K, WindowInertia, YankFaces, type InertiaCharacter, type WindowPlaceNow } from '../../../shared/behaviors/window-inertia';
import type { HerMood } from '../../../shared/mood';
import { figureBone } from '../model/figure-bones';
import type { TapMoveFrame } from './window-tap-move';

/** Where the window is (CSS px on the desktop, y down) and whether you are dragging it now. */
export type WindowPlaceSource = () => WindowPlaceNow | null;
export interface RideBody {
  readonly mesh: SkinnedMesh; readonly heightUnits: number;
  setRide(layer: ((remember: (bone: Bone) => void) => void) | null): void;
}
export interface RideInput {
  body: RideBody; camera: PerspectiveCamera; height: number;
  character: InertiaCharacter | null; mood: Readonly<HerMood> | null;
  /** She is hurt and it shows (shared/mood hurtShowing). */
  hurt?: 'cross' | 'sad' | null;
  /** Her body, her head, her face are free (nobody else has them); her mouth is not in words or food. */
  free: boolean; head: boolean; face: boolean; mouth: boolean;
}
/** Her hair's physics (window-physics.ts). */
export interface RideHair { push(x: number, y: number, z: number): void; carried(low: Vector3, lowY: number, high: Vector3, highY: number): void }

const DEG = Math.PI / 180, PERSON_M = 1.6;
/** Framed closer than her whole body, a drag still counts as if this much of the window were her height. */
const TALLEST = 1.1;
const NONE = Object.freeze({ pitch: 0, yaw: 0, roll: 0 });

export class WindowRide {
  private readonly weight = new WindowInertia();
  private readonly faces = new YankFaces();
  private body: RideBody | null = null;
  private bones: { center: Bone | null; waist: Bone | null; chest: Bone | null; neck: Bone | null; head: Bone | null } | null = null;
  /** How much of it reaches her body, and her head (0..1), eased. */
  private share = { body: 1, head: 1 };
  private held = false;
  private pushed = false;
  /** Where the page last said the window is (px), and the way it came since (m): each step is measured at the scale she has at that step. */
  private seen: WindowPlaceNow | null = null;
  private way = { x: 0, y: 0 };
  private readonly right = new Vector3(1, 0, 0);
  private readonly toward = new Vector3(0, 0, 1);
  /** How far her hips and her head are carried now (world). */
  private readonly low = new Vector3();
  private readonly high = new Vector3();

  /** `crying`: tears are on her face now (window-tears.ts). */
  constructor(private readonly source: WindowPlaceSource, private readonly hair: RideHair, private readonly crying: () => boolean = () => false) {}

  get moving(): boolean { return this.held || this.weight.moving || this.faces.active; }
  /** Numbers for a capture and the tests. */
  readout() { const p = this.weight.pose; return { held: this.held, speed: p.speed, hips: p.hips, chest: p.chest, head: p.head, hair: p.hair, share: this.share.body, face: this.faces.active, newness: this.faces.newness }; }
  clear(): void {
    this.weight.clear(); this.faces.clear(); this.held = false; this.seen = null;
    if (this.pushed) { this.hair.push(0, 0, 0); this.pushed = false; }
    this.low.set(0, 0, 0); this.high.set(0, 0, 0);
    this.body?.setRide(null); this.body = null; this.bones = null;
  }

  /** One frame, before her body's. Returns what a yank puts on her face (null: nothing). `elapsed`: the real seconds since the last one (`dt` is capped by the stage, so a stall never shows in it). */
  frame(dt: number, input: RideInput, elapsed = dt): TapMoveFrame | null {
    if (elapsed > 1) this.clear(); // hidden: all of it is over, her face too
    if (elapsed > 0.25) this.seen = null; // hidden or stalled: where the window went meanwhile is no pull; a swing under way swings out
    if (this.body !== input.body) this.attach(input.body);
    const at = this.source(), feel = inertiaFeel(input.character, input.mood, input.hurt ?? (this.crying() ? 'sad' : null));
    this.held = at?.held === true;
    const m = this.metresPerPx(input), was = this.seen;
    // Steps, not places: a place far from the desktop's corner times a scale that changes (the camera easing, the window's size) would read as a pull.
    if (at && was && at.ratio === was.ratio) { this.way.x += (at.x - was.x) * m; this.way.y -= (at.y - was.y) * m; }
    this.seen = at;
    const pose = this.weight.frame(dt, at ? this.way : null, this.held, feel);
    const step = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
    for (const [key, open] of [['body', input.free], ['head', input.free && input.head]] as const) this.share[key] = Math.min(1, Math.max(0, this.share[key] + (open ? step / 0.5 : -step / 0.25)));
    const live = this.weight.moving;
    input.body.setRide(live ? remember => this.carry(remember) : null);
    const e = input.camera.matrixWorld.elements;
    this.right.set(e[0], 0, e[2]); if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0); this.right.normalize();
    this.toward.set(-this.right.z, 0, this.right.x);
    if (!live) { this.low.set(0, 0, 0); this.high.set(0, 0, 0); }
    // Settled: exactly nothing, once. What a spring has left (1e-50 is enough) would keep her hair's physics pushed, and awake, for good.
    if (live) this.hair.push(this.right.x * pose.hair.x, pose.hair.y, this.right.z * pose.hair.x); else if (this.pushed) this.hair.push(0, 0, 0);
    this.pushed = live;
    // Her face answers your hand, however large she is drawn: a small window carried as usual is no yank.
    const face = this.faces.frame(dt, pullOf(pose.mps / m / K.facePxPerM), !(input.free && input.face), feel);
    if (!face) return null;
    return { glance: face.glance, eyeYaw: 0, eyePitch: 0, head: NONE, torso: NONE, quick: false,
      slots: { surprise: face.surprise, browUp: face.brow, jitome: face.flat, ...(input.mouth ? { mouthSmile: face.smile, mouthPucker: face.lips } : {}) } };
  }

  private attach(body: RideBody): void {
    this.clear(); this.body = body; this.share = { body: 1, head: 1 };
    const find = (...names: string[]) => figureBone(body.mesh, names);
    // ui-zh-ok: MMD bone names inside the model file, not interface text
    this.bones = { center: find('センター', 'center'), waist: find('上半身', 'spine'), chest: find('上半身2'), neck: find('首', 'neck'), head: find('頭', 'head') };
    if (this.bones.chest === this.bones.waist) this.bones.chest = null;
  }

  /** Metres of a 1.6 m person per CSS px, where she stands: the same pull moves a small model and a tall one alike. */
  private metresPerPx({ camera, height, body }: RideInput): number {
    const mesh = body.mesh.position, e = camera.matrixWorld.elements;
    const away = (e[12] - mesh.x) * e[8] + (e[13] - mesh.y - body.heightUnits / 2) * e[9] + (e[14] - mesh.z) * e[10];
    const seen = 2 * Math.max(1e-3, away) * Math.tan(camera.fov * DEG / 2) / Math.max(0.01, camera.zoom || 1);
    const units = seen / Math.max(1, height), least = body.heightUnits / (TALLEST * Math.max(1, height));
    return Math.max(units, least) * PERSON_M / body.heightUnits;
  }

  private carry(remember: (bone: Bone) => void): void {
    const body = this.body, b = this.bones; if (!body || !b) return;
    const p = this.weight.pose, ease = (v: number) => v * v * (3 - 2 * v), on = ease(this.share.body), headOn = ease(this.share.head);
    if (on <= 0) return;
    body.mesh.updateMatrixWorld(true);
    const hips = b.center?.getWorldPosition(new Vector3()), crown = b.head?.getWorldPosition(new Vector3());
    if (b.center) {
      remember(b.center);
      // Down only: a standing leg has no way up.
      const y = p.hips.y, sink = y < 0 ? -(y * y) / (0.12 - y) : 0, tall = body.heightUnits;
      v.copy(this.right).multiplyScalar(p.hips.x * K.hipsShare * tall * on); v.y += sink * K.sinkShare * tall * on;
      if (b.center.parent) v.applyQuaternion(b.center.parent.getWorldQuaternion(q).invert());
      b.center.position.add(v);
    }
    const chest = p.chest, head = p.head, nod = K.nodDeg * DEG;
    const lean = -chest.x * K.chestDeg * DEG * on, bow = -chest.y * nod * 0.45 * on;
    this.tilt(b.waist, lean * (b.chest ? 0.45 : 1), bow * (b.chest ? 0.45 : 1), remember);
    this.tilt(b.chest, lean * 0.55, bow * 0.55, remember);
    // Her neck and head go further than her chest and come after it: the last to leave, the last to come back.
    const over = -head.x * K.headDeg * DEG * headOn, drop = -head.y * nod * headOn;
    this.tilt(b.neck, over * (b.head ? 0.4 : 1), drop * (b.head ? 0.35 : 1), remember);
    this.tilt(b.head, over * (b.neck ? 0.6 : 1), drop * (b.neck ? 0.65 : 1), remember);
    body.mesh.updateMatrixWorld(true);
    if (!b.center || !b.head || !hips || !crown) return;
    const low = b.center.getWorldPosition(new Vector3()).sub(hips), high = b.head.getWorldPosition(new Vector3()).sub(crown);
    this.hair.carried(low.clone().sub(this.low), hips.y, high.clone().sub(this.high), crown.y);
    this.low.copy(low); this.high.copy(high);
  }
  /** Turned on the picture's own axes (`roll` about the way to the viewer, `pitch` about the way to the right), whichever way she faces. */
  private tilt(bone: Bone | null, roll: number, pitch: number, remember: (bone: Bone) => void): void {
    if (!bone || (roll === 0 && pitch === 0)) return;
    remember(bone);
    q.setFromAxisAngle(this.toward, roll).multiply(r.setFromAxisAngle(this.right, pitch));
    if (bone.parent) { const parent = bone.parent.getWorldQuaternion(r); q.premultiply(s.copy(parent).invert()).multiply(parent); }
    bone.quaternion.premultiply(q);
  }
}
const v = new Vector3(), q = new Quaternion(), r = new Quaternion(), s = new Quaternion();
