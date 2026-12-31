/**
 * Unbound U1 part 2: her support, her steps and her weight (docs/claude/2026-11-12-unbound-u1-part2.md). Pure: meters on her
 * floor (x across, z toward the viewer), no Three.js, so it is tested on its own.
 *
 * One owner of contact (Codex c228 §1, §4): this class alone decides which foot supports her, when a foot leaves the floor and
 * where it lands. A planted foot keeps its world point and yaw until this class lifts it; contact.ts turns these decisions into
 * the model's leg-IK targets as the last write before the IK solve.
 *
 * - Her root (the point under her hips) walks: speed is a smooth function of the distance left (a velocity that follows a
 *   braking profile through two springs in a row, so acceleration never jumps), and she turns toward where she is going first
 *   when the way is long, then back toward the viewer when she arrives. Short moves are side or back steps without turning.
 * - Steps are triggered by how far a planted foot has fallen behind its place under her hips (Codex c228 §3: S5 path across,
 *   64·h·u³(1−u)³ lift, both ends at rest); the landing point is predicted from her root's speed so a foot lands ahead of her
 *   hips and is passed, the other foot then falls behind and steps: alternation emerges, and a stop ends with feet together.
 * - Her hips (the pelvis offsets, root-local) sway over the supporting foot while the other swings, dip a little while walking
 *   (so the legs reach), drift slowly from foot to foot while she stands (phase-continuous), and move over one foot before
 *   that foot alone carries her (single stance: the free foot is lifted only once the measured COM is over the support).
 */
import { Spring, BreathOscillator, MOTION_GROUPS, substeps } from './dynamics';
import { convexHull, footPatch, polygonCenter, supportMargin, type FootSize, type Point2 } from './balance';
import type { HopPlan } from './hop';
import { advanceHop, startHop, type HopState } from './gait-hop';
import { liftAt, looseFoot, rollPlantedFeet, toeOf } from './gait-heels';
import { chooseStep } from './gait-next-step';
import { FootholdAim } from './gait-foothold';
import { brakeLag, shortMoveCap, landingPoint, StridePace, stopAhead } from './gait-stride';
import { DEFAULT_GAIT_KNOBS, GAIT_KNOB_RANGES, type Foothold, type FootState, type GaitBody, type GaitKnobs, type HopPhase, type HopRequest, type RootState, type Stance, type StanceState } from './gait-types';
export * from './gait-types';

import { FOOTHOLD_MAX_M, FOOTHOLD_MAX_YAW, HOP_TAKEOFF_TOES, TRAVEL_START_M, TRAVEL_END_M, SIDE_STEP_MAX_MPS, BRAKE_MPS2, BRISK_BRAKE_MPS2, BRISK_ARRIVE_GAIN, BRISK_VELOCITY_SPRING, ARRIVE_GAIN, VELOCITY_SPRING, HEADING_SPRING, MIN_DOUBLE_SUPPORT_S, BRAKE_LOOKAHEAD_S, STANCE_TRAVEL_M, LEAD, STAND_CROUCH_M, BOB_M, SWAY, WEIGHT_SHIFT_M, WEIGHT_SHIFT_HZ, RAISE_M, RAISE_S, LOWER_S, SHIFT_MIN_S, SHIFT_TIMEOUT_S, SINGLE_MARGIN_M, COM_GAIN, COM_LIMIT_M, TIPTOE_MAX, TIPTOE_SPRING, LOOSE_HEEL_SPRING, LOOSE_HEEL_MAX, STEP_LIFT_FIRST, STEP_PLACE_FROM } from './gait-tuning';

import { clamp, S5, smooth, wrap, type Swing } from './gait-swing';
import { BackWay, type BackWalk } from './gait-back';

