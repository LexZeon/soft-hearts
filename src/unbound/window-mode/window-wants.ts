/**
 * 吃醋和好奇的样子 on the stage (I-312; shared/behaviors/wants-you/): while her mood view carries her wish, her face, head, shoulders, upper body, hips,
 * eyes, a cheek and her two hands (still together) say it, in her own mix of ways, one thing after another (beats.ts); without it nothing here touches the frame. Goals only, each eased here first (critically
 * damped, exact for any step), on top of whatever motion plays: it adds, it never plays or changes a file. It comes toward you and goes along
 * with a hand on her; her words, an expression, a hurt (window-hurt.ts goes first) and sleep have her before it. One place for the small
 * window and full screen. Pure: no DOM, no three.js.
 */
import { easedPose, fitWants, hurtShowing, keepTowardYou, overHerTurn, restingWants, WANTS_CHANNELS, WANTS_CURVE as C, WANTS_LOOK as K, WANTS_TRUNK as B, WantsBeats, wantsDrive, wantsPose, wantsShowing, type WantsBeat,
  type MoodView, type WantsChannel, type WantsDrive, type WantsMoment, type WantsPose, type WantsView } from '../../../shared/mood';
import { WANTS_KNOBS } from '../../../shared/foundation/mood-wants';
import type { MorphSlot } from '../../../shared/actions';
import type { Worn } from '../../stage';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face-types';
import { MOTION_GROUPS, substeps } from '../dynamics';
import { EyesAgainstPosture } from '../eyes-against';
import { withinRoom, type HipRoom } from '../her/leg-room';
import { add, ease, type HurtGates } from './window-hurt';

export interface WantsGates extends HurtGates {
  /** You are in danger (window-worried.ts has her): she turns back to you at once, quicker than she lets go of it otherwise. */
  worried?: boolean;
  /** Whoever you had your hand on, or who stands nearest beside her: where, from facing you (rad, her left +); null or absent: nobody. */
  there?: number | null;
  /** Which leg has her weight as she stands (1: her left, −1: her right, 0 or absent: neither): her hips go further that way, not across. */
  leg?: number;
  /** How far her stance has her hips tilted already (rad, roll). */
  hipTilt?: number;
  /** How far her hips may go before the leg that has her leans (her/leg-room.ts; null: not at all, nobody holds her feet; absent: not measured), and what her stance asks of them already (m). */
  hipRoom?: HipRoom | null; hipsAsked?: number;
  /** What she wears that stands in her way (src/stage/worn.ts); absent: nothing. */
  worn?: Worn;
  /** She walks, or one of her own clips plays: her hips and shoulders are that one's. */
  walking?: boolean;
  /** Her height (m). */
  heightM?: number;
}
const EYES: ReadonlySet<WantsChannel> = new Set(['eyeYaw', 'eyePitch', 'atUser', 'recenter']);
const CHEEK: ReadonlySet<WantsChannel> = new Set(['pout', 'aside', 'puff', 'knit', 'worry', 'narrow', 'browUp', 'wide', 'open', 'lids', 'smile', 'blush', 'hush']);
/** Her hands' and hips' share stays with whoever walks her or holds her arms. */
const LIMBS = ['trunk', 'curve', 'hipForward', 'shouldersUp', 'shouldersForward', 'pairSide', 'pairUp', 'pairOut', 'pairTip', 'hold'] as const;
const HEAD: ReadonlySet<WantsChannel> = new Set(['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw']);
const MOTION_GROUPS_OF_HEAD = { torso: MOTION_GROUPS.chest, neck: MOTION_GROUPS.neck, head: MOTION_GROUPS.head }, ALL_BONES = { torso: true, neck: true, head: true };
const TURNS: ReadonlySet<WantsChannel> = new Set(['yaw', 'neckYaw', 'torsoYaw']);
const still = (): WantsPose => ({ ...restingWants(), atUser: 0, recenter: 0 });

/** What is left of a full cheek as her face turns from you (rad): from the side the soft cheek stands out past her lips, a duck's bill (2026-12-26 review). */
export function cheekSeen(facing: number | null | undefined): number {
  if (typeof facing !== 'number' || !Number.isFinite(facing)) return 1;
  const t = Math.min(1, Math.max(0, (Math.abs(facing) - 0.3) / 0.5)); return 1 - t * t * (3 - 2 * t);
}

