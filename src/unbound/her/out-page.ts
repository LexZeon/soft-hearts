/**
 * I-154 follow-up, first slice (docs/claude/2026-11-20-unbound-full-shares.md): what the full-screen Unbound page (src/unbound/main.ts) wires
 * of the shared set, in one place so main.ts gains only a few lines: her face (out-face.ts), the touch input on her own body (out-touch.ts),
 * her head region through the world camera (head-region.ts), and the page's cues for her face (a line you sent: she thinks; her reply's
 * first words: she stops thinking, and the bubble's text gives the speaking accents their timing, as the companion's does with reading
 * aloud off).
 */
import type { AnimationClip, Bone, Object3D, PerspectiveCamera } from 'three';
import { attachHairPinch } from '../hair-pinch-view';
import { HairPinch, hairPinchTrialOn, loadLivelinessForEngine, probeHeadContact, type BlushAnchors } from '../../stage';
import { aheadOf } from '../camera'; // I-271: the camera may be turned round her
import type { UnboundFigure } from '../figure';
import { armAbilityReport } from '../arm-ability';
import { ArmTell } from './arm-tell';
import type { IdleBody } from '../motion/unbound-idle';
import type { StandardBody } from '../model/standard-body';
import { standardHeadContact } from '../model/standard-contact';
import type { WindowModelMeasure } from '../window-mode/window-model';
import { defaultPoseChecks, eyeBones } from '../window-mode/window-model';
import { isRestPose } from '../rest-pose';
import { SpeechOwner } from './speech-owner';
import { ShownSentence, closedMouthMayStart } from '../../../shared/behaviors/part-mix/closed-mouth';
import { ShownPauses, type BlinkCuePort } from '../../../shared/stage';
import { speechBeatGatesOf, type SpeechBeatGates } from '../speech-beat-player';
import { pinchCheeks } from '../window-mode/window-blush';
import { headRegion, type HeadContact } from './head-region';
import { HerOutFace, type HerFaceEnv, type HerFaceOut } from './out-face';
import { HerOutTouch, type HerMoodApi } from './out-touch';
import { dropZoneOf } from './drop-zone';
import { HerOutMotions, type HerMotionApi } from './out-motions';
import { cardOf, heldUpdate, holdView, type CardProfile, type HeldRecord } from './model-card';
import { cheekPinchOf, fullTouchable, type TouchHeadRegion } from '../../mood';
import type { BlushCalibrationView } from '../../../shared/mood';
import { pullGatesOf, pullRefusal, type PullGroup } from '../../../shared/stage';
import type { CollisionProxy } from '../../../shared/actions';
import type { HeadSpot } from '../../../shared/unbound/typing';
import type { UnboundBubble } from '../../../shared/unbound/scene';
import type { CardsUp } from './home-clear';
import type { UnboundGamesApi } from '../../../electron/unbound/games-preload-api';
import { HerOutGames, withOutGames } from './out-games';
import { HerOutPlay } from './out-play';
import { HerOutSleep, sleepInput, type SleepFloor } from './out-sleep';
import { withReaction, withSleep } from '../window-mode/window-liveliness';
import { ownMotionHolds } from '../window-mode/window-head-rhythm';
import { headPicked } from '../window-mode/window-face-rig';
import { WindowReactions } from '../window-mode/window-reactions';
import type { TurnHands } from '../window-mode/window-turn-hands';
import { handBeatsOff } from '../window-mode/beat-hand-side';
import { HerOutSenses, type HerSenseApi } from './out-senses';
import type { MoodView } from '../../../shared/mood';
import { deriveDispositions, handStays } from '../../../shared/mood';
import type { ForeheadWaitReport } from '../../../shared/unbound/close-moments';
import { ForeheadWaitPage, touchHasHer } from './forehead-wait';

/**
 * The page's requests this set uses (electron/unbound/preload-api.ts): her mood, the model's capability record (read only); batch A: the blush
 * calibration (read only) and her voice's facts for her speaking face.
 */
export type HerOutApi = HerMoodApi & { getModelCard?(): Promise<unknown>; onModelCard?(callback: (update: unknown) => void): () => void;
  getBlushCalibration?(): Promise<BlushCalibrationView>; onBlushCalibration?(callback: (view: BlushCalibrationView) => void): () => void;
  onSpeechFace?(callback: (cue: unknown) => void): () => void; peekReport?(report: ForeheadWaitReport): Promise<unknown> } & HerMotionApi & Partial<UnboundGamesApi> & HerSenseApi;

