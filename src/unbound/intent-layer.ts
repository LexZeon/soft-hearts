/**
 * Unbound U2, layer 3 for generated motion (docs/claude/2026-11-12-unbound-peek.md): PoseTargets from a generator (layer 2) are
 * goals; this turns them into her body through the dynamics layer's springs (dynamics.ts), "只给目标，不写骨头":
 *
 *  - posture: the head (1.6 Hz), the neck (1.3 Hz), the upper body last (0.85 Hz), from the per-group table (MOTION_GROUPS). Where she
 *    looks (`targets.eyes`) is not applied here: E1 (docs/claude/2026-11-14-eye-head-fix.md) hands it to the figure's eye-head
 *    coordinator (src/stage/eye-head.ts), which splits it between her eyes, head and upper body;
 *  - hips (2.2 Hz) and her toes (the contact owner's own eased spring, gait.ts setTiptoe): her feet stay planted throughout;
 *  - face cues through a soft spring, blinks crisp (a keyframed value, never filtered);
 *  - a tempo retunes the springs from now on (value and velocity kept): brisk for the first notice, a short startle with a little
 *    overshoot when you move the mouse in the middle of it, calm otherwise.
 *
 * U2 E2 (docs/claude/2026-11-14-unbound-night-e2-autonomy.md): the arms. `arms.raise` (0..1, through an eased arms-group spring)
 * blends each arm chain (腕, ひじ, 手首) from the motion's pose toward straight up overhead (a little outward and forward), so the
 * stretch lifts the arms out of whatever the motion has them doing and gives them back the same way.
 *
 * Writes residuals on top of whatever the motion has (bones post-multiplied in their own frame; morphs as max(motion, cue)) and
 * restores them before the mixer's next update, like every residual in figure.ts.
 *
 * I-175 (shared/behaviors/part-mix/mouth.ts, docs/claude/2026-11-22-i175-part-mixer.md): while lip-sync owns the opening (`setMouthTalk`, the
 * mouth's eased weight), every expression's mouth parts are written by their role: a shape (pucker, smile, corners) stays as the base, the
 * opening (vowels, jaw) and closed-mouth shapes (cheek puff) give way. `mouthBase` is this frame's base, read before anything gives way, for
 * the flap's amplitude and vowel. Both Unbound stages write their faces here, so the one rule holds in the window and in full-screen.
 * 2026-12-01 (docs/claude/2026-12-01-pout-talk.md): a pout's う is its round mouth: a share of it stays as the base while she speaks (poutKeep).
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MOTION_GROUPS, RotationSpring, Spring, type SpringSpec } from './dynamics';
import { REST_TARGETS, asksForGaze, type PoseTargets, type Rot, type Tempo } from './motion/generator';
import { figureBone, headBone } from './model/figure-bones';
import { LimbResidual } from './limb-residual'; // motion-model spike round 2: hips and arms (only idle sources ask for them)
import { MORPH_ALIASES, type MorphSlot } from '../../shared/foundation/universal-skeleton'; // direct, not via the actions page: the Unbound window does not take that page (docs/claude/2026-11-16-overhaul-parts-4.md)
import { NO_POUT_FIT, poutFit, type PoutFit } from '../../shared/behaviors/part-mix/pout-fit';
import { CLOSE_MARK, NO_MOUTH_BASE, POUT_NAMED, STARTLED_MARK, mouthBaseOf, mouthRoleOfName, mouthRoleOfSlot, poutKeep, poutOf, poutPart, talkFade } from '../../shared/behaviors/part-mix/mouth';
import { lidShapeShare, lidsUnderCeiling } from '../../shared/behaviors/part-mix/lids-head';
import { restingLids, type HeldLids } from '../../shared/behaviors/part-mix/held-lids';
import { LIDS_BACK, NO_LIDS, laidOverEyes } from '../../shared/behaviors/part-mix/smile-eyes';
import { faceGeometryOf, type FacePoints } from './model/face-geometry'; // I-280: a VRM's face is registered by its standard body
import { BLINK_MORPH_NAMES } from './model/lid-closing'; // I-281: the load-time lid closing finds the same blink
import { ANY_ROUND_MOUTH, type MouthBase, type MouthRole, type RoundMouth } from '../../shared/behaviors/part-mix/interface';
import { tunedSpring } from '../../shared/behaviors/performance/mood'; // 表演层: her mood tunes the calm springs (PoseTargets.tune)
import { EyesAgainstPosture, postureBones, type Lag } from './eyes-against'; // the posture her look was measured against, as her bones carry it

/** Showcase expression slots (docs/claude/2026-11-14-lapwing-showcase.md): one eased spring each; the performer shapes onsets itself. */
const SLOT_SPRING: SpringSpec = { hz: 3, eased: true };