/** The side somebody is on (1: her left, −1: her right); 0: nobody, or right in front of her. */
const besideHer = (gates: Pick<WantsGates, 'there'>): -1 | 0 | 1 => typeof gates.there === 'number' && Math.abs(gates.there) > 0.05 ? (gates.there > 0 ? 1 : -1) : 0;

export class WindowWants {
  private now: WantsPose = restingWants();
  private speed: WantsPose = still();
  private weight = 0; private weightSpeed = 0;
  /** How much of her standing is this look's (0..1, eased): as much is held to her feet (her/leg-room.ts). */
  private stands = 0; private standsSpeed = 0;
  private live = false;
  private since: number | null = null; private kind: WantsView['kind'] = 'jealous';
  private age = 0; private easedAge = -1;
  /** Which way she goes with it, and where she is on her way there (her weight went over to her other leg). */
  private side: 1 | -1 = 1; private sideNow = 1; private sideSpeed = 0;
  /** Which way her face goes: to whoever is beside her, else her side. */
  private turnNow = 1; private turnSpeed = 0;
  /** Somebody is beside her and no leg of hers is the one she stands on (0..1, eased). */
  private crowd = 0; private crowdSpeed = 0;
  /** Which arm she holds, and for how long: her weight may go over just after she took it, and to let go at once and take the other one was a fidget (seen in the film, 2026-12-27). */
  private grip = { arm: 1 as 1 | -1, now: 1, speed: 0, age: 0, on: false };
  private around: number | null = null;
  private drive: WantsDrive | null = null;
  private readonly beats = new WantsBeats(); private said: number | undefined;
  private blink = 0; private heldBy = '';
  /** Her turn, as her bones follow it (intent-layer.ts). */
  private bones = new EyesAgainstPosture(MOTION_GROUPS_OF_HEAD, ALL_BONES);

  /** What it plays now, and which of the gates holds it back (diagnostics, tests, the pictures). */
  get state(): { kind: WantsView['kind']; weight: number; beat: WantsBeat | null; drive: WantsDrive; eased: boolean; held: string } | null {
    return this.live && this.drive ? { kind: this.kind, weight: this.weight, beat: this.easedAge >= 0 ? null : this.beats.now, drive: this.drive, eased: this.easedAge >= 0, held: this.heldBy } : null;
  }
  get active(): boolean { return this.live; }
  /** How far her bones have turned her face from you by this now (rad, her left +). */
  get aside(): number { return this.live ? this.now.yaw + this.now.neckYaw + this.now.torsoYaw - this.bones.lag().yaw : 0; }
  /** The warmth in her cheeks with it, as her card has it (0..1), for the follower every blush of hers goes through (window-face.ts). */
  blushFor(view: MoodView | null): number { const card = view?.parameters.blush; return this.live && card?.enabled ? Math.max(0, this.now.blush) * Math.min(1.3, card.intensity / 35) : 0; }
  reset(): void {
    this.now = restingWants(); this.speed = still(); this.weight = this.weightSpeed = this.stands = this.standsSpeed = 0; this.live = false; this.since = null; this.drive = null; this.around = null; this.age = 0; this.easedAge = -1;
    this.blink = 0; this.said = undefined;
  }