export class Gait {
  private knobs: GaitKnobs = { ...DEFAULT_GAIT_KNOBS };
  private readonly root: { x: number; z: number };
  private readonly vx: Spring; private readonly vz: Spring;
  /** T-877: the speed her stride is planned for (gait-stride.ts). */
  private readonly stride = new StridePace(VELOCITY_SPRING, DEFAULT_GAIT_KNOBS.speedMps);
  private readonly heading: Spring;
  private goal: Point2;
  private facingPoint: Point2 | null = null;
  private travel = false;
  private readonly back = new BackWay();
  private readonly feet: [FootState, FootState];
  /** Each planted foot's flat place (ankle point and yaw): fixed from landing to lift-off. null while it is off the floor. */
  private readonly anchors: [{ x: number; z: number; yaw: number } | null, { x: number; z: number; yaw: number } | null] = [null, null];
  private readonly swings: [Swing | null, Swing | null] = [null, null];
  private lastLanding = -Infinity;
  /** When each foot last landed from a step or a lowering (its heel-off eases in after that). */
  private readonly landedAt: [number, number] = [-Infinity, -Infinity];
  /** When it last came down flat (gait-heels.ts looseFoot does not). */
  private readonly looseAt: [number, number] = [-Infinity, -Infinity];
  private time = 0;
  private request: Stance = 'both';
  private stanceState: StanceState = 'both';
  private support: 0 | 1 = 0;
  private stateSince = 0;
  private com: Point2 | null = null;
  private readonly correction = { lateral: 0, forward: 0 };
  private readonly pelvisSprings = { lateral: new Spring(MOTION_GROUPS.pelvis), vertical: new Spring(MOTION_GROUPS.pelvis), forward: new Spring(MOTION_GROUPS.pelvis) };
  private readonly standWeight = new Spring({ hz: 0.5 }, 1);
  private readonly walkWeight = new Spring({ hz: 1.5 }, 0);
  private readonly shift = new BreathOscillator(WEIGHT_SHIFT_HZ);
  private shiftValue = 0;
  private steps = 0;
  private readonly tiptoe = new Spring(TIPTOE_SPRING, 0);
  private readonly loose = [new Spring(LOOSE_HEEL_SPRING, 0), new Spring(LOOSE_HEEL_SPRING, 0)] as const;
  /** U2 E2: a hop in progress (./gait-hop). */
  private hopState: HopState | null = null;
  private lastHopId = 0;
  private hopsLanded = 0;

  constructor(private readonly body: GaitBody, start: RootState, feet?: readonly [{ x: number; z: number; yaw?: number }, { x: number; z: number; yaw?: number }]) {
    this.root = { x: start.x, z: start.z };
    this.goal = { x: start.x, z: start.z };
    this.vx = new Spring(VELOCITY_SPRING); this.vz = new Spring(VELOCITY_SPRING);
    this.heading = new Spring(HEADING_SPRING, start.heading);
    const placed = (i: 0 | 1): FootState => {
      const given = feet?.[i];
      const home = this.homeWorld(i, start.x, start.z, start.heading);
      return { phase: 'planted', x: given?.x ?? home.x, z: given?.z ?? home.z, lift: 0, yaw: given?.yaw ?? start.heading, pitch: 0 };
    };
    this.feet = [placed(0), placed(1)];
    this.anchors[0] = { x: this.feet[0].x, z: this.feet[0].z, yaw: this.feet[0].yaw };
    this.anchors[1] = { x: this.feet[1].x, z: this.feet[1].z, yaw: this.feet[1].yaw };
    this.pelvisSprings.vertical.reset(-STAND_CROUCH_M);
  }

  // ---- inputs: targets only ---------------------------------------------------------------------------------------------------
  setGoal(x: number, z: number): void { if (Number.isFinite(x) && Number.isFinite(z)) this.goal = { x, z }; }
  /**
   * I-297: her floor's metres mean another screen now (nothing of her is drawn while it happens): all of her stands `dx, dz` away, feet, a step
   * in the air and a hop as they are relative to her, so her next frame is the same pose there and no foot slides. Her goal is set by the caller.
   */
  changeFloor(dx: number, dz: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
    const points = [this.root, this.goal, ...this.feet, ...this.anchors, ...this.swings.flatMap(s => s ? [s.from, s.to] : []), ...(this.hopState?.anchors ?? []), ...(this.hopState?.takeoff ?? []), this.com];
    for (const p of new Set(points)) if (p) { p.x += dx; p.z += dz; }
  }
  /** Where she turns to when she is not walking somewhere (the viewer's eye on her floor). */
  setFacingPoint(point: Point2 | null): void { this.facingPoint = point && Number.isFinite(point.x) && Number.isFinite(point.z) ? { ...point } : null; }
  /** A way behind her is gone facing you (gait-back.ts); null: as ever. */
  setBackWalk(ask: BackWalk | null): void { this.back.set(ask); }
  private get stepM(): number { return this.back.stride(this.knobs.stepLengthM); }
  /** U2: up on her toes, 0..1 (eased; 0, the default, leaves every foot and the hips exactly as before). */
  setTiptoe(amount: number): void { if (Number.isFinite(amount)) this.toeWant = clamp(amount, 0, 1); } // a fraction of the full lift (linear in height)
  /** What the intent asks of her toes; I-203: she comes down off them while a foot steps (a step on her toes made her hips drop and jump). */
  private toeWant = 0;
  /** How much higher her ankles and hips are on full toes (m). */
  get tiptoeRise(): number { return Math.min(liftAt(toeOf(this.body, 0), TIPTOE_MAX), liftAt(toeOf(this.body, 1), TIPTOE_MAX)); } // both feet can reach it
  get tiptoeValue(): number { return this.tiptoe.value; }
  /** How much higher her ankles and hips are on her toes right now (m). */
  get tiptoeLift(): number { return this.tiptoe.value > 0 ? this.tiptoe.value * this.tiptoeRise : 0; }
  setStance(stance: Stance): void { if (stance === 'both' || stance === 'left' || stance === 'right') this.request = stance; }
  /**
   * U2 E2: a small hop on the spot. Starts (true) only when she stands still on both feet; a request whose id was already seen is
   * ignored (the goal is handed every frame). Once started it runs to its landing: nothing cancels a hop in the air.
   */
  hop(request: HopRequest): boolean {
    if (!request || !Number.isFinite(request.id) || request.id === this.lastHopId) return false;
    this.lastHopId = request.id;
    if (this.hopState || this.stanceState !== 'both' || this.swings.some(Boolean) || this.travel || Math.hypot(this.vx.value, this.vz.value) > 0.03) return false;
    this.hopState = startHop(request, HOP_TAKEOFF_TOES * this.tiptoeRise);
    return true;
  }
  /** Only a walking swing can carry a support correction through lift-off. */
  soleStep(i: number): number | null { const s = this.swings[i]; return s?.kind === 'step' ? s.u : null; }