const FACE_SPRING: SpringSpec = { hz: 2.5, zeta: 1 };
/** Per tempo, per group: [hz, zeta]. Calm is the table's own. Exported for whoever needs to predict where a group will be (eyes-against.ts follows the same springs inside this layer). */
export const TEMPO: Readonly<Record<Tempo, { torso: SpringSpec; neck: SpringSpec; head: SpringSpec; pelvis: SpringSpec; face: SpringSpec }>> = {
  calm: { torso: MOTION_GROUPS.chest, neck: MOTION_GROUPS.neck, head: MOTION_GROUPS.head, pelvis: MOTION_GROUPS.pelvis, face: FACE_SPRING },
  brisk: { torso: { hz: 1.2, zeta: 1.05 }, neck: { hz: 1.9, zeta: 1 }, head: { hz: 2.4, zeta: 0.95 }, pelvis: MOTION_GROUPS.pelvis, face: { hz: 4, zeta: 1 } },
  startle: { torso: { hz: 1.6, zeta: 0.85 }, neck: { hz: 2.6, zeta: 0.8 }, head: { hz: 3.2, zeta: 0.72 }, pelvis: { hz: 3, zeta: 0.9 }, face: { hz: 7, zeta: 1 } },
  // E3 (docs/claude/2026-11-14-unbound-night-e3-speech.md): turning to you before she speaks, and the small nod. Only head and neck
  // are quicker (critically damped: no bounce); her upper body stays brisk-slow, so the shoulders come last.
  address: { torso: { hz: 1.2, zeta: 1.05 }, neck: { hz: 3.2, zeta: 1 }, head: { hz: 4, zeta: 1 }, pelvis: MOTION_GROUPS.pelvis, face: { hz: 4, zeta: 1 } },
};

/** 表演层 (I-290 step 1): the calm tempo's springs under her mood (the face's spring and the crisp tempos stay as they are). */
export function tunedTempo(tune: { hz: number; zeta: number }): (typeof TEMPO)['calm'] {
  const motion = { hz: tune.hz, zeta: tune.zeta, amp: 1, lag: 1 }, calm = TEMPO.calm;
  return { torso: tunedSpring(calm.torso, motion), neck: tunedSpring(calm.neck, motion), head: tunedSpring(calm.head, motion), pelvis: tunedSpring(calm.pelvis, motion), face: calm.face };
}

/**
 * The springs for a tempo, and the mood tuning's key ('' none). Only the calm tempo is tuned: brisk, a startle and turning to you keep their
 * own (a startle stays crisp: R-anime 第 4 条, "眨眼、受惊保持脆"). A tuning that is not two finite numbers is ignored.
 */
export function tempoFor(tempo: Tempo, tune: PoseTargets['tune']): { spec: (typeof TEMPO)[Tempo]; key: string } {
  const t = tempo === 'calm' && tune && Number.isFinite(tune.hz) && Number.isFinite(tune.zeta) ? tune : null;
  return t ? { spec: tunedTempo(t), key: `${t.hz.toFixed(3)}|${t.zeta.toFixed(3)}` } : { spec: TEMPO[tempo], key: '' };
}

/** Morph names per cue, first found wins (the model's own; missing ones are skipped). Weight = how much of the morph a full cue uses. */
const FACE_MORPHS: Record<'blink' | 'curious' | 'smile' | 'smileBrow' | 'startle', { names: readonly string[]; weight: number }> = {
  blink: { names: BLINK_MORPH_NAMES, weight: 1 },
  curious: { names: ['eyeWide', '見開き', 'びっくり'], weight: 0.35 },
  smile: { names: ['mouthSmile', 'にっこり口(総', '口わらい', 'にやり', 'smile', 'Smile'], weight: 0.6 },
  smileBrow: { names: ['にこり'], weight: 0.4 },
  startle: { names: ['びっくり', 'eyeWide', '見開き', '驚き'], weight: 0.7 },
};

const IDENTITY = new Quaternion();
/** Exact names first, then the standard part they stand for (I-152 step 2, model/figure-bones.ts). */
const find = (mesh: SkinnedMesh, names: readonly string[]) => figureBone(mesh, names);

