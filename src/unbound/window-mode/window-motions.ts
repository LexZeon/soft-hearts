/**
 * I-154 batch 5 (docs/claude/2026-11-20-unbound-window-batch5.md): her own motions in the companion window on Unbound's engine, the
 * companion's rules (src/stage/mmd/gesture.ts, body.ts, face.ts) on this engine's state:
 *  - row 30 聊天手势: a chat gesture the host grants for a reply (MoodView.gesture) plays through the figure's clip layer (window-clips.ts);
 *  - row 31 她的动作: one of her one-shot actions (a test command's cue). A body action plays through the clip layer, a face shape through
 *    the face exclusive (src/stage/face-exclusive.ts), written over every other face writer for its short while. Every cue gets her answer
 *    (played / missing / unfit / busy / failed) through the host port's reportHerAction, as the companion's stage gives it;
 *  - row 32 自动身体动作: the host's automatic body motion plan (MoodView.body) through the companion's BodyMotionController and
 *    BehaviorBodyPlayer in the figure's own mixer, and the behaviour faces (MoodView.behavior) through BehaviorMotionPlayer.
 * "禁止" only stops a new one starting: what plays gives way smoothly (window-clips.ts hands the pose back; her actions and the faces fade by
 * their own clocks). The user's touch, pull and window moves come first. Hidden, or the model going away: everything stops at once.
 * Only the host port (host-ports.ts) reaches the host. The maintainer QA stand (a developer check of the old stage) is not here.
 */
import type { AnimationClip, SkinnedMesh } from 'three';
import { BehaviorBodyPlayer, BehaviorMotionPlayer, BodyMotionController, FaceExclusive, bodyMotionTarget, universalTarget, type BodyStageGates, type HerLifeStageGates, type StageModelProfile } from '../../stage';
import type { StageMotionRetarget } from '../../actions';
import { WindowChatGesture } from './window-chat-gesture';
import type { VmdDataTransform } from '../../foundation/vmd';
import { loadLibraryClip, mirroredTransform } from './window-motion-load';
import { herActionOnBody } from '../../../shared/actions';
import { HER_ACTION_DETAILS, HER_ACTION_PART_NAMES, HER_ACTION_SPECS, canonicalVmdClipDuration, herActionMissing, isHerActionCue,
  type BodyMotionResource, type ChatGestureCue, type HerActionCue, type HerActionHow, type HerActionMode, type HerActionSpec, type HerActionStatus,
  type StandardBone } from '../../../shared/actions';
import { profileBoneState, profileFingerCount, profileFingerNames } from '../../../shared/stage';
import type { MoodView } from '../../../shared/mood';
import type { UnboundFigure } from '../figure';
import type { WindowStageHost } from './host-ports';
import { CLOSED_BODY_GATES, WindowClips } from './window-clips';
import type { WindowMotionEnv } from './window-motion-env';
import { stillHoldsChat, withStillGates } from './window-stand-still';
import type { VisualPreviewPlan } from './window-previews';
import type { BehaviorMotionResource } from '../../../shared/actions';
import { MouthActions } from './window-mouth-actions';
import { LoadLifecycle } from './window-load-lifecycle';
import { HeldStart } from './window-held-start';
import { HerActionWait, actionTouchesShow, waitLimitMs } from './window-her-wait';
import { FirstWriteReceipt } from './window-first-write';
import { TurnHands } from './window-turn-hands';
import { turnScope } from './window-turn-order';
import { sameMoodContext, wantsHoldsBody } from '../../../shared/mood';
import type { LoadEnd } from './window-load-lifecycle';
import { WindowFaceActions } from './window-face-action';
import { ActionLife } from './window-action-life';
import { actionBusyOf, faceBusyOf } from './window-busy';
import { closedMouthMayStart } from '../../../shared/behaviors/part-mix/closed-mouth';

export type { WindowMotionEnv } from './window-motion-env';

export interface WindowMotionModel {
  figure: UnboundFigure;
  mesh: SkinnedMesh;
  /** The host said this is the reviewed Gene. */
  reviewed: boolean;
  retarget: StageMotionRetarget | null;
  transform: VmdDataTransform | undefined;
  profile: StageModelProfile | null;
  /** A VRM on the standard skeleton (its face is presented after the frame). */
  standard: boolean;
  /**
   * I-164 (docs/claude/2026-11-20-vrm-gaps.md): a VRM's face for her face shapes (src/unbound/model/standard-face.ts standardFaceOf): the face
   * exclusive writes the standard morphs over this face, then present() shows what it wrote. Absent on a VRM: face shapes report failed.
   */
  standardFace?: { mesh: ConstructorParameters<typeof FaceExclusive>[0]; present(): void } | null;
}

/** What happened to the last cue (diagnostics and tests). */
export interface HerActionInfo { cueId: string; action: string; status: HerActionStatus; missing: string[]; detail: string }

