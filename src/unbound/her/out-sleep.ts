/**
 * I-154 follow-up, batch G (docs/claude/2026-11-21-unbound-full-BG.md): her sleep out in full-screen Unbound, the window's own two layers
 * (../window-mode/window-sleep.ts WindowSleep: the doze as goals, the sleep body as the figure's overlay), unchanged. What is different out
 * here, where she stands in the world:
 *  - the sleep body plans in her model's own space, seen from the world camera (window-sleep.ts `space`): the pose that keeps her head well
 *    in view is chosen from where she really stands, and her desk or pillow stands at world scale beside her, moving with her place;
 *  - she does not walk while she is down: while the sleep body holds her, her gait's goal is held where she is (her own life, a beat or a
 *    scene change cannot make a lying body slide), and her own life is told to give way;
 *  - the sleep body does not take her while she walks (it yields until she stands, then eases in), nor while she plays or is pulled;
 *  - where she stands the floor may be below the screen (near the screen the world camera does not see low enough for a desk or a pillow):
 *    once she is falling asleep and no pose fits from there, she walks farther back, toward the back of her room, to the first place her desk
 *    or pillow fits (else where she can sit), no farther than SLEEP_SPOT.maxDepthM (none at all: she dozes standing where she is);
 *  - once she is up again she walks back to her place (the scene's), if she is not there.
 * 2026-12-24 (docs/claude/2026-12-24-asleep-fullscreen.md), so that she never goes to sleep with her back to you:
 *  - the sleep body plans in the space she RESTS in (where she stands, turned to you), never the way she happens to face this moment (a
 *    pose chosen while she walked back was chosen for a camera behind her, and stayed so once she turned round); it waits until she has turned,
 *    and, while she walks to where one fits, until she is there (planned there while still short of it, her desk showed, her walk was held
 *    again and again, and she never lay down);
 *  - already asleep when her window opens (or a new model is shown): before anything of her is drawn she is put where a desk or a pillow
 *    fits and goes on sleeping there, with no walk and no going down again. Still falling asleep then: put there, and goes down from standing.
 * The host already keeps her own life and the peek away while she is asleep, and refuses a pull then (electron/unbound/life.ts,
 * peek.ts, host.ts). Pure of the DOM: out-page.ts wires it; tests run it on the real frame loop.
 */
import { Group, PerspectiveCamera, type Bone, type Object3D } from 'three';
import type { HerOutFace } from './out-face';
import { bedWay, bedWayOn, herMoodNow, sleepyWay, type MoodView, type SleeperStyle, type SleepyWay } from '../../../shared/mood';
import type { LivelinessLib } from '../../stage';
import type { StandardBody } from '../model/standard-body';
import { standardSleepBones } from '../model/standard-face';
import { hasNeck, type WindowModelMeasure } from '../window-mode/window-model';
import { WindowSleep, type WindowSleepFrame, type WindowSleepInput } from '../window-mode/window-sleep';
import { headHeld } from '../window-mode/window-face-rig';
import { UNITS_PER_M } from '../figure';
import type { FloorFraming, FramedFigure } from '../floor-framing';
import { driftGates, type DriftFaceGates } from '../window-mode/window-drift';
import { ownStyleOf } from '../body-acts/character';
import type { BackWalk } from '../gait-back';
import { WalkHome, type CardsUp, type HomeView } from './home-clear';

/** The figure as her sleep needs it (UnboundFigure). */
export interface SleepFigure extends FramedFigure {
  readonly mesh: import('three').SkinnedMesh;
  readonly head: import('three').Bone | null;
  followTo(point: { x: number; z: number }): void;
  /** At once, pose and all (UnboundFigure.changeFloor): only while nothing of her has been drawn. */
  changeFloor(at: { xM: number; depthM: number }): void;
  place(placement: { xM: number; depthM: number }): void;
  /** I-308: she goes the way behind her facing you (UnboundFigure.backAway); null: as she walks anywhere. */
  backAway?(ask: BackWalk | null): void;
}
export interface HerSleepInput {
  view: MoodView | null;
  /** The face's owners (window-face.ts owners()): the card's 能做睡姿, a picked head motion, a hand on her head or cheek, a touch. */
  owners: { sleepCapable: boolean; head: boolean; touched: boolean; contact: boolean };
  /** A pull, a walk back to the face station or a peek holds her. */
  adjusting: boolean;
  /** A game, an offer or her reach holds her arms (the sleep body yields; the game holds her head: the doze yields). */
  playing: boolean; gameHead: boolean;
  /** She walks (the sleep body waits until she stands). */
  walking: boolean;
  /** She speaks, waits for a reply, her face prepares an expression. */
  busy: boolean;
  camera: PerspectiveCamera; width: number; height: number;
  /** I-078 step 4: what her face lets it show as she goes under and comes round. */
  drift?: DriftFaceGates;
  /** The world scene her desk or pillow stands in (null: none, the doze only). */
  scene: Object3D | null;
  /** The page's camera follows how far back she stands (floor-framing.ts): where she could lie is judged as she will be seen there. Absent: a camera that stays. */
  floor?: SleepFloor | null;
}
export type SleepFloor = Pick<FloorFraming, 'eyeAt' | 'arrive'>;