  /** One frame laid on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, view: MoodView | null, gates: WantsGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const wants = hurtShowing(view) ? null : wantsShowing(view); // hurt: that one has her, whole
    if (!wants && !this.live) return;
    if (!rig) { this.reset(); return; }
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    let goal: WantsPose = restingWants(); this.blink = 0;
    if (wants && view) {
      if (!this.live || this.since !== wants.since || this.kind !== wants.kind) {
        this.live = true; this.since = wants.since; this.kind = wants.kind; this.age = 0; this.easedAge = -1; this.said = wants.said;
        this.side = gates.leg ? (gates.leg > 0 ? 1 : -1) : besideHer(gates) || (Math.floor(wants.since / 1000) % 2 ? 1 : -1);
        this.sideNow = this.side; this.sideSpeed = 0; this.turnNow = besideHer(gates) || this.side; this.turnSpeed = 0; this.crowd = besideHer(gates) && !gates.leg ? 1 : 0; this.crowdSpeed = 0; this.grip = { arm: this.side, now: this.side, speed: 0, age: 0, on: false }; this.beats.start(wants.kind, true);
      } else if (wants.said !== this.said) { this.said = wants.said; if (this.beats.now === 'low') this.beats.start(wants.kind, false); }
      this.age += step; this.heldBy = (['adjusting', 'headPicked', 'facePicked', 'touched', 'showing', 'speaking', 'walking'] as const).filter(gate => gates[gate]).join(' ');
      this.follow(step, gates);
      const drive = this.drive = wantsDrive(view, wants), y = gates.touched ? K.yields.touched : gates.showing ? K.yields.shown : gates.speaking ? K.yields.speaking : K.yields.none;
      if (wants.eased === undefined) this.beats.frame(step, drive.speed, drive.every, !gates.adjusting && !gates.touched && !gates.showing, drive.few);
      const moment: WantsMoment = { drive, side: this.sideNow, turn: this.turnNow, beat: this.beats.now, t: this.beats.t, s: this.beats.s, age: this.age, there: gates.there ?? null, eyes: gates.eyes,
        body: gates.adjusting || gates.headPicked ? 0 : y.body, face: gates.facePicked ? 0 : y.face, away: gates.adjusting ? 0 : y.away };
      if (wants.eased !== undefined) { // played from the frame it is first seen on, whatever the view's own age says
        this.easedAge = this.easedAge < 0 ? 0 : this.easedAge + step;
        const eased = easedPose(moment, this.easedAge, (WANTS_KNOBS.easedMs - wants.eased) / 1000); this.blink = eased.blink; goal = eased;
      } else { this.easedAge = -1; const pose = wantsPose(wants.kind, moment); this.blink = pose.blink; goal = pose; }
      if (typeof gates.facing === 'number' && Math.abs(gates.facing) < 2) {
        const now = gates.facing - this.now.yaw - this.now.neckYaw - this.now.torsoYaw;
        this.around = this.around === null ? now : this.around + (now - this.around) * (1 - Math.exp(-K.settle * step));
        keepTowardYou(goal, this.around);
      }
      if (gates.walking) { for (const c of LIMBS) goal[c] = 0; goal.torsoYaw *= 0.3; }
    }
    goal.hold = (this.grip.on = goal.hold > (this.grip.on ? gates.touched ? 0.01 : K.grips.off : K.grips.on)) ? 1 : 0; // your hand on her does not loosen it, being made up with does. A hand has hold of an arm or it has not: seven tenths of the way it lay inside the sleeve
    const pace = this.drive?.speed ?? 1;
    const omega = (c: WantsChannel): number => EYES.has(c) ? K.omega.eyes : (CHEEK.has(c) ? gates.touched && c !== 'puff' && c !== 'pout' ? K.omega.touchedFace : wants?.eased !== undefined && c !== 'smile' ? K.omega.cheek : K.omega.face : gates.worried && TURNS.has(c) ? K.omega.toYou : HEAD.has(c) ? K.omega.head : K.omega.body) * pace;
    for (const c of WANTS_CHANNELS) [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega(c), step);
    [this.weight, this.weightSpeed] = ease(this.weight, this.weightSpeed, wants ? 1 : 0, K.omega.body, step);
    [this.stands, this.standsSpeed] = ease(this.stands, this.standsSpeed, wants && !gates.walking && !gates.adjusting ? 1 : 0, K.omega.body, step);
    if (!wants && this.weight < 1e-3 && this.stands < 1e-3 && WANTS_CHANNELS.every(c => Math.abs(this.now[c] - goal[c]) < 1e-3)) { this.reset(); return; }
    const p = this.now; this.bones.set({ torso: { pitch: p.torsoPitch, yaw: p.torsoYaw, roll: 0 }, neck: { pitch: p.neckPitch, yaw: p.neckYaw, roll: 0 }, head: { pitch: p.pitch, yaw: p.yaw, roll: 0 } });
    const { count, h } = substeps(step); for (let n = 0; n < count; n++) this.bones.advance(h);
    this.lay(frame, rig, gates, yieldMouth);
  }

  /**
   * Her weight went over to her other leg (it does, about every quarter of a minute), or the first frame did not know yet which one it is on: she goes with it.
   * Hips to one side and her upper body over the other is a bow; against the leg she stands on, the two cancel, and all of it is one bend at her waist, a
   * fall (Gene, 25° of shoulder for 10°; both who saw it cold said so, 2026-12-27). Somebody beside her has her face, not her weight: bent toward them over
   * the wrong leg, her head was 5 cm past her foot again (2026-12-27).
   */
  private follow(step: number, gates: WantsGates): void {
    const leg = Math.sign(gates.leg ?? 0) as -1 | 0 | 1;
    const beside = besideHer(gates), settling = this.age < K.sideSettles;
    if (leg && leg !== this.side) { this.side = leg; if (settling) { this.sideNow = leg; this.sideSpeed = 0; if (!beside) { this.turnNow = leg; this.turnSpeed = 0; } } }
    const g = this.grip; g.age += step; if (g.arm !== this.side && (g.age > K.gripStays || this.age < K.gripSettles)) { g.arm = this.side; g.age = 0; }
    [g.now, g.speed] = ease(g.now, g.speed, g.arm, K.omega.grip, step);
    [this.sideNow, this.sideSpeed] = ease(this.sideNow, this.sideSpeed, this.side, K.omega.side, step);
    [this.turnNow, this.turnSpeed] = ease(this.turnNow, this.turnSpeed, beside || this.side, K.omega.side, step);
    [this.crowd, this.crowdSpeed] = ease(this.crowd, this.crowdSpeed, beside && !leg ? 1 : 0, K.omega.side, step);
  }