export interface HerOutPorts {
  camera: PerspectiveCamera;
  /** I-271: her world's own camera, without the user's zoom and turn: where a sleep pose fits is hers to know (bringing the picture nearer does not get her up). Absent: `camera`. */
  worldCamera?: PerspectiveCamera;
  /** CSS px for `units` model units `aheadUnits` in front of the eye (camera.ts pixelsPerUnit on this window). */
  pixels(units: number, aheadUnits: number): number;
  /** The page's own rule for a click on her (shown, not forced click-through by a peek, the page visible). */
  canTouch(): boolean;
  hairEnabled?(): boolean;
  /** Your pointer now: I-278. */
  pointer?(): { x: number; y: number; buttons: number; inside: boolean };
  /** Signed distance (CSS px) from a point to her silhouette (≤ 0 on her): a dragged picture counts only at her body (drop-zone.ts). Absent: anywhere. */
  bodyDistance?(x: number, y: number): number;
  notice?(message: string): void;
  /** Batch B: the world scene (the offer's props), her reply bubble (her game lines) and her head on this window (the buttons beside it). */
  scene?: Object3D;
  bubble?: { readonly shown: boolean; receive(bubble: UnboundBubble): void; cardsUp?(): CardsUp };
  head?(): HeadSpot | null;
  /** Batch G: her place in the scene (she walks back to it once she is up from sleeping), or null before it is known. */
  home?(): { xM: number; depthM: number } | null;
  /** 2026-12-24: the page's camera, whose eye height follows how far back she stands (../floor-framing.ts): her sleep looks for a place with it. */
  floor?: SleepFloor;
  /** I-107: the others on stage, where they stand (she looks at them now and then); absent: she is alone. */
  others?(): readonly { id: string; xM: number; depthM: number; faceM: number }[];
  /** Batches D, F: the page's monotonic clock (ms; default performance.now): a music source silent 250 ms on it is off. Tests pass their frame clock. */
  now?(): number;
  /** Her actions' clock (wall ms: the host's cue times; default Date.now). Tests pass their frame clock. */
  wallNow?(): number;
}
/** A frame's environment: her face's, a pull, and the cursor on this window (CSS px; null outside it) for her reach toward your hand. */
export type HerOutEnv = Omit<HerFaceEnv, 'nowMs'> & { pulled?: boolean; pointer?: { x: number; y: number } | null;
  /** Batch G: the scene's breath setting (her sleep makes it lighter); absent: her breath is left as the page set it. */
  breath?: number };

/** The page's rule for touching her (the same as for a click): the companion window's rule (I-174 item 7: src/mood/touchable.ts) on this page's names. */
export const herTouchable = fullTouchable;

/** How long a thinking look waits for her reply's first words at most (ms): a reply that never comes does not hold it. */
export const THINKING_MAX_MS = 60_000;
/**
 * Batch A: after a fact from her voice, for this long (ms) the bubble's text no longer times the speaking accents (the companion's rule: the
 * bubble's cue only with reading aloud off). Her voice reads the bubble's text a little after it shows, so the first piece may still get one.
 */
export const VOICE_HOLDS_MS = 20_000;
/** Batch A: the bubble's text times the accents only while her voice has not spoken lately. */
export const bubbleTimesAccents = (lastVoiceAt: number, now: number): boolean => !(now - lastVoiceAt < VOICE_HOLDS_MS);
/** Batch A: a calibration update for the model shown is used as it is; one for another model (or the first) is read again (the window's rule). */
export const sameCalibrationModel = (last: BlushCalibrationView | null, next: BlushCalibrationView): boolean => !!last && next.modelKey === last.modelKey;

