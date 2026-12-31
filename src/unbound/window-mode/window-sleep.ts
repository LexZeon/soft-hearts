/**
 * I-154 batch 3, row 35 睡姿、睡着的身体、梦话: her sleep in the companion window on Unbound's engine, the companion's two layers:
 *  - the sleep pose (I-024, src/stage/sleep-pose.ts SleepPose): standing or seated doze, the chin down over neck and head, a slight roll
 *    to her side, lighter breath, one wake blink. Here it becomes goals: the neck and head goals (the figure's springs carry them), her
 *    breath depth, and the wake blink as a soft closure;
 *  - the sleep body (I-078, src/stage/sleep-body.ts SleepBody): small drowsy actions, kneeling and lying down on a pillow or leaning on a
 *    desk (whichever fits the window's camera), rare small movements and a rare silent "zzz…" (梦话) while asleep, getting up again. It
 *    plans whole-body poses, so it runs as the figure's overlay: after her feet are solved and before physics (window-body.ts overlay),
 *    every bone through the figure's remember (put back before her next frame). Its own motion rules keep it smooth: one progress
 *    coordinate moved by minimum-jerk segments from the current position, speed and acceleration, and a yield weight that eases out and in.
 * The card's 睡相 (setSleepHabit) sizes her sleeping movements, as on the old stage.
 *
 * What is different, on purpose: the old stage snaps her upright when the mood scope is lost or the character changes; here she eases
 * (no phase: the pose's depth and the body's progress go back by their own springs and curves). A new model starts upright (a new owner).
 * The window engine lifts her by Unbound's floor; the sleep body plans in the model's own space, so it sees the camera lowered by the
 * same lift and its props hang in a group raised by it.
 * I-078 step 4 (behind its switch): how she goes under and comes round (src/stage/drift-off.ts), told and shown by window-drift.ts.
 * Her drowsy yawn and waking stretch are pose reactions (row 34): since batch 5 they go to the window's pose reactions (poseCueView,
 * window-reactions.ts), as on the old stage.
 */