  get hopPhase(): HopPhase | null { return this.hopState?.phase ?? null; }
  /** How far her hips are above (−: below) standing because of the hop (m). */
  get hopLift(): number { return this.hopState?.y ?? 0; }
  get hopPlan(): HopPlan | null { return this.hopState?.plan ?? null; }
  /** Hops she has landed and settled from; the id of the last hop asked for (started or not). */
  get hopsDone(): number { return this.hopsLanded; }
  get lastHopRequest(): number { return this.lastHopId; }
  setKnobs(knobs: Partial<GaitKnobs>): void {
    const [s0, s1] = GAIT_KNOB_RANGES.speedMps, [l0, l1] = GAIT_KNOB_RANGES.stepLengthM;
    if (Number.isFinite(knobs.speedMps)) this.knobs.speedMps = clamp(knobs.speedMps!, s0, s1);
    if (Number.isFinite(knobs.stepLengthM)) this.knobs.stepLengthM = clamp(knobs.stepLengthM!, l0, l1);
    if (Number.isFinite(knobs.standShift)) this.knobs.standShift = clamp(knobs.standShift!, 0, 1);
    if (knobs.footholds !== undefined) this.knobs.footholds = knobs.footholds && knobs.footholds.every(f => [f.x, f.z, f.yaw].every(Number.isFinite)) ? knobs.footholds : null;
    if (knobs.heels !== undefined) { this.knobs.heels = knobs.heels; this.loose.forEach((heel, i) => { const rad = knobs.heels?.[i] ?? 0; heel.target = Number.isFinite(rad) ? clamp(rad, 0, LOOSE_HEEL_MAX) : 0; }); }
    if (typeof knobs.brisk === 'boolean' && knobs.brisk !== (this.knobs.brisk === true)) {
      this.knobs.brisk = knobs.brisk; // value and speed are kept: only how she goes on changes
      const spec = knobs.brisk ? BRISK_VELOCITY_SPRING : VELOCITY_SPRING; this.vx.retune(spec); this.vz.retune(spec); this.stride.retune(spec);
    }
  }
  /** The measured centre of mass (world floor point) from the last displayed pose, or null when it cannot be measured. */
  setCom(com: Point2 | null): void { this.com = com && Number.isFinite(com.x) && Number.isFinite(com.z) ? { ...com } : null; }