export class HerOut {
  readonly face: HerOutFace;
  readonly touch: HerOutTouch | null;
  readonly hairPinch = hairPinchTrialOn() ? new HairPinch() : null;
  private hairView() { return { camera: this.ports.camera, width: innerWidth, height: innerHeight }; }
  cancelHair(): void { this.hairPinch?.cancel(); this.touch?.cancelHair(); }
  afterHair(dt: number): void { if (this.hairPinch?.active) this.hairPinch.afterFrame(this.hairView(), dt); }
  /** Batch C: her chat gestures, her actions and the automatic body motions (out-motions.ts; the window's players, one writer at the mixer). */
  readonly motions: HerOutMotions;
  /** Batch B: 猜拳, 递东西, 牵手 (out-games.ts), and the companion window's overlays on this page (out-play.ts; null without the game requests). */
  readonly games: HerOutGames;
  readonly play: HerOutPlay | null;
  private proxy: CollisionProxy | null = null;
  /** Batch G: her sleep out here (out-sleep.ts: the window's doze and sleep body, at world scale where she stands). */
  readonly sleep: HerOutSleep;
  /** Batches D, F: her reactions to your pose, the 惊喜 / 害羞 show, music (out-senses.ts; the window's layers); her look at you is her face's (out-gaze.ts). */
  readonly senses: HerOutSenses;
  private view: MoodView | null = null;
  /** Her own life gives way now (main.ts: the life player eases what she does): a game starts, the sleep body takes her. */
  yieldLife: (() => void) | null = null;
  /** Round 3E: every mood view her page applies, for what follows her context too (main.ts: her speech beats). */
  moodFollows: ((view: MoodView | null) => void) | null = null;
  private figure: UnboundFigure | null = null;
  private head: { contact: HeadContact | null; contactHead: Bone | null; height: number; fallback: BlushAnchors | null; reviewed: boolean } | null = null;
  private said = 0;
  private thinkingSince = -Infinity;
  /** A reply of hers is awaited (typed or spoken: the three dots), without a thinking look of its own. */
  private awaitedSince = -Infinity;
  /** I-170: her reply moved since the last frame (its words arriving, done or failed): a talk signal for one frame (the linger is the layers'). */
  private replied = false;
  private shownKey = '';
  /** The capability card's inputs for the model shown (model-card.ts): this load's profile and the host's record. */
  private profile: CardProfile | null = null;
  private held: HeldRecord | null = null;
  private cardRead = 0;
  /** Batch A: the blush calibration view for the model shown, the read it came from, and when her voice last told her face anything. */
  private calibration: BlushCalibrationView | null = null;
  private calibrationRead = 0;
  private url = '';
  private voiceAt = -Infinity;
  /** 2026-12-15: her arm report for the model built, told until the host took it (arm-tell.ts). */
  private readonly armTell: ArmTell;
  private readonly foreheadWait: ForeheadWaitPage;