const UNFIT = '这个动作不适合当前模型';
export { loadLibraryClip };

export class WindowMotions {
  private model: WindowMotionModel | null = null;
  clips: WindowClips | null = null;
  private face: FaceExclusive | null = null;
  private readonly faceLayers: { index: number; value: number }[] = [];
  private view: MoodView | null = null;
  private behaviorToken = '';
  /** Row 30 (window-chat-gesture.ts): her gesture for a reply, a talk move or a captured clip. */
  readonly talk = new WindowChatGesture({ now: () => this.now(), env: () => this.env(), model: () => this.model, clips: () => this.clips, epoch: () => this.loads.epoch,
    resolve: (cueId, token) => this.host.resolveChatGesture(cueId, token), unfit: sha => this.unfit(sha),
    open: env => !this.disposed && !this.chatBlocked(env) && !env.pinch && !this.clips?.action.active });
  private readonly actionIds = new Set<string>();
  private actionGeneration = 0;
  /** T-971: "played" waits for the first written frame (window-first-write.ts). */
  private readonly firstWrite = new FirstWriteReceipt();
  /** C-520: one lifecycle for everything still loading (window-load-lifecycle.ts). */
  private readonly loads = new LoadLifecycle();
  private readonly actionClips = new Map<string, Promise<AnimationClip>>();
  /** T-215: her face shapes (window-face-action.ts). */
  private readonly faceActions = new WindowFaceActions({ model: () => this.model, face: () => this.face, disposed: () => this.disposed, loads: () => this.loads,
    mouth: () => this.mouth, key: () => this.scopeKey(), now: () => this.now(), env: () => this.env(), faceBusy: (scope, env) => this.faceBusy(scope, env),
    resolve: cueId => this.host.resolveHerAction(cueId) });
  private readonly bodyConsumed = new Set<string>();
  info: HerActionInfo | null = null;
  /** 哈欠捂嘴: the P1 yawn offered with the hand as one local cue on the same clock (window-reactions.ts reads it). */
  yawnCue: { id: string; at: number } | null = null;
  private disposed = false;
  /**
   * 2026-11-26: there is one her for the user. Her own decisions (a cue from the host: her action, her chat gesture) play only where she is
   * (the small window or full-screen); the control window's preview sets this false and ignores them, so it never does what she did not
   * (the host counts only the companion's answer). The user's own 试一下, the previews and the preview's idle life are not cues and stay.
   */
  hostCues = true;
  /** 2026-11-26: her action that meets a show sharing its body part waits for it (window-her-wait.ts); one at most. */
  private readonly wait = new HerActionWait();
  /** The held action is void (stop, a cancelled or new reply, another character or conversation, the model gone, not on screen): never played late. */
  dropWaitingAction(): void { this.wait.drop(this.now()); this.turnHands.drop(this.now()); }
  /** One wrist, one owner within a reply (window-turn-hands.ts). */
  readonly turnHands = new TurnHands({ scope: () => this.scopeKey(), actionLive: id => { const s = this.clips?.action.getState(); return !!s?.active && s.id === id; },
    now: () => this.now(), armsDrawn: () => this.model?.figure.hands.active === true, canDraw: (side, pose) => this.model?.figure.hands.can(side, pose) ?? true,
    waving: () => this.env().waving ?? null, withdrawing: spare => this.takeBackHeld(spare) });
  private readonly heldStart = new HeldStart();
  private takeBackHeld(spare: string | null): void {
    const clips = this.clips, id = clips && this.heldStart.takeBack(spare, this.scopeKey(), clips.action, clips.actionHeld);
    if (!clips || !id) return;
    if (this.firstWrite.pendingId === id) this.firstWrite.settle(HER_ACTION_DETAILS.turnGone); else clips.action.cancel();
  }
  /** I-175: a pout while she speaks talks through; a cheek puff waits for a pause (window-mouth-actions.ts). The stage sets `mouth.talkingFace`. */
  readonly mouth = new MouthActions();

  constructor(private readonly host: WindowStageHost, private readonly env: () => WindowMotionEnv, private readonly now: () => number = Date.now) {}

  private scopeKey(view = this.view): string { return turnScope(view); } // her character and conversation (round 3D, Codex T-1961)
  private unfit(sha256: string | null | undefined): boolean { return !!sha256 && this.model?.retarget?.fitOf(sha256)?.status === 'hidden'; }