  // ---- outputs -----------------------------------------------------------------------------------------------------------------
  get rootState(): RootState { return { x: this.root.x, z: this.root.z, heading: this.heading.value }; }
  get velocity(): Point2 { return { x: this.vx.value, z: this.vz.value }; }
  /** Where she is walking to now (I-209 step 3: the stage keeps it clear of the others). */
  get goalPoint(): Point2 { return { ...this.goal }; }
  get footStates(): readonly [Readonly<FootState>, Readonly<FootState>] { return this.feet; }
  /** Hip offsets from the root, root-local meters (lateral toward her left, vertical, forward). */
  get pelvis(): { lateral: number; vertical: number; forward: number } {
    return { lateral: this.pelvisSprings.lateral.value, vertical: this.pelvisSprings.vertical.value + this.hopLift, forward: this.pelvisSprings.forward.value };
  }
  /** −1..1: + = her left arm forward (her right foot ahead), scaled by how much she is walking. */
  get armSwing(): number {
    const [l, r] = [0, 1].map(i => this.toLocal(this.feet[i].x, this.feet[i].z).z - this.body.home[i].z);
    return clamp((r - l) / Math.max(0.05, 2 * LEAD * this.stepM), -1, 1) * this.walkWeight.value;
  }
  /** How far her heading still has to turn (rad, toward where she is going or the viewer). */
  get turnLeft(): number { return wrap(this.headingTarget() - this.heading.value); }
  get stance(): StanceState { return this.stanceState; }
  get walking(): boolean { return this.travel || Math.hypot(this.vx.value, this.vz.value) > 0.03; }
  get moving(): boolean {
    return this.walking || !!this.hopState || this.swings.some(Boolean) || this.heading.moving(1e-3) || Math.hypot(this.goal.x - this.root.x, this.goal.z - this.root.z) > 0.01;
  }
  /**
   * I-203: her feet are busy (travelling, a step or a hop): `moving` without her heading's slow last turn and without the last centimetres of
   * her root easing onto its goal (no foot is lifted for those).
   */
  get stepping(): boolean { return this.travel || !!this.hopState || this.swings.some(Boolean); }
  get stepCount(): number { return this.steps; }
  /**
   * I-203 (docs/claude/2026-12-14-i192-arrival-after-gait.md): how far the gait will still move her hips on its own (root-local m: lateral + her
   * left, forward): her root's way to its goal, less the sideways offset it undoes itself (a step's sway over the support foot, the hips still
   * catching up with her feet; her standing weight shift is not in it). The face's arrival loop does not chase this part: it chased it, and
   * after a quick step in swung her face across the axis and pushed her hips past where they settle.
   */
  get toCome(): { lateral: number; forward: number } {
    // A foot is off the floor within reach of the goal and she will stay on it: her root is held there (updateRoot caps its speed at 0), so it only
    // coasts out its speed. A foot on its way down (lowering, or the stance no longer asked for) ends on both feet, and then the root walks the way.
    const stays = this.stanceState === 'shifting' || this.stanceState === 'lifting' || this.stanceState === 'holding';
    const held = !this.hopState && stays && !this.wantsTravel() && this.request === (this.support === 0 ? 'left' : 'right');
    const way = held ? this.toLocal(this.root.x + this.vx.coast(), this.root.z + this.vz.coast()) : this.toLocal(this.goal.x, this.goal.z);
    const p = this.pelvisSprings;
    return { lateral: way.x - (p.lateral.value - this.restLateral), forward: way.z - (p.forward.value - this.restForward) };
  }
  private restLateral = 0;
  /** Where her hips' forward offset settles (the COM correction while she stands on one foot, else 0). */
  private restForward = 0;
  /** Her root goes to the goal (a foot is put down first) once it is farther than this from it (m). */
  private wantsTravel(): boolean { return Math.hypot(this.goal.x - this.root.x, this.goal.z - this.root.z) > STANCE_TRAVEL_M; }
  /** The support region now (convex hull of the patches of feet in contact). */
  supportRegion(): Point2[] {
    const patches = this.anchors.flatMap(a => a ? footPatch(a, a.yaw, this.body.foot) : []);
    return patches.length ? convexHull(patches) : [];
  }
  /** Signed COM margin over the support region (m), or null without a measured COM. */
  comMargin(): number | null { return this.com && this.hopState?.phase !== 'flight' ? supportMargin(this.com, this.supportRegion()) : null; }

  // ---- the clock ---------------------------------------------------------------------------------------------------------------
  step(delta: number): void {
    const { count, h } = substeps(delta);
    for (let i = 0; i < count; i++) this.substep(h);
  }

  private substep(h: number): void {
    this.time += h;
    this.updateStance();
    this.updateRoot(h);
    this.advanceFeet(h);
    this.advanceHop(h);
    this.rollPlantedFeet();
    this.maybeStep();
    this.updatePelvis(h);
  }
  private headingTarget(): number {
    const dx = this.goal.x - this.root.x, dz = this.goal.z - this.root.z;
    if (this.travel && !this.back.faces && Math.hypot(dx, dz) > 1e-6) return Math.atan2(dx, dz);
    if (this.facingPoint) return Math.atan2(this.facingPoint.x - this.root.x, this.facingPoint.z - this.root.z) + this.back.aside;
    return this.heading.target;
  }

