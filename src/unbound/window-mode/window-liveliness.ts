/**
 * I-154 batch 3: one frame of her face and liveliness in the companion window on Unbound's engine, composed in one place so the stage
 * (window-stage.ts) only wires it and the Gene tests run exactly this: procedural life (row 15, window-proc-life.ts), her face with the
 * pinch and the snack mouth (rows 22, 23, window-face.ts), the sleep pose and the sleep body (row 35, window-sleep.ts), who she looks at
 * with pose sensing (row 16, window-gaze.ts), then her body (window-body.ts). Goals only, every one carried by the figure's springs (or,
 * for the sleep body, its own minimum-jerk progress and yield weight).
 */
import type { Bone, Object3D, PerspectiveCamera } from 'three';
import { herMannerNow, herMoodNow, hurtShowing, worryHolds, type MoodView } from '../../../shared/mood';
import type { LifeActivity, SleepMurmur } from '../../stage';
import { headFacing } from '../her/head-facing';
import { standsOn } from '../her/wants-stand';
import { realLookMay, stolenLookHeld } from '../../../shared/stage';
import { RealLooking, heightInUnits, lookedReadout, mayLook, withRealLook } from '../her/real-looking';
import type { WindowBody } from './window-body';
import type { WindowFace, WindowFaceEnv, WindowFaceFrame } from './window-face';
import { headHeld, type WindowFaceRig } from './window-face-rig';
import { gazeDebug, flatGazeFrame } from '../../senses';
import { WindowGaze } from './window-gaze';
import { WindowProceduralLife, withLife } from './window-proc-life';
import { stillKeep, stillLife, stillLook } from './window-stand-still';
import { WindowHeadRhythm, headRhythmBusy, headRhythmOwners, withHeadRhythm, type WindowHeadRhythmInput } from './window-head-rhythm';
import { talkSignal } from '../../../shared/stage';
import { WindowSleep, type WindowSleepFrame } from './window-sleep';
import { driftGates, withDrift, withSleepy } from './window-drift';
import type { WindowGamesFrame } from './window-games';
import { NO_LIFE_OVERLAY, type WindowLifeOverlay } from './window-arbiter';
import type { MusicFace } from '../../stage';
import { withMusicFace } from './window-music-body';
import { performanceOn } from '../../../shared/behaviors/performance';
import { applyReaction, previewActive } from './reaction-study';
import { WindowPerformance, idleStyleNow } from './window-performance';
import type { WindowRide } from './window-inertia';
import { layTap } from './window-tap-move';
import { cursorOnHer, facingHeld, WindowCaughtLooking } from './window-caught-looking';
import { WindowNearlySaid } from './window-nearly-said';
import { worriedAim } from './worried-eyes';
import { WindowStance, stancePhase, talkedTo, type StanceFrame } from './window-stance';
import { NEUTRAL_STYLE, blinkTempoWithBase, styleOwn, type BlinkTempo, type MotionStyle } from '../../../shared/stage';