export class IntentLayer {
  private readonly torso = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  private readonly neckSpring = new RotationSpring({ ...MOTION_GROUPS.neck, eased: true });
  private readonly headSpring = new RotationSpring({ ...MOTION_GROUPS.head, eased: true });
  private readonly pelvisSprings = { lateral: new Spring(MOTION_GROUPS.pelvis), forward: new Spring(MOTION_GROUPS.pelvis), vertical: new Spring(MOTION_GROUPS.pelvis) };
  private readonly faceSprings = { curious: new Spring(FACE_SPRING), smile: new Spring(FACE_SPRING), startle: new Spring(FACE_SPRING) };
  private readonly breathSpring = new Spring({ hz: 0.6 }, 1);
  /** Showcase: expression slot → its spring (made on first use) and the slot's morph (by the universal aliases, or as the page says). */
  private readonly slotSprings = new Map<MorphSlot, Spring>();
  private slotMorphs: Partial<Record<MorphSlot, number>> | null = null;
  private readonly namedSprings = new Map<string, Spring>();
  private readonly armRaise = new Spring({ ...MOTION_GROUPS.arms, eased: true }, 0);
  /** Each arm chain and the upper arm's overhead rotation (its rest direction turned to up, in its parent's frame). */
  private readonly armChains: { arm: Bone; elbow: Bone | null; wrist: Bone | null; up: Quaternion }[] = [];
  private readonly limbs: LimbResidual;
  private readonly against: EyesAgainstPosture;
  private targets: PoseTargets = { ...REST_TARGETS };
  private tempo: Tempo = 'calm';
  /** 表演层: the mood tuning applied with the calm tempo ('' none: the table's own). */
  private tuneKey = '';
  private readonly upper: Bone | null; private readonly upper2: Bone | null;
  private readonly neck: Bone | null; private readonly head: Bone | null;
  private readonly morphs: Record<keyof typeof FACE_MORPHS, { index: number; weight: number } | null>;
  private readonly savedMorphs = new Map<number, number>();
  private readonly q = new Quaternion();
  /** I-175: how much lip-sync owns the opening now (0..1, eased by the mouth), each named shape's mouth role, and this frame's base. */
  private mouthTalk = 0;
  private roundMouth: RoundMouth = ANY_ROUND_MOUTH;
  private readonly namedRoles = new Map<string, MouthRole | null>();
  private base: MouthBase = NO_MOUTH_BASE;

  constructor(private readonly mesh: SkinnedMesh) {
    this.upper = find(mesh, ['上半身', 'spine', 'Spine']);
    this.upper2 = find(mesh, ['上半身2', 'chest', 'Chest']);
    this.neck = find(mesh, ['首', 'neck', 'Neck']);
    this.head = headBone(mesh);
    this.against = new EyesAgainstPosture(TEMPO.calm, postureBones({ head: this.head, upper: this.upper, upper2: this.upper2, neck: this.neck })); // the eyes' part of the posture: the same springs, the bones that show them
    for (const side of ['左', '右'] as const) {
      const arm = find(mesh, [`${side}腕`]), elbow = find(mesh, [`${side}ひじ`]), wrist = find(mesh, [`${side}手首`]);
      if (!arm || !elbow || elbow.position.lengthSq() < 1e-12) continue;
      // Bones rest at identity: the elbow's offset is the upper arm's direction in its parent's frame. Overhead: up, 18° out, 7° forward.
      const rest = elbow.position.clone().normalize(), out = Math.sign(rest.x) || (side === '左' ? 1 : -1);
      const up = new Vector3(out * Math.sin(18 * Math.PI / 180), Math.cos(18 * Math.PI / 180), Math.sin(7 * Math.PI / 180)).normalize();
      this.armChains.push({ arm, elbow, wrist, up: new Quaternion().setFromUnitVectors(rest, up) });
    }
    this.limbs = new LimbResidual(mesh);
    const dictionary = mesh.morphTargetDictionary ?? {};
    const pick = (names: readonly string[], weight: number) => { const name = names.find(n => dictionary[n] !== undefined); return name ? { index: dictionary[name], weight } : null; };
    this.morphs = Object.fromEntries(Object.entries(FACE_MORPHS).map(([cue, spec]) => [cue, pick(spec.names, spec.weight)])) as IntentLayer['morphs'];
  }

  /** The bones it can move (for the developer view / tests). */
  get breath(): number { return this.breathSpring.value; }
  get tiptoe(): number { return this.targets.tiptoe; }
  /** The arms' raise as realized now (0..1). */
  get armsRaised(): number { return this.armRaise.value; }
  get hasArms(): boolean { return this.armChains.length === 2; }
  get pelvis(): { lateral: number; forward: number; vertical: number } {
    return { lateral: this.pelvisSprings.lateral.value, forward: this.pelvisSprings.forward.value, vertical: this.pelvisSprings.vertical.value };
  }
  /** True when every residual is exactly at rest at zero (the layer writes nothing). */
  get idle(): boolean {
    const springs = [...Object.values(this.pelvisSprings), ...Object.values(this.faceSprings)];
    return this.torso.idle && this.neckSpring.idle && this.headSpring.idle && this.targets.blink === 0
      && this.armRaise.value === 0 && this.armRaise.target === 0
      && springs.every(s => s.value === 0 && s.target === 0 && s.velocity.v === 0) && [...this.slotSprings.values()].every(s => s.value === 0 && s.target === 0) && this.limbs.idle;
  }