  private updateRoot(h: number): void {
    this.stride.advance(h, this.back.speed(this.knobs.speedMps), this.travel || Math.hypot(this.vx.value, this.vz.value) >= 0.03 || this.swings.some(Boolean));
    const dx = this.goal.x - this.root.x, dz = this.goal.z - this.root.z, distance = Math.hypot(dx, dz);
    const bothDown = this.stanceState === 'both' && !this.hopState; // a hop holds her on the spot until she has landed
    if (!this.travel && distance > TRAVEL_START_M && bothDown) this.travel = true;
    else if (this.travel && distance < TRAVEL_END_M) this.travel = false;
    const current = this.heading.value, way = Math.atan2(dx, dz), face = this.facingPoint;
    this.back.step(this.travel, { yaw: way, distance }, face && Math.atan2(face.x - this.root.x, face.z - this.root.z), current, h, this.swings.find(s => s?.kind === 'step')?.u);
    const error = wrap(this.headingTarget() - current);
    this.heading.target = current + this.back.lead(error); // the nearest way round
    let cap = this.travel ? this.back.cap(this.knobs.speedMps, error, current - way) : shortMoveCap(this.knobs.speedMps, SIDE_STEP_MAX_MPS, this.knobs.brisk === true, { x: dx, z: dz }, current);
    if (!bothDown) cap = 0; // a foot is off the floor for a single stance: put it down before going anywhere
    const ahead = Math.max(0, distance - brakeLag(this.knobs.brisk === true, { x: this.vx.value, z: this.vz.value }, { x: this.vx.coast(), z: this.vz.coast() }, { x: dx, z: dz }, BRAKE_LOOKAHEAD_S));
    const speed = distance < 1e-5 ? 0 : Math.min(cap, Math.sqrt(2 * (this.knobs.brisk ? BRISK_BRAKE_MPS2 : BRAKE_MPS2) * ahead), (this.knobs.brisk ? BRISK_ARRIVE_GAIN : ARRIVE_GAIN) * Math.max(ahead, distance * 0.25));
    this.vx.target = distance < 1e-5 ? 0 : dx / distance * speed;
    this.vz.target = distance < 1e-5 ? 0 : dz / distance * speed;
    this.vx.advance(h); this.vz.advance(h);
    this.tiptoe.target = this.swings.some(s => s?.kind === 'step') || this.travel ? 0 : this.toeWant;
    if (this.tiptoe.target !== 0 || this.tiptoe.value !== 0) this.tiptoe.advance(h);
    for (const heel of this.loose) if (heel.target !== 0 || heel.value !== 0) heel.advance(h);
    this.root.x += this.vx.value * h; this.root.z += this.vz.value * h;
    this.heading.advance(h);
    const walkingNow = Math.hypot(this.vx.value, this.vz.value);
    this.walkWeight.target = clamp(walkingNow / 0.25, 0, 1);
    this.walkWeight.advance(h);
    const restful = !this.travel && walkingNow < 0.03 && !this.swings.some(Boolean) && this.stanceState === 'both' && this.time - this.lastLanding > 0.8;
    this.standWeight.target = restful ? 1 : 0;
    this.standWeight.advance(h);
    this.shiftValue = this.shift.step(h);
  }