  constructor(surface: HTMLElement, private readonly api: HerOutApi | null, private readonly ports: HerOutPorts, random: () => number = Math.random) {
    this.armTell = new ArmTell(api?.herFact ? report => api.herFact!('arm-reach', report) : null);
    this.face = new HerOutFace(random);
    // Batches D, F: the dance writes at the mixer level under her clips; the dance starting hands an automatic body motion back (as the window).
    this.senses = new HerOutSenses(api, recipe => WindowReactions.support(recipe, this.face.showCapabilities(), this.face.procLife.on, ''), this.face.face,
      () => this.motions.motions.gatesChanged(true, false), ports.now ? () => ports.now!() : undefined);
    this.motions = new HerOutMotions(api, ports.wallNow ? () => ports.wallNow!() : Date.now, [this.senses.music]);
    this.motions.motions.turnHands.gestureOff = () => handBeatsOff(this.face.face.capabilities()); // Codex T-1957: your gesture switch off: no hand beat
    this.motions.motions.mouth.talkingFace = (name, holdS) => this.face.face.show(name, { holdS, onset: 'quick' }, !!this.figure).ok; // I-175: a pout while she speaks
    this.face.camera = ports.camera; // batch D: the viewer's eye is where you are (refined by where pose says you sit)
    this.face.gazeFact = event => { void api?.herFact?.('gaze', event).catch(() => {}); }; // the host journals it once
    this.heard(api?.onUserGaze?.(reading => this.face.gaze.set(reading))); // only while camera pose sensing runs; null: forget at once
    this.games = new HerOutGames(ports.scene ?? null, () => ({ camera: ports.camera, width: innerWidth, height: innerHeight }), () => this.figure);
    this.games.onStart = () => this.yieldLife?.();
    this.sleep = new HerOutSleep(random);
    this.foreheadWait = new ForeheadWaitPage(api?.peekReport ? report => api.peekReport!(report) : null); // I-278
    const gamesApi = api && typeof api.rpsGet === 'function' ? api as UnboundGamesApi : null;
    this.play = gamesApi && ports.bubble ? new HerOutPlay(surface, { api: gamesApi, games: this.games, bubble: ports.bubble, blocked: () => !ports.canTouch() || !this.figure,
      head: () => ports.head?.() ?? null }) : null;
    // Batch H: her procedural life's code, on demand (as the window loads it); until it comes she is as before.
    void loadLivelinessForEngine().then(lib => { this.face.loadLife(lib); this.sleep.load(lib); }, () => { /* she stays without it */ }); // batch G: her sleep body too
    this.touch = api ? new HerOutTouch(surface, api, { region: () => this.region(), canTouch: () => ports.canTouch() && !!this.figure,
      hairStart: this.hairPinch ? (x, y) => this.hairPinch!.begin(this.hairView(), x, y) : undefined,
      blocksCheekStart: this.hairPinch ? (x, y) => this.hairPinch!.blocks(this.hairView(), x, y) : undefined,
      view: view => this.applyMood(view ?? null),
      contact: feedback => { if (feedback?.contact || feedback?.feeding) this.play?.interrupt(); this.face.setContact(feedback); // a pat or a snack: what she holds out goes back
        this.figure?.setPinch(cheekPinchOf(feedback?.pinch), { camera: ports.camera, width: innerWidth, height: innerHeight }); }, // I-256: the soft layer reads the same pinch
      pinchStrength: () => this.figure?.pinchStrength() ?? null, // I-256: how far the held cheek went, with the pinch's release
      notice: message => ports.notice?.(message), blocks: (x, y) => this.play?.covers(x, y) === true, dropZone: dropZoneOf(ports.bodyDistance) }) : null;
    this.touch?.start();
    // Your choice on the character page (or a finished check) for the model shown: her face follows it at once.
    this.heard(api?.onModelCard?.(update => { const next = heldUpdate(this.held, update); if (next) { this.held = next; this.face.setCard(cardOf(next, this.profile)); } }));
    // Batch A: the calibration slider on the character page moves her full-screen blush too; her voice's facts time her speaking face.
    this.heard(api?.onBlushCalibration?.(view => { if (this.figure && view && sameCalibrationModel(this.calibration, view)) this.useCalibration(view); else void this.readCalibration(); }));
    this.heard(api?.onSpeechFace?.(cue => this.speechFace(cue)));
  }
  /** What she hears from the host, let go in dispose. */
  private readonly offs: (() => void)[] = [];
  private heard(off: (() => void) | undefined): void { if (off) this.offs.push(off); }

  /** 2026-12-15: someone else on stage got a stage view (she is shown): her arm report again, until the host took it (arm-tell.ts). */
  tellArms(): void { this.armTell.tell(); }

  /**
   * A mood view her page applies (the touch input hands each one here: read, followed, a touch's reply; null: the scope was lost). Round 3E
   * (DeepSeek c613 §3): in another context (shared/mood/mood-context.ts) her face, her actions and what follows her context (her speech
   * beats: moodFollows) each let go of what belonged to the last one. A strand of hair you hold is let go only when it is not her any more.
   */
  applyMood(view: MoodView | null): void {
    if (!handStays(this.view, view)) this.hairPinch?.cancel();
    this.view = view;
    if (view) this.face.setMood(view); else this.face.invalidate();
    this.motions.setMood(view);
    this.moodFollows?.(view);
  }

