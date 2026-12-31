/**
 * I-154 batch 4 (docs/claude/2026-11-20-unbound-window-batch4.md): rows 26 猜拳, 27 递东西 (snack, cushion) and 28 牵手、拉钩、击掌 in the
 * companion window on Unbound's engine.
 *
 * The same performers as the old stage, with the same inputs and clocks (src/initiative/: RpsPerformance's raised hand, count strokes,
 * hand shapes and result timing; GivePerformance's reach, hold, take and withdraw with its snack or cushion; HandsStageLayer's reach for
 * your mouse, hold, squeeze, touch and let go). What is different, on purpose: none of them writes a bone here. Each frame their arm is
 * read as a design (armAim, src/initiative/arm-aim.ts) and handed to the engine's own arm reach as an 'aim' target (src/unbound/arm-reach.ts):
 * the figure solves the arm after the body it rides on and before the pull, so your hand pulling hers still wins (the pull is written
 * after it, as on the old stage). Their faces go to her procedural life as its activity (as on the old stage), the reach's lean to her
 * upper body's goal. Props (the cookie, the snack card, the cushion) are the performer's own, placed after her frame.
 *
 * Layered like the old stage writes them (game, then the offer, then the hand): when two hold the same arm at once, the later one is
 * laid over the earlier by its own weight (the old slerp chain, as directions), so a hand-off is a blend, never a jump.
 * Pure of the DOM: the stage (window-stage.ts) feeds it and reads the anchors.
 */
import { Vector3, type Bone, type Camera, type Object3D, type SkinnedMesh } from 'three';
import { buildGiveRig, buildRpsRig, GivePerformance, HAND_AIM_MARK, HandsStageLayer, RpsPerformance, rpsStageCue, type GiveStageCue, type GiveStageOutcome, type HandReachCue, type HandReachState,
  type PerformerArmAim, type RpsHandShown } from '../../initiative';
import type { HandsStageCommand, RpsView } from '../../../shared/initiative';
import { windowBodyStart, type CollisionProxy } from '../../../shared/actions';
import type { LifeActivity } from '../../stage';
import type { HandShapeTable, HandTarget, HandTargets } from '../arm-reach';
import { AIM_MARKS, type AimMark } from '../aim-marks';
import type { UnboundFigure } from '../figure';
import type { Rot } from '../motion/generator';

export interface WindowGamesFrame {
  /** Her arms for the engine's reach (per side; null: nothing of the games on that arm). */
  hands: HandTargets;
  /** Her game face, laid over her own activity (procedural life's input); null: none. */
  activity: LifeActivity | null;
  /** Added to her upper body's goal (the reach's slow turn and lean toward your hand). */
  torso: Rot;
  /** The game holds her head (her sleep pose gives way, as on the old stage). */
  head: boolean;
}
const ZERO: Rot = Object.freeze({ pitch: 0, yaw: 0, roll: 0 }) as Rot;
const NONE: WindowGamesFrame = Object.freeze({ hands: Object.freeze({ left: null, right: null }), activity: null, torso: ZERO, head: false }) as WindowGamesFrame;

type HandsFigure = Pick<UnboundFigure, 'mesh' | 'canAim'>;
type Side = 'left' | 'right';
/** The wrist each performer's own rig would raise on a side (the offer's, the game's): the hand the engine is asked about is the hand it shows. */
const offerWrist = (owner: SkinnedMesh, side: Side): Bone | null => buildGiveRig(owner, side)?.wrist ?? null;
const rpsWrist = (owner: SkinnedMesh, side: Side): Bone | null => buildRpsRig(owner, null, side)?.wrist ?? null;
export class WindowGames {
  /** The figure the reach was begun on (a click queued on another one is not paid out). */
  private reachFigure: WeakSet<HandsFigure> | null = null;
  readonly hands = new HandsStageLayer();
  private rps: RpsPerformance | null = null;
  private give: GivePerformance | null = null;
  private owner: SkinnedMesh | null = null;

  constructor(private readonly scene: Object3D | null, private readonly figure?: () => HandsFigure | null) {}