  /** What her eyes take back of the turn her bones carry by now: they come after what is asked of them. */
  private turned(): { yaw: number; pitch: number } {
    const lag = this.bones.lag(), p = this.now;
    return overHerTurn({ ...p, yaw: p.yaw - lag.yaw, pitch: p.pitch - lag.pitch });
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, gates: WantsGates, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const p = this.now, w = Math.min(1, Math.max(0, this.weight)), names = (rig.morphNames ?? []).map(name => name.toLowerCase()), h = gates.heightM ?? 1.6;
    const fit = fitWants(p, { slot: slot => rig.slots[slot] !== undefined, named: list => list.split('|').some(name => names.includes(name.toLowerCase())) });
    const smileLeft = 1 - 0.85 * Math.min(1, Math.max(0, p.hush)); // an idle's smile does not show through it
    for (const slot of ['smileEyes', 'mouthSmile'] as const) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * smileLeft;
    const lids = Math.max(frame.softLids, fit.lids); if (fit.slots.jitome) fit.slots.jitome = Math.max(0.3 * fit.slots.jitome, fit.slots.jitome - K.sleepy * lids);
    yieldMouth(fit.slots, fit.named);
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined)
      frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    for (const [name, value] of Object.entries(fit.named)) if (value > 0) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    frame.softLids = lids;
    if (this.blink > 0) frame.blink = Math.max(frame.blink ?? 0, this.blink);
    frame.head = add(frame.head, p.pitch + fit.head.pitch, p.yaw + fit.head.yaw, p.roll + fit.head.roll);
    frame.neck = add(frame.neck, p.neckPitch, p.neckYaw, 0);
    frame.torso = add(frame.torso, p.torsoPitch, p.torsoYaw, 0);
    const held = gates.hipRoom !== null, curve = held ? p.curve : 0, forth = held ? p.hipForward : 0, gown = gates.worn?.gown ?? 0, trunk = p.trunk * (held ? 1 : C.alone) * (1 - C.gown.trunk * gown) * (1 - (1 - C.beside) * this.crowd); // nobody holds her feet: they would go with her hips, so her upper body says it, and less: it has no hips to stand against
    if (held && gown > 0) frame.hips = add(frame.hips, 0, 0, -C.gown.tilt * gown * this.stands * (gates.hipTilt ?? 0));
    if (Math.abs(curve) + Math.abs(trunk) > 1e-6) { // one leg has her: her hips over it and up, her back bent back over them (window-stance.ts turns them the same way)
      const stood = Math.min(1, Math.max(0, -(gates.hipTilt ?? 0) * Math.sign(curve)) / C.stood); // the same way as this: that much is there already
      frame.hips = add(frame.hips, 0, 0, -C.hipTilt * curve * (1 - C.spare * stood) * (1 - C.gown.tilt * gown)); frame.spine = { waist: add(frame.spine?.waist, 0, 0, B.waist * trunk - C.waistBend * curve), chest: add(frame.spine?.chest, 0, 0, B.chest * trunk + C.chestBend * curve) };
    }
    const out = C.lateral * curve * h, side = gates.hipRoom ? withinRoom(out, gates.hipsAsked ?? 0, gates.hipRoom, this.stands) : out;
    if (Math.abs(side) + Math.abs(forth) > 1e-6) frame.pelvis = { lateral: (frame.pelvis?.lateral ?? 0) + side, forward: (frame.pelvis?.forward ?? 0) + forth * h, vertical: (frame.pelvis?.vertical ?? 0) - C.sink * h * Math.max(0, Math.hypot(Math.max(0, Math.abs(curve) - C.free), 0.05) - 0.05) };
    const carried = gates.hipRoom && gates.leg && !gates.worn?.thighs ? C.heel * this.stands * Math.min(1, Math.abs(curve) / C.whole) * Math.min(1, Math.max(0, (Math.abs(gates.hipTilt ?? 0) / C.stood - 0.35) / 0.3)) : 0; // the other leg hangs loose; down again before her weight comes over to it; under a skirt it would put her knee through it
    frame.heels = carried <= 1e-3 ? [0, 0] : gates.leg! > 0 ? [0, carried] : [carried, 0];
    if (Math.abs(p.shouldersUp) + Math.abs(p.shouldersForward) > 1e-6) frame.shoulders = { up: (frame.shoulders?.up ?? 0) + p.shouldersUp, forward: (frame.shoulders?.forward ?? 0) + p.shouldersForward };
    if (Math.abs(p.pairSide) + Math.abs(p.pairUp) + Math.abs(p.pairOut) + Math.abs(p.pairTip) + Math.abs(p.hold) > 1e-6) { // two wide sleeves raised in front of her close into one ring: such hands stay lower
      const sleeve = gates.worn?.sleeve ?? 0, wide = Math.min(1, Math.max(0, (sleeve - K.wideSleeve.from) / (K.wideSleeve.full - K.wideSleeve.from)));
      // One sleeve as wide crossed over the other arm and her jacket was one band with a hand out of nowhere (seen cold, 2026-12-27): such hands let go and hang. Else the arm over the hip that is out hangs, and covers it.
      frame.handsPair = { side: p.pairSide, up: p.pairUp * (1 - (p.pairUp > 0 ? K.wideSleeve.less * wide : 0)), out: p.pairOut, tip: p.pairTip, hold: wide > K.wideSleeve.hangs ? 0 : -p.hold * this.grip.now, hang: wide > K.wideSleeve.hangs ? p.hold : 0, sleeve, thigh: gates.worn?.thigh ?? 0 };
    }
    const left = 1 - w * (1 - Math.min(1, Math.max(0, p.atUser)));
    const over = gates.eyes ? overHerTurn(p) : { yaw: 0, pitch: 0 };
    frame.gaze = { ...frame.gaze, pull: frame.gaze.pull * left, x: frame.gaze.x * left, y: frame.gaze.y * left, eyeYaw: frame.gaze.eyeYaw + p.eyeYaw + over.yaw, eyePitch: frame.gaze.eyePitch + p.eyePitch + over.pitch, ...(gates.eyes ? { back: { asked: over, shown: this.turned() } } : {}) };
    const usual = frame.gazeRecenter ?? K.usualRecenter; frame.gazeRecenter = usual + w * (p.recenter - usual);
    if (frame.puff && p.puff > 0.001) frame.puff = { ...frame.puff, pout: Math.max(frame.puff.pout, Math.min(1, p.puff) * cheekSeen(gates.facing)), lean: Math.min(1, Math.max(-1, p.aside * 2)) * K.oneCheek, poutStay: Math.max(frame.puff.poutStay ?? 0, 0.6) };
  }
}