  /**
   * Her new figure, still at rest (main.ts calls this before her first frame): her face on its slots and painted blush, and her scalp
   * measured for the touch input. `measure` was taken before the figure was made (window-model.ts measureWindowModel).
   */
  attach(figure: UnboundFigure, measure: WindowModelMeasure, scene: { reviewed: boolean; url: string }, standard: StandardBody | null): void {
    this.figure = figure;
    // 2026-12-15 (Codex T-1086): what her arms can do on this figure, per side and pose, for her turn's line (the host keys it by this model's URL).
    this.armTell.attach(armAbilityReport(figure.hands, scene.url)); // told again on her stage views until taken (arm-tell.ts, 12-15)
    this.face.attach({ body: figure, mesh: figure.mesh, profile: measure.profile, painter: measure.painter, reviewed: scene.reviewed && !standard, standard: !!standard, url: scene.url, vrm: standard });
    let contact: HeadContact | null = null, contactHead: Bone | null = figure.head, height = measure.bounds.height;
    if (standard) {
      figure.frame(0); standard.present(); // her arms come down first: the scalp is measured standing (as the window does)
      height = standard.measureShown().height;
      ({ contact, head: contactHead } = standardHeadContact(standard, height));
    } else if (figure.head) contact = probeHeadContact(figure.mesh, figure.head, eyeBones(figure.mesh), height);
    if (this.hairPinch) {
      this.hairPinch.clear();
      attachHairPinch(this.hairPinch, figure, contactHead,
        () => this.ports.hairEnabled?.() === true && this.ports.canTouch());
    }
    this.head = { contact, contactHead, height, fallback: measure.profile?.cheekAnchors ?? null, reviewed: scene.reviewed && !standard };
    this.profile = measure.profile; this.held = null;
    this.games.attach(figure.mesh); this.proxy = measure.profile?.profile?.collision ?? null;
    this.sleep.attach(figure, measure, standard);
    this.senses.attach(figure);
    this.url = scene.url; this.calibration = null;
    void this.readCard(); void this.readCalibration();
    this.motions.attach({ figure, mesh: figure.mesh, reviewed: scene.reviewed, retarget: measure.retarget, transform: measure.transform, profile: measure.profile, standard });
  }
  /** Batch A: the host's calibration for the model shown, then her blush measured with it (until it comes: the default place, as the window). */
  private async readCalibration(): Promise<void> {
    const read = ++this.calibrationRead, url = this.url;
    if (!this.figure || !this.api?.getBlushCalibration) return;
    let view: BlushCalibrationView | null = null;
    try { view = await this.api.getBlushCalibration(); } catch { view = null; }
    if (read !== this.calibrationRead || url !== this.url || !this.figure || !view?.calibration) return;
    this.useCalibration(view);
  }
  private useCalibration(view: BlushCalibrationView): void { this.calibration = view; this.face.setBlushCalibration(view.calibration, this.url); }
  /** The host's record for this model, then the card derived from it (until it comes: the card derived from the profile alone, as the window). */
  private async readCard(): Promise<void> {
    const read = ++this.cardRead, profile = this.profile;
    if (!profile || !this.api?.getModelCard) return;
    let view: unknown = null;
    try { view = await this.api.getModelCard(); } catch { view = null; }
    if (read !== this.cardRead || profile !== this.profile) return;
    this.held = holdView(view, profile);
    if (this.held) this.face.setCard(cardOf(this.held, profile));
  }
  detach(): void { this.hairPinch?.clear(); this.games.attach(null); this.sleep.attach(null); this.senses.attach(null); this.face.gaze.forget(); this.proxy = null; this.figure = null; this.head = null; this.profile = null; this.held = null; this.cardRead++; this.calibration = null; this.calibrationRead++; this.motions.attach(null); this.face.attach(null); this.touch?.reset('model'); }
  /**
   * The companion's motion layers: her face's blocks, and what they hold for her own motions. `picked`: the picked pose's URL (null: none, her
   * default stand); whether it counts as rest is the window's rule too (I-174 item 4: ../rest-pose.ts isRestPose; a reviewed stand.vmd is rest).
   */
  setClips(clips: { pose: AnimationClip | null; gesture: AnimationClip | null; expression: AnimationClip | null }, legacy: boolean, picked: string | null = null): void {
    const face = this.face.setClips(clips, legacy), asked = ++this.clipsAsked;
    void isRestPose({ picked, injected: false }, this.reviewedPose).then(rest => { if (asked === this.clipsAsked) this.motions.setClips(clips, rest, face); });
  }
  private clipsAsked = 0;
  private readonly reviewedPose = defaultPoseChecks();

