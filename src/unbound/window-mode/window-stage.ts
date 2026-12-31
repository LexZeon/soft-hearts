/**
 * I-154 / I-176: Unbound's engine drawing her in the companion window and in the control window's preview (docs/claude/2026-11-19-unbound-in-window.md,
 * docs/claude/2026-11-23-i176-delete.md). Since I-176 step 3 it is the only stage: the old one (src/stage/MmdStage.ts) and the developer switch that chose
 * between them are deleted; the wiring (src/wiring/stage-wiring.ts createStage) makes this in both windows.
 *
 * What is the same as the companion's own stage, on purpose:
 *  - the canvas (class mmd-canvas, transparent, pixel ratio ≤ 1.5), the lights, the camera from settings.camera and its framing
 *    (stage-framing.ts), so she stands where she stood. Unbound's body puts her soles on its floor (figure.floorUnits up); the
 *    camera is lifted by the same amount, so the picture does not move;
 *  - click-through: the same pixel probe (StagePixelProbe), read after each render, so pointer-passthrough.ts works unchanged;
 *  - her face anchor (the reply bubble, the game buttons) and the head region (pats) are measured the companion's way.
 * What is Unbound's: her body (figure.ts), its idle layer, its mouth and its personal-feel filter (window-body.ts). She never walks
 * here, and nothing reaches the host but host-ports.ts. Not here yet: not-yet.ts. This file only wires; which file holds what (each batch's
 * layers, the stage members in window-stage-games.ts and window-stage-motions.ts, model loading in window-model.ts) is in README.md here.
 */
import { Scene, SRGBColorSpace, WebGLRenderer, type Bone } from 'three';
import { fileOrderRenderer } from '../../foundation/draw-order';
import { addStageLights, clamp, loadLivelinessForEngine, loadMusicForEngine, StageContextRecovery, StagePixelProbe, wholeRenderer, type BlushAnchors, type PaceReason, type ShowCapabilities, type StageOptions, type StageSurface } from '../../stage';
import { uiText } from '../../foundation/ui-language';
import type { CollisionProxy } from '../../../shared/actions';
import { setStanceOn } from '../../../shared/stage';
import type { AppSettings } from '../../../shared/foundation/settings';
import { loadBundledIdle, type BundledIdle } from '../motion/bundled-idle';
import { setReactionStudyEnabled } from './reaction-study';
import { WindowStageModel } from './window-stage-model'; // a model on and off; under it T-790 listening, on by default
import { WindowReadouts, type ReadoutSources } from './window-readouts';
import { loadPickedMotions } from './window-stage-picked-motions';
import { motionKeyOf } from './window-handover';
import { WindowGames } from './window-games';
import { WindowMotions } from './window-motions';
import { WindowReactions } from './window-reactions';
import { WindowBody, unboundPageBeside } from './window-body';
import { WindowCameraEdit } from './window-camera';
import { WindowPointer } from './window-stage-pointer';
import { followPixelRatio } from './window-pixels';
import { WindowFog } from './window-stage-fog'; // 2026-12-05: the glass fog of the press's 「试一下」
import { windowDiagnosticsOn, windowReadoutSources } from './window-stage-readout-sources';
import { WindowPull, type WindowPullPorts } from './window-pull';
import { WindowPhysics } from './window-physics';
import { WindowPace } from './window-pace';
import { WindowFace } from './window-face';
import { headPicked, NO_MOTION_BLOCKS, showCapabilitiesOf, type MotionBlocks, type WindowFaceRig } from './window-face-rig';
import { pinchCheeks, WindowBlushState } from './window-blush';
import type { WindowStageHost } from './host-ports';
import { DEFAULT_CAMERA, WindowView, type HeadContact } from './window-view';
import { WindowLiveliness } from './window-liveliness';
import { ownMotionHolds } from './window-head-rhythm';
import { ownLifeSuppressed } from './window-stand-still';
import { windowOwnLifeFor, type WindowOwnLife } from './window-own-life';
import { WindowStageTools } from './window-stage-tools';
import type { WindowPreviewGrants } from './preview-port';
import type { WindowPreviewStage } from './window-previews';
import { unboundGlOptions } from '../gl-options'; // 2026-11-24: the high-performance chip (docs/claude/2026-11-24-stage-smooth.md)
import { GroundShadow } from '../ground-shadow';
import { setGroundShadowOn } from '../../../shared/unbound/ground-shadow';