/** This frame's inputs from her face and the page (out-page.ts passes them; the frame-loop test passes the same). */
export function sleepInput(face: HerOutFace, view: MoodView | null, page: { adjusting: boolean; playing: boolean; gameHead: boolean; walking: boolean; speaking: boolean; thinking: boolean; headPicked?: boolean },
  world: { camera: PerspectiveCamera; width: number; height: number; scene: Object3D | null; floor?: SleepFloor | null }): HerSleepInput {
  const owners = face.face.owners();
  return { view, owners: { ...owners, head: headHeld(owners.head, page.headPicked) }, adjusting: page.adjusting, playing: page.playing, gameHead: page.gameHead, walking: page.walking,
    busy: page.speaking || page.thinking || face.face.preparing, camera: world.camera, width: world.width, height: world.height, scene: world.scene, floor: world.floor,
    drift: driftGates(face.face, face.faceRig, view, owners.face, page.speaking || face.face.preparing, page.speaking || page.thinking || face.face.preparing) };
}

/** Where she goes to sleep when no pose fits where she stands: straight back, no farther than this (m); near enough to have arrived (m). */
export const SLEEP_SPOT = Object.freeze({ maxDepthM: 12, arrivedM: 0.1 });
const DOWN_PHASES: ReadonlySet<string> = new Set(['falling-asleep', 'asleep', 'micro-awake']);
/**
 * turnedRad: she is turned to you within this before the sleep body takes her. unseenS: how long after a new figure her mood and her sleep
 * body may still arrive for "she is already asleep" (her fade-in is 0.45 s). settleS: longer than every ease of her sleep (run in stepS steps, the layers' longest).
 * spotStepM: how finely a place to sleep is looked for, straight back. bodySeen: at the first place only her head has to be in view, the desk's legs
 * and her knees below the screen; she goes on back until this much of her body shows, as she did when she walked there and coasted to a stop, but never
 * so far that she looks smaller than `smallest` of her size at the first place; for tonight's own pose (I-308: lying needs more room than the desk)
 * `tonightSmallest`, and `tonightSeen` of her body is enough of it (her shins lie away from you).
 * lieBack: she walks on to where she lies down about where she stands (share of her height): from nearer she had to slide back that far as she knelt.
 */
export const SLEEP_ARRIVAL = Object.freeze({ turnedRad: 0.15, unseenS: 0.15, settleS: 12, stepS: 0.1, spotStepM: 0.1, bodySeen: 0.8, smallest: 0.85, tonightSmallest: 0.7, tonightSeen: 0.7, lieBack: 0.2, placesAFrame: 2, undecidedS: 6 });

type Spot = { x: number; z: number } | null;
/** I-308: the pose she sleeps in tonight (shared/behaviors/going-to-bed/night.ts), and whether a choice of the sleep body is it. */
const tonightOf = (view: MoodView | null | undefined): string | null => view?.fatigue?.bed?.[0] ?? null;
const isPose = (choice: string, pose: string) => choice.endsWith(`:${pose}`);
/** The bones a layer writes, as they were, to be put back. */
function bones() {
  const saved = new Map<Bone, { q: Bone['quaternion']; p: Bone['position'] }>();
  return { remember: (bone: Bone) => { if (!saved.has(bone)) saved.set(bone, { q: bone.quaternion.clone(), p: bone.position.clone() }); },
    restore: () => { for (const [bone, was] of saved) { bone.quaternion.copy(was.q); bone.position.copy(was.p); } saved.clear(); } };
}