  /**
   * The hand a performer may raise for `mark` on the figure shown (Codex T-820; 2026-12-14 the offer and the game too, DeepSeek C-552): the
   * right one, else the left, each the wrist that performer's own rig raises on that side, asked of the engine's reach (UnboundFigure.canAim,
   * aim-marks.ts). null: no hand of this body can; 'later': no figure is shown on this window yet (or not the one posed here).
   */
  private armSide(mark: AimMark, wristOf: (owner: SkinnedMesh, side: Side) => Bone | null, owner = this.owner): Side | null | 'later' {
    const performer = this.figure?.() ?? null;
    if (!performer || !owner || performer.mesh !== owner) return 'later';
    return (['right', 'left'] as const).find(s => { const wrist = wristOf(owner, s); return !!wrist && performer.canAim(wrist, mark); }) ?? null;
  }

  private lostReach(): boolean {
    if (!this.reachFigure) return false;
    const current = this.figure?.();
    return !current || !this.reachFigure.has(current) || current.mesh !== this.owner;
  }

  /** Anything of a game, an offer or a reach still shows (her arms are held: a beat's hand gives way, the sleep body yields). */
  get busy(): boolean { return this.rps?.active === true || this.give?.active === true || this.hands.active; }
  get rpsActive(): boolean { return this.rps?.active === true; }
  /** The game's own state while it shows (the developer readout, window-readouts.ts); null otherwise. */
  rpsState(): unknown { return this.rps?.active ? this.rps.getState() : null; }
  get giveActive(): boolean { return this.give?.active === true; }
  /** Her arms are held: a pull, the game, an offer or her reach (a beat's hand does not start; the sleep body yields). */
  armsHeld(pulled: boolean): boolean { return pulled || this.busy; }