type S = StageSurface;

export class UnboundWindowStage extends WindowStageModel implements StageSurface {
  readonly pixelProbe = new StagePixelProbe();
  protected readonly renderer: WebGLRenderer;
  private readonly ground: GroundShadow; // ../ground-shadow: does nothing with its setting off
  protected readonly scene = new Scene();
  /** Batch 4: 猜拳, 递东西, 牵手 (window-games.ts); their stage members are window-stage-games.ts. */
  protected readonly games = new WindowGames(this.scene, () => this.body?.figure ?? null);
  /** Batch 5: her own motions (window-motions.ts), her reactions and the shows (window-reactions.ts); stage members: window-stage-motions.ts. */
  protected readonly motions: WindowMotions;
  protected readonly reactions: WindowReactions = new WindowReactions(() => this.face.taste, steps => this.playSecret(steps));
  /** Batch 6: her own life, music and tears (window-own-life.ts); the music's stage members: window-stage-music.ts. */
  protected readonly ownLife: WindowOwnLife;
  /** What the picked motions hold for her own motions (window-face-rig.ts motionBlocks). */
  protected blocks: MotionBlocks = NO_MOTION_BLOCKS;
  protected lastLids = 0;
  /** The profile's collision proxy (the game's raised hand keeps clear of her body by it). */
  protected proxy: CollisionProxy | null = null;
  /** The companion's camera and framing, lifted with her, and the screen projections (window-view.ts). */
  protected readonly view: WindowView;
  protected get camera() { return this.view.camera; }
  private readonly resizeObserver: ResizeObserver;
  private readonly pointerKeys = new WindowPointer(); // window-stage-pointer.ts
  /** T-711: the wiring asks before each cursor poll and hands the reply to the returned check (a stale reply is dropped). */
  beginCursorPoll(): () => boolean { return this.pointerKeys.begin(); }
  private forgetCursor(): void { this.pointerKeys.forget(); }
  protected readonly cameraEdit: WindowCameraEdit;
  protected readonly idle: Promise<BundledIdle | null>;
  protected settings: AppSettings | null = null;
  protected body: WindowBody | null = null;
  protected head: Bone | null = null;
  protected eyes: Bone[] = [];
  protected contact: HeadContact | null = null;
  /** The bone the head contact was measured against (the figure's head; for a VRM, the model's own head). */
  protected contactHead: Bone | null = null;
  /** Batch 3 (row 22): the profile's estimate of her cheeks, for the pinch where the blush probe found none. */
  protected cheekFallback: BlushAnchors | null = null;
  protected modelUrl = '';
  protected motionKey = '';
  /** The body whose picked motions are in (or failed to load): a settings pass shows no other. */
  protected posedBody: WindowBody | null = null;
  protected modelGeneration = 0;
  private settingsGeneration = 0;
  protected pendingModel: Promise<void> = Promise.resolve();
  protected styleValue: number;
  protected disposed = false;
  private frameId = 0;
  /** Batch 2: her face, this model's painted blush, and the blush's binding. */
  protected readonly face = new WindowFace();
  protected faceRig: WindowFaceRig | null = null;
  protected readonly blush = new WindowBlushState();
  protected readonly physics = new WindowPhysics();
  protected readonly pace = new WindowPace();
  protected readonly pull = new WindowPull(this.pullPorts());
  private pullPorts(): WindowPullPorts {
    return { figure: () => this.body?.figure ?? null, view: () => ({ camera: this.camera, width: this.container.clientWidth, height: this.container.clientHeight }),
      shown: () => this.takesTouch(), mood: () => this.moodView, handBusy: () => this.games.hands.active };
  }
  protected presence = 0;
  protected presenceTarget = 0;
  protected firstShown = false;
  /** Batch 3: procedural life, the sleep pose and body, who she looks at with pose sensing; one frame composed (window-liveliness.ts). */
  protected readonly lively: WindowLiveliness;
  /** Batch 7: 试一下, the control window's preview mode (with `grants` only) and the diagnostics (window-stage-tools.ts); window-stage-previews.ts. */
  protected readonly tools: WindowStageTools;
  protected loaded: ReturnType<WindowPreviewStage['model']> = null;
  /** I-176: the canvas readouts the pretrial and the smokes poll (window-readouts.ts). */
  private readonly readouts: WindowReadouts;