const NO_CARDS: CardsUp = Object.freeze({ open: [], leaving: [] });
/** What a walk back is judged by, from the frame's own input (null: no frame yet). */
function homeView(figure: SleepFigure, input: HerSleepInput | undefined): HomeView | null {
  return input?.camera ? { camera: input.camera, width: input.width, height: input.height, walking: input.walking, adjusting: input.adjusting,
    eye: depth => input.floor?.eyeAt(depth, figure) ?? null } : null;
}

export class HerOutSleep {
  private readonly walkHome = new WalkHome();
  readonly sleep: WindowSleep;
  private figure: SleepFigure | null = null;
  /** While the sleep body holds her: where her gait's goal is held. */
  private hold: { x: number; z: number } | null = null;
  /** The place she is walking back to, where a sleep pose fits (null: she is not). Her sleep body waits until she is there. */
  private dest: { x: number; z: number } | null = null;
  /** I-308 (shared/behaviors/going-to-bed): how she goes that way; null: she turns and walks, as ever. */
  private way: BackWalk | null = null;
  /** I-308: how sleepy she looks tonight, decided once as she starts to fall asleep; null: she is not on her way to sleep. */
  private sleepy: SleepyWay | null = null;
  /** Where (and on what screen) the last search gave nowhere to walk to: not searched again from there (it costs a solve per step). */
  private searched = '';
  /** That search going on, a few places a frame. */
  private looking: { key: string; places: Generator<void, Spot> } | null = null;
  /**
   * I-308: how long (s) she has stood with a seat here but not tonight's own pose, while the place for that one is looked for; null: settled.
   * On a slow machine she had sat down in that seat, half off the screen, before the search had begun.
   */
  private undecided: number | null = 0;
  /** Her place is owned by her sleep (held, or walking to a sleep spot) last frame: once that ends she walks back home. */
  private owned = false;
  /** Where she waits, on her feet, for the sleep body to take her: a scene that hands her place again does not walk her off it. */
  private stay: { x: number; z: number } | null = null;
  private last: { input: HerSleepInput; frame: WindowSleepFrame } | null = null;
  private readonly noScene = new Group();
  private loaded = false;
  private readonly resting = new Group();
  /** The camera as it will be with her at a place she is only being thought of at (spot). */
  private readonly seen = new PerspectiveCamera();
  /** How long this figure has been run (s) while it is still to be seen whether she was asleep when it came; Infinity: seen. */
  private unseen = Infinity;
  private styleOf: MoodView['parameters'] | null = null;
  private style: SleeperStyle | null = null;
  private who: ReturnType<typeof ownStyleOf>['card'] = null;

  constructor(private readonly random: () => number = Math.random) { this.sleep = new WindowSleep(null, random); }
  /** The sleep body's code (src/stage/sleep-body.ts), loaded on demand by the page; until then the doze only. */
  load(lib: Pick<LivelinessLib, 'SleepBody' | 'sleepBodyInput' | 'DriftOff' | 'SleepyBody' | 'SleepGround'>): void { this.loaded = true; this.sleep.load(lib); }
  setHabit(value: unknown): void { this.sleep.setHabit(value); }

  /** A new model (still at rest; `measure` taken before her figure was made): she starts upright on it. */
  attach(figure: SleepFigure | null, measure?: WindowModelMeasure, standard?: StandardBody | null): void {
    this.figure = figure; this.hold = null; this.stay = null; this.dest = null; this.way = null; this.sleepy = null; this.searched = ''; this.looking = null; this.owned = false; this.last = null; this.walkHome.stop();
    const model = figure && measure ? { mesh: figure.mesh, profile: standard ? standardSleepBones(standard) : measure.profile, baseY: measure.bounds.baseY,
      hasNeck: hasNeck(figure.mesh, figure.head) } : null;
    this.unseen = model ? 0 : Infinity;
    this.sleep.attach(model);
  }
  /** Her own way of moving, from her card in the mood view (read again only when the card's numbers change). */
  private styleNow(view: MoodView | null): SleeperStyle | null {
    const parameters = view?.parameters ?? null;
    if (parameters !== this.styleOf) { this.styleOf = parameters; const her = view && parameters ? ownStyleOf(view) : null; this.style = her?.own ?? null; this.who = her?.card ?? null; }
    return this.style;
  }
  /** Her place is held now (the page does not hand her a new place while she is down). */
  get holdsPlace(): boolean { return this.hold !== null; }
  /** She is walking back to a place where a sleep pose fits (tests, the developer view). */
  get seekingSpot(): boolean { return this.dest !== null; }