  /** A new model (or none): the old one's clips stop at once (it is going away); this one gets its own players. */
  attach(model: WindowMotionModel | null): void {
    this.turnHands.reset(this.now()); this.dropWaitingAction(); this.firstWrite.settle(HER_ACTION_DETAILS.noModel);
    this.clips?.dispose(); this.model?.figure.setMotionLayer(null);
    this.face?.cut('model'); this.restoreFace(); this.endLoads(false);
    this.clips = null; this.face = null; this.model = model;
    this.talk.clear(); this.actionClips.clear(); this.faceActions.clear();
    this.actionGeneration++; this.yawnCue = null;
    if (!model || this.disposed) return;
    const clips = this.clips = new WindowClips(model.mesh, this.now);
    model.figure.setMotionLayer(clips);
    const unfit = (sha: string) => this.unfit(sha);
    clips.behavior = new BehaviorMotionPlayer(model.mesh, {
      targetSupported: model.reviewed, universal: () => this.model === model ? universalTarget(model.retarget) : null, // I-038
      resolve: (cueId, token) => this.preview?.resolveFor(cueId, token) ?? this.host.resolveBehaviorMotion(cueId, token), // batch 7: a visual preview's own grant
      load: (resource, mesh) => loadLibraryClip(resource.url, mesh, model.transform).then(clip => { if (unfit(resource.sha256)) throw new Error(UNFIT); return clip; }),
      suits: sha => !unfit(sha),
    });
    const target = bodyMotionTarget(model.reviewed, model.retarget); // I-038: any model the retarget maps
    const player = new BehaviorBodyPlayer({ ...model.figure.behaviorBodyBindings({ allowBaseProjection: true }), standardName: target.standardName });
    clips.bodyTracks = () => { const state = player.getState(); return state.active ? state.trackNames : []; };
    clips.body = new BodyMotionController(model.mesh, {
      targetSupported: target.supported, consumedIds: this.bodyConsumed, player, now: this.now,
      getPlan: (token, observation) => this.host.getBehaviorBodyPlan(token, observation),
      resolve: (cueId, token) => this.host.resolveBehaviorBody(cueId, token),
      load: (resource, mesh) => this.loadBodyClip(resource, mesh, model.transform),
      // R29c: a revoked motion hands the pose it showed back to the running base (window-clips.ts), never a cut.
      release: (tracks, stop) => clips.handOff(tracks, stop),
    });
    this.face = new FaceExclusive(model.standardFace?.mesh ?? model.mesh);
    this.update();
  }

  private loadBodyClip(resource: BodyMotionResource, mesh: SkinnedMesh, transform: VmdDataTransform | undefined): Promise<AnimationClip> {
    let frames = -1;
    return loadLibraryClip(resource.url, mesh, transform, count => { frames = count; }).then(clip => {
      if (this.unfit(resource.sha256)) throw new Error(UNFIT);
      // R19: the parser's frames/30 is the one duration on both sides.
      if (canonicalVmdClipDuration(clip, frames) !== resource.durationMs) throw new Error('Body source duration mismatch.');
      return clip;
    });
  }

  /**
   * The mood view: a new character or mood token hands back her automatic body motion and chat gesture (that token's host cues); a chat
   * gesture granted for it starts. Leaving the context (character, token or conversation: shared/mood/mood-context.ts; round 3D, Codex T-1962:
   * the token stays when the user starts a new conversation) is `leave`.
   */
  setMood(view: MoodView | null): void {
    const previous = this.view;
    const changed = !!previous && (!view || previous.characterId !== view.characterId || previous.token !== view.token);
    if (changed) this.clips?.body?.cancel();
    if (changed || (previous?.gesture && !view?.gesture)) { this.talk.drop(); this.clips?.yieldChat(); }
    this.view = view;
    if (previous && !sameMoodContext(previous, view)) this.leave();
    this.update();
    if (view?.gesture && this.hostCues) void this.playChatGesture(view.gesture, view.token);
  }

  /** A gate changed between frames (typing, a window move, a touch, input focus): what must give way does, the plans are re-read. */
  gatesChanged(cancelBody: boolean, yieldChat: boolean): void {
    if (cancelBody) this.clips?.body?.cancel();
    if (yieldChat) this.clips?.yieldChat();
    this.update();
  }

  /** The automatic body motion's gates (the companion's bodyGates, on this engine's state). */
  bodyGates(env = this.env()): BodyStageGates {
    const view = env.view, clips = this.clips;
    if (!clips || !this.model) return CLOSED_BODY_GATES;
    return {
      ready: view?.body?.mode !== 'maintainer-qa', // the QA stand is the old stage's developer check
      enabled: !!view?.expressions && (view.snapshot?.intensity?.posture ?? 0) > 0,
      visible: env.shown,
      manualPose: env.blocks.manualPose, manualGesture: env.blocks.manualGesture, manualExpression: env.blocks.face,
      manualHead: env.blocks.head && (env.blocks.manualPose || env.blocks.manualGesture), dynamicPose: env.blocks.dynamicPose || env.walking === true,
      cameraOrWindow: env.behaviorBlocked || env.adjusting,
      inputBlocked: env.behaviorBlocked || env.inputBlocked || env.typing,
      directContact: env.pat || env.feeding || env.pinch || env.hover || env.pulled || (!!view && view.snapshot?.phase !== 'idle'),
      music: env.music === true, speaking: env.speaking, waitingForReply: env.thinking,
      chatGesture: clips.chat.getState().active || !!view?.gesture || clips.action.active || wantsHoldsBody(view),
    };
  }