  /** Her head region on this window (CSS px), for the touch input. */
  region(): TouchHeadRegion | null {
    const figure = this.figure, head = this.head;
    if (!figure?.head || !head) return null;
    const camera = this.ports.camera;
    // The cheeks as the window takes them (window-blush.ts pinchCheeks), with the calibration for this model (batch A).
    const cheeks = pinchCheeks(this.face.blush.painter?.cheeks ?? null, head.fallback, head.reviewed, this.face.blush.calibrationFor(this.url),
      this.face.blush.painter?.cheekFrame ?? null);
    return headRegion({ head: figure.head, contact: head.contact, contactHead: head.contactHead, cheeks },
      { camera, width: innerWidth, height: innerHeight, boundsHeight: head.height,
        radiusPx: (units, point) => { const ahead = aheadOf(camera, point); return ahead > 1e-3 ? this.ports.pixels(units, ahead) : 0; } });
  }
  /** You pressed a button: I-278's wait hears it. */
  pressed(x: number, y: number): void { this.foreheadWait.pressed(x, y); }
  /** A pinch on her cheek owns this press (the page's click report and pull leave it alone). */
  get pinching(): boolean { return this.touch?.pinching === true; }
  /**
   * A press on her: the page's own click report and pull get it (`press`) unless the touch input took it as a pinch (its pointerdown came
   * first) or it is on one of the game controls (`target`: the press's own element).
   */
  pagePress(press: () => void, target: EventTarget | null = null): void { if (!this.pinching && !this.touch?.shielding && !this.play?.owns(target)) press(); }
  /** A press on this part of her is not a pull now: her hand and arm while she holds your hand (the shared gate, as on the window). */
  /** A press on her is not a pull: asleep (refused up front, as in the window: I-174 item 6), or her hand is held. The host refuses asleep again. */
  pullRefused(group: PullGroup): boolean { return pullRefusal(pullGatesOf(this.view, this.games.handBusy), group) !== null; }
  /** 边说边演: may a beat start now (the window's rule, I-174 item 5): asleep, or a hand word while the game, an offer or her reach holds her arms. */
  beatGates(): SpeechBeatGates { return { ...speechBeatGatesOf(this.view, !!this.figure, this.games.games.armsHeld(false)), armsCan: this.armsCan(), faceOwned: this.face.face.faceOwned }; }
  /** A game, an offer or her reach is on (the page draws at the full rate; her own life stays out). */
  get busy(): boolean { return this.hairPinch?.active === true || this.games.busy; }