  frame(dt: number, input: HerSleepInput): WindowSleepFrame {
    const figure = this.figure;
    if (this.arrive(dt, input)) this.settle(input);
    this.sleepy = this.sleepyNow(input);
    const frame = this.sleep.frame(dt, this.inputs(input, figure && input.camera ? this.rest(figure, input.camera) : undefined, this.turning(input.camera)));
    this.last = { input, frame };
    if (!this.stillDown()) this.undecided = 0; else if (this.undecided !== null && !this.dest && (this.undecided += dt) > SLEEP_ARRIVAL.undecidedS) this.undecided = null; // a camera that never rests starts the search again and again
    return frame;
  }

  private inputs(input: HerSleepInput, space: Object3D | undefined, turning: boolean): WindowSleepInput {
    const view = input.view, o = input.owners;
    return { view, capable: o.sleepCapable, headOwned: o.head || input.adjusting || input.gameHead,
      yielding: input.adjusting || input.playing || input.walking || turning, touched: o.touched,
      busy: o.contact || input.busy || input.adjusting || (!!view && view.snapshot?.phase !== 'idle'),
      camera: input.camera, lift: 0, width: input.width, height: input.height, scene: input.scene ?? this.noScene, space,
      approaching: this.dest !== null, undecided: this.undecided !== null && view?.fatigue?.phase === 'falling-asleep' && !!tonightOf(view), sleepy: this.sleepy, ...(input.drift ? { face: input.drift, style: this.styleNow(view) } : {}) };
  }

  /** The way she faces standing at (x, z) with nothing to walk to: turned to you (the gait's own rule, faceToward your eye). */
  private yawToYou(at: { x: number; z: number }, camera: PerspectiveCamera): number {
    return Math.atan2(camera.position.x / UNITS_PER_M - at.x, camera.position.z / UNITS_PER_M - at.z);
  }
  /** Still turning round to you: the sleep body waits (once it holds her she does not turn). */
  private turning(camera: PerspectiveCamera): boolean {
    const figure = this.figure;
    if (!figure || !camera || this.hold) return false; // no camera: a page not set up yet
    const off = this.yawToYou(figure.rootM, camera) - figure.mesh.rotation.y;
    return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > SLEEP_ARRIVAL.turnedRad;
  }
  /** The space she rests in: where she is (her mesh may lag a step behind a move just made), turned to you. */
  private rest(figure: SleepFigure, camera: PerspectiveCamera, at = figure.rootM): Object3D {
    const space = this.resting, mesh = figure.mesh;
    space.position.set(at.x * UNITS_PER_M, mesh.position.y, at.z * UNITS_PER_M);
    space.scale.copy(mesh.scale);
    space.rotation.set(0, this.yawToYou(at, camera), 0);
    return space;
  }

  /**
   * A new figure's first frames, nothing of her seen yet: if she is already going to sleep or asleep, she is put where she can sleep in
   * view. True: she is asleep, so her sleep goes as far as it does before this frame (settle).
   */
  private arrive(dt: number, input: HerSleepInput): boolean {
    const figure = this.figure;
    if (!figure || this.unseen > SLEEP_ARRIVAL.unseenS) return false;
    this.unseen += dt;
    const view = input.view, phase = String(view?.fatigue?.phase ?? '');
    if (!view || !this.loaded) return false;
    this.unseen = Infinity; // her first look at her mood with this figure decides it
    if (!DOWN_PHASES.has(phase) || !input.owners.sleepCapable || input.adjusting || input.playing) return false;
    const spot = this.spot(figure, input);
    if (!spot) return false; // nowhere to lie from this screen: she dozes standing, as before
    if (Math.hypot(spot.x - figure.rootM.x, spot.z - figure.rootM.z) > 1e-6) { figure.changeFloor({ xM: spot.x, depthM: -spot.z }); this.owned = true; }
    input.floor?.arrive(figure); // also where she stands already: the page's camera has not followed her yet, and a pose chosen through another one is changed a moment later
    return phase !== 'falling-asleep';
  }

  /** Her sleep run to its end at once, unseen: the layers' own steps, every bone they wrote put back (this frame writes it once). */
  private settle(input: HerSleepInput): void {
    const figure = this.figure!, keep = bones();
    for (let t = 0; t < SLEEP_ARRIVAL.settleS; t += SLEEP_ARRIVAL.stepS) {
      this.sleep.frame(SLEEP_ARRIVAL.stepS, this.inputs(input, this.rest(figure, input.camera), false)).overlay?.(keep.remember, SLEEP_ARRIVAL.stepS);
      keep.restore();
    }
    this.sleep.takeMurmurs(); // nothing she mumbled before you could see her
  }