  // ---- the stage members (the old stage's her-life.ts, the same rules) ---------------------------------------------------------
  /**
   * G1 猜拳: the host's game view (null when it is over); the layer eases in and out by itself. Her raised hand is the one the engine can carry
   * the game on (right, else left, per body: armSide); none: the game goes on with her face, words and the buttons, her arms down, and
   * rpsHand says 'none' so the buttons show her throw instead (RpsOverlay: a game whose hand never rises still shows what she played).
   */
  setRps(view: RpsView | null): void {
    const rps = this.rps ??= Object.assign(new RpsPerformance(), { sideFor: (owner: SkinnedMesh) => this.armSide('rps', rpsWrist, owner) });
    rps.cue(rpsStageCue(view));
  }
  /**
   * Which hand the game shows on the body shown now (rps-hand.ts; 2026-12-14, DeepSeek C-560 一.1/一.2): the game's own rig for this body
   * when it has one (rebuilt on every change of body), else the body's answer (armSide); 'later' while no body is shown here, or the one
   * shown is not the one posed. The overlay reads it every time it draws, so a body that loads late or is swapped mid-game is followed.
   */
  rpsHand(): RpsHandShown {
    const owner = this.owner;
    if (!owner || this.figure?.()?.mesh !== owner) return 'later'; // no body here yet, or not the one posed
    const shown = this.rps?.handShown(owner);
    if (shown) return shown;
    // The body's answer, once per body: the overlay asks on every anchor report (each frame full screen), and asking builds the game's rig.
    if (this.bodyHand?.owner !== owner) { const side = this.armSide('rps', rpsWrist); if (side === 'later') return 'later'; this.bodyHand = { owner, side: side ?? 'none' }; }
    return this.bodyHand.side;
  }
  private bodyHand: { owner: SkinnedMesh; side: RpsHandShown } | null = null;
  /** The game's raised arm (world space) while it is up on the body shown; null otherwise (the buttons sit below it: rps-hand.ts). */
  rpsRaisedArm(): { elbow: Vector3; wrist: Vector3 } | null { return this.rps?.active ? this.rps.raisedArm() : null; }
  /**
   * I-086: an offer; `onOutcome` hears taken / not-taken / interrupted once. 2026-12-14 (DeepSeek C-552, as startHands): only on a hand this
   * body can carry the offer on (right, else left: armSide), and the offer is made with that hand; none (or no figure shown): false, nothing
   * shows (no snack, no click target on a hand that stays down) and the caller answers the host (GiveOverlay: interrupted).
   */
  startGive(cue: GiveStageCue, onOutcome?: (id: string, outcome: GiveStageOutcome) => void): boolean {
    const side = this.armSide('offer', offerWrist);
    if (side === null || side === 'later') return false;
    (this.give ??= new GivePerformance(this.scene)).start(cue, onOutcome, side, this.owner); return true;
  }
  /** A model can be gone before the next frame, even before this offer's first frame. */
  clearGive(): void {
    const give = this.give;
    this.give = null;
    give?.withdraw('interrupted');
    give?.dispose();
  }
  takeGive(): boolean { return this.give?.take() === true; }
  withdrawGive(outcome: 'not-taken' | 'interrupted' = 'interrupted'): void { this.give?.withdraw(outcome); }
  giveAnchor(camera: Camera | null, width: number, height: number) { return this.give?.anchor(camera, width, height) ?? null; }
  /** I-087: she reaches toward your mouse; false while the game or an offer holds her arm (I-279: her body's table, as the host asked it). */
  startHands(cue: HandReachCue): boolean {
    this.handsCannot = false;
    if (windowBodyStart({ game: this.rps?.active === true, give: this.give?.active === true }, 'hands', 'own').verdict !== 'start') return false;
    // Codex T-820 (high five), 2026-12-14 (hold, pinky): only on a hand this body can carry the use's pose on (its marked aim, the right
    // hand, else the left; any hand will do for all three: armSide); none: refused before her hand moves, so no click target shows on a hand
    // that stays down and nothing is ever counted that her hand did not do.
    const side = this.armSide(HAND_AIM_MARK[cue.use], (owner, s) => this.hands.reach.wristOn(owner, s)), performer = this.figure?.();
    if (side === null || side === 'later' || !performer) { this.handsCannot = side === null && !!performer; return false; }
    this.reachFigure = new WeakSet([performer]);
    this.hands.start(cue, side); return true;
  }
  handsCommand(command: HandsStageCommand): void { this.hands.command(command); }
  private handsCannot = false;
  handsState(): HandReachState | null {
    const state: HandReachState = this.handsCannot ? { ...this.hands.state(), cannot: true } : this.hands.state();
    return this.lostReach() ? { ...state, lost: true, active: false } : state;
  }
  handsAnchor(camera: Camera | null, width: number, height: number) { return this.lostReach() ? null : this.hands.anchor(camera, width, height); }
  /** Your mouse is within her reach now; never while the game or an offer holds her arm. */
  handsNear(camera: Camera | null): boolean { return !this.rps?.active && !this.give?.active && this.hands.near(camera, this.owner); }

  /**
   * One frame, before her body's: the performers' clocks, then their arms as designs for the reach, their faces as her activity.
   * `pointer`: the cursor as the gaze reads it; `follow`: 「看鼠标」; `camera`: the window's (where your hand is in front of her).
   */
  frame(delta: number, input: { mesh: SkinnedMesh | null; pointer: { x: number; y: number }; follow: boolean; camera: Camera | null; proxy?: CollisionProxy | null;
    /** Batch 6: her own life's activity (row 33), the base their faces lay over, as on the old stage. */
    base?: LifeActivity | null }): WindowGamesFrame {
    this.owner = input.mesh;
    this.rps?.frame(delta, input.mesh, input.proxy ?? null);
    this.give?.frame(delta, input.mesh);
    this.hands.frame(delta, input.mesh, input.pointer, input.follow);
    const base = input.base ?? null;
    if (!this.busy) return base ? { ...NONE, activity: base } : NONE;
    const aims = [this.rps?.armAim() ?? null, this.give?.armAim() ?? null, this.hands.reach.armAim(input.camera)];
    const hands: HandTargets = { left: null, right: null };
    for (const side of ['left', 'right'] as const) hands[side] = stack(aims.filter((a): a is PerformerArmAim => !!a && a.side === side));
    const rps = this.rps, give = this.give;
    const activity = this.hands.activity(give ? give.activity(rps ? rps.activity(base) : base) : rps ? rps.activity(base) : base);
    const lean = this.hands.reach.leanShown;
    return { hands, activity, torso: { pitch: lean.pitch, yaw: lean.yaw, roll: 0 }, head: this.rps?.active === true };
  }