  /** Her body is back upright and on her heels (within a hair): what "settled" means for the director. Eyes and face may still move. */
  get settled(): boolean {
    const small = (v: { x: number; y: number; z: number }) => Math.abs(v.x) < 2e-3 && Math.abs(v.y) < 2e-3 && Math.abs(v.z) < 2e-3;
    const p = this.pelvis;
    return small(this.torso.value) && small(this.neckSpring.value) && small(this.headSpring.value) && small({ x: p.lateral, y: p.vertical, z: p.forward }) && this.targets.tiptoe < 1e-3
      && Math.abs(this.armRaise.value) < 2e-3 && this.armRaise.target === 0;
  }
  /** The only input: the generator's targets for this frame. */
  set(targets: PoseTargets): void {
    this.targets = targets;
    const tempo = tempoFor(targets.tempo, targets.tune);
    if (targets.tempo !== this.tempo || tempo.key !== this.tuneKey) { this.tempo = targets.tempo; this.tuneKey = tempo.key; this.retune(tempo.spec); }
    const rot = (spring: RotationSpring, r: Rot) => spring.target(r.pitch, r.yaw, -r.roll);
    rot(this.torso, targets.torso); rot(this.neckSpring, targets.neck); rot(this.headSpring, targets.head);
    this.against.set(targets.eyesAgainst, targets.eyesUnder, asksForGaze(targets)); // c601 #1: the idle under her is held against as far as a look is
    this.pelvisSprings.lateral.target = targets.pelvis.lateral; this.pelvisSprings.forward.target = targets.pelvis.forward; this.pelvisSprings.vertical.target = targets.pelvis.vertical;
    this.faceSprings.curious.target = targets.face.curious; this.faceSprings.smile.target = targets.face.smile; this.faceSprings.startle.target = targets.face.startle;
    this.breathSpring.target = Math.min(1.4, Math.max(0, targets.breath));
    this.limbs.set(targets);
    const raise = targets.arms?.raise;
    this.armRaise.target = raise !== undefined && Number.isFinite(raise) ? Math.min(1, Math.max(0, raise)) : 0;
    // Showcase expression slots: a slot not named this frame eases back to 0.
    const expr = targets.expr;
    for (const spring of this.slotSprings.values()) spring.target = 0;
    for (const spring of this.namedSprings.values()) spring.target = 0;
    if (targets.exprNamed) for (const [names, value] of Object.entries(targets.exprNamed)) {
      if (Number.isFinite(value)) this.namedGoal(names, value);
    }
    if (expr) for (const [slot, value] of Object.entries(expr) as [MorphSlot, number][]) if (Number.isFinite(value)) this.slotGoal(slot, value);
    if (targets.heldLids) this.holdLids(targets.heldLids);
  }
  private slotGoal(slot: MorphSlot, value: number): void {
    let spring = this.slotSprings.get(slot);
    if (!spring) this.slotSprings.set(slot, spring = new Spring(SLOT_SPRING));
    spring.target = Math.min(1, Math.max(0, value));
  }
  private namedGoal(names: string, value: number): void {
    let spring = this.namedSprings.get(names);
    if (!spring) this.namedSprings.set(names, spring = new Spring(SLOT_SPRING));
    spring.target = Math.min(1, Math.max(0, value));
  }
  /** Her eyes under a held expression (held-lids.ts), on this model's own lid shapes: the goals are changed, before the springs, so every way in or out eases. */
  private holdLids(held: HeldLids): void {
    const blink = this.pairedBlink?.left ?? this.morphs.blink?.index ?? this.slotMorph('blink');
    if (blink === null) return;
    const goal = (slot: MorphSlot) => this.slotSprings.get(slot)?.target ?? 0;
    const share = (slot: MorphSlot) => { const shape = goal(slot) > 0 ? this.slotMorph(slot) : null; return shape !== null && shape !== blink ? this.lidShare(blink, shape) : 0; };
    const asked = { smileEyes: goal('smileEyes'), jitome: goal('jitome'), blink: goal('blink') };
    const over = this.smileOver('smileEyes', blink), rest = restingLids(asked, held, { smileEyes: share('smileEyes'), jitome: share('jitome'), smileOver: over });
    // A whole-face smile (model/smile-split.ts): the smile stays as asked, only its eye part is taken back.
    const apart = this.mesh.morphTargetDictionary?.[LIDS_BACK] !== undefined;
    if (apart) this.namedGoal(LIDS_BACK, asked.smileEyes - rest.smileEyes);
    for (const slot of ['smileEyes', 'jitome', 'blink'] as const) if (rest[slot] !== asked[slot] && !(apart && slot === 'smileEyes')) this.slotGoal(slot, rest[slot]);
    // Eyes laid over hers on a model without a mouth smile: the mouth smile is that shape too (standard-skeleton.ts にやり).
    if (over && goal('mouthSmile') > 0 && this.smileOver('mouthSmile', blink)) this.slotGoal('mouthSmile', goal('mouthSmile') * (1 - held.settled));
  }
  /** The posture her look was measured against (PoseTargets.eyesAgainst) still to come on her head (eyes-against.ts); the figure's coordinator counts it as head she does not have yet. */
  get eyesLag(): Lag { return this.against.lag(this.targets.eyesHold); }
  /** Showcase: the hand reach goals of this frame (the figure's arm reach reads them). */
  get hands(): PoseTargets['hands'] { return this.targets.hands; }
  /** Showcase: slot → morph index as the page's model profile verified them (otherwise the universal aliases, by name). */
  setSlotMorphs(map: Partial<Record<MorphSlot, number>> | null): void {
    this.slotMorphs = map;
    const left = map?.blinkLeft ?? -1, right = map?.blinkRight ?? -1;
    this.pairedBlink = map?.blink === left && left >= 0 && right >= 0 && left !== right ? { left, right } : null;
  }
  private pairedBlink: { left: number; right: number } | null = null;
  /** I-175: lip-sync owns the opening by `talk` (0..1, eased by the mouth): expression openings and closed-mouth shapes give way by it. */
  setMouthTalk(talk: number, roundMouth: RoundMouth = ANY_ROUND_MOUTH): void { this.mouthTalk = Number.isFinite(talk) ? Math.min(1, Math.max(0, talk)) : 0; this.roundMouth = roundMouth; }
  /** I-175: the mouth's base shape on the last frame written (before anything gave way to lip-sync). */
  get mouthBase(): MouthBase { return this.base; }
  private slotMorph(slot: MorphSlot): number | null {
    const known = this.slotMorphs?.[slot];
    if (known !== undefined) return known >= 0 ? known : null;
    const dictionary = this.mesh.morphTargetDictionary ?? {}, keys = Object.keys(dictionary);
    for (const alias of MORPH_ALIASES[slot]) { const key = keys.find(k => k.toLowerCase() === alias.toLowerCase()); if (key) return dictionary[key]; }
    return null;
  }