  /** Straight back from where she stands: the nearest place her desk or pillow fits and most of her shows (SLEEP_ARRIVAL.bodySeen), else the first where she can sit to sleep. */
  private spot(figure: SleepFigure, input: HerSleepInput): Spot { for (const look = this.places(figure, input); ;) { const at = look.next(); if (at.done) return at.value; } }
  /** That search, a place at a time. */
  private *places(figure: SleepFigure, input: HerSleepInput): Generator<void, Spot> {
    const from = figure.rootM, keep = bones();
    let seated: { x: number; z: number } | null = null, best: { x: number; z: number; body: number; away: number } | null = null;
    const eyeZ = input.camera.position.z / UNITS_PER_M, tonight = tonightOf(input.view);
    let first = true;
    let other: { x: number; z: number } | null = null, near: { x: number; z: number; back: number } | null = null;
    for (let depth = -from.z; depth <= SLEEP_SPOT.maxDepthM + 1e-6; depth += SLEEP_ARRIVAL.spotStepM) {
      if (!first) yield;
      first = false;
      const at = { x: from.x, z: -depth }, away = eyeZ + depth + (near?.back ?? 0) * figure.heightM;
      if (best && best.away / away < (tonight ? SLEEP_ARRIVAL.tonightSmallest : SLEEP_ARRIVAL.smallest)) break;
      // Seen from there: the page's eye goes up and down with how far back she stands. Judged with the eye of where she stood, the floor stayed
      // below the screen until far back, and she was put there: half the size she sleeps at when she walks (6.35 m instead of 3.7 m).
      const eye = input.floor?.eyeAt(depth, figure) ?? null;
      this.seen.copy(input.camera);
      if (eye !== null) { this.seen.position.y = eye * UNITS_PER_M; this.seen.updateMatrixWorld(true); }
      // Chosen as the sleep body will choose it there; nothing of her moves (no time passes, and any bone it wrote is put back).
      const state = this.sleep.choiceFor(this.inputs({ ...input, camera: this.seen }, this.rest(figure, this.seen, at), false), keep);
      keep.restore();
      if (!state || state.noFit !== false || !state.choice || state.choice === 'stand') continue;
      if (state.choice.startsWith('sit')) { seated ??= at; continue; }
      if (tonight && isPose(state.choice, tonight) && state.bodySeen >= SLEEP_ARRIVAL.tonightSeen) {
        if (state.back <= SLEEP_ARRIVAL.lieBack) return at;
        if (!near) best = { ...at, body: state.bodySeen, away: away + state.back * figure.heightM }; // her size there, lying behind where she stands
        if (!near || state.back < near.back - 0.02) near = { ...at, back: state.back };
        else if (near.back < 0.5 && depth - -near.z > 0.25) return { x: near.x, z: near.z }; // farther off is no better: her desk is as deep as it is
        continue;
      }
      if (state.bodySeen >= SLEEP_ARRIVAL.bodySeen) { if (!tonight) return at; other ??= at; best ??= { ...at, body: state.bodySeen, away }; continue; }
      best ??= { ...at, body: state.bodySeen, away };
      if (state.bodySeen > best.body) best = { ...at, body: state.bodySeen, away: best.away };
    }
    if (near) return { x: near.x, z: near.z };
    return other ?? (best ? { x: best.x, z: best.z } : seated);
  }