export interface WindowLivelyInput {
  view: MoodView | null;
  rig: WindowFaceRig | null;
  /** The face's frame environment (window-face.ts), less what this fills in (her height, the life's blush). */
  env: Omit<WindowFaceEnv, 'heightM' | 'lifeBlush'>;
  /** The keyed cursor and her eyes on the window (-1..1, y up), 「看鼠标」, a hand on her head. */
  pointer: { x: number; y: number }; eyes: { x: number; y: number } | null; follow: boolean; pat: boolean;
  /** Only the reaction needs cursor evidence. Omitted for already-observed synthetic inputs. */
  observedX?: number | null;
  /** The breath setting (0..1). */
  breath: number;
  /** A pull holds her (the doze and the sleep body yield; no drowsy action starts), a held hand, a camera adjust. */
  pulled: boolean; handHeld: boolean; adjusting: boolean;
  /** The window's camera, its lift, size and scene (for the sleep body's pose choice and its props). */
  camera: PerspectiveCamera; lift: number; width: number; height: number; scene: Object3D;
  /** The reply is still waiting for its first word. */
  thinking: boolean;
  /** I-170: you are typing to her (the stage's typing gate); with thinking, preparing and speaking it is "talking". */
  typing?: boolean;
  /** Batch 4 (window-games.ts): the game, an offer, her reach: their arms, face (her life's activity), lean, and whether the game holds her head. */
  games?: WindowGamesFrame | null;
  /**
   * Batch 5 (window-reactions.ts): her reactions to your pose over the games' face (her life's activity), the 惊喜 / 害羞 show for her life's
   * preview channel (and whether its own gate holds it), and the reaction's body writes (chest, shoulders, a waving arm) after the sleep body's.
   */
  reactions?: { activity(base: LifeActivity | null, sleepCue: (base: unknown, nowMs: number) => unknown | null): LifeActivity | null;
    show: { clip: string; elapsedMs: number; strength: number } | null; showBlocked: boolean; overlay: ((remember: (bone: Bone) => void) => void) | null } | null;
  /** Batch 6 (row 37, window-music.ts): the nod and the listening look for procedural life, and whether the dance holds her (life gives way). */
  music?: { beat: { headX: number; headZ: number; bodyZ: number } | null; dancing: boolean; face?: Readonly<MusicFace> | null; song?: boolean } | null;
  /** I-269: one of her own motions, a face shape or a reaction to your pose has her (the stage's motions): the head's rhythm gives way. */
  performing?: boolean;
  /** I-269: a picked motion holds her head, her default stand not counted (window-face-rig.ts headPicked); absent: whatever the face says. */
  headPicked?: boolean;
  /** I-174 item 1: her own small things (window-arbiter.ts): laid over her body's goals; a glance takes the cursor's pull away (she looks at you). */
  ownLife?: WindowLifeOverlay | null;
  /**
   * 「测试：待机定格」's stand-still weight (0..1, IdleHold.frame; absent: 0): her stand's loop, weight shift, breath, procedural life's head
   * and look, the head's rhythm and the mood's own small motions are held by it (window-stand-still.ts). 0: nothing here changes.
   */
  still?: number;
}

export class WindowLiveliness {
  readonly gaze: WindowGaze;
  readonly life = new WindowProceduralLife();
  /** I-269: the head's rhythm while nothing holds her head (window-head-rhythm.ts). */
  readonly headRhythm = new WindowHeadRhythm();
  /** 偷看你，被你抓到了 (window-caught-looking.ts): off as shipped. */
  readonly caught: WindowCaughtLooking;
  /** 话到嘴边 (window-nearly-said.ts): off as shipped. */
  readonly nearly = new WindowNearlySaid();
  /** I-107: her look at real places of the screen (../her/real-looking.ts): off as shipped, and then nothing of it runs. */
  readonly real = new RealLooking();
  /** 表演层 (I-290 step 1): the body part of the performance, laid last (window-performance.ts). */
  readonly performance = new WindowPerformance();
  /**
   * I-302 round 1: her way of moving (shared/behaviors/motion-style/), set by the stage with her mood view. Its join already reached the
   * view the stage hands in (joinedMoodView); here the head's rhythm reads the join's often and speed, and the new layers (the performance
   * springs, the blink base) read her own factors while the switch is on (styleOwn). NEUTRAL_STYLE: every layer exactly as before.
   */
  style: MotionStyle = NEUTRAL_STYLE;
  /** I-292 (window-stance.ts): how she stands, every change of it with a reason; behind its switch (the setting easyStand, on by default). */
  readonly stance = new WindowStance();
  /** I-308 (window-inertia.ts): her weight while her window is dragged; null: the switch is off, nothing of it runs. */
  ride: WindowRide | null = null;
  private readonly blinkOut: BlinkTempo = { intervalS: 0, lengthS: 0, double: 0 };
  private phraseMoving = false;
  private worried = false;
  readonly sleep: WindowSleep;
  /** The last frame's sleep (the pace reads whether it is easing). */
  lastSleep: WindowSleepFrame | null = null;
  /** 待机定格 has the gait's standing shift and her stand held (handed back once, at weight 0, when it has eased out). */
  private stanceHeld = false;
  /** How much of the gait's own drift of her weight is left (1: all, as the gait has it). */
  private driftNow = 1;
  /** Her feet's spots as the gait has them (I-292; null: under her). */
  private footsteps: StanceFrame['feet'] = null;
  /** Her heels as the gait has them (I-312: a loose leg's; flat: 0; null: no such look on her). */
  private heels: readonly [number, number] | null = null;
  private tuning: { hz: number; zeta: number } | undefined;
  /** 待机定格 still has her standing shift and her stand (false once they are handed back at weight 0). Read only. */
  get stanceHolding(): boolean { return this.stanceHeld; }