  /**
   * Row 34: the owners her reactions to your pose give way to (the old stage's HerLifeStage gates): the user here (typing, speaking, a
   * reply, a touch, a window or camera move, a chat gesture, a show), a higher owner of her body, her sleep.
   */
  lifeGates(env = this.env()): HerLifeStageGates {
    const view = env.view, phase = view?.fatigue?.phase, gates = this.bodyGates(env), clips = this.clips;
    const bodyMotion = !!clips && clips.bodyTracks().length > 0;
    return {
      expressive: view?.expressions === true,
      engaged: env.typing || env.speaking || env.thinking || gates.directContact || env.behaviorBlocked || env.adjusting || !!clips?.chat.getState().active
        || !!view?.gesture || env.showing || env.music === true,
      bodyOwned: env.blocks.manualPose || env.blocks.manualGesture || env.blocks.dynamicPose || gates.manualHead || bodyMotion || clips?.action.active === true,
      asleep: env.asleep || view?.fatigue?.sleeping === true || phase === 'falling-asleep' || phase === 'asleep' || phase === 'micro-awake',
      posture: view?.snapshot?.intensity?.posture ?? 0, ...(this.turnHands.raised.length ? { handsRaised: this.turnHands.raised } : {}),
    };
  }

  /** The chat gesture gives way this frame (the companion's chatGestureFrameBlocked; asleep here is the sleep body). */
  chatBlocked(env = this.env()): boolean {
    const view = env.view;
    return env.give || env.hands || env.behaviorBlocked || env.typing || env.adjusting || env.blocks.chatGesture || !view?.expressions
      || view.snapshot?.intensity?.posture === 0 || env.pat || env.feeding || env.hover || env.asleep || env.pulled || stillHoldsChat(env);
  }

  /** Who holds her for a body action now, in the note's words (empty: free). A higher owner wins; the action does not queue. */
  actionBusy(mode: HerActionMode, env = this.env(), sharesShow = true): string { return actionBusyOf(mode, env, sharesShow, this.clips?.action.active === true); }

  /** Who holds the mouth or the lids for a face shape now (the companion's faceActionBusy). */
  faceBusy(scope: 'mouth' | 'eyelids', env = this.env()): string { return faceBusyOf(scope, env, !!this.face?.busy(scope)); }

  /** The plans read again with the gates as they are now (the body motion and the behaviour faces). */
  private update(env = this.env()): void {
    const clips = this.clips, view = this.view;
    if (!clips) return;
    clips.bodyGates = withStillGates(this.bodyGates(env), env); // C-493: 待机定格 holds her stance (and the stand's weight)
    clips.body?.update(view?.body, view?.token ?? '', clips.bodyGates);
    const gates = {
      enabled: !!view?.expressions && (view.snapshot?.intensity?.expression ?? 0) > 0, visible: env.shown, faceBlocked: env.blocks.face,
      directContact: env.pat || env.feeding || env.hover, windowAdjusting: env.behaviorBlocked, cameraAdjusting: env.adjusting,
      protectedMorphIndices: [] as number[], naturalBlink: env.blink,
    };
    // Batch 7 (row 43): the control window's visual preview plays instead of the mood's faces (window-previews.ts).
    const plan = this.preview?.plan() ?? null, preview = plan?.kind === 'cue' ? plan : null;
    if (plan?.kind === 'composition') {
      if (!clips.behavior) return;
      const preview = plan;
      this.behaviorToken = preview.token;
      if (!preview.resource) { clips.behavior.update(null, preview.token, gates); return; } // its grant is still on the way
      if (preview.strength <= 0) { this.preview?.failed(); return; } // no mood view: refused, as on the old stage
      // Easing out: the gates that made it end do not cut it (it fades from where it is); the composition's own checks stay.
      const shown = preview.fading ? { ...gates, faceBlocked: false, directContact: false, windowAdjusting: false, cameraAdjusting: false } : gates;
      const value = preview.strength * preview.weight;
      if (value <= 1e-4) clips.behavior.update(null, preview.token, shown);
      else if (!clips.behavior.setComposition(preview.resource, preview.token, { ...shown, protectedMorphIndices: this.preview?.protectedMorphs() ?? [] }, value)) this.preview?.failed();
      return;
    }
    // Behaviour faces: a new conversation's token waits until the old faces have faded (the player cuts on a token change).
    const token = preview ? preview.token : view?.token ?? '';
    const holdOld = token !== this.behaviorToken && clips.behavior?.getState().active === true;
    if (!holdOld) this.behaviorToken = token;
    if (preview && !holdOld) clips.behavior?.consumeSuppressed(view?.behavior ?? null);
    clips.behavior?.update(holdOld ? null : preview ? preview.plan as never : view?.behavior ?? null, this.behaviorToken, gates);
  }