  constructor(private readonly container: HTMLElement, protected readonly options: StageOptions, protected readonly host: WindowStageHost,
    style = 0, protected readonly random: () => number = Math.random, grants: WindowPreviewGrants | null = null) {
    super();
    this.motions = new WindowMotions(host, () => this.motionEnv());
    this.face.handGate = hands => this.motions.turnHands.gate(hands); // one wrist, one owner within a reply (window-turn-hands.ts)
    this.motions.hostCues = !grants; // the control window's preview never does what the host's cues ask (she is not there)
    this.motions.mouth.talkingFace = (name, holdS) => this.showExpression(name, { holdS, onset: 'quick' }).ok; // I-175: a pout while she speaks
    this.ownLife = windowOwnLifeFor(options, this.face, () => this.motions.gatesChanged(true, false)); // batch 6; the dance starts: an automatic body motion hands back
    this.face.onBlushCue = state => this.options.onBlushCue?.(state); // 体验记录 'blush-stage': the old stage's wiring (stage-wiring.ts onBlushCue)
    this.styleValue = style;
    this.renderer = wholeRenderer(fileOrderRenderer(new WebGLRenderer(unboundGlOptions(true))));
    followPixelRatio(this.renderer);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.ground = new GroundShadow(this.renderer);
    const canvas = this.renderer.domElement;
    canvas.className = 'mmd-canvas';
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;opacity:0;';
    canvas.dataset.windowEngine = 'unbound'; // the isolated screenshot check reads which engine drew her
    // A lost WebGL context comes back by itself (src/stage/context-recovery.ts); the message only when it stays lost.
    this.contextRecovery = new StageContextRecovery(canvas, { restored: () => { this.pixelProbe.forgetContext(); this.tools?.contextBack(); },
      stuck: () => this.options.onError?.(uiText('显卡上下文已丢失，请重新打开窗口恢复模型。')), recovered: () => this.options.onStatus?.(uiText('模型已就绪'), 'ready') });
    container.append(canvas);
    addStageLights(this.scene);
    this.idle = (() => { const page = unboundPageBeside(location.href); return page ? loadBundledIdle(page) : Promise.resolve(null); })();
    this.lively = new WindowLiveliness(event => { try { this.options.onGazeAttention?.(event as never); } catch { /* a record only */ } }, random);
    void loadLivelinessForEngine().then(lib => { if (!this.disposed) { this.lively.life.load(lib); this.lively.sleep.load(lib); this.ownLife.herLife.load(lib); } }, () => { /* she stays without them */ });
    void loadMusicForEngine().then(lib => { if (!this.disposed) this.ownLife.music.load(lib); }, () => { /* no music then */ });
    this.view = new WindowView(container, options, { cameraSet: camera => this.cameraEdit?.setCamera(camera) });
    this.cameraEdit = new WindowCameraEdit(canvas, DEFAULT_CAMERA, { apply: camera => this.view.setCamera(camera), changed: camera => this.options.onCameraChange?.(camera),
      mode: enabled => this.options.onCameraEditChange?.(enabled), reset: () => { this.frame('full'); }, canEdit: () => !this.disposed && this.hostVisible && !document.hidden });
    this.view.setCamera(DEFAULT_CAMERA);
    // Batch 7: the control window's preview gets the grants (preview-port.ts); the companion window none (its authoring previews answer false).
    this.tools = new WindowStageTools(this.scene, grants, this.previewStage(), options.onMotionGlitch, () => this.moodView?.developerMode === true);
    this.physics.previewOnly = !!grants; // the old stage's previewOnly: no physics runs in the preview
    if (!grants && host.reportSoft) this.softReport.connect(report => host.reportSoft!(report)); // 「软软的」 page: only the companion window reports
    this.readouts = new WindowReadouts(canvas, windowDiagnosticsOn(() => this.moodView?.developerMode === true), this.readoutSources());
    const visual = this.tools.preview?.visual;
    if (visual) this.motions.setPreview({ plan: () => visual.plan(), resolveFor: (id, token) => visual.resolveFor(id, token), failed: () => visual.failed(),
      protectedMorphs: () => [this.faceRig?.slots.blink ?? -1, this.faceRig?.slots.a ?? -1, this.face.blushMorph()].filter(index => index >= 0) });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resize();
    this.frameId = requestAnimationFrame(this.tick);
  }