  private advanceFeet(h: number): void {
    for (const i of [0, 1] as const) {
      const swing = this.swings[i];
      if (!swing) continue;
      swing.u = Math.min(1, swing.u + h / swing.duration);
      if (swing.kind === 'step') {
        // The landing point follows her root's prediction early in the swing and is settled smoothly by 70% (no late correction).
        const own = swing.own.at(swing.u, this.foothold(i)), follow = swing.own.turning(swing.u) ? 1 : 1 - smooth(0.4, 0.7, swing.u);
        if (follow > 0) {
          const next = this.landing(i, (1 - swing.u) * swing.duration, own);
          swing.to.x += (next.x - swing.to.x) * follow; swing.to.z += (next.z - swing.to.z) * follow;
          swing.to.yaw += wrap(next.yaw - swing.to.yaw) * follow;
        }
      }
      const s = S5(swing.u), foot = this.feet[i];
      // A step lifts the foot before it travels and finishes travelling before it is put down (lift, carry, place): the toe
      // leaves and meets the floor straight up and down, never skimming it. Each part is an S5, so the path stays C².
      const across = swing.kind === 'step' ? S5(clamp((swing.u - STEP_LIFT_FIRST) / (STEP_PLACE_FROM - STEP_LIFT_FIRST), 0, 1)) : s;
      foot.x = swing.from.x + (swing.to.x - swing.from.x) * across;
      foot.z = swing.from.z + (swing.to.z - swing.from.z) * across;
      foot.yaw = swing.from.yaw + wrap(swing.to.yaw - swing.from.yaw) * across;
      // A step leaves from wherever the foot was (heel up or not) and lands flat; the lift's bump has zero speed at both ends.
      foot.lift = swing.from.lift + (swing.to.lift - swing.from.lift) * s
        + (swing.kind === 'step' ? 64 * swing.clearance * swing.u ** 3 * (1 - swing.u) ** 3 : 0);
      foot.pitch = swing.from.pitch * (1 - s);
      const flat = { x: foot.x, z: foot.z }; if (swing.soft) looseFoot(this.body, i, foot, this.loose[i].value * s);
      if (swing.u >= 1) {
        this.swings[i] = null;
        if (swing.kind === 'raise') { foot.phase = 'raised'; this.enter('holding'); }
        else {
          foot.phase = 'planted'; if (!swing.soft) { foot.lift = 0; foot.pitch = 0; this.looseAt[i] = this.time; } this.lastLanding = this.time; this.landedAt[i] = this.time;
          this.anchors[i] = { ...flat, yaw: foot.yaw };
          if (swing.kind === 'lower') this.enter('both');
        }
      }
    }
  }

  /** I-292: foot i's own spot while she stands (none while she goes somewhere): bounded, off its place under her. */
  private foothold(i: 0 | 1): Foothold | null {
    const f = this.hopState ? null : this.travel ? this.back.spot(i) : this.knobs.footholds?.[i], m = FOOTHOLD_MAX_M;
    return f ? { x: clamp(f.x, -m, m), z: clamp(f.z, -m, m), yaw: clamp(f.yaw, -FOOTHOLD_MAX_YAW, FOOTHOLD_MAX_YAW) } : null;
  }
  /** Where foot `i` should land if it lands `remaining` seconds from now. */
  private landing(i: 0 | 1, remaining: number, own = this.foothold(i)): { x: number; z: number; yaw: number } {
    const v = { x: this.vx.value, z: this.vz.value };
    const point = landingPoint({ root: this.root, v, heading: this.heading, remaining, leadS: LEAD * this.stepM / Math.max(0.3, this.stride.pace(Math.hypot(v.x, v.z))),
      reach: this.reach(), other: this.feet[1 - i], side: i === 0 ? 1 : -1, home: (x, z, yaw, forward) => this.homeWorld(i, x, z, yaw, forward, own),
      stop: stopAhead(this.root, v, this.goal, { x: this.vx.coast(), z: this.vz.coast() }), arriving: !this.travel });
    return own ? { ...point, yaw: point.yaw + own.yaw } : point;
  }

  /** How far from the point under her hips a foot can be placed at the walking crouch (m). */
  private reach(): number {
    const drop = this.body.hipHeight - this.body.ankleHeight - this.walkCrouch();
    return Math.sqrt(Math.max(0.01, (0.985 * this.body.legLength) ** 2 - drop * drop));
  }
  private walkCrouch(): number {
    const L = this.body.legLength, reachNeeded = (LEAD + 0.05) * this.stepM;
    const height = this.body.hipHeight - this.body.ankleHeight;
    return Math.max(STAND_CROUCH_M, height - Math.sqrt(Math.max(0, (0.985 * L) ** 2 - reachNeeded * reachNeeded))) + this.back.knees;
  }

  private maybeStep(): void {
    if (this.hopState || this.stanceState !== 'both' || this.swings.some(Boolean) || this.time - this.lastLanding < MIN_DOUBLE_SUPPORT_S) return;
    const step = chooseStep({ root: this.root, goal: this.goal, travel: this.travel, vx: this.vx, vz: this.vz, heading: this.heading, stride: this.stride,
      knobs: this.knobs, stepM: this.stepM, back: this.back, landedAt: this.landedAt, time: this.time, lastLanding: this.lastLanding, anchors: this.anchors, feet: this.feet, reach: () => this.reach(),
      foothold: i => this.foothold(i), homeWorld: (i, x, z, yaw) => this.homeWorld(i, x, z, yaw), landing: (i, remaining) => this.landing(i, remaining) });
    if (!step) return;
    const { foot: best, target, duration, clearance, soft } = step, foot = this.feet[best];
    this.lift(best); this.back.took(best);
    this.swings[best] = { kind: 'step', from: { x: foot.x, z: foot.z, yaw: foot.yaw, lift: foot.lift, pitch: foot.pitch }, to: { ...target, lift: 0 }, own: new FootholdAim(this.foothold(best)), u: 0, duration, clearance, ...(soft ? { soft } : {}) };
    if (!soft) this.steps++; // a soft step keeps her standing contact as it is (figure.ts starts the sole support with her first walking step)
  }