  /**
   * After the frame's owners and before her body's frame, the last word on her gait's goal this frame:
   *  - the sleep body holds her (`holding`): the goal stays where she is;
   *  - falling asleep with no pose that fits from here (the sleep body says so): she walks straight back to where one does (spot); not
   *    while a pull, a peek or a game has her;
   *  - once neither (she is up again, or woke before she got there): she walks back to `home` (her place).
   * Returns whether her sleep owns her place now (her own life is told to give way then).
   */
  holdPlace(holding: boolean, home: { xM: number; depthM: number } | null, cards: CardsUp = NO_CARDS): boolean {
    const figure = this.figure, last = this.last;
    if (!figure) { this.hold = null; this.stay = null; this.dest = null; this.owned = false; return false; }
    if (holding) {
      this.dest = null;
      this.hold ??= { ...figure.rootM };
      figure.followTo(this.hold);
    } else {
      this.hold = null;
      const state = this.sleep.getState() as { noFit?: boolean; choice?: string; bodySeen?: number } | null;
      const down = this.stillDown(), tonight = tonightOf(last?.input.view);
      // I-308: something fits here, but not tonight's own pose, or with half of her off the screen: a few steps back it may (once: `searched`).
      const elsewhere = !!tonight && !!state?.choice && state.choice !== 'stand' && (!isPose(state.choice, tonight) || (state.bodySeen ?? 1) < SLEEP_ARRIVAL.tonightSeen);
      // Arrived only once she also stands: planned where she coasts past a step short of it, her desk may not fit and she would sit first.
      if (this.dest && (!down || (!last!.input.walking && Math.hypot(this.dest.x - figure.rootM.x, this.dest.z - figure.rootM.z) < SLEEP_SPOT.arrivedM))) this.dest = null;
      else if (!this.dest && down && (state?.noFit === true || elsewhere) && this.loaded) {
        const { camera, width, height } = last!.input, at = figure.rootM;
        const key = [at.x, at.z, camera.position.y, camera.position.z].map(v => v.toFixed(1)).join() + `,${width}x${height}`;
        if (key !== this.searched) {
          // A few places a frame: all of them in one was a stutter as she set off.
          if (this.looking?.key !== key) this.looking = { key, places: this.places(figure, last!.input) };
          let spot: Spot | undefined;
          for (let n = 0; n < SLEEP_ARRIVAL.placesAFrame; n++) { const at: IteratorResult<void, Spot> = this.looking!.places.next(); if (at.done) { spot = at.value; this.looking = null; break; } }
          if (spot === undefined) { /* still looking */ }
          else if (spot && Math.hypot(spot.x - at.x, spot.z - at.z) >= SLEEP_SPOT.arrivedM) { this.dest = spot; if (bedWayOn()) this.way = this.wayNow(last!.input.view); }
          else this.searched = key;
        }
        if (key === this.searched) this.undecided = null; // nowhere better: here
      } else if (down && !this.dest && state?.choice && state.choice !== 'stand') this.undecided = null; // her own pose fits here
      if (this.dest) figure.followTo(this.dest);
      this.stay = !this.dest && this.owned && this.stillDown() ? this.stay ?? { ...figure.rootM } : null;
      if (this.stay) figure.followTo(this.stay);
    }
    if (this.way && !this.dest) this.way = null;
    figure.backAway?.(this.way);
    const owns = holding || this.dest !== null || (!!last && this.owned && this.stillDown());
    const view = homeView(figure, last?.input);
    if (owns) this.walkHome.stop();
    else if (this.owned && home) { // she is up: back to her place, round whatever is open over it (T-2045, T-2057)
      if (view) this.walkHome.start(figure, home, cards, view); else figure.place(home);
    } else if (view) this.walkHome.frame(figure, cards, view);
    this.owned = owns;
    return owns;
  }

  /** I-308: how she goes there, from who she is as she sets out: her steps drag as sleepy as she looks. */
  private wayNow(view: MoodView | null): BackWalk {
    const s = this.sleepy;
    return { ...bedWay(herMoodNow(view), this.styleNow(view), !!view?.snapshot?.hurt), ...(s ? { tired: { uneven: s.uneven, lift: s.lift, kneesM: s.kneesM, over: s.over, bobM: s.bobM, wideM: s.wideM, aside: s.aside * (this.random() < 0.5 ? -1 : 1), random: this.random } } : {}) };
  }
  /** I-308: she is sleepy in her body from when she starts to fall asleep until she is asleep (or up again); not while a pull or a game has her. */
  private sleepyNow(input: HerSleepInput): SleepyWay | null {
    const view = input.view;
    if (!bedWayOn() || !view || view.fatigue?.phase !== 'falling-asleep' || !input.owners.sleepCapable || input.adjusting || input.playing) return null;
    const style = this.styleNow(view);
    return this.sleepy ?? sleepyWay(herMoodNow(view), style, this.who, !!view.snapshot?.hurt, this.random);
  }

  /** She is going to sleep or asleep and nothing else has her: her place is still her sleep's (also between arriving and going down). */
  private stillDown(): boolean {
    const last = this.last;
    return !!last && DOWN_PHASES.has(String(last.input.view?.fatigue?.phase ?? '')) && last.input.owners.sleepCapable && !last.input.adjusting && !last.input.playing;
  }
}