  protected gameView() { return { camera: this.camera, width: this.container.clientWidth, height: this.container.clientHeight, shown: !this.disposed && this.hostVisible && !document.hidden }; }
  protected pictureParts() {
    return this.body ? { renderer: this.renderer, scene: this.scene, camera: this.camera, head: this.head, height: this.view.bounds.height, centerX: this.view.bounds.centerX } : null;
  }
  // Batch 5 (window-stage-motions.ts): what her motions, reactions and shows read of the stage.
  protected motionOwner(): object | null { return this.body?.figure.mesh ?? null; }
  protected lifeOn(): boolean { return this.lively.life.on; }
  protected musicView() { return this.moodView; }
  protected wakePace(reason: PaceReason): void { this.pace.wake(reason); }
  protected showCapabilities(): ShowCapabilities | null {
    return this.body && !this.disposed ? showCapabilitiesOf(this.faceRig, { head: !!this.head, upperBody: this.body.paceBones[1] !== null, eyes: this.eyes.length > 0,
      blush: !!this.blush.painter || this.face.blushMorph() >= 0 }) : null;
  }
  /** Batch 7: the preview pauses while its window is hidden (the model let go; loaded again when shown), as the old stage's control window. */
  private syncPreviewPause(shown: boolean): void {
    const mode = this.tools.preview;
    if (!mode || this.disposed || shown === !mode.suspended) return;
    mode.suspended = !shown;
    if (shown) { if (this.settings) void this.applySettings(this.settings); return; }
    this.settingsGeneration++; this.modelGeneration++; this.clearModel(); this.modelUrl = this.motionKey = ''; this.pendingModel = Promise.resolve();
    this.renderer.clear(); this.options.onStatus?.(uiText('预览已暂停 · 重开窗口自动恢复'));
  }
  protected visibilityChanged(visible: boolean): void { if (!visible) { this.face.arrive(); this.hairPinch?.drop(); this.forgetCursor(); this.tools.modelGone(); this.motions.notShown(); } this.syncPreviewPause(visible && !document.hidden); }
  /** The personal-feel strength (the developer switch's slider), applied in place. */
  setStyle(value: number): void { this.styleValue = Number.isFinite(value) ? clamp(value, 0, 1) : 0; this.body?.setStyle(this.styleValue); }

