/**
 * I-154: what the wiring tells her (the pointer, speaking, a touch, the window shown or hidden, where you are, her procedural life and 睡相,
 * her mood and its scope, you away, the physics switches) and the seven 拉她 members, for the Unbound window stage, between her face's
 * members (window-stage-face.ts) and the stage (window-stage.ts). Moved out of window-stage.ts unchanged on 2026-11-20 (batch 7 step 0),
 * so the stage file stays a wiring file well under 32 KB. The state these members keep (the pointer, the speaking sources, the last touch,
 * the mood view, the host's shown flag) lives here; the stage reads it.
 */
import type { StageOptions, StageSurface } from '../../stage';
import { hairPinchTrialOn, HairPinch, SoftReporter, clamp } from '../../stage';
import { WindowStageFace } from './window-stage-face';
import type { WindowLiveliness } from './window-liveliness';
import type { WindowPhysics } from './window-physics';
import type { WindowPull } from './window-pull';
import { SpeechOwner } from '../her/speech-owner';
import { WindowArbiter } from './window-arbiter';
import { IdleHold } from '../motion/unbound-idle';
import { setStanceOn, styleForMood, styleOwn } from '../../../shared/stage';
import { deriveDispositions, type ReactionDispositionsView } from '../../../shared/mood';
import { handStays, herMoodNow } from '../../../shared/mood';
import { tapSpotOn } from './window-tap-move';
import { WindowRide, type WindowPlaceSource } from './window-inertia';
import { cheekPinchOf } from '../../mood';

type S = StageSurface;

export abstract class WindowStageInputs extends WindowStageFace {
  protected abstract readonly options: StageOptions;
  protected abstract readonly lively: WindowLiveliness;
  protected abstract readonly physics: WindowPhysics;
  protected abstract readonly pull: WindowPull;
  protected abstract disposed: boolean;
  /** May a hand be on the one on screen now (window-stage-env.ts). */
  protected abstract takesTouch(): boolean;

  protected readonly hairPinch = hairPinchTrialOn() ? new HairPinch() : null;
  hairStart(x: number, y: number) {
    if (!this.hairPinch || !this.takesTouch()) return null;
    const hit = this.hairPinch.begin(this.gameView(), x, y);
    if (hit) this.pace.wake('touch');
    return hit;
  }
  protected pointer = { x: 0, y: 0 };
  protected pat = false;
  protected contactNow: Parameters<S['setMoodContact']>[0] | null = null;
  protected readonly speakingSources = new Set<string>();
  /** I-174 item 8: the held "she is speaking" her motion gates read (../her/speech-owner.ts; full-screen reads the same). */
  protected readonly speechOwner = new SpeechOwner();
  /** I-174 item 1: her own small things through full-screen's scheduler, arbiter and player (window-arbiter.ts). */
  protected readonly arbiter = new WindowArbiter({ quickBusy: () => this.body?.idle.quickBusy === true });
  private fillerShape: number | null = null;
  protected hostVisible = true;
  /** Her mood as the wiring last told it: read by the pull (her attitude, asleep) and the pace (asleep); her face has its own copy (window-face.ts). */
  protected moodView: Parameters<S['setMood']>[0] | null = null;
  /** 「测试：待机定格」 (developer mode only; holdIdle; the stage hands it each new model's idle layer). */
  protected readonly idleHold = new IdleHold();