  /** Batch 7 (row 43): the control window's visual preview (window-previews.ts) for the behaviour-face player; null: none. */
  private preview: { plan(): VisualPreviewPlan | null; resolveFor(cueId: string, token: string): Promise<BehaviorMotionResource> | null; failed(): void;
    protectedMorphs(): number[] } | null = null;
  setPreview(source: WindowMotions['preview']): void { this.preview = source; }
  /** The plans read again now (a preview started or ended). */
  refreshFaces(): void { this.update(); }

  /** Each frame, before her body's frame: the gates for what plays, and the face shape's writes taken off (it writes last). */
  frame(): void {
    this.restoreFace();
    this.turnHands.settle(); // a beat's hand that came down holds nothing any more (window-turn-hands.ts)
    this.life.tick(this.now()); // a clip still on its way when its cue's life ends: answered busy (window-action-life.ts)
    if (this.wait.pending || this.turnHands.waiting) {
      const w = this.env(), asleep = w.asleep || w.view?.fatigue?.sleeping === true;
      this.wait.tick({ now: this.now(), showing: w.showing, shown: w.shown, asleep }); this.turnHands.tick(this.now(), w.shown, asleep);
    }
    const clips = this.clips;
    if (!clips) return;
    const env = this.env();
    if (!env.shown) { this.endLoads(true); this.firstWrite.settle(HER_ACTION_DETAILS.hidden); if (clips.moving) clips.stopAll(); clips.actionGate = { yield: false, cut: true }; return; }
    if (clips.chat.getState().active && this.chatBlocked(env)) clips.yieldChat();
    clips.chat.moves.heard = { open: env.voice ?? 0, speaking: env.speaking };
    const mode = clips.action.getState().mode ?? 'arms';
    clips.actionGate = { cut: false, yield: env.pat || env.feeding || env.pinch || env.hover || env.behaviorBlocked || env.adjusting || env.rps || env.give
      || env.hands || (mode === 'arms' ? env.blocks.chatGesture : env.blocks.head && (env.blocks.manualPose || env.blocks.manualGesture)) || (env.showing && mode !== 'arms') }; // an arms action and the show use different parts: both go on (the show's are head, upper body, face)
    this.update(env);
  }

  /** Nothing is drawn (hidden, minimised, no size): what plays stops at once and nothing resumes later (the old stage's notRendering). */
  notShown(): void {
    this.endLoads(true);
    this.dropWaitingAction(); this.firstWrite.settle(HER_ACTION_DETAILS.hidden);
    const clips = this.clips;
    if (clips && (clips.moving || clips.behavior?.getState().active)) clips.stopAll();
    if (this.faceActive) this.face?.cut('hidden');
  }

  /** After her body's frame (her mouth included): a face shape writes its group over every other face writer. */
  afterBody(delta: number): void {
    this.firstWrite.check(this.now());
    const face = this.face, mesh = this.model?.mesh;
    if (!face || !mesh) return;
    this.startWaitingMouth(face);
    const live = face.active('mouth') || face.active('eyelids');
    let cancel: Partial<Record<'mouth' | 'eyelids', string | null>> | undefined;
    if (live) {
      const env = this.env(), manual = env.blocks.face || env.blocks.mouth, preview = env.showing;
      cancel = {
        mouth: env.speaking || env.preparing ? 'speech' : env.feeding ? 'feeding' : manual ? 'manual' : preview ? 'preview' : null,
        eyelids: env.lidsHeld > 0.02 || env.pat || env.pinch ? 'closure' : manual ? 'manual' : preview ? 'preview' : env.view?.fatigue?.sleeping === true ? 'sleep' : null,
      };
      if (cancel.mouth === 'speech') this.mouth.speechTakes(face.getState().mouth?.id ?? null, this.now()); // I-175: a pout carries on as the expression
    }
    face.frame(delta, { key: this.scopeKey(), cancel }, mesh.morphTargetInfluences, this.faceLayers);
    this.model?.figure.setPuffAction(face.virtual('puff'), face.virtual('pout')); // the cheek-puff action's shape (a model with none of its own) and a pout action's strength: the soft layer reads them, next frame
    if (this.faceLayers.length) this.model?.standardFace?.present(); // I-164: a VRM shows what the face shape wrote this frame
  }
  /**
   * I-175: a closed-mouth shape that waited for a pause starts now if it may: never while the held "she is speaking" is on (or she is about
   * to), never mid-sentence with read-aloud off, only when every other owner of her mouth lets it (closedMouthMayStart, part-mix).
   */
  private startWaitingMouth(face: FaceExclusive): void {
    if (!this.mouth.queue.size) return;
    const env = this.env(), held = env.speaking || env.preparing;
    // `free`: the other owners only (speech is `held`, asked by the rule itself), so the rule alone decides about speech.
    const world = { held, sentenceOpen: env.sentenceOpen === true, free: this.faceBusy('mouth', { ...env, speaking: false, preparing: false }) === '' };
    const next = this.mouth.queue.frame(this.now() / 1000, world);
    if (!next || !closedMouthMayStart(world)) return;
    if (next.face !== face || next.request.key !== this.scopeKey()) return; // another model or conversation since: not played
    if (face.request(next.request) === true) next.played();
  }