import { Group, Matrix4, PerspectiveCamera, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { SleepWarmer } from '../sleep-warm';
import { hashSeed, SleepPose, type DriftOff, type LivelinessLib, type SleepBody, type SleepGround, type SleepMurmur, type SleepyBody, type StageModelProfile } from '../../stage';
import type { Rot } from '../motion/generator';
import { fallingAsleepOn, type MoodView, type SleeperStyle, type SleepyWay } from '../../../shared/mood';
import { tellDrift, type DriftFaceGates, type DriftFrame } from './window-drift';

type SleepLib = Pick<LivelinessLib, 'SleepBody' | 'sleepBodyInput' | 'DriftOff' | 'SleepyBody' | 'SleepGround'>;

export interface WindowSleepModel {
  mesh: SkinnedMesh;
  /**
   * The companion's model profile (its standard bones and collision capsules); I-164 (docs/claude/2026-11-20-vrm-gaps.md): a VRM gives its
   * standard skeleton's bones (src/unbound/model/standard-face.ts standardSleepBones, capsules estimated from the joints); null: the head-only doze.
   */
  profile: Pick<StageModelProfile, 'bone'> & { profile?: { collision?: unknown } | null } | null;
  /** The rest bounds' bottom (model units), the floor the sleep body plans on. */
  baseY: number;
  /** The model has a neck bone apart from the head (without one, the head takes the neck's share). */
  hasNeck: boolean;
}

export interface WindowSleepInput {
  view: MoodView | null;
  /** The card's 能做睡姿 (the same switch for the doze and the body). */
  capable: boolean;
  /** A picked head motion or a pull holds her head: the doze yields (by its own weight). */
  headOwned: boolean;
  /** A higher owner holds her body (a pull, a held hand): the sleep body yields. */
  yielding: boolean;
  /** Someone is busy with her (a touch, speech, a reply, a camera adjust): no drowsy action starts. */
  busy: boolean;
  /** A hand on her head or cheek now (a pat or a pinch). */
  touched: boolean;
  /** The window's camera (lifted by `lift`), the window's size, the scene. */
  camera: PerspectiveCamera; lift: number; width: number; height: number; scene: Object3D;
  /** Batch 7: 试一下 能做睡姿 holds the doze's phase at asleep now (window-capability.ts); absent: no. */
  preview?: boolean;
  /**
   * Full-screen batch G (docs/claude/2026-11-21-unbound-full-BG.md): her model's place in the world (the figure's mesh: where she stands,
   * which way she faces). The sleep body plans in the model's own space: the camera is seen from there and the props hang in it, so her
   * desk or pillow stands at world scale where she is and the pose choice is made from the world camera. Absent: the window's lift only.
   */
  space?: Object3D;
  /** Full screen: she is still walking to where a pose fits. The sleep body, while nothing of it shows, starts over (it chooses there). */
  approaching?: boolean;
  /** I-308 (full screen): whether she sleeps here or farther back is not settled yet: she stays on her feet. */
  undecided?: boolean;
  /** I-078 step 4 (read only while its switch is on): what her face lets it show, her way of moving. */
  face?: DriftFaceGates;
  style?: SleeperStyle | null;
  /** I-308 (full screen): how sleepy she is in her body while she goes to bed (src/stage/sleepy-body.ts); null or absent: not. */
  sleepy?: SleepyWay | null;
}

export interface WindowSleepFrame {
  /** Added to her neck and head goals (rad). */
  neck: Rot; head: Rot;
  /** The wake blink (a soft closure, 0..1). */
  softLids: number;
  /** Her breath depth factor (1 = as usual). */
  breath: number;
  /** The sleep body is (partly) shown: her learned idle steps aside. */
  performing: boolean;
  /** Something of her sleep is easing now (the pace draws at full rate). */
  moving: boolean;
  /** The figure's overlay for this frame (the sleep body), or null. */
  overlay: ((remember: (bone: Bone) => void, delta: number) => void) | null;
  /** I-078 step 4: her lids and small face as she goes under and comes round (withSleep lays it on); absent: its switch is off. */
  drift?: DriftFrame;
  /** I-308: her lids and her mouth over a yawn while she goes to bed, 0..1 (withSleep lays them on, where her face allows). */
  sleepy?: { lids: number; yawn: number; /** How far her smile is gone. */ slack: number; gates: DriftFaceGates };
}

const ZERO: Rot = Object.freeze({ pitch: 0, yaw: 0, roll: 0 }) as Rot;

export class WindowSleep {
  private lib: SleepLib | null = null;
  private drift: DriftOff | null = null;
  private sleepy: SleepyBody | null = null; private onTop: ((remember: (bone: Bone) => void, progress: number) => void) | null = null;
  /** I-308: the floor she sleeps on: its shadow, her cloth on it (src/stage/sleep-ground.ts); null while her nights have no pose of their own. */
  private ground: SleepGround | null = null; private readonly you = new Vector3();
  /** Its programs, compiled before she needs them. */
  private warmer: SleepWarmer | null = null;
  private noGround(): void { this.warmer?.dispose(); this.ground?.dispose(); this.warmer = this.ground = null; }
  private eyes: Bone[] = [];
  private readonly pose = new SleepPose();
  private body: SleepBody | null = null;
  private model: WindowSleepModel | null = null;
  private rigCache: { mesh: SkinnedMesh; rig: unknown } | undefined;
  private habit: number | undefined;
  /** 睡相 as her sleep body last read it, -1..1. */
  private habitNow = 0;
  private readonly local = new PerspectiveCamera();
  private readonly props = new Group();
  private murmurs: SleepMurmur[] = [];
  private readonly inverse = new Matrix4();

  /** The sleep body's code (src/stage/sleep-body.ts), loaded on demand; until then the doze only. */
  constructor(lib: SleepLib | null = null, private readonly random: () => number = Math.random) { if (lib) this.load(lib); }
  load(lib: SleepLib): void {
    if (this.lib) return;
    this.lib = lib; this.body = new lib.SleepBody(this.random);
    if (lib.DriftOff && fallingAsleepOn()) this.drift = this.body.drift = new lib.DriftOff(this.random);
  }

  /** I-078 第 3 步: the active card's 睡相 (0 calm … 100 restless; anything else = the middle). */
  setHabit(value: unknown): void { this.habit = typeof value === 'number' && Number.isFinite(value) ? value : undefined; }
  get sleepHabit(): number | undefined { return this.habit; }

  /** A model was loaded (or none): the layers start upright for it; the old model's props go. */
  attach(model: WindowSleepModel | null): void {
    this.model = model; this.rigCache = undefined;
    this.eyes = (['eyeLeft', 'eyeRight'] as const).map(slot => model?.profile?.bone(slot)).filter((bone): bone is Bone => !!bone);
    this.pose.reset(); this.body?.reset(); this.sleepy = null; this.noGround(); this.murmurs = [];
    this.props.removeFromParent();
  }
  /** The sleep body's state (the developer view, tests). */
  getState() { return this.body?.getState() ?? null; }
  /**
   * What the sleep body would choose with this input, asked of a fresh one that no time passes for (full screen: where she can lie). Its rig
   * and its pose solves are the real one's, so asking costs little. `port` hears every bone it writes, for the caller to put back.
   */
  choiceFor(input: WindowSleepInput, port: { remember(bone: Bone): void }): { noFit: boolean; choice: string; bodySeen: number; back: number } | null {
    const model = this.model, lib = this.lib;
    if (!model || !lib) return null;
    const seen = this.local.clone(), props = this.props.matrix.clone();
    this.syncSpace(input);
    const args = lib.sleepBodyInput({ mesh: model.mesh, rigCache: this.rigCache as never, profile: model.profile as never, baseY: model.baseY, view: input.view,
      sleepPose: input.capable, camera: this.local, width: input.width, height: input.height, scene: this.props,
      yielding: true, busy: true, touched: false, sleepHabit: this.habit, onFloorLine: !!input.space });
    this.rigCache = args.rigCache;
    const body = new lib.SleepBody(() => 0.5);
    body.frame(0, args, port);
    // Her own sleep is still to be drawn this frame, seen from where she is.
    this.local.copy(seen); this.local.updateMatrixWorld(true);
    props.decompose(this.props.position, this.props.quaternion, this.props.scale); this.props.updateMatrixWorld(true);
    return body.getState();
  }
  /** I-308: how sleepy her body looks now (null: it never was). */
  get sleepyState() { return this.sleepy?.state ?? null; }
  /** I-078 step 4's own state (null: its switch is off). */
  get driftState() { return this.drift?.state ?? null; }
  /** 梦话: the silent "zzz…" bubbles since the last call (the wiring shows them, bubble only). */
  takeMurmurs(): SleepMurmur[] { const out = this.murmurs; this.murmurs = []; return out; }
  /**
   * Batch 5 (row 34): her drowsy yawn or waking stretch, offered to the pose reactions as one cue over the host's view (held a second so
   * the reaction takes it on its first free frame, once per id; window-reactions.ts); null when she has none.
   */
  poseCueView(base: unknown, nowMs: number): unknown | null { return this.body?.poseCueView(base, nowMs) ?? null; }
  /** Batch 7 (row 45 色块哨兵): the world corners of the props shown now (a pillow is not a stray block). */
  propCorners(): readonly { x: number; y: number; z: number }[] { return this.body?.propCorners() ?? []; }

  frame(dt: number, input: WindowSleepInput): WindowSleepFrame { return this.onGround(this.withSleepy(dt, input, this.bodyFrame(dt, input)), input); }
  private bodyFrame(dt: number, input: WindowSleepInput): WindowSleepFrame {
    const model = this.model, view = input.view;
    if (!model) return { neck: ZERO, head: ZERO, softLids: 0, breath: 1, performing: false, moving: false, overlay: null };
    // The doze (I-024): the companion's owner gates; its depth and weight are critically damped.
    const posture = view?.expressions === true && (view.snapshot?.intensity?.posture ?? 0) > 0;
    // Batch 7 (row 42 试一下 能做睡姿): the preview holds the phase at asleep (rate 2), then the real phase takes over (the old stage's frameSleepPose).
    const preview = input.preview === true;
    const pose = this.pose.frame(dt, { owner: model.mesh, phase: preview ? 'asleep' : view?.fatigue?.phase ?? null, allowed: input.capable && !input.headOwned && (preview || posture),
      rate: preview ? 2 : 1, side: hashSeed(view?.characterId ?? '') & 1 ? -1 : 1 });
    const neck = model.hasNeck ? pose.neckX : 0, neckZ = model.hasNeck ? pose.neckZ : 0;
    const out: WindowSleepFrame = {
      // The companion's local Euler (x lowers the chin, z rolls to her side) → the figure's goals (roll's sign as window-face.ts maps it).
      neck: pose.active ? { pitch: neck, yaw: 0, roll: -neckZ } : ZERO,
      head: pose.active ? { pitch: pose.headX + (model.hasNeck ? 0 : pose.neckX), yaw: 0, roll: -(pose.headZ + (model.hasNeck ? 0 : pose.neckZ)) } : ZERO,
      softLids: pose.blink, breath: pose.breathScale, performing: false, moving: pose.active && pose.amount > 0 && pose.amount < 1, overlay: null,
    };
    // The sleep body (I-078), as the figure's overlay. It runs every frame once there is fatigue (or while it still shows), so it eases back.
    const body = this.body, lib = this.lib;
    // On her way to where she fits: nothing chosen on the way is kept (a seat taken from a step she passed became her pose, not her desk).
    // How she drifts off (its switch on) goes on over the walk: forgotten with the rest, she would lie down wide awake there and be gone at once.
    if (body && input.approaching && !body.engaged) {
      body.drift = null; body.reset(); body.drift = this.drift;
      if (this.drift && input.face && view?.fatigue) {
        this.tell(this.drift, input, input.face);
        this.drift.step(Math.min(0.1, Math.max(0, dt)), { phase: view.fatigue.phase ?? null, p: 0, target: 0, kind: null, W: 0, touched: input.touched, poseOk: true }); // poseOk: she is on her way to one
        out.drift = { drift: this.drift, gates: input.face };
      }
      return out;
    }
    if (!body || !lib || (!view?.fatigue && !body.engaged && !body.moving)) return out;
    this.syncSpace(input);
    const args = lib.sleepBodyInput({ mesh: model.mesh, rigCache: this.rigCache as never, profile: model.profile as never, baseY: model.baseY, view,
      sleepPose: input.capable, camera: this.local, width: input.width, height: input.height, scene: this.props,
      yielding: input.yielding, busy: input.busy, touched: input.touched, sleepHabit: this.habit, onFloorLine: !!input.space, undecided: input.undecided });
    this.rigCache = args.rigCache; this.habitNow = args.habit ?? 0;
    out.performing = body.engaged; out.moving = out.moving || body.moving;
    if (this.drift && input.face) {
      this.tell(this.drift, input, input.face);
      out.drift = { drift: this.drift, gates: input.face };
    }
    out.overlay = (remember, delta) => {
      body.frame(delta, args, { remember, onTop: progress => { this.onTop?.(remember, progress); this.ground?.overSkirt(delta, progress, remember); } });
      for (let murmur = body.takeMurmur(); murmur; murmur = body.takeMurmur()) this.murmurs.push(murmur);
    };
    return out;
  }

  /** I-308: being sleepy lies under the sleep body (it eases from what it finds), her lids over what they were. */
  private withSleepy(dt: number, input: WindowSleepInput, out: WindowSleepFrame): WindowSleepFrame {
    const Body = this.lib?.SleepyBody;
    if (!Body || (!input.sleepy && !this.sleepy)) return out;
    const layer = this.sleepy ??= new Body(this.random), over = out.overlay;
    layer.step(dt, { way: input.sleepy ?? null, progress: out.performing ? this.body?.getState().progress ?? 0 : 0, armsBusy: input.busy || input.touched, going: input.approaching });
    if (!layer.shows) { if (!input.sleepy) this.sleepy = null; return out; }
    const rig = this.rigCache?.rig as Parameters<SleepyBody['write']>[1] | null | undefined;
    out.moving = true;
    out.overlay = (remember, delta) => { if (rig) layer.write(delta, rig, remember); this.onTop = rig ? (keep, progress) => layer.writeSeated(rig, keep, progress) : null; over?.(remember, delta); this.onTop = null; };
    if (input.face) out.sleepy = { lids: input.face.lids ? layer.lids : 0, yawn: layer.mouth, slack: layer.slack, gates: input.face };
    return out;
  }

  /** I-308: once she is posed, the floor under her. Put on while she is still up, so that nothing stutters as she goes down. */
  private onGround(out: WindowSleepFrame, input: WindowSleepInput): WindowSleepFrame {
    const rig = this.rigCache?.rig as SleepGround['rig'] | null | undefined, Ground = this.lib?.SleepGround;
    const night = !!input.view?.fatigue?.bed?.length; // as the host hands it: its switch is not the page's to read
    if (this.ground && (this.ground.rig !== rig || (!night && !this.ground.shows))) this.noGround();
    if (!Ground || !rig || (!night && !this.ground)) return out;
    const ground = this.ground ??= new Ground(rig); this.warmer ??= new SleepWarmer(ground.needs.drawn, ground.needs.materials); const over = out.overlay, going = night && (!!input.sleepy || out.performing);
    if (!over && !ground.shows) return out;
    out.overlay = (remember, delta) => {
      over?.(remember, delta); rig.mesh.updateMatrixWorld(true);
      const state = this.body?.getState(), p = (state?.progress ?? 0) * (state?.weight ?? 0), down = Math.min(1, Math.max(0, (p - 0.35) / 0.65));
      ground.frame(delta, this.props, going, down * down * (3 - 2 * down), this.body?.propBlocks() ?? [], remember, { progress: p, you: input.camera.getWorldPosition(this.you) });
    };
    out.moving ||= ground.shows && !out.performing;
    return out;
  }

  /** Who she is now, for how she drifts off (window-drift.ts). */
  private tell(drift: DriftOff, input: WindowSleepInput, face: DriftFaceGates): void {
    tellDrift(drift, { view: input.view, style: input.style, habit: this.habitNow, camera: input.camera, head: this.model?.profile?.bone('head') ?? null, eyes: this.eyes, talking: face.talking, heavy: input.sleepy?.nod ?? 0 });
  }

  /** The sleep body plans in the model's own space: the camera lowered by Unbound's lift, the props raised by it. */
  private syncSpace(input: WindowSleepInput): void {
    if (input.space) { this.syncWorld(input, input.space); return; }
    this.local.copy(input.camera);
    this.local.position.y -= input.lift;
    this.local.updateMatrixWorld(true);
    if (this.props.parent !== input.scene) input.scene.add(this.props);
    if (this.props.position.y !== input.lift) { this.props.position.y = input.lift; this.props.updateMatrixWorld(true); }
  }

  /** Out in the world: the camera as seen from her model's own space, the props carried by her model's place (position and facing). */
  private syncWorld(input: WindowSleepInput, space: Object3D): void {
    space.updateMatrixWorld();
    this.local.copy(input.camera);
    this.inverse.copy(space.matrixWorld).invert().multiply(input.camera.matrixWorld).decompose(this.local.position, this.local.quaternion, this.local.scale);
    this.local.updateMatrixWorld(true);
    if (this.props.parent !== input.scene) input.scene.add(this.props);
    space.matrixWorld.decompose(this.props.position, this.props.quaternion, this.props.scale);
    this.props.updateMatrixWorld(true);
  }

  dispose(): void { this.noGround(); this.body?.reset(); this.props.removeFromParent(); this.model = null; }
}