  /** One sub-step (1/120 s). */
  advance(h: number): void {
    this.torso.advance(h); this.neckSpring.advance(h); this.headSpring.advance(h); this.against.advance(h);
    for (const s of Object.values(this.pelvisSprings)) s.advance(h);
    for (const s of Object.values(this.faceSprings)) s.advance(h);
    this.breathSpring.advance(h);
    for (const spring of [...this.slotSprings.values(), ...this.namedSprings.values()]) { spring.advance(h); if (spring.target === 0 && !spring.moving(1e-5)) spring.reset(0); }
    if (this.armRaise.value !== 0 || this.armRaise.target !== 0) {
      this.armRaise.advance(h);
      if (this.armRaise.target === 0 && !this.armRaise.moving(1e-6)) this.armRaise.reset(0); // exactly at rest: writes nothing
    }
    this.limbs.advance(h);
  }

  /** Writes the residuals (bones through `rotate`, which remembers them for the restore; morphs saved here). `motion`: a bone's turn before any residual of this frame (joined-hands.ts). */
  apply(rotate: (bone: Bone, rotation: Quaternion) => void, motion?: (bone: Bone) => Quaternion): void {
    if (!this.torso.idle) {
      const lean = this.torso.quaternion(this.q);
      if (this.upper && this.upper2) {
        // 60% at the bottom of her back, 40% higher up: a bend, not a hinge.
        rotate(this.upper, this.q.clone().slerp(new Quaternion(), 0.4));
        rotate(this.upper2, lean.clone().slerp(new Quaternion(), 0.6));
      } else if (this.upper ?? this.upper2) rotate((this.upper ?? this.upper2)!, lean);
    }
    if (!this.neckSpring.idle && this.neck) rotate(this.neck, this.neckSpring.quaternion(this.q).clone());
    if (!this.headSpring.idle && this.head) rotate(this.head, this.headSpring.quaternion(this.q).clone());
    const w = this.armRaise.value;
    if (w > 1e-5) {
      // Each bone: from the pose it has now toward its overhead pose by w (q · r = slerp(q, goal, w), so r = q⁻¹ · slerp(q, goal, w)).
      const toward = (bone: Bone | null, goal: Quaternion) => {
        if (!bone) return;
        const now = bone.quaternion, blended = now.clone().slerp(goal, w);
        rotate(bone, now.clone().invert().multiply(blended));
      };
      for (const chain of this.armChains) { toward(chain.arm, chain.up); toward(chain.elbow, IDENTITY); toward(chain.wrist, IDENTITY); }
    }
    this.limbs.apply(rotate, motion);
    const influences = this.mesh.morphTargetInfluences;
    if (!influences) return;
    const face = this.faceSprings, cues: [keyof typeof FACE_MORPHS, number][] = [
      ['blink', this.targets.blink], ['curious', face.curious.value], ['smile', face.smile.value], ['smileBrow', face.smile.value], ['startle', face.startle.value]];
    const wanted = new Map<number, number>();
    const pair = this.pairedBlink;
    let closure = 0;
    for (const [cue, value] of cues) {
      if (pair && cue === 'blink') { closure = value > 1e-4 ? value : 0; continue; }
      const morph = this.morphs[cue];
      if (!morph || !(value > 1e-4)) continue;
      wanted.set(morph.index, Math.min(1, (wanted.get(morph.index) ?? 0) + value * morph.weight));
    }
    // I-175: the base is read before anything gives way; a shape stays while she speaks, the opening and closed-mouth shapes give way.
    const talk = this.mouthTalk, baseSlots: Partial<Record<string, number>> = { mouthSmile: face.smile.value * (this.morphs.smile?.weight ?? 0) };
    let baseNamed: Record<string, number> | null = null;
    const round = this.poutRound(), fit = this.poutStill(round), still = 1 - talk * talk * (3 - 2 * talk); // the still pout fitted to her lips (pout-fit.ts), faded out as she speaks (smoothly at both ends: the first speaking frame changes nothing of it)
    let shownRound = 0; const agape = this.namedSprings.get(STARTLED_MARK)?.value ?? 0, gape: MorphSlot = this.slotMorph('o') === null ? 'a' : 'o';
    for (const [slot, spring] of this.slotSprings) {
      if (!(spring.value > 1e-4)) continue;
      baseSlots[slot] = Math.max(baseSlots[slot] ?? 0, spring.value);
      const onU = round !== null && (slot === 'u' || (slot === 'mouthPucker' && this.roundMouth.puckerIsU)), kept = onU ? round.keep * talk * poutPart(spring.value, round.pout) : agape > 1e-4 && slot === gape ? talk * Math.min(spring.value, agape) : 0;
      const cut = onU && round !== null ? (1 - fit.uScale) * still * poutPart(spring.value, round.pout) : 0;
      const index = this.slotMorph(slot), value = spring.value * talkFade(onU ? 'opening' : mouthRoleOfSlot(slot), talk) + kept - cut;
      if (onU) shownRound += value;
      if (pair && slot === 'blink') { closure += value; continue; }
      if (index !== null && value > 1e-4) wanted.set(index, Math.min(1, (wanted.get(index) ?? 0) + value));
    }
    for (const [names, spring] of this.namedSprings) {
      if (!(spring.value > 1e-4)) continue;
      (baseNamed ??= {})[names] = spring.value;
      const { key, role } = this.namedLanding(names), index = key ? this.mesh.morphTargetDictionary![key] : -1;
      const onRound = round !== null && names === POUT_NAMED && role === 'opening'; // the pout's own shape lands on う here: a share of it stays too
      const value = spring.value * talkFade(role, talk) + (onRound ? round.keep * talk * spring.value - (1 - fit.uScale) * still * spring.value : 0);
      if (onRound) shownRound += value;
      if (!(value > 1e-4)) continue;
      if (key) wanted.set(index, Math.min(1, (wanted.get(index) ?? 0) + value));
    }
    if (fit.open > 1e-4 && round !== null && this.roundMouth.lips) { // a small お (else あ) under the pout: the fitted mouth is a small round one, not a point
      const index = this.slotMorph(this.roundMouth.lips.openSlot);
      if (index !== null) {
        const open = fit.open * still * round.pout;
        wanted.set(index, Math.min(1, (wanted.get(index) ?? 0) + open));
        if (this.roundMouth.lips.u > 1e-6) shownRound += open * this.roundMouth.lips.open / this.roundMouth.lips.u; // the lips are parted that much already: the flap starts beside it, not on top of it
      }
    }
    this.base = mouthBaseOf(baseSlots, baseNamed);
    if (round) this.base = { ...this.base, round: { pout: round.pout, shown: Math.min(1, shownRound) } };
    // Budget the shared closure once. An intentional wink (slot or named) stays on its own side.
    const wink = pair ? wanted.get(pair.left) ?? 0 : 0;
    if (pair) wanted.set(pair.left, Math.min(1, closure));
    this.capLids(wanted);
    if (pair) {
      const shut = wanted.get(pair.left) ?? 0;
      wanted.set(pair.right, Math.max(shut, wanted.get(pair.right) ?? 0));
      wanted.set(pair.left, Math.max(shut, wink));
    }
    for (const [index, value] of wanted) {
      if (!this.savedMorphs.has(index)) this.savedMorphs.set(index, influences[index] ?? 0);
      influences[index] = Math.max(influences[index] ?? 0, value);
    }
  }