  /** I-174 item 8: the held "she is speaking" her motion gates read, the window's own (speech-owner.ts). */
  private readonly speechOwner = new SpeechOwner();
  /** I-175: read-aloud off, her bubble in the middle of a sentence (shown); a new or failed reply drops her waiting mouth shapes (main.ts beats). */
  private readonly shownSentence = new ShownSentence();
  private readonly shownPauses = new ShownPauses();
  /** The held "she is speaking" as of her last frame (I-184's mouth gate reads it). */
  private speakingHeld = false;
  /** I-184: may her close moment's pucker start now (I-175's one rule: never while she speaks, never mid-sentence, nothing else on her mouth). */
  closeMouth(): { mayStart: boolean; speaking: boolean } {
    const world = { held: this.speakingHeld, sentenceOpen: this.shownSentence.open(Date.now() / 1000), free: !this.pinching };
    return { mayStart: closedMouthMayStart(world), speaking: world.held };
  }
  /** I-184: no game, offer or reach for your hand holds her arms (a hug never fights them). */
  armsFree(): boolean { return !this.games.games.armsHeld(false); }
  /** I-192 follow-up (Codex T-261): the engine can move her arms on this model (no figure yet: not known, taken as yes). */
  armsCan(): boolean { return this.figure?.armsCan ?? true; }
  /** Her side of the close moments' hooks (src/unbound/director/close-moment.ts CloseMomentHooks), for main.ts. */
  closeHooks(): { mouth(): { mayStart: boolean; speaking: boolean }; armsFree(): boolean; armsCan(): boolean } {
    return { mouth: () => this.closeMouth(), armsFree: () => this.armsFree(), armsCan: () => this.armsCan() };
  }
  dropWaitingMouth(): void { this.motions.motions.speechBeatsReleased('cancelled'); } // her speech was cancelled, errored or a new reply began: waiting mouth shapes and (2026-11-26) an action waiting for a show go
  /** The owners' wrapper (out-face.ts wrap). */
  wrap(inner: IdleBody): IdleBody { return this.face.wrap(inner); }
  frame(delta: number, inner: IdleBody, env: HerOutEnv): HerFaceOut {
    const at = this.ports.pointer?.(); // I-278: your pointer resting on her forehead (nothing with the switch off, nor while another figure is on its way in)
    if (at) this.foreheadWait.frame(performance.now(), at, () => this.ports.head?.() ?? null, env.shown && !!this.figure && !env.adjusting && !env.walking && !touchHasHer(this.face.contact), { width: innerWidth, height: innerHeight });
    if (this.thinkingSince > -Infinity && performance.now() - this.thinkingSince > THINKING_MAX_MS) this.endThinking();
    // Batch C: what holds her now, for her own motions (before her body's frame: they play inside it).
    const card = this.face.face.capabilities();
    this.motions.frame({ shown: env.shown && !!this.figure, adjusting: env.adjusting, pulled: env.pulled === true, walking: env.walking, contact: this.face.contact,
      speaking: this.speakingHeld = this.speechOwner.speaking(this.speechOwner.frame(delta, env.speaking || env.voiced)), preparing: false, thinking: this.face.face.thinkingActive, lidsHeld: this.face.lids, blink: this.face.naturalBlink,
      mouthOff: card?.mouth?.choice === 'off', eyesOff: card?.closeEyes?.choice === 'off',
      showing: this.senses.reactions.showing, reacting: this.senses.reactions.reacting, waving: () => this.senses.reactions.wavingHand, music: this.senses.music.moving, // batches D, F: declared owners of the window's gates
      voice: env.voice, sentenceOpen: this.shownSentence.open(Date.now() / 1000) }); // I-175: read-aloud off, mid-sentence: a closed-mouth shape waits
    // Batch B: the games' clocks first, their arms and lean then ride on her face's goals (the reach eases them in and out).
    const p = env.pointer, pointer = p ? { x: p.x / Math.max(1, innerWidth) * 2 - 1, y: 1 - p.y / Math.max(1, innerHeight) * 2 } : null; // -1..1, y up
    const games = this.figure ? this.games.frame(delta, { pointer, proxy: this.proxy }) : null;
    const motionEnv = this.motions.env();
    // Batch G: her sleep (the doze as goals, the sleep body as the figure's overlay, planned where she stands); its breath, its hold on her place.
    const figure = this.figure, sleep = figure ? this.sleep.frame(delta, sleepInput(this.face, this.view, { adjusting: env.adjusting, playing: this.games.busy,
      gameHead: games?.head === true, headPicked: headPicked(motionEnv.blocks), walking: env.walking, speaking: env.speaking || env.voiced, thinking: this.thinkingSince > -Infinity },
      { camera: this.ports.worldCamera ?? this.ports.camera, width: innerWidth, height: innerHeight, scene: this.ports.scene ?? null, floor: this.ports.floor })) : null;
    // Batches D, F: the music, then her reactions over the games' face (the window's order), the show and the nod for her procedural life.
    const senses = this.senses.frame(delta, { env: motionEnv, said: Math.max(this.thinkingSince, this.awaitedSince) > performance.now() - THINKING_MAX_MS, view: this.view, walking: env.walking, base: games?.activity ?? null, game: this.games.games.rpsActive,
      proxy: this.proxy, yawn: this.motions.motions.yawnCue, sleepCue: (base, nowMs) => this.sleep.sleep.poseCueView(base, nowMs), gates: this.motions.motions.lifeGates(motionEnv),
      fullBody: !env.adjusting, cover: cue => { void this.motions.motions.playHerAction({ ...cue, action: 'cover-yawn' }); } });
    Object.assign(this.face, { activity: senses.activity, show: senses.show, showBlocked: senses.showBlocked, beat: senses.beat, dancing: senses.dancing, musicFace: senses.musicFace });
    figure?.setOverlay(withReaction(sleep?.overlay ?? null, senses.overlay));
    if (figure && sleep && typeof env.breath === 'number') figure.setBreath(env.breath * sleep.breath);
    const talking = this.replied || this.thinkingSince > -Infinity; this.replied = false; // I-170
    if (this.face.real.on) this.look(delta);
    const out = this.face.frame(delta, inner, { ...env, nowMs: Date.now(), talking,
      performing: ownMotionHolds(this.motions, this.senses.reactions.reacting), games: this.games.busy, close: env.adjusting && !env.pulled, asleep: sleep?.performing === true, headPicked: headPicked(motionEnv.blocks) }, (face, owner) => withOutGames(sleep ? withSleep(face, sleep) : face, games, owner));
    figure?.setPuff(out.face?.puff ?? null); // the soft layer's puff reads her face (a pout, a chew, speech's ease), read only
    figure?.setSoftFace(out.face?.softFace ?? null); // the soft layer's box, the same way
    if (this.sleep.holdPlace(sleep?.performing === true, this.ports.home?.() ?? null, this.ports.bubble?.cardsUp?.())) this.yieldLife?.(); // she does not walk while she is down
    this.murmurs();
    return this.games.busy && !out.performing ? { ...out, performing: true } : out; // her learned idle steps aside while she plays
  }
  /** I-107: where the things she may look at are, asked every 100 ms while that feature is on; the others stand where the stage says. */
  private lookIn = 0;
  private look(delta: number): void {
    const { real, realScreen } = this.face;
    realScreen.aspect = innerWidth / Math.max(1, innerHeight); realScreen.others = this.ports.others?.() ?? [];
    realScreen.character = this.view ? deriveDispositions(this.view.parameters) : null;
    real.onEvent ??= event => { void this.api?.herFact?.('real-looking', { event }).catch(() => {}); };
    if (!this.api?.sights || (this.lookIn -= delta) > 0) return;
    this.lookIn = 0.1;
    void this.api.sights().then(reading => { real.set(reading); }, () => { /* nothing to look at */ });
  }
  /** 梦话: a silent "zzz…" in her bubble now and then while she sleeps (bubble only; not over a reply on screen). */
  private murmurs(): void {
    for (const murmur of this.sleep.sleep.takeMurmurs()) {
      const bubble = this.ports.bubble;
      if (!bubble || bubble.shown) continue;
      const id = `sleep-murmur:${murmur.id}`;
      bubble.receive({ id, type: 'delta', text: murmur.text }); bubble.receive({ id, type: 'done', text: '' });
    }
  }
  /** Her place is held while she is down (the page hands her no new place then). */
  get holdsPlace(): boolean { return this.sleep.holdsPlace; }
  /** After her frame: the offer's prop in her hand, the target on her hand, the buttons beside her head. */
  after(width: number, height: number): void { if (!this.figure) return; this.games.after(); this.play?.place(width, height); }