  /** After her frame (her pose final): the offer's prop where her hand is now, and the reach's click target on her hand. */
  after(camera: Camera | null): void {
    this.give?.place(camera);
    this.hands.reach.measureAnchor();
  }

  dispose(): void { this.give?.dispose(); this.give = null; this.rps = null; }
}

/**
 * The arms that hold one side, in the old stage's write order, as one target: each later one laid over what is below by its own weight
 * (final = slerp(slerp(base, lower, w₁), upper, w₂), as directions: combined weight W = 1 − (1 − w₁)(1 − w₂), the upper's share w₂ / W).
 */
export function stack(aims: readonly PerformerArmAim[]): HandTarget | null {
  let out: { weight: number; upper: Vector3; fore: Vector3; hand: Vector3; palm: Vector3; fingers: HandShapeTable | null } | null = null;
  for (const aim of aims) {
    const w = Math.min(1, Math.max(0, Number.isFinite(aim.weight) ? aim.weight : 0));
    if (!(w > 0)) continue;
    if (!out) { out = { weight: w, upper: aim.upper.clone(), fore: aim.fore.clone(), hand: aim.hand.clone(), palm: aim.palm.clone(), fingers: aim.fingers }; continue; }
    const W = 1 - (1 - out.weight) * (1 - w), a = w / W;
    const mix = (from: Vector3, to: Vector3) => { from.lerp(to, a); if (from.lengthSq() < 1e-10) from.copy(to); return from.normalize(); };
    mix(out.upper, aim.upper); mix(out.fore, aim.fore); mix(out.hand, aim.hand); mix(out.palm, aim.palm);
    out.fingers = !aim.fingers ? out.fingers : !out.fingers ? aim.fingers : blendShapes(out.fingers, aim.fingers, a);
    out.weight = W;
  }
  if (!out) return null;
  const v = (p: Vector3) => ({ x: p.x, y: p.y, z: p.z });
  const single = aims.length === 1 ? aims[0] : null;
  const marks: Partial<Record<(typeof AIM_MARKS)[number], true>> = {};
  for (const mark of AIM_MARKS) if (mark !== 'mood' && single?.[mark]) marks[mark] = true; // an aim alone on its hand keeps its mark (aim-marks.ts)
  // On its way down only when every aim laid here is (one still coming up keeps the hand's request alive): arm-reach.ts begins none of it.
  const leaving = aims.every(aim => aim.leaving || !(aim.weight > 0)) ? { leaving: true as const } : {};
  // Held (you hold her hand) only when it is the one aim on this hand: arm-reach.ts then takes the hand over from where it is (arm-handoff.ts).
  const held = single?.held ? { held: true as const } : {};
  return { ...marks, ...leaving, ...held, weight: out.weight, pose: 'aim', wave: 0, aim: { upper: v(out.upper), fore: v(out.fore), hand: v(out.hand), palm: v(out.palm) }, fingers: out.fingers ?? undefined };
}

function blendShapes(a: HandShapeTable, b: HandShapeTable, t: number): HandShapeTable {
  const rows = (x: HandShapeTable['thumb'], y: HandShapeTable['thumb']) => x.map((row, j) => [row[0] + ((y[j] ?? row)[0] - row[0]) * t, row[1] + ((y[j] ?? row)[1] - row[1]) * t] as [number, number]);
  return { thumb: rows(a.thumb, b.thumb), fingers: [0, 1, 2, 3].map(i => rows(a.fingers[i], b.fingers[i])) as unknown as HandShapeTable['fingers'] };
}