  constructor(onGaze: (event: unknown) => void = () => {}, random: () => number = Math.random) {
    this.gaze = new WindowGaze(onGaze, random);
    this.sleep = new WindowSleep(null, random);
    this.caught = new WindowCaughtLooking(); // its own chance: the shared stream stays as it was
  }

  /** One frame: her face (with what of her life and sleep it carries) handed to her body. Returns what her body was given. */
  frame(delta: number, body: WindowBody, face: WindowFace, given: WindowLivelyInput, physicsDelta = delta): WindowFaceFrame {
    const real = this.real.on ? this.real : null, tall = real ? heightInUnits(given.camera, { x: 0, y: given.lift, z: 0 }, body.figure.heightUnits, given.width / given.height) : null;
    const trueInput = real ? { ...given, pointer: real.trueCursor(delta, given.pointer, given.eyes, tall) } : given; // the cursor where it is, not where the window's edge cut it off
    const atYou = face.beats.look, looked0 = atYou > 0 ? { ...trueInput, ownLife: { ...(trueInput.ownLife ?? NO_LIFE_OVERLAY), look: Math.max(trueInput.ownLife?.look ?? 0, atYou) } } : trueInput; // 暗号: her answer is said to you
    const owners = face.owners(), input = this.nearlyOver(delta, face, looked0, owners), headOwner = headHeld(owners.head, input.headPicked), view = input.view, speaking = input.env.speaking || input.env.voiced, games = input.games ?? null, reactions = input.reactions ?? null;
    const talking = talkSignal({ typing: input.typing, thinking: input.thinking, preparing: face.preparing, speaking }) || atYou > 0 || this.nearly.active; // I-170: her idle head calms
    const activity = reactions ? reactions.activity(games?.activity ?? null, (base, nowMs) => this.sleep.poseCueView(base, nowMs)) : games?.activity ?? null;
    const still = input.still ?? 0, keep = stillKeep(still); // 待机定格 (developer): 0 outside it
    const life = stillLife(this.life.frame(delta, { owner: body.figure.mesh, rig: input.rig, view, pointer: input.pointer, breath: input.breath, hasEyes: !!input.eyes,
      mouthBusy: speaking || owners.feeding, activity, show: reactions?.show ?? null, showBlocked: reactions?.showBlocked === true, gates: { contact: owners.contact, face: owners.face, head: headOwner, mouth: owners.mouth,
        adjusting: input.adjusting || input.pulled, speaking, gazeAllowed: owners.gazeAllowed, fatigueFace: owners.fatigueFace, music: input.music?.dancing === true, talking },
      beat: input.music?.beat ?? null }), still);
    const dancing = input.music?.dancing === true, listening = (input.ownLife?.lean ?? 0) !== 0 || (input.ownLife?.rate ?? 1) < 1, answering = listening && input.ownLife?.answering === true;
    const bodyTaken = input.pulled || input.handHeld || input.adjusting || headOwner
      || games?.head === true || !!games?.hands.left || !!games?.hands.right || dancing || keep < 1;
    // A hand on her holds her accents and the layer laid last; her stance it does not take (below).
    const held = bodyTaken || input.pat || owners.touched || (listening && !answering);
    // Read only the newest expression request. A blocked request is consumed, never queued.
    const accent = face.beats.reaction?.step(delta, {
      ...face.beats.reactionCue, actor: view?.characterId ?? '', owner: body.figure.mesh, x: input.observedX === undefined ? input.pointer.x : input.observedX, voice: speaking,
      blocked: held || this.lastSleep?.performing === true || view?.fatigue?.sleeping === true || !performanceOn() || !input.env.shown || input.env.adjusting || previewActive(input.env.capability) || input.env.armsHeld === true
        || !input.follow || !input.eyes || (input.rig?.slots.blink ?? -1) < 0 || view?.expressions === false || worryHolds(view)
        || owners.face || owners.mouth || owners.feeding || owners.contact || owners.fatigueFace || !owners.gazeAllowed
        || !!input.performing || !!reactions?.overlay || !!reactions?.show || !!input.music?.beat || (input.ownLife?.look ?? 0) > 0
        || face.expressions.active || input.thinking || face.thinkingActive || face.previewing,
    });
    const shown = face.frame(delta, { ...input.env, heightM: body.figure.heightM, naturalBlink: body.life.naturalBlink, lifeBlush: Math.max(life.blush, this.caught.blushFor(view), real?.blush ?? 0), headPicked: input.headPicked, performing: input.performing === true, ...(keep < 1 ? { still } : {}), attending: talking, over: { game: input.env.tasteBusy === true, stolen: this.caught.active, song: !!input.music?.face, listening: input.ownLife?.heard === true, lookingAt: real?.out.kind ?? null }, ...(view?.snapshot?.hurt || view?.snapshot?.wants || view?.beside || face.moodShow.active ? { eyes: body.figure.eyeInHead().length > 0, facing: headFacing(body.figure.head), looked: body.figure.gazeShown.head.yaw, leg: Math.sign(this.stance.now.pelvis.lateral), hipTilt: this.stance.now.hips.roll } : {}), ...(view?.snapshot?.wants || face.held.wants.active ? standsOn(body.figure.mesh, body.figure, this.stance.now.pelvis.lateral) : {}) });
    const sleep = this.lastSleep = this.sleep.frame(delta, { view, capable: owners.sleepCapable, headOwned: headOwner || input.pulled || games?.head === true,
      yielding: input.pulled || input.handHeld, touched: owners.touched,
      busy: owners.contact || speaking || input.adjusting || input.pulled || input.thinking || face.preparing || (!!view && view.snapshot?.phase !== 'idle'),
      camera: input.camera, lift: input.lift, width: input.width, height: input.height, scene: input.scene, preview: input.env.capability?.sleep === true,
      face: driftGates(face, input.rig, view, owners.face, speaking || face.preparing, talking), style: this.style.own });
    const look = this.gaze.frame(delta, { follow: input.follow, allowed: shown.gaze.allowed, pointer: input.pointer, eyes: input.eyes,
      thinking: input.thinking, speaking, mood: view });
    // Resolve the return accent before the other layers read this frame. Leave spring state alone.
    const owned = held || sleep.performing;
    const yieldNow = !shown.gaze.allowed || !!look?.aim || owned || shown.lids > 0 || (shown.blink ?? 0) > 0;
    if (yieldNow && shown.fullSmileEyes !== undefined) shown.expr.smileEyes = shown.fullSmileEyes;
    const own = styleOwn(this.style), worried = this.worried = worryHolds(view); // I-313: nothing of her own begins, her eyes stay on you
    const head: WindowHeadRhythmInput = { view, lifeOn: this.life.on, temper: this.life.temper, join: this.style.join, owners: { ...owners, head: headOwner }, adjusting: input.adjusting, pulled: input.pulled,
      games: input.handHeld || games?.head === true, music: input.music?.dancing === true || !!input.music?.beat, show: !!reactions?.show || this.caught.active, performing: input.performing === true, asleep: sleep.performing,
      activity, ownLife: input.ownLife ?? null, face: shown, talking, pointer: input.follow ? input.pointer : null, eyes: input.eyes,
      user: look && this.gaze.fresh ? look.user : null, atUser: this.gaze.atUser, eyesShown: body.figure.gazeShown.eyes, headShown: body.figure.gazeShown.head,
      owner: keep < 1 }; // 待机定格: the rhythm gives way (its lowest owner) and its springs come to rest
    const looks = real?.frame(delta, { may: worried ? 'none' : realLookMay(mayLook(headRhythmBusy(headRhythmOwners('mid', head)), talking), !!view?.beside), noPeek: this.caught.wants, view, character: this.style.values, eyes: input.eyes, tall, headYaw: body.figure.gazeShown.head.yaw,
      youKnown: this.gaze.fresh || this.gaze.atUser > 0.02 }) ?? null; // I-107
    const rhythm = this.headRhythm.frame(delta, body.figure.mesh, looks?.kind || worried ? { ...head, owner: true } : head);
    const composed = this.nearly.face(withGames(withSleep(withHeadRhythm(withLife(shown, life, look?.user ?? null, rhythm.own, face.taste.own), rhythm), sleep), games), input.rig, () => body.figure.eyeInHead().length > 0), glance = input.ownLife?.look ?? 0;
    const laid = !this.caught.wants ? composed : this.caught.frame(delta, { view, small: (input.ownLife?.rate ?? 1) < 1, character: this.style.values, rig: input.rig, touched: owners.touched || input.pat || face.tapMove.active, user: look?.user ?? null,
      spot: input.follow && input.observedX !== null ? cursorOnHer(input.pointer, input, body.figure) : null, eyes: body.figure.eyeInHead().length > 0, facing: facingHeld(body.figure), arms: face.capabilities()?.gesture.enabled === true,
      gates: { shown: input.env.shown, asleep: sleep.performing, talking: talking || face.thinkingActive, facePicked: owners.face, headPicked: headOwner, adjusting: input.adjusting, pulled: input.pulled,
        playing: input.handHeld || games?.head === true || !!games?.hands.left || !!games?.hands.right || input.env.armsHeld === true, music: dancing || !!input.music?.beat || !!input.music?.song, still: keep < 1, feeding: owners.feeding, listening: (input.ownLife?.lean ?? 0) !== 0 || input.ownLife?.heard === true,
        acting: input.performing === true || !!reactions?.show || !!reactions?.overlay || previewActive(input.env.capability) || face.expressions.active || face.beats.active || face.taste.active || face.previewing || worried || stolenLookHeld(!!view?.beside, real?.out.kind) } }, composed);
    // C-493: 待机定格 holds 「看鼠标」 and pose sensing's look too (stillLook; a touch's head and her face stay).
    const looked = withMusicFace(withRealLook(stillLook(glance > 0 ? { ...laid, gaze: { ...laid.gaze, pull: laid.gaze.pull * (1 - Math.min(1, glance)) } } : laid, still), looks), input.music?.face, input.rig);
    // I-292: her stance. Who holds her body holds her weight too; listening does not (it holds her hands and a lean, and is one of her reasons: told by its lean, not by that lean's way back; a slowed clock alone is only her own idle's pause).
    // Nor does a hand on her or a snack at her: she stays on her leg under it, and starts nothing new while it is there.
    const stance = this.stance.frame(delta, { mesh: body.figure.mesh, heightUnits: body.figure.heightUnits, heightM: body.figure.heightM, characterId: view?.characterId ?? '', values: herMannerNow(view), style: this.style,
      phase: stancePhase({ speaking, thinking: input.thinking, preparing: face.preparing, listening: talkedTo(input.ownLife) }), voiced: speaking,
      owned: bodyTaken || sleep.performing || body.figure.walking, hand: input.pat || owners.contact, planted: (body.figure.report?.feet.length ?? 2) > 0, busy: input.performing === true || view?.fatigue?.sleeping === true || !!reactions?.overlay || !!shown.hands?.left || !!shown.hands?.right, ...(this.tuning ? { tune: this.tuning } : {}) });
    // One owner of her weight: the small-things shift gives way to it (its tilt of the head and its look stay).
    const small = input.ownLife && stance.on > 0 ? { ...input.ownLife, lateral: input.ownLife.lateral * (1 - stance.on), torsoRoll: input.ownLife.torsoRoll * (1 - stance.on), ...(input.ownLife.lateral ? { neckRoll: input.ownLife.neckRoll * (1 - stance.on), headRoll: input.ownLife.headRoll * (1 - stance.on) } : {}) } : input.ownLife ?? null;
    // 表演层 (I-290 step 1, window-performance.ts): the follow chain, her weight and the sentence's rhythm laid last; owners win.
    const performed = this.performance.frame(delta, looked, { view, speaking, heightM: body.figure.heightM, ownLife: input.ownLife ?? null, dancing, look: body.figure.gazeShown.head.yaw, owner: body.figure.mesh,
      clip: input.performing === true && !dancing, owned, listenHold: answering, own, ...(stance.on > 0 ? { weightOwned: stance.on } : {}) });
    this.tuning = performed.tune;
    if (yieldNow) face.beats.reaction?.stop();
    this.phraseMoving = face.beats.reaction?.moving === true;
    const answered = accent && !yieldNow ? applyReaction(performed.face, accent) : performed.face;
    // I-308: her window dragged: her body is carried after her springs (figure.setRide); here only what a yank puts on her face. A picked head keeps her head (`head`), not her body.
    const carryHeld = keep < 1 || dancing || !!input.music?.song || !!games?.hands.left || !!games?.hands.right || games?.head === true || input.adjusting || input.handHeld || input.pulled;
    const yank = this.ride?.frame(delta, { body: body.figure, camera: input.camera, height: input.height, character: this.style.values, mood: herMoodNow(view), hurt: hurtShowing(view)?.kind ?? null, free: !carryHeld && !input.pat && !sleep.performing && view?.fatigue?.sleeping !== true,
      head: !headOwner && !reactions?.overlay, face: view?.expressions !== false && !owners.face && !owners.contact && input.env.shown && !input.performing, mouth: !speaking && !owners.mouth && !owners.feeding }, physicsDelta) ?? null;
    const goals = yank ? layTap(answered, yank, slot => input.rig?.slots[slot] === undefined ? null : input.rig.scales.get(input.rig.slots[slot]!) ?? 1) : answered;
    face.expressions.setMotion(this.performance.motion); face.expressions.setYield(this.performance.weight); // C-578 item 1: an expression's body move gives way with the layer
    body.setStyleFloor(performed.style);
    body.figure.setBreath(input.breath * sleep.breath * keep);
    if (keep < 1 || this.stanceHeld) { body.figure.holdPose(still); this.stanceHeld = keep < 1; } // 待机定格: her stand crossfades to its first frame
    const drift = keep * (1 - stance.on); // the gait's slow drift of her weight: eased away by 待机定格, and by her stance (I-292), which owns it
    if (drift !== this.driftNow) { body.figure.setGait({ standShift: drift }); this.driftNow = drift; }
    const heels = shown.heels ?? null; if (heels?.[0] !== this.heels?.[0] || heels?.[1] !== this.heels?.[1]) body.figure.setGait({ heels: this.heels = heels });
    if (stance.feet !== this.footsteps) { body.figure.setGait({ footholds: stance.feet }); this.footsteps = stance.feet; }
    body.frame(delta, { pointer: input.pointer, eyes: input.eyes, follow: input.follow, pat: input.pat, face: goals, aim: worriedAim(look, goals.gaze.pull, face.held.worried.weight),
      tempo: blinkTempoWithBase(this.life.blinkTempo(), own, this.blinkOut), speaking, voice: input.env.speaking, overlay: withReaction(sleep.overlay, reactions?.overlay ?? null), talking, life: small, idleStyle: idleStyleNow(this.style, view), ...(stance.on > 0 || stance.pelvis.vertical ? { stance } : {}), ...(performed.tune ? { tune: performed.tune } : {}) }, physicsDelta);
    gazeDebug(this, view?.developerMode === true)?.frame(flatGazeFrame({ dt: delta, width: input.width, height: input.height, attention: this.gaze.readout(), looked: lookedReadout(real?.out.kind), follow: input.follow, pointer: input.pointer, eyes: input.eyes, head: body.figure.gazeShown.head, eyesTurn: body.figure.gazeShown.eyes })); // I-169: developer mode shows where she looks (read only)
    return goals;
  }