  /** A named shape's morph on this model, and its role: the one of the morph it LANDS on (Codex T-258 C02): a pucker named 「mouthFunnel|…|う」 on a model without a
   * funnel morph is written to う, the flap's own index, so it is an opening there; the first name's role is the fallback for a name no model has. */
  private namedLanding(names: string): { key: string | undefined; role: MouthRole | null } {
    const keys = Object.keys(this.mesh.morphTargetDictionary ?? {}), key = names.split('|').map(n => keys.find(k => k.toLowerCase() === n.toLowerCase())).find(Boolean);
    let role = this.namedRoles.get(names);
    if (role === undefined) this.namedRoles.set(names, role = (key ? mouthRoleOfName(key) : null) ?? mouthRoleOfName(names));
    return { key, role };
  }
  /** The still pout's fit to her lips (pout-fit.ts): the pout's own う (and a pucker that is a う) as asked this frame, as the fit reads it. */
  private poutStill(round: { pout: number; sum: number; keep: number } | null): PoutFit {
    const lips = this.roundMouth.lips;
    if (!round || !lips || (this.namedSprings.get(CLOSE_MARK)?.value ?? 0) > 1e-4) return NO_POUT_FIT; // a kiss's pucker rides on the pout's shapes: as it was
    const part = (slot: 'u' | 'mouthPucker') => this.slotMorph(slot) !== null ? poutPart(this.slotSprings.get(slot)?.value ?? 0, round.pout) : 0;
    const named = this.namedLanding(POUT_NAMED).role === 'opening' ? this.namedSprings.get(POUT_NAMED)?.value ?? 0 : 0;
    return poutFit({ u: part('u') + named, pucker: part('mouthPucker') }, lips);
  }
  /** 2026-12-01: the pout this frame (null: none, or a model without う): how full, all it puts on う, and the share of that which stays while she speaks. */
  private poutRound(): { pout: number; sum: number; keep: number } | null {
    const named = this.namedSprings.get(POUT_NAMED)?.value ?? 0;
    if (!(named > 1e-4)) return null;
    const pout = poutOf({ [POUT_NAMED]: named }), on = (slot: 'u' | 'mouthPucker') => this.slotMorph(slot) !== null ? poutPart(this.slotSprings.get(slot)?.value ?? 0, pout) : 0;
    const sum = on('u') + (this.roundMouth.puckerIsU ? on('mouthPucker') : 0) + (this.namedLanding(POUT_NAMED).role === 'opening' ? named : 0);
    return sum > 1e-4 ? { pout, sum, keep: poutKeep(sum, this.roundMouth.limit) } : null;
  }