  // ---- the page's cues ---------------------------------------------------------------------------------------------------------
  /** You sent a line: she waits for her reply with her thinking look (until its first words). */
  userSaid(): void { this.face.setThinking(`said-${++this.said}`); this.thinkingSince = performance.now(); }
  /** Her reply is on its way (the three dots): a song in her gives you her face back; nothing else of hers changes. */
  replyAwaited(): void { this.awaitedSince = performance.now(); }
  /** Her reply started (its first words), finished or failed: the thinking look eases back. */
  replyMoved(): void { this.awaitedSince = -Infinity; this.endThinking(); this.replied = true; }
  /** I-301: the speech actor's line to her face's one blink rhythm (main.ts hands it to 边说边演). */
  get blinkCues(): BlinkCuePort { return this.face.blinkCues; }
  /** One wrist, one owner: her hands' registry (window-turn-hands.ts, the small window's own module); 边说边演 passes her beats' hands through it. */
  get turnHands(): TurnHands { return this.motions.motions.turnHands; }
  /** Her action of a reply waits while the opening beat holds that reply's words back (director/speech-beat.ts), so her hand does not move first (Codex T-1764). */
  holdForWords(speech: { holds(replyId: string): boolean }): void { this.turnHands.wordsHeld = turn => speech.holds(turn); }
  /** The bubble's text on screen: the speaking accents time themselves by it (the companion's "shown" cue with reading aloud off). */
  shown(state: { id: string; rev: number; text: string; visible: boolean } | null, voiced: boolean): void {
    if (state?.visible && !voiced) this.shownSentence.note(state.text, Date.now() / 1000); // I-175: is a sentence still being shown
    // I-301: her words without her voice reached a sentence end or a pause mark: a moment for a blink (with her voice, its pauses are).
    if (this.shownPauses.note(state?.visible ? state.id : null, state?.text ?? '') && !voiced) this.face.blinkMoment('pause');
    if (!state?.visible || !state.text.trim() || !bubbleTimesAccents(this.voiceAt, performance.now())) return;
    const key = `${state.id}:${state.rev}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.face.speechCue({ kind: 'start', key: `${state.id.slice(0, 160)}#shown`, text: state.text, voiced });
  }
  /** Batch A: a fact from her voice (a heard segment starts, its loudness, a stop): her speaking face follows it, as the companion's does. */
  speechFace(cue: unknown): void { this.voiceAt = performance.now(); this.face.speechCue(cue); }
  private endThinking(): void { if (this.thinkingSince === -Infinity) return; this.thinkingSince = -Infinity; this.face.setThinking(null); }

  /** After her body's frame and her mouth: a face shape of hers (她的动作) over every other face writer. */
  afterBody(delta: number): void { this.motions.afterBody(delta); }
  /** Something of her own motions is moving (the page draws at the full rate). */
  get moving(): boolean { return this.motions.moving || this.senses.moving; }
  dispose(): void { for (const off of this.offs.splice(0)) off(); this.hairPinch?.clear(); this.senses.dispose(); this.touch?.dispose(); this.play?.dispose(); this.games.dispose(); this.motions.dispose(); this.face.attach(null); }
}