  /** 话到嘴边: her look, tilt and lean over her own small things; anybody or anything that has her ends it. The same input while there is none. */
  private nearlyOver(delta: number, face: WindowFace, input: WindowLivelyInput, owners: ReturnType<WindowFace['owners']>): WindowLivelyInput {
    const { env, games, reactions, music } = input;
    const free = !worryHolds(input.view) && env.shown && !env.speaking && !env.voiced && !input.thinking && !face.thinkingActive && !face.preparing && !input.pat && !owners.touched && !owners.contact && !owners.feeding && !owners.face && !headHeld(owners.head, input.headPicked)
      && !input.pulled && !input.handHeld && !input.adjusting && !input.performing && !(input.still ?? 0) && this.lastSleep?.performing !== true && !games?.head && !games?.hands.left && !games?.hands.right && !env.armsHeld
      && !reactions?.show && !reactions?.overlay && !music?.dancing && !face.expressions.active && !face.beats.active && !face.taste.active && !face.previewing;
    const life = this.nearly.frame(delta, { view: input.view, character: this.style.values, free }, input.ownLife);
    return life === input.ownLife ? input : { ...input, ownLife: life ?? null };
  }

  /** 梦话 since the last frame (bubble only). */
  takeMurmurs(): SleepMurmur[] { return this.sleep.takeMurmurs(); }
  /** She is out of sight, or her body goes: who she looked at, a stolen look under way, a pull at her window still in her and on her face are over.
   *  `gone`: another body comes: nothing of where this one was turned either. */
  forget(gone = false): void { this.gaze.forget(); this.caught.forget(); this.nearly.forget(); if (gone) this.real.reset(); else this.real.forget(); this.ride?.clear(); }
  /** Her own small things wait: she sleeps, or she is stealing a look at you (window-caught-looking.ts), and one thing at a time reads. */
  get smallThingsHeld(): boolean { return this.lastSleep?.performing === true || this.caught.active || this.nearly.active || this.worried; }
  /** Something of her sleep or of the performance layer is easing (the pace stays at full rate; DeepSeek C-578 item 7). */
  get moving(): boolean { return this.lastSleep?.moving === true || this.performance.moving || this.phraseMoving || this.stance.moving || this.ride?.moving === true || this.caught.active || this.nearly.active || this.real.moving; }
}