  setPointer(pointer: Parameters<S['setPointer']>[0]): void {
    const x = clamp(pointer.x, -1, 1), y = clamp(pointer.y, -1, 1);
    if (x !== this.pointer.x || y !== this.pointer.y) this.pace.wake('pointer'); // her eyes follow it: full pace
    this.pointer = { x, y };
  }
  setSpeaking(active: boolean, source: Parameters<S['setSpeaking']>[1] = 'local', shape?: number): void {
    if (active) this.speakingSources.add(String(source)); else this.speakingSources.delete(String(source));
    this.speechOwner.note(active);
    if (String(source) === 'filler') this.fillerShape = active ? shape ?? 0.5 : null; // 2026-11-20: her short sounds in a call: the mouth only (a second source of its own)
    if (active) this.pace.wake('speaking');
    this.body?.setSpeaking(this.speakingSources.size - (this.speakingSources.has('filler') ? 1 : 0) > 0, this.fillerShape);
  }
  /** How far the held cheek went in the pinch that just ended (0–1), read once when its release is reported; null: no soft pinch (the companion's wiring passes it to the touch input). */
  getPinchStrength(): number | null { return this.body?.figure.pinchStrength() ?? null; }
  setMoodContact(contact: Parameters<S['setMoodContact']>[0]): void {
    const pat = contact?.contact === true;
    if (pat && !this.pat) this.arbiter.touched(); // I-174: you touched her: her own small thing eases out, nothing new for a while
    if (pat || this.pat || contact?.pinch?.pinching || contact?.feeding || (contact?.hover ?? 0) > 0) this.pace.wake('touch'); // a touch and its release
    this.pat = pat;
    this.face.setContact(contact ?? null);
    this.body?.figure.setPinch(cheekPinchOf(contact?.pinch), this.gameView()); // I-256: the soft layer reads the same pinch (her cheek's, not her hair's)
    // Batch 5 (the companion's setMoodContact): a touch stops new automatic motions; a pat, a snack or a hover hands a chat gesture back.
    this.contactNow = contact ?? null;
    const touching = pat || contact?.feeding === true || (contact?.hover ?? 0) > 0;
    this.motions.gatesChanged(touching || contact?.pinch?.pinching === true, touching);
  }
  setVisible(visible: boolean): void {
    if (this.disposed) return;
    this.hostVisible = visible;
    if (!visible) { this.options.onFaceAnchor?.({ x: 0, y: 0, visible: false }); this.face.hide(); this.lively.forget(); }
    this.visibilityChanged(visible);
  }
  /** Batch 7: the host shown flag changed (the preview pauses, its previews and 试一下 stop); nothing in the companion window by default. */
  protected visibilityChanged(_visible: boolean): void {}
  /** I-081 (row 16): the host's reading of where you are (null unless your own pose sensing gives something); memory only, 3 s. */
  setUserGaze(value: unknown): void { if (!this.disposed) this.lively.gaze.set(value); }
  /** I-107: the places she may look at (every 100 ms while the feature is on); what she made of one goes back as a closed word. */
  setSights(value: unknown): void {
    const real = this.lively.real;
    if (this.disposed || !real.on) return;
    real.onEvent ??= event => this.options.onRealLook?.(event);
    if (real.set(value)) this.pace.wake('pointer'); // something new to see: full pace
  }
  /** 「程序化小动作与表情」 (row 15): her procedural life on or off (it fades either way). */
  setProceduralLife(enabled: boolean): void { this.lively.life.set(enabled); }
  /** I-078 第 3 步 (row 35): the active card's 睡相. */
  setSleepHabit(value: unknown): void { this.lively.sleep.setHabit(value); }
  /**
   * Developer test commands 「测试：待机定格」/「测试：恢复待机」 (the real-shots tool, docs/claude/2026-12-08-vrm-real-shots.md): her idle
   * restarts from one seed and stands on its first sample, the same pose on every model; a model loaded meanwhile keeps it. Developer
   * mode only: refused without it, let go when it goes off. True: recorded (held now, or waiting for the next view while developer mode is
   * unknown); false: refused because developer mode is off.
   */
  holdIdle(on: boolean): boolean { return this.idleHold.set(on, this.moodView?.developerMode === true, this.moodView !== null); }
  /** 「测试：偷看我一眼」 (developer mode only): the same scene as by herself, now instead of in half an hour; every "never then" still holds. */
  stealLook(): boolean { if (this.moodView?.developerMode !== true) return false; this.pace.wake('expression'); return this.lively.caught.soon(); }
  /** 话到嘴边 (src/wiring/nearly-said-wiring.ts): you emptied your box after writing, or it is over. Whether she saw it. */
  nearlySaid(cue: 'emptied' | 'over', shown: boolean): boolean { const seen = this.lively.nearly.cue(cue, this.moodView, shown && !this.lively.lastSleep?.performing); if (this.lively.nearly.active || seen && cue === 'emptied') this.pace.wake('expression'); return seen; }
  /** A mouse resting on her face to catch her looking is no hand held out: she does not reach for it in the middle of that (it counts again after). */
  override handsNear(): boolean { return !this.lively.caught.hasCursor && super.handsNear(); }
  /** I-292, the diagnostics capture only (src/wiring/stance-trial-wiring.ts): how she stands on or off in memory, and what it is doing (numbers and closed words). */
  stanceTrial(on: boolean): void { setStanceOn(on); }
  stanceReadout(): ReturnType<WindowLiveliness['stance']['readout']> { return this.lively.stance.readout(); }
  /** I-308 (src/wiring/window-inertia-wiring.ts): where this window is and whether you drag it, read once per frame; null: her weight is off, everything as before. */
  setWindowPlace(source: WindowPlaceSource | null): void {
    this.lively.ride?.clear();
    this.lively.ride = source && !this.disposed ? new WindowRide(source, { push: (x, y, z) => { this.physics.push(x, y, z); this.pace.wake('touch'); }, carried: (...by) => this.physics.carried(...by) }, () => this.ownLife.crying.amount > 0) : null;
  }
  windowRideReadout(): ReturnType<WindowRide['readout']> | null { return this.lively.ride?.readout() ?? null; }
  /** I-302: her six dispositions as the host keeps them (the owner's sliders) and her mood view as the host sent it (before the join). */
  private dispositions: ReactionDispositionsView | null = null;
  private hostMood: Parameters<S['setMood']>[0] | null = null;
  /**
   * I-302 round 1: her dispositions (getReactionDispositions / desk:reactions): her way of moving (shared/behaviors/motion-style/) is
   * worked out again and her mood view joined again. Another character's: not used (her card alone until hers come).
   */
  setMotionStyle(view: ReactionDispositionsView | null): void { this.dispositions = view ?? null; if (this.hostMood) this.setMood(this.hostMood); }
  /**
   * Her mood view: her face (window-face.ts), the pull (her attitude; no pull while asleep) and the pace (asleep). I-302: every layer here
   * gets it joined with her way of moving (only what the owner dragged her sliders from her card; nothing dragged: the very same view).
   */
  setMood(hostView: Parameters<S['setMood']>[0]): void {
    this.hostMood = hostView ?? null;
    if (this.lively.caught) this.lively.caught.onEvent ??= event => this.options.onCaughtLooking?.(event); // 偷看你，被你抓到了: what her mood hears (closed words)
    const { style, view } = styleForMood(hostView, this.dispositions, deriveDispositions);
    if (style) { this.lively.style = style; const own = styleOwn(style), dragged = style.join.size || 1; this.motions.talk.style = { size: own.size / dragged, speed: own.speed }; } // the cue's strength carries what was dragged already
    const was = this.moodView;
    if (!handStays(was, view)) this.hairPinch?.cancel(); // not her any more: in a new conversation the hand still holds it (c614)
    // P1 舞台少画: her face eases to a new mood, a phase or a gesture starts: full pace (as the companion's stage-pace.ts).
    if (!was || was.snapshot?.primary !== view?.snapshot?.primary || was.snapshot?.phase !== view?.snapshot?.phase
      || (!!view?.gesture && view.gesture !== was.gesture) || was.fatigue?.phase !== view?.fatigue?.phase
      || view?.touchFace?.id !== was.touchFace?.id) this.pace.wake('expression'); // a picked face for a touch eases in: full pace too
    this.moodView = view ?? null;
    this.idleHold.view(this.moodView?.developerMode === true); // 待机定格 is developer mode only
    this.face.setMood(this.moodView);
    this.motions.setMood(this.moodView); // batch 5: a granted chat gesture, the automatic body motion's plan, the behaviour faces
    if (view?.gesture && view.gesture !== was?.gesture) this.pace.wake('chat-gesture');
  }
  /** Trusted host scope loss: no mood view, nothing of it comes back; what her face shows eases away. */
  invalidateMoodScope(): void { if (this.disposed) return; this.hairPinch?.cancel(); this.moodView = this.hostMood = null; this.idleHold.lost(); this.face.invalidate(); this.motions.setMood(null); this.pace.wake('expression'); }
  /** P1 舞台少画: the host says the user is away or the screen is locked (window-pace.ts). */
  setUserAway(away: boolean): void { this.pace.setAway(away); }
  /** The control window's hair / chest switches and the physics lab's live values (window-physics.ts). */
  setPhysicsSettings(settings: Parameters<S['setPhysicsSettings']>[0]): void { if (!this.disposed) { void this.physics.set(settings); if (this.hairPinch && !this.physics.allowsHairPinch) this.hairPinch.cancel(); } }
  /** 「软软的」 page (src/stage/deform/soft-report.ts): this stage tells the page what the soft layer can do on this model; the stage connects it to the host. */
  protected readonly softReport = new SoftReporter('window');
  /** The page's 「试一下」: she does the tool by herself once (no hand, no event, no reward); the answer goes back at once. */
  softTry(request: Parameters<S['softTry']>[0]): void { if (!this.disposed) { this.softReport.answer(request, this.body?.figure ?? null, this.moodView?.characterId ?? ''); this.pace.wake('expression'); } }