  /** I-175: a cancelled reply, a new reply or a new conversation: the closed-mouth shapes still waiting never play. */
  dropWaitingMouth(): void { this.loads.cancelMouth(); this.mouth.cancel(); }
  /** The lifecycle ends what is loading. `answer`: the window hid, each caller still waiting hears once. */
  private endLoads(answer: boolean | LoadEnd): void { this.loads.end(answer === true ? 'hidden' : answer || null); this.mouth.cancel(); }
  /**
   * Round 3E (DeepSeek c613 §7): she left the context her waiting actions came in. Each is answered once and none starts in the next one: the
   * show wait and the hands' wait, the replies' actions on their way (round 3D), a clip that took her body and has not written a frame yet
   * (nobody has seen it: whichever part of the context moved, whether it names a reply or not; DeepSeek c614 §8), every clip still asked for or
   * loading, a mouth shape waiting for a pause. What already plays goes on.
   */
  private leave(): void {
    this.dropWaitingAction();
    this.turnHands.left(); this.firstWrite.settle(HER_ACTION_DETAILS.turnGone);
    this.endLoads('left'); this.actionGeneration++;
  }
  /** The reply's speech beats let go (shared/behaviors/speech-beats/interface.ts SpeechBeatRelease): a cancelled or new reply voids what waited for the mouth or for a show. */
  speechBeatsReleased(reason: 'ended' | 'cancelled' | 'new' | 'line', turn?: string): void { const spare = this.turnHands.released(reason, turn); if (reason === 'cancelled' || reason === 'new') { this.dropWaitingMouth(); this.wait.drop(this.now(), spare ?? undefined); } } // the reply beginning spares its own waiting action, by whichever path (c610 §7; full screen's beginning: c612 §1); the hands' own wait: turnHands.released

  /** The face shape's writes put back (before anything else writes her face this frame). */
  private restoreFace(): void {
    const influences = this.model?.mesh.morphTargetInfluences;
    if (influences) for (let k = this.faceLayers.length - 1; k >= 0; k--) influences[this.faceLayers[k].index] = this.faceLayers[k].value;
    this.faceLayers.length = 0;
  }

  playChatGesture(cue: ChatGestureCue, token: string): Promise<void> { return this.talk.play(cue, token); }

  // ---- row 31: her actions -------------------------------------------------------------------------------------------------------
  /** The host's cue (desk:her-action): only where she is; the preview ignores it without a word (the host takes the companion's answer only). */
  async playHostAction(value: unknown): Promise<void> { if (this.hostCues) await this.playHerAction(value); }
  /**
   * 她的动作 (T-211): one cue from the host, played once on this model. A missing part, a motion the fit check hides here, a moment a higher
   * owner holds her: she says so (reportHerAction) and does not queue it.
   */
  async playHerAction(value: unknown): Promise<void> {
    if (!isHerActionCue(value) || this.disposed || this.now() > value.expiresAt) return;
    const cue = value;
    if (this.actionIds.has(cue.id)) return;
    this.actionIds.add(cue.id);
    if (this.actionIds.size > 64) this.actionIds.delete(this.actionIds.values().next().value!);
    await this.runHerAction(cue, HER_ACTION_SPECS[cue.action], this.now(), 0, 'waited', true);
  }
  /** Body actions answered (each cue once: a withdrawal, a wait's end and a late load never answer it twice). */
  private readonly answered = new Set<string>();
  /** Actions whose clip is on its way, given up when their cue's life runs out (window-action-life.ts; DeepSeek c608 2.2). */
  private readonly life = new ActionLife();