/**
 * Batch 4: the games' arms over a beat's hand on the same side (a beat's hand does not start while they hold her arms; one already up
 * hands over through the reach: down first, then the game's arm), and the reach's lean added to her upper body.
 */
export function withGames(face: WindowFaceFrame, games: WindowGamesFrame | null): WindowFaceFrame {
  if (!games || (!games.hands.left && !games.hands.right && !games.torso.pitch && !games.torso.yaw)) return face;
  return {
    ...face,
    hands: { left: games.hands.left ?? face.hands?.left ?? null, right: games.hands.right ?? face.hands?.right ?? null },
    torso: { pitch: face.torso.pitch + games.torso.pitch, yaw: face.torso.yaw + games.torso.yaw, roll: face.torso.roll + games.torso.roll },
  };
}

/** Batch 5: the figure's overlay this frame: the sleep body's, then a pose reaction's chest, shoulders or waving arm (either may be absent). */
export function withReaction(sleep: ((remember: (bone: Bone) => void, delta: number) => void) | null,
  reaction: ((remember: (bone: Bone) => void) => void) | null): ((remember: (bone: Bone) => void, delta: number) => void) | null {
  if (!reaction) return sleep;
  if (!sleep) return remember => reaction(remember);
  return (remember, delta) => { sleep(remember, delta); reaction(remember); };
}

/** The sleep pose added to her goals (neck and head), its wake blink as a soft closure; the sleep body holds her: the idle steps aside. */
export function withSleep(face: WindowFaceFrame, sleep: WindowSleepFrame): WindowFaceFrame {
  const neck = face.neck ?? { pitch: 0, yaw: 0, roll: 0 };
  const laid: WindowFaceFrame = {
    ...face,
    neck: { pitch: neck.pitch + sleep.neck.pitch, yaw: neck.yaw + sleep.neck.yaw, roll: neck.roll + sleep.neck.roll },
    head: { pitch: face.head.pitch + sleep.head.pitch, yaw: face.head.yaw + sleep.head.yaw, roll: face.head.roll + sleep.head.roll },
    softLids: Math.max(face.softLids, sleep.softLids),
    performing: face.performing === true || sleep.performing,
  };
  const drifted = sleep.drift ? withDrift(laid, sleep.drift) : laid;
  return sleep.sleepy ? withSleepy(drifted, sleep.sleepy) : drifted;
}