  private lift(i: 0 | 1): void { this.feet[i].phase = 'swing'; this.anchors[i] = null; }

  private advanceHop(h: number): void {
    const hop = this.hopState;
    if (!hop) return;
    const { touchedDown, done } = advanceHop(hop, h, this.feet, this.anchors);
    if (touchedDown) this.lastLanding = this.time;
    if (done) { this.hopState = null; this.hopsLanded++; }
  }

  /** Heel-off and tiptoe on the planted feet (./gait-heels). */
  private rollPlantedFeet(): void {
    const heading = this.heading.value, hop = this.hopState;
    rollPlantedFeet({ body: this.body, heading, vx: this.vx.value, vz: this.vz.value,
      hopLift: hop && hop.phase !== 'flight' && hop.y > 0 ? hop.y : 0, hopping: !!hop, anchors: this.anchors, feet: this.feet,
      hip: i => this.homeWorld(i, this.root.x, this.root.z, heading, 0), time: this.time, landedAt: this.landedAt,
      walkWeight: this.walkWeight.value, tiptoe: this.tiptoe.value, tiptoeLift: this.tiptoeLift, loose: [this.loose[0].value, this.loose[1].value], looseAt: this.looseAt });
  }

  private enter(state: StanceState): void { this.stanceState = state; this.stateSince = this.time; }

  private updateStance(): void {
    if (this.hopState) return; // both feet, until the hop has landed
    const want: Stance = this.wantsTravel() ? 'both' : this.request;
    const age = this.time - this.stateSince;
    switch (this.stanceState) {
      case 'both':
        if (want !== 'both' && !this.swings.some(Boolean) && !this.travel && Math.hypot(this.vx.value, this.vz.value) < 0.02) {
          this.support = want === 'left' ? 0 : 1;
          this.correction.lateral = this.correction.forward = 0;
          this.enter('shifting');
        }
        break;
      case 'shifting': {
        if (want === 'both' || (want === 'left' ? 0 : 1) !== this.support) { this.enter('both'); break; }
        const margin = this.singleMargin();
        const ready = margin !== null ? margin >= SINGLE_MARGIN_M && Math.abs(this.pelvisSprings.lateral.velocity.v) < 0.03
          : !this.pelvisSprings.lateral.moving(2e-3);
        if (age >= SHIFT_MIN_S && (ready || age > SHIFT_TIMEOUT_S)) this.raise();
        break;
      }
      case 'holding':
        if (want !== (this.support === 0 ? 'left' : 'right')) this.lower();
        break;
      default: break; // lifting / lowering finish in advanceFeet
    }
  }

  /** COM margin over the support foot alone (m), or null without a measured COM. */
  private singleMargin(): number | null {
    if (!this.com) return null;
    const foot = this.anchors[this.support] ?? this.feet[this.support];
    return supportMargin(this.com, convexHull(footPatch(foot, foot.yaw, this.body.foot)));
  }

  private raise(): void {
    const free = (1 - this.support) as 0 | 1, foot = this.feet[free], heading = this.heading.value;
    const toward = this.homeWorld(free, this.root.x, this.root.z, heading);
    const support = this.feet[this.support];
    // A little in toward the support foot and forward: the raised foot hangs under her, not out to the side.
    const inX = (support.x - toward.x) * 0.15 + Math.sin(heading) * 0.03, inZ = (support.z - toward.z) * 0.15 + Math.cos(heading) * 0.03;
    this.lift(free);
    this.swings[free] = { kind: 'raise', from: { x: foot.x, z: foot.z, yaw: foot.yaw, lift: foot.lift, pitch: foot.pitch }, to: { x: toward.x + inX, z: toward.z + inZ, yaw: heading, lift: RAISE_M }, own: new FootholdAim(null), u: 0, duration: RAISE_S, clearance: 0 };
    this.enter('lifting');
  }

  private lower(): void {
    const free = (1 - this.support) as 0 | 1, foot = this.feet[free], heading = this.heading.value;
    const home = this.homeWorld(free, this.root.x, this.root.z, heading);
    this.lift(free);
    this.swings[free] = { kind: 'lower', from: { x: foot.x, z: foot.z, yaw: foot.yaw, lift: foot.lift, pitch: foot.pitch }, to: { x: home.x, z: home.z, yaw: heading, lift: 0 }, own: new FootholdAim(null), u: 0, duration: LOWER_S, clearance: 0 };
    this.enter('lowering');
  }