  /**
   * I-175 step 4: the lids under one ceiling (shared/behaviors/part-mix/lids-head.ts, the old stage's rule): the smile eyes and the half lid
   * give way as the blink closes and the blink gets what they leave, so smile eyes plus a blink never close past shut. Only when a lid shape
   * is asked; `lids` keeps what was asked and what shows (diagnostics, tests).
   * I-280: in closure, not in weights: each shape counts for its share of a shut eye (lidShare), so a model whose smile eyes close only part
   * of the eye (One) still shuts when she smiles and blinks.
   */
  private capLids(wanted: Map<number, number>): void {
    const blink = this.pairedBlink?.left ?? this.morphs.blink?.index ?? this.slotMorph('blink'), smile = this.slotMorph('smileEyes'), half = this.slotMorph('jitome');
    const asked = smile !== null && smile !== blink ? wanted.get(smile) ?? 0 : 0, apart = this.mesh.morphTargetDictionary?.[LIDS_BACK];
    // What a whole-face smile's eyes are given back (never more than the smile itself): `s` is what still closes them.
    const back = apart === undefined ? 0 : Math.min(asked, wanted.get(apart) ?? 0), s = asked - back;
    if (back > 0) wanted.set(apart!, back);
    // Eyes of their own over hers: as shut as they are there (a mouth smile that is the same shape adds to it, as it is drawn).
    const over = blink === null || !this.smileOver('smileEyes', blink) ? 0 : Math.min(1, s + (this.smileOver('mouthSmile', blink) ? wanted.get(this.slotMorph('mouthSmile')!) ?? 0 : 0));
    const j = half !== null && half !== blink ? wanted.get(half) ?? 0 : 0;
    if (blink === null || (!(s > 0) && !(j > 0))) { this.lids.asked = this.lids.shown = this.lids.closure = Math.min(1, blink === null ? 0 : wanted.get(blink) ?? 0); this.lids.shown = Math.max(this.lids.shown, over); return; }
    const shares = this.shareScratch;
    shares.smileEyes = s > 0 && smile !== null ? this.lidShare(blink, smile) : 0; shares.jitome = j > 0 && half !== null ? this.lidShare(blink, half) : 0;
    const closure = wanted.get(blink) ?? 0, out = lidsUnderCeiling(closure, s, j, undefined, this.lidScratch, shares);
    this.lids.closure = Math.min(1, closure);
    this.lids.asked = closure + Math.max(shares.smileEyes * s, shares.jitome * j);
    this.lids.shown = Math.max(over, out.blink + Math.max(shares.smileEyes * out.smileEyes, shares.jitome * out.jitome));
    if (closure > 0 || out.blink > 0) wanted.set(blink, out.blink);
    if (smile !== null && s > 0) wanted.set(smile, out.smileEyes + back);
    if (half !== null && j > 0) wanted.set(half, out.jitome);
  }
  private readonly lidScratch = { blink: 0, smileEyes: 0, jitome: 0 };
  private readonly shareScratch = { smileEyes: 0, jitome: 0 };
  private readonly shareCache = new Map<string, number>();
  /**
   * I-280: how much of a shut eye morph `shape` is against the blink `blink` (lidShapeShare), read once from the face's geometry: the mesh's
   * own (an MMD model) or the one its builder registered (a VRM's face under the standard skeleton, model/face-geometry.ts). 0: they share no
   * lid (the old "no overlap", nothing capped). Nothing to read: 1 (the I-175 rule).
   */
  private lidShare(blink: number, shape: number): number {
    const key = `${blink}:${shape}`, known = this.shareCache.get(key);
    if (known !== undefined) return known;
    const geometry = faceGeometryOf(this.mesh), base = geometry?.getAttribute('position'), mb = geometry?.morphAttributes?.position?.[blink], ms = geometry?.morphAttributes?.position?.[shape];
    let result = 1;
    if (base && mb && ms && mb.count === base.count && ms.count === base.count) {
      const relative = geometry!.morphTargetsRelative === true;
      result = lidShapeShare(base.count, v => mb.getY(v) - (relative ? 0 : base.getY(v)), v => ms.getY(v) - (relative ? 0 : base.getY(v)));
    }
    this.shareCache.set(key, result);
    return result;
  }
  private readonly overCache = new Map<string, boolean>();
  /** This smile slot's shape is eyes of their own laid over hers (smile-eyes.ts): it moves no lid the blink moves, yet her eyes are shut behind it. Read once. */
  private smileOver(slot: 'smileEyes' | 'mouthSmile', blink: number): boolean {
    const shape = this.slotMorph(slot);
    if (shape === null || shape === blink) return false;
    const key = `${blink}:${shape}`, known = this.overCache.get(key);
    if (known !== undefined) return known;
    const geometry = faceGeometryOf(this.mesh), base = geometry?.getAttribute('position'), mb = geometry?.morphAttributes?.position?.[blink], ms = geometry?.morphAttributes?.position?.[shape];
    let result = false;
    if (base && mb && ms && mb.count === base.count && ms.count === base.count && this.lidShare(blink, shape) < NO_LIDS) {
      const at = (p: FacePoints, v: number, axis: 0 | 1 | 2) => axis === 0 ? p.getX(v) : axis === 1 ? p.getY(v) : p.getZ(v), relative = geometry!.morphTargetsRelative === true;
      const offset = (p: FacePoints) => (v: number, axis: 0 | 1 | 2) => at(p, v, axis) - (relative ? 0 : at(base, v, axis));
      result = laidOverEyes({ count: base.count, rest: (v, axis) => at(base, v, axis), blink: offset(mb), smile: offset(ms) });
    }
    this.overCache.set(key, result);
    return result;
  }
  /** I-175: the last frame's lids: the blink plus the larger lid shape as asked by her writers, and as shown under the ceiling (I-280: as closure). */
  /** `closure`: the blink's own asked closure (without the lid shapes), the reference for how abrupt the blink alone is (tests). */
  readonly lids = { asked: 0, shown: 0, closure: 0 };

  /** Puts the morphs back as the motion had them (bones are restored by the figure). */
  restore(): void {
    const influences = this.mesh.morphTargetInfluences;
    if (influences) for (const [index, value] of this.savedMorphs) influences[index] = value;
    this.savedMorphs.clear();
  }

  private retune(spec: (typeof TEMPO)[Tempo]): void {
    this.torso.retune(spec.torso); this.neckSpring.retune(spec.neck); this.headSpring.retune(spec.head); this.against.retune(spec);
    for (const s of Object.values(this.pelvisSprings)) s.retune(spec.pelvis);
    for (const s of Object.values(this.faceSprings)) s.retune(spec.face);
  }
}