  // ---- 拉她 (window-pull.ts; the companion's own pull input in src/mood/ calls these) ---------------------------------------
  abstract getInteractionRegion(): ReturnType<S['getInteractionRegion']>;
  tapHit(x: number, y: number): ReturnType<S['tapHit']> { return this.pull.tap(x, y, this.getInteractionRegion()?.cheeks ?? []); }
  tapAnswer(x: number, y: number, hit: Parameters<S['tapAnswer']>[2]): void {
    const figure = this.body?.figure, spot = figure && !this.disposed ? tapSpotOn(this.gameView(), figure, x, y, hit) : null;
    if (!spot) return;
    this.face.tapMove.measure(figure!); this.face.tapMove.start(spot, this.lively.style.values, herMoodNow(this.moodView));
    if (hit.part === 'face' && this.face.tapMove.active) figure!.trySoft('poke', spot.x < 0 ? -1 : 1);
    this.arbiter.touched(); this.pace.wake('touch');
  }
  pullHit(x: number, y: number): ReturnType<S['pullHit']> { return this.pull.hit(x, y); }
  pullStart(hit: Parameters<S['pullStart']>[0]): boolean { const started = this.pull.start(hit); if (started) { this.pace.wake('touch'); this.arbiter.pulled('start'); } return started; }
  pullTo(x: number, y: number): void { this.pull.to(x, y); }
  pullEnd(): void { this.pull.end(); this.arbiter.pulled('end'); }
  setPullStance(stance: Parameters<S['setPullStance']>[0]): void { this.pull.setStance(stance); }
  pullStillAllowed(group: Parameters<S['pullStillAllowed']>[0]): boolean { return this.pull.stillAllowed(group); }
  pullMood(): ReturnType<S['pullMood']> { return this.pull.mood(); }
  /** I-256: the soft layer's half of a press on her (window-pull.ts): looks only. */
  softPress(hit: Parameters<S['softPress']>[0], x: number, y: number): void { if (this.pull.softPress(hit, x, y)) this.pace.wake('touch'); }
  softSpan(): number | null { return this.pull.softSpan(); }
  softHand(x: number, y: number): void { this.pull.softHand(x, y); }
  softLetGo(): void { this.pull.softLetGo(); }
}