  private updatePelvis(h: number): void {
    const local = [0, 1].map(i => this.toLocal(this.feet[i].x, this.feet[i].z)) as [Point2, Point2];
    const homeForward = (this.body.home[0].z + this.body.home[1].z) / 2;
    const mid = { x: (local[0].x + local[1].x) / 2, z: (local[0].z + local[1].z) / 2 - homeForward };
    const walk = this.walkWeight.value, crouch = STAND_CROUCH_M + (this.walkCrouch() - STAND_CROUCH_M) * walk;
    let lateral = mid.x, vertical = -crouch - this.back.bob(BOB_M) * 0.5 * walk, forward = 0, rest: number | null = null;
    // Her weight stays over the support foot until the other foot is down again (then the hips come back between her feet).
    const single = this.stanceState === 'shifting' || this.stanceState === 'lifting' || this.stanceState === 'holding' || this.stanceState === 'lowering';
    if (single) {
      const s = local[this.support];
      // Over the support foot, corrected by the measured COM (slowly; bounded).
      if (this.com) {
        const comLocal = this.toLocal(this.com.x, this.com.z), foot = this.anchors[this.support] ?? this.feet[this.support];
        const center = this.toLocal(...centerOf(foot, this.body.foot));
        this.correction.lateral = clamp(this.correction.lateral + COM_GAIN * (center.x - comLocal.x) * h, -COM_LIMIT_M, COM_LIMIT_M);
        this.correction.forward = clamp(this.correction.forward + COM_GAIN * (center.z - comLocal.z) * h, -COM_LIMIT_M, COM_LIMIT_M);
      }
      lateral = s.x * 0.92 + this.correction.lateral;
      forward = this.correction.forward;
      vertical = -STAND_CROUCH_M - 0.012;
      if (this.stanceState === 'holding') {
        const margin = this.singleMargin() ?? SINGLE_MARGIN_M;
        lateral += Math.min(0.006, Math.max(0, margin) * 0.3) * this.shiftValue;
      }
    } else {
      const swinging = ([0, 1] as const).find(i => this.swings[i]?.kind === 'step');
      if (swinging !== undefined && !this.swings[swinging]!.soft) { // a soft step: her stance has already put her weight over the other foot
        const u = this.swings[swinging]!.u, support = local[1 - swinging];
        lateral = mid.x + (support.x - mid.x) * this.back.over(SWAY) * Math.sin(Math.PI * u);
        vertical += this.back.bob(BOB_M) * Math.sin(Math.PI * u) * walk;
      }
      const shift = WEIGHT_SHIFT_M * this.shiftValue * this.standWeight.value * (this.knobs.standShift ?? 1);
      lateral += shift; rest = mid.x + shift;
      this.correction.lateral *= 1 - Math.min(1, h * 2); this.correction.forward *= 1 - Math.min(1, h * 2);
    }
    const p = this.pelvisSprings;
    if (this.tiptoe.value > 0) vertical += this.tiptoeLift; // on her toes: the hips rise with the ankles
    this.restLateral = rest ?? lateral; this.restForward = forward;
    p.lateral.target = lateral; p.vertical.target = vertical; p.forward.target = forward;
    p.lateral.advance(h); p.vertical.advance(h); p.forward.advance(h);
  }

  // ---- frames ------------------------------------------------------------------------------------------------------------------
  /** Foot i's home in the world for a root at (x, z) facing `heading`; `forward` overrides the home's forward offset (0: the hip). */
  private homeWorld(i: 0 | 1, x: number, z: number, heading: number, under?: number, spot = this.foothold(i)): Point2 {
    const own = under === undefined ? spot : null, forward = under ?? this.body.home[i].z + (own?.z ?? 0), across = this.body.home[i].x + (own?.x ?? 0);
    return { x: x + across * Math.cos(heading) + forward * Math.sin(heading), z: z - across * Math.sin(heading) + forward * Math.cos(heading) };
  }
  /** World floor point → root-local (x toward her left, z forward). */
  private toLocal(x: number, z: number): Point2 {
    const dx = x - this.root.x, dz = z - this.root.z, c = Math.cos(this.heading.value), s = Math.sin(this.heading.value);
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }
}

/** The middle of a foot's patch (world). */
function centerOf(foot: { x: number; z: number; yaw: number }, size: FootSize): [number, number] {
  const c = polygonCenter(footPatch(foot, foot.yaw, size));
  return [c.x, c.z];
}