  // ---- settings, model and motions ----
  async applySettings(settings: AppSettings): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.settingsGeneration;
    if (!settings.pet.followMouse) this.forgetCursor(); // no-pet-ok: settings key
    this.settings = settings;
    this.lively.headRhythm.set(settings.headRhythm); // I-269 「待着时头动得多少」
    setReactionStudyEnabled(settings.smileEyesOnReturn === true ? true : null); // T-956: on at run time; off falls back to the knob (default off)
    setGroundShadowOn(settings.groundShadow === true); // 「脚下的影子」: from the next frame
    setStanceOn(settings.easyStand !== false); // I-292 「她站着时松一点」: on unless the owner turned it off; at run time, eased both ways (window-stance.ts)
    if (this.tools.preview && (!this.hostVisible || document.hidden)) { this.syncPreviewPause(false); return; } // batch 7: paused while hidden
    this.body?.figure.setBreath(settings.pet.breath ?? 0.5);
    const url = settings.model?.url ?? '';
    if (url === this.modelUrl && !this.swapping) this.takeCamera(true);
    if (url !== this.modelUrl) { this.modelUrl = url; this.motionKey = ''; this.pendingModel = this.loadModel(url); void this.options.whileLoading?.(this.pendingModel); if (!this.swapping) this.takeCamera(false); }
    await this.pendingModel;
    if (this.disposed || generation !== this.settingsGeneration || url !== this.modelUrl) return;
    const loadedAs = this.modelGeneration;
    const motion = motionKeyOf(settings);
    const body = this.body;
    if (body && motion !== this.motionKey) {
      this.motionKey = motion;
      try {
        // Read and measured in window-stage-picked-motions.ts (her default stand when no pose is picked; the reviewed stand is not "a picked pose").
        const { clips, legacy, face, blocks } = await loadPickedMotions(settings, this.host, body, this.transform, this.defaultPose, this.faceRig?.slots.a ?? -1, this.head);
        if (this.body === body && this.motionKey === motion) {
          // Not on screen yet (before she fades in): her first motions are simply there, as full-screen's before her first frame.
          body.figure.setClips(clips, legacy, { unseen: this.presence === 0 && this.presenceTarget === 0 });
          this.holdFor(face, blocks);
        }
      } catch (error) { this.options.onError?.(uiText('动作载入失败：{0}', error instanceof Error ? error.message : String(error))); }
      if (this.body === body && this.motionKey === motion) this.posedBody = body;
    }
    // A pass that found them still loading (a setting saved just then) leaves showing her to the loading pass: never her unposed rest shape.
    // Overtaken by a model switch or reload: the outgoing body goes on fading out.
    if (loadedAs === this.modelGeneration && this.body === body && this.posedBody === body) this.reveal();
  }

  /** 拖动调镜头 (I-154): the companion's own camera controls on this canvas. */
  setCameraEditMode(enabled: boolean): void { this.cameraEdit.set(enabled); }
  private resize(): void {
    const width = Math.max(1, this.container.clientWidth), height = Math.max(1, this.container.clientHeight);
    this.view.resize(width, height);
    this.renderer.setSize(width, height, false);
    if (!this.disposed && this.visible) { this.render(); this.shade(); } // resizing clears the buffer: present the same picture now
  }

  // ---- what the wiring tells her: window-stage-inputs.ts ----
  // Her face's members (speaking, thinking, the card, the blush, the 「边说边演」 entries) are in window-stage-face.ts.
  protected faceShown(): boolean { return !this.disposed && this.hostVisible && !document.hidden; }
  protected armsHeldNow(): boolean { return this.games.armsHeld(this.pull.engaged); }
  getInteractionRegion(): ReturnType<S['getInteractionRegion']> {
    const region = this.computeRegion();
    if (region) this.readouts.writeRegion(region);
    return region;
  }
  private computeRegion(): ReturnType<S['getInteractionRegion']> {
    if (!this.head || !this.body || !this.contact || !this.hostVisible || this.swapping) return null; // the outgoing one is not touched
    // Batch 3 (row 22 捏脸): the cheeks too, the companion's rule (window-blush.ts pinchCheeks).
    const cheeks = pinchCheeks(this.blush.painter?.cheeks ?? null, this.cheekFallback, this.faceRig?.reviewed === true,
      this.blush.calibrationFor(this.modelUrl), this.blush.painter?.cheekFrame ?? null);
    const region = this.view.interactionRegion({ head: this.head, contact: this.contact, contactHead: this.contactHead, cheeks });
    return region ?? null;
  }

  // ---- every frame ----
  protected get visible(): boolean { return this.hostVisible && !document.hidden && this.container.clientWidth > 0 && this.container.clientHeight > 0; }
  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    this.frameId = requestAnimationFrame(this.tick);
    // The old stage's frame clock and pace (window-pace.ts): the fps setting is the ceiling; away or asleep and still, fewer frames.
    this.hairWake();
    const frame = this.pace.accept(now, this.settings?.pet.fps, { hostVisible: this.hostVisible, documentHidden: document.hidden,
      width: this.container.clientWidth, height: this.container.clientHeight }, this.moodView?.fatigue?.phase === 'asleep');
    this.readouts.decided(frame, now);
    if (!frame.render) { if (frame.reason !== 'throttled') { this.hairPinch?.drop(); this.pixelProbe.cancel(); this.physics.setShown(false); this.motions.notShown(); this.ownLife.notShown(this.blush.painter); this.tools.notShown(); } return; }
    this.physics.setShown(true);
    const { delta, physicsDelta } = frame;
    this.speechOwner.frame(delta, this.speakingSources.size > 0); // I-174 item 8: the held value her motion gates read this frame
    this.stepPresence(physicsDelta * 1000);
    this.cameraEdit.update(delta);
    const body = this.body;
    this.softReport.tick(body?.figure ?? null, this.moodView?.characterId ?? ''); // 「软软的」 page: what the soft layer can do on this model (most frames: nothing)
    // Batch 4: the game, an offer, her reach for your mouse (window-games.ts): their clocks, then their arms as the reach's targets.
    // Batch 6 (window-own-life.ts): the music and her own life's activity, the base the games' faces lay over.
    const env = this.motionEnv(), rate = this.listenFrame(delta, env), own = this.ownLife.frame(delta * rate, { owner: body?.figure.mesh ?? null, env, lifeGates: this.motions.lifeGates(env),
      reactionHoldsBody: this.reactions.holdsBody, armsHeld: this.games.armsHeld(false), nowMs: Date.now(), clock: this.listenClock(delta) });
    const games = this.games.frame(delta, { mesh: body?.figure.mesh ?? null, pointer: this.pointer, follow: this.settings?.pet.followMouse ?? true, camera: this.camera, proxy: this.proxy,
      base: own.activity });
    const cap = this.tools.beforeBody(delta, body?.figure.mesh ?? null, env, this.motions.bodyGates(env)); // batch 7: 试一下, the previews' gates and weights
    this.motions.frame(); // batch 5: the gates of her own motions for this frame (inside her body's frame), a face shape's writes off
    if (body) {
      const eyes = this.view.eyesOnWindow(this.eyes, this.head);
      const { pointer, observedX } = this.pointerKeys.frame(delta, this.pointer.x, this.pointer.y, eyes), ownLife = this.listenOver(this.ownLifeFrame(delta, body));

      // Her face, procedural life, sleep and who she looks at, composed and handed to her body (window-liveliness.ts).
      const face = this.lively.frame(delta, body, this.face, { view: this.moodView, rig: this.faceRig, pointer, observedX, eyes,
        env: { shown: true, adjusting: this.cameraEdit.interacting || this.pull.engaged, voiced: body.mouth?.voiced === true,
          speaking: this.speakingSources.size > 0, armsHeld: this.games.armsHeld(this.pull.engaged), capability: cap,
          tasteBusy: this.reactions.showing || this.reactions.reacting || this.games.busy },
        follow: this.settings?.pet.followMouse ?? true, pat: this.pat, breath: this.settings?.pet.breath ?? 0.5, pulled: this.pull.engaged, // no-pet-ok: settings.pet is the stored settings key
        handHeld: this.games.busy, games, adjusting: this.cameraEdit.interacting, thinking: this.face.thinkingActive, typing: this.typing,
        camera: this.camera, lift: this.view.lift, width: this.container.clientWidth, height: this.container.clientHeight, scene: this.scene,
        reactions: this.reactionFrame(delta, body), music: own.music, ownLife, performing: ownMotionHolds(this.motions, env.reacting), headPicked: headPicked(this.blocks), still: this.idleHold.frame(delta) }, physicsDelta);
      this.lastLids = face.lids;
      this.mouthLog.frame(delta, body.mouth?.voiced === true, body.mouth?.lastReading, this.face.mouthWord); // 2026-11-22 嘴型记录
      this.ownLife.tears(delta, this.blush.painter, { view: this.moodView, adjusting: this.behaviorBlocked || this.cameraEdit.interacting, faceBlocked: this.face.owners().face, nowMs: Date.now(), preview: cap }); // row 25 (batch 7: 试一下 能流泪)
      this.motions.afterBody(delta); // a face shape (她的动作) over every other face writer
      for (const murmur of this.lively.takeMurmurs()) { try { this.options.onSleepMurmur?.(murmur); } catch { /* the bubble's own */ } } // 梦话
      this.blush.painter?.update(face.blushPath === 'painted' ? face.blush : 0, face.blushSize);
      if (this.blush.previewing && !this.face.previewing) { this.blush.previewing = false; this.refreshBlush(true); }
      this.view.reportFaceAnchor(now, this.head, () => this.games.rpsRaisedArm());
      this.hairAfter(physicsDelta);
      this.games.after(this.camera); // the offer's prop in her hand, the click target on her hand
    }
    this.render();
    this.fogFrame(delta, body);
    const physicsBones = body ? this.physics.movingBones() : [], clips = this.motions.clips;
    this.tools.afterRender({ mesh: body?.figure.mesh ?? null, camera: this.camera, height: this.view.bounds.height, gl: this.renderer.getContext() as WebGL2RenderingContext,
      canvas: this.renderer.domElement, physicsBones: this.physics.outputBones(), frameMs: physicsDelta * 1000,
      props: () => this.lively.sleep.propCorners(), env, playing: { chat: clips?.chat.getState().active === true, action: clips?.action.active === true,
        body: (clips?.bodyTracks().length ?? 0) > 0, herLife: !!this.moodView?.herLife?.activity && this.moodView.herLife.activity !== 'company', transition: false } }); // row 45
    this.physics.publish(this.options.onPhysicsState, this.disposed); // the control window's physics form (support, switches, status)
    this.shade(); // after the probe and the stray watch have read the frame: the shadow takes no click
    this.readouts.drawn();
    this.pace.drawn(now, physicsDelta, { touch: this.pat || this.pull.engaged, camera: this.cameraEdit.interacting, speaking: this.speakingSources.size > 0,
      fading: this.presence !== this.presenceTarget, stepping: body?.figure.moving === true || this.lively.moving || this.games.busy || this.motions.moving
        || this.reactions.active || this.reactions.showing || this.face.taste.active || this.ownLife.moving || this.tools.busy || this.arbiter.active, body: body?.paceBones ?? [],
      physics: physicsBones });
  };
  /** 贴 v2 B: the glass fog of the press's 「试一下」 (window-stage-fog.ts). */
  private fog: WindowFog | null = null;
  private fogFrame(delta: number, body: WindowBody | null): void {
    (this.fog ??= new WindowFog(this.container)).frame(delta, body, this.camera, this.visible && this.presence > 0);
  }
  /** What the readouts read of the stage's parts (window-readouts.ts), each only in developer mode. */
  private readoutSources(): ReadoutSources {
    return windowReadoutSources({ region: () => this.computeRegion(), camera: () => this.camera, size: () => ({ width: this.container.clientWidth, height: this.container.clientHeight }),
      presence: () => this.presence, speaking: () => this.speakingSources.size > 0, inputBlocked: () => this.inputBlocked, body: () => this.body, faceRig: () => this.faceRig, idleHold: () => this.idleHold,
      tools: this.tools, face: this.face, pace: this.pace, motions: this.motions, physics: this.physics, ownLife: this.ownLife, blush: this.blush, lively: this.lively, games: this.games });
  }
  /** I-174 item 1: what the window knows for her own small things, and the player's goals this frame (window-arbiter.ts). */
  private ownLifeFrame(delta: number, body: WindowBody) {
    this.arbiter.situation({ shown: this.visible && this.presence > 0, typing: this.typing, waiting: this.face.thinkingActive, speaking: this.speakingSources.size > 0,
      playing: this.games.busy, view: this.moodView });
    this.arbiter.start();
    return this.arbiter.frame(delta, { sense: null, heightM: body.figure.heightM }, ownLifeSuppressed({ asleep: this.lively.smallThingsHeld, pulled: this.pull.engaged,
      adjusting: this.cameraEdit.interacting, still: this.idleHold.still })); // 待机定格 holds them too (window-stand-still.ts)
  }
  private render(): void {
    followPixelRatio(this.renderer);
    this.renderer.render(this.scene, this.camera);
    if (!this.pixelProbe.idle) this.pixelProbe.afterRender(this.renderer.getContext() as WebGL2RenderingContext, this.renderer.domElement);
  }
  private shade(): void { this.ground?.draw(this.body?.figure, this.camera, this.scene); }
  /** A hidden page draws no frame, so what a frame would let go of is let go here. */
  private pageVisibility(): void { if (document.hidden) { this.physics.setShown(false); this.pixelProbe.cancel(); this.visibilityChanged(false); } else this.syncPreviewPause(this.hostVisible); }
  private readonly onVisibility = () => this.pageVisibility();
  private readonly contextRecovery: StageContextRecovery;

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cameraEdit.dispose();
    this.fog?.dispose();
    cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.contextRecovery.dispose();
    this.clearModel();
    this.motions.dispose();
    this.arbiter.halt();
    this.ownLife.music.dispose();
    this.games.dispose();
    this.pixelProbe.dispose();
    this.tools.dispose();
    this.ground?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