  /**
   * One run of her action (the first, or the one after waiting `waited` ms for a show that shared its body part). `arrived`: when the cue came;
   * the wait is counted from there. How it met a show goes back with her answer (shared/foundation/her-action-how.ts).
   */
  private async runHerAction(cue: HerActionCue, spec: HerActionSpec, arrived: number, waited: number, after: HerActionHow = 'waited', first = false): Promise<void> {
    const turn = after === 'after-hand' || after === 'after-words'; // T-1766: started after a hand came down or her words came out; the time is to its first frame
    let how: { how: HerActionHow; waitedMs?: number } | undefined = waited > 0 || turn ? { how: after, waitedMs: waited } : undefined;
    const report = (status: HerActionStatus, missing: string[] = [], detail = '') => {
      if (detail === HER_ACTION_DETAILS.turnGone) how = { how: 'dropped', waitedMs: Math.max(0, this.now() - arrived) }; // its reply or its context is gone: dropped, wherever it was
      if (spec.mode !== 'face') { // one answer per body action (window-turn-order.ts): whichever of its ends comes first
        if (this.answered.has(cue.id)) return;
        this.answered.add(cue.id); if (this.answered.size > 64) this.answered.delete(this.answered.values().next().value!);
        this.turnHands.close(cue.id);
      }
      this.info = { cueId: cue.id, action: cue.action, status, missing, detail };
      const told = how && (status === 'played' || how.how === 'timeout' || how.how === 'dropped') ? (turn && status === 'played' ? { ...how, waitedMs: Math.max(0, this.now() - arrived) } : how) : undefined; // a wait ended by another reason is not "waited"
      void this.host.reportHerAction({ cueId: cue.id, status, missing, detail, ...told })?.catch?.(() => {});
    };
    const touches = actionTouchesShow(spec);
    /** A show holds her (and shares this part): the latest such action waits for it, the older one is answered; false: answer busy as before. */
    const hold = (busy: string): boolean => {
      const limitMs = waitLimitMs(cue, arrived);
      if (busy !== HER_ACTION_DETAILS.preview || !touches || limitMs <= 0 || this.disposed) return false;
      this.wait.hold({ cue, since: arrived, limitMs, resume: ms => { void this.runHerAction(cue, spec, arrived, ms); },
        giveUp: (why, ms) => { how = { how: why, waitedMs: ms }; report('busy', [], HER_ACTION_DETAILS.preview); } }, this.now());
      return true;
    };
    if (spec.mode === 'face') { await this.faceActions.play(cue, spec, report, hold); return; }
    // Third round (window-turn-order.ts): an action naming its reply is on its way until its clip takes her body; a newer reply withdraws it
    // wherever it is (waiting, asking, loading), and an older reply's late cue never starts.
    if (first && cue.turn) {
      const withdraw = () => report('busy', [], HER_ACTION_DETAILS.turnGone);
      if (this.turnHands.admit(cue.id, cue.turn, withdraw) === 'old') { withdraw(); return; }
    }
    const gone = () => this.turnHands.withdrawn(cue.id);
    if (gone()) return;
    const model = this.model, clips = this.clips, generation = ++this.actionGeneration, key = this.scopeKey(), epoch = this.loads.epoch;
    if (!model || !clips) { report('failed', [], HER_ACTION_DETAILS.noModel); return; }
    // X-321: a body action starts only in the character and conversation it arrived in.
    const moved = () => this.disposed || this.model !== model || this.clips !== clips || this.actionGeneration !== generation || this.loads.epoch !== epoch || this.scopeKey() !== key;
    const stale = () => moved() || this.now() > cue.expiresAt;
    const profile = model.profile?.profile ?? null;
    const has = (slot: StandardBone) => { const state = profileBoneState(profile, slot); return state === true ? !!model.profile?.bone(slot) : state; };
    // Finger ownership round 4 (her-action-side.ts; Codex T-1946): her wave on the hand that can move: mirrored on the left when only the left arm is whole.
    const onBody = herActionOnBody(spec, has); spec = onBody.spec;
    if (spec.mode === 'face') return; // never (only an arms wave changes side); keeps the face check above in force for the types below
    const before = herActionMissing(spec, has, undefined, profileFingerCount(profile));
    if (before.length) { report('missing', before); return; }
    const busy = this.actionBusy(spec.mode, undefined, touches);
    if (busy) { if (!hold(busy)) report('busy', [], busy); return; }
    // A beat's hand it needs is not down yet, or (full screen) its reply's words are held back: it waits (window-turn-hands.ts), here and again just before it starts.
    const handHeld = () => this.turnHands.held(cue, spec, arrived, this.now(), (ms, what) => { void this.runHerAction(cue, spec, arrived, ms, what === 'words' ? 'after-words' : 'after-hand'); },
      (told, what) => { how = told; report('busy', [], what === 'words' ? HER_ACTION_DETAILS.turnWords : HER_ACTION_DETAILS.turnHand); });
    if (handHeld()) return;
    // Hidden: answered while still current. She left the context it came in (round 3E): answered once (a reply's action was already, in `leave`).
    const ended = (why: LoadEnd) => {
      if (this.now() >= cue.expiresAt || (why === 'hidden' && stale())) return;
      report('busy', [], why === 'left' ? HER_ACTION_DETAILS.turnGone : HER_ACTION_DETAILS.hidden);
    };
    const unhide = this.loads.onEnd(ended);
    let spent = false;
    const unwatch = this.life.watch(cue.id, cue.expiresAt, () => { spent = true; if (!moved() && !gone()) { how = { how: 'timeout', waitedMs: Math.max(0, this.now() - arrived) }; report('busy', [], HER_ACTION_DETAILS.slow); } });
    try {
      const resource = await this.host.resolveHerAction(cue.id);
      if (gone() || spent || stale()) return;
      if (resource?.action !== cue.action || resource.sha256 !== spec.sha256 || typeof resource.url !== 'string') { report('failed', [], HER_ACTION_DETAILS.resource); return; }
      const clipKey = onBody.mirrored ? resource.sha256 + ':left' : resource.sha256;
      let pending = this.actionClips.get(clipKey);
      if (!pending) {
        pending = loadLibraryClip(resource.url, model.mesh, onBody.mirrored ? mirroredTransform(model.transform) : model.transform).then(clip => { clip.duration = spec.durationFrames / 30; return clip; });
        this.actionClips.set(clipKey, pending);
        const held = pending;
        void held.catch(() => { if (this.actionClips.get(clipKey) === held) this.actionClips.delete(clipKey); });
      }
      const clip = await pending;
      if (gone() || spent || stale()) return;
      unwatch();
      if (this.unfit(resource.sha256)) {
        // T-213: which part, when the fit check held it back because this skeleton hangs a body part elsewhere.
        const structure = model.retarget?.fitOf(resource.sha256)?.issues.some(issue => issue.startsWith('structure:')) === true;
        const parts = structure ? (model.retarget?.plan?.structure ?? []).map(row => HER_ACTION_PART_NAMES[row.bone] ?? row.bone) : [];
        report('unfit', parts, parts.length ? HER_ACTION_DETAILS.structure : UNFIT); return;
      }
      const names = new Set(clips.action.bindable(clip, spec.durationFrames / 30));
      const bound = (slot: StandardBone) => { const bone = model.profile?.bone(slot); return !!bone && names.has(`.bones[${bone.name}].quaternion`); };
      const fingers = { left: 0, right: 0 }, joints = profileFingerNames(profile);
      for (const name of names) { const side = joints.get(/^\.bones\[(.+)\]\.quaternion$/.exec(name)?.[1] ?? ''); if (side) fingers[side]++; }
      const after = herActionMissing(spec, has, bound, fingers);
      if (after.length) { report('missing', after); return; }
      const still = this.actionBusy(spec.mode, undefined, touches);
      if (still) { if (!hold(still)) report('busy', [], still); return; }
      if (handHeld()) return;
      // One upper-body overlay at a time: a chat gesture in flight hands back first (R29d), then the action fades in over it.
      if (clips.chat.getState().active) clips.yieldChat();
      if (!touches && this.env().showing) how = { how: 'with-show' }; // her hands and the show's face go on together, each on its own channel
      if (!clips.action.play({ id: cue.id, action: spec.id, clip, mode: spec.mode, durationS: spec.durationFrames / 30, rate: spec.rate, strength: spec.strength })) {
        report('failed', [], HER_ACTION_DETAILS.noTracks); return;
      }
      this.turnHands.began(cue, spec);
      this.heldStart.began(cue.id, cue.turn, this.scopeKey());
      // 哈欠捂嘴: the hand is the action; the yawn itself (mouth, lids, chin) is the P1 one, started on the same clock at the hand's first written frame (window-reactions.ts).
      this.firstWrite.begin(cue.id, clips.action, report, this.now(), () => this.actionBusy(spec.mode, undefined, touches) || HER_ACTION_DETAILS.yielded,
        () => { if (spec.companion === 'yawn') this.yawnCue = { id: `yawn-${cue.id.slice(0, 60)}`, at: this.now() }; });
    } catch {
      if (!stale()) report('failed', [], HER_ACTION_DETAILS.load);
    } finally { unhide(); unwatch(); }
  }

  /** A face shape holds the mouth or the lids now (the stage's face gives way through its own compositors elsewhere). */
  get faceActive(): boolean { return this.face?.active('mouth') === true || this.face?.active('eyelids') === true; }
  /** Something of hers is moving (the frame pace stays full). */
  get moving(): boolean { return this.clips?.moving === true || this.faceActive || this.clips?.behavior?.getState().active === true; }

  /** The developer readouts of her clips (window-readouts.ts): the chat gesture (and why it is blocked), the behaviour faces, the automatic body motion, the bridge. */
  readouts(): { chat: Record<string, unknown> | null; behavior: unknown; body: unknown; bridge: unknown } {
    const clips = this.clips;
    if (!clips) return { chat: null, behavior: null, body: null, bridge: null };
    const blocked = this.chatBlocked();
    return { chat: { ...clips.chat.getState(), blocked }, behavior: clips.behavior?.getState() ?? null,
      body: clips.body?.getState() ?? { active: false, pending: false, mode: 'closed' }, bridge: clips.bridgeState() };
  }

  dispose(): void { if (this.disposed) return; this.attach(null); this.disposed = true; }
}
