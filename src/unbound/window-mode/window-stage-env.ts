/**
 * I-154 batch 7: what the Unbound window stage reads of itself, between what the wiring tells her (window-stage-inputs.ts) and the stage
 * (window-stage.ts), so the stage file stays a wiring file: the motion environment (who holds her now), her reactions' frame, and batch 7's
 * hooks for window-stage-previews.ts (试一下 with the stage's state, the control window's previews' view of the stage, the pictures' parts).
 * Moved out of window-stage.ts unchanged (behaviour unchanged); the stage keeps the fields, these read them.
 */
import type { Bone, Scene, WebGLRenderer } from 'three';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { CollisionProxy } from '../../../shared/actions';
import { PRESENCE_FADE_IN_MS, PRESENCE_FADE_OUT_MS } from '../../../shared/stage';
import { framesWholeBody } from '../../mood';
import { WindowStageInputs } from './window-stage-inputs';
import type { PreparedSwap } from './window-handover';
import { uiText } from '../../foundation/ui-language';
import { WindowBodyFit, WindowLoadFraming } from './window-load-framing';
import type { CameraConfig } from '../../../shared/foundation/settings';
import type { LoadFramingNote } from '../../stage';
import type { StageSurface as S } from '../../stage';
import type { WindowCameraEdit } from './window-camera';
import type { WindowView } from './window-view';
import type { MotionBlocks } from './window-face-rig';
import type { WindowFace } from './window-face';
import type { WindowMotionEnv } from './window-motions';
import type { WindowBody } from './window-body';
import type { WindowLiveliness } from './window-liveliness';
import type { WindowStageTools } from './window-stage-tools';
import type { WindowPreviewStage } from './window-previews';
import { missingPictures } from '../model-load';
import type { ModelShown } from '../../../shared/foundation/model-shown';
import { stillEnv } from './window-stand-still';
import { attachHairPinch } from '../hair-pinch-view';
import { capabilityHeadOwned } from './window-capability';
import { inspectPreviewClip } from './window-preview-inspect';
import type { VmdDataTransform } from '../../foundation/vmd';

export abstract class WindowStageEnv extends WindowStageInputs {
  protected abstract readonly renderer: WebGLRenderer;
  protected abstract readonly scene: Scene;
  protected abstract readonly view: WindowView;
  protected abstract readonly cameraEdit: WindowCameraEdit;
  protected abstract readonly tools: WindowStageTools;
  protected abstract blocks: MotionBlocks;
  protected abstract lastLids: number;
  protected abstract proxy: CollisionProxy | null;
  protected abstract transform?: VmdDataTransform;
  protected abstract settings: AppSettings | null;
  protected abstract head: Bone | null;
  protected abstract modelGeneration: number;
  protected abstract pendingModel: Promise<void>;
  protected abstract presence: number;
  protected abstract firstShown: boolean;
  protected abstract loaded: ReturnType<WindowPreviewStage['model']>;
  protected abstract presenceTarget: number;
  protected abstract motionKey: string;
  protected abstract posedBody: WindowBody | null;
  /** Drawn now: shown by the host, the page visible, the window has a size. */
  protected abstract get visible(): boolean;

  // ---- camera and framing (the companion's own) -------------------------------------------------------------------------------------
  frame(preset: 'full' | 'portrait'): CameraConfig | null {
    if (!this.body || this.disposed || this.swapping) return null; // not the outgoing body's framing for the next model
    this.bodyFit.forget();
    return this.view.frame(preset, this.settings?.camera.fov ?? 32);
  }
  /** 「载入」: the framing the control window is about to give the picked model, taken before her first frame of it. */
  protected readonly loadFraming = new WindowLoadFraming();
  protected readonly bodyFit = new WindowBodyFit(); // out of the picture before her first frame: shown whole, the user's camera kept
  expectFraming(note: LoadFramingNote): void { this.loadFraming.expect(note, this.view, this.presenceTarget === 1 && !this.swapping ? this.modelUrl : ''); }
  protected frameIfUnframed(): void {
    if (this.cameraEdit.interacting || this.swapping) return; // the user's drag keeps the camera; the outgoing body is not this model
    if (!this.body || this.disposed || (this.presence === 0 && this.loadFraming.take(this.view, this.modelUrl))) return;
    if (this.view.unframed()) this.frame('full');
    else if (this.presence === 0 && this.view.outOfFrame()) this.bodyFit.fit(this.view, this.modelUrl, this.settings?.camera.fov ?? 32);
  }
  getFramingView(): ReturnType<S['getFramingView']> {
    const view = this.view.framingView({ modelGeneration: this.modelGeneration, modelUrl: this.settings?.model?.url ?? '', ready: !this.disposed && !!this.body && !this.swapping && this.modelUrl === this.settings?.model?.url }); // she may be staying because the picked one cannot be made
    return { ...view, camera: this.bodyFit.saved(view.camera) };
  }
  // ---- she fades in and out (moved here from window-stage.ts, 2026-12-24) ----------------------------------------------------------
  protected presenceRate = 1 / PRESENCE_FADE_IN_MS;
  protected fade(to: 0 | 1): void { this.presenceTarget = to; this.presenceRate = 1 / (to ? PRESENCE_FADE_IN_MS : PRESENCE_FADE_OUT_MS); }
  protected reveal(): void {
    if (!this.body) return;
    const firstShow = this.presence === 0 && this.presenceTarget === 0;
    this.fade(1);
    if (firstShow) this.frameIfUnframed(); // T-970: framed before the first frame shows; never refit once on screen
  }
  protected stepPresence(ms: number): void {
    if (this.presence === this.presenceTarget) return;
    const step = (this.presenceTarget > this.presence ? Math.min(ms, 50) : ms) * this.presenceRate; // a long upload frame does not skip the fade in
    this.presence = this.presenceTarget > this.presence ? Math.min(this.presenceTarget, this.presence + step) : Math.max(this.presenceTarget, this.presence - step);
    this.renderer.domElement.style.opacity = this.presence >= 1 ? '1' : this.presence.toFixed(4);
    if (this.presence >= 1 && !this.firstShown) { this.firstShown = true; try { this.options.onFirstShown?.(); } catch { /* a record only */ } }
  }
  // ---- the body on screen stays while the next model is prepared (window-stage-model.ts loadModel, ../old-stays.ts) --------------------
  /** The load for which the body on screen stays while the next is prepared; the newest capability card since this load began. */
  protected holding = 0;
  protected heldCard: Parameters<S['setModelCapabilities']>[0] | null = null;
  protected get swapping(): boolean { return this.holding !== 0 && this.holding === this.modelGeneration && !!this.body; }
  /**
   * May a hand be on the one on screen (a pull, a tap, a soft press, a strand of hair)? Not while the next is prepared: the character changed
   * the moment the user chose, so what the outgoing body felt would count for the next one's mood and records (review c632). Full screen's
   * rule is the same (src/mood/touchable.ts fullTouchable).
   */
  protected takesTouch(): boolean { return !this.disposed && this.hostVisible && !document.hidden && !this.swapping; }
  whenSwapped(): Promise<void> | null { return this.swapping ? this.pendingModel : null; }
  setModelCapabilities(card: Parameters<S['setModelCapabilities']>[0]): void { this.heldCard = card; if (!this.swapping) super.setModelCapabilities(card); }
  /** The settings' camera on her window (not while the outgoing body is still the one shown). */
  protected takeCamera(frame: boolean): void {
    const camera = this.settings?.camera, url = this.settings?.model?.url ?? '';
    if (!camera || this.loadFraming.holds(camera, url) || this.bodyFit.holds(camera, url) || !this.view.differs(camera) || this.cameraEdit.interacting) return;
    this.view.setCamera(camera); if (frame) this.frameIfUnframed();
  }
  protected holdFor(face: Parameters<WindowFace['setBlocks']>[0], blocks: MotionBlocks): void {
    this.face.setBlocks(face); // a picked expression motion owns her face, a picked head motion her head: the mood's steps aside
    this.blocks = blocks;
    this.motions.gatesChanged(true, this.blocks.chatGesture); // a motion change: an automatic one hands back, as on the old stage
  }

  /** The next model's motions, read while the old one stayed (window-handover.ts): on her before her first frame. */
  protected placeMotions(next: PreparedSwap, body: WindowBody): void {
    if (next.motions) { body.figure.setClips(next.motions.clips, next.motions.legacy, { unseen: true }); this.holdFor(next.motions.face, next.motions.blocks); }
    if (next.error) this.options.onError?.(uiText('动作载入失败：{0}', next.error instanceof Error ? next.error.message : String(next.error)));
    this.motionKey = next.key; if (!next.tooSlow) this.posedBody = body;
  }

  // Batch 7 (window-stage-previews.ts): 试一下 with the stage's state now; the preview's view of the stage; the pictures' parts.
  protected startCapability(id: unknown): boolean {
    const body = this.body, env = this.motionEnv(), gates = this.motions.lifeGates(env), rig = this.faceRig, card = this.face.capabilities();
    return this.tools.start(id, body?.figure.mesh ?? null, { ready: !this.disposed && this.visible && !!body && this.presence > 0, characterId: this.moodView?.characterId, card, faceBlocked: env.blocks.face,
      mouthBlocked: env.blocks.mouth, lids: rig?.slots.blink !== undefined, mouth: !!body?.mouth, mood: !!this.moodView, blush: !!this.blush.painter || this.face.blushMorph() >= 0,
      head: !!this.head, headOwned: capabilityHeadOwned(env.blocks, env.pulled), drowsy: this.moodView?.expressions === true && !!rig?.drowsy && this.face.drowsyFaceAllowed(),
      tears: this.blush.painter?.tearsSupported === true, free: gates.expressive && !gates.engaged && !gates.asleep && !gates.bodyOwned && !env.rps && !env.give && !env.hands && !env.reacting });
  }
  protected authoring() { return this.tools.preview; }
  inspectPreview(url: string, layer: Parameters<typeof inspectPreviewClip>[4]) {
    const body = this.body; return inspectPreviewClip(body, this.transform, () => this.body === body && !this.disposed, url, layer);
  }
  /** What the load `work` (StageOptions.whileLoading) left on the stage; null when a newer one took over, or the stage let everything go. */
  modelShown(work: Promise<unknown>): ModelShown | null {
    const asked = this.settings?.model?.url;
    if (!asked || this.disposed || this.pendingModel !== work) return null;
    const on = this.loaded?.url ?? '', missing = on === asked && this.loaded ? missingPictures(this.loaded.mesh) : null;
    return { asked, on, ...(missing ? { missing } : {}) };
  }
  protected modelGenerationNow(): number { return this.modelGeneration; }
  protected previewWake(): void { this.pace.wake('expression'); }
  protected previewStage(): WindowPreviewStage {
    return { shown: () => !this.disposed && this.visible, model: () => this.loaded, settingsUrl: () => this.settings?.model?.url ?? '', pendingModel: () => this.pendingModel,
      behavior: () => this.motions.clips?.behavior ?? null, mood: () => this.moodView, refresh: () => this.motions.refreshFaces() };
  }
  protected async captureParts(url: string, generation: number, avatar: boolean) {
    await this.pendingModel;
    const grid = this.tools.preview?.grid;
    if (!grid || this.disposed || !this.visible || !this.body || this.presence <= 0 || (avatar && (!this.head || this.presence < 1)) || this.modelUrl !== url || this.swapping
      || generation !== this.modelGeneration || this.cameraEdit.interacting) return null;
    return { parts: { renderer: this.renderer, scene: this.scene, camera: this.view.camera, head: this.head, height: this.view.bounds.height, centerX: this.view.bounds.centerX, hide: [grid] },
      still: () => !this.disposed && this.modelGeneration === generation && this.modelUrl === url };
  }
  protected motionEnv(): WindowMotionEnv {
    const contact = this.contactNow, view = this.moodView, shown = this.visible && !this.disposed;
    return { shown, typing: this.typing, behaviorBlocked: this.behaviorBlocked, inputBlocked: this.inputBlocked, adjusting: this.cameraEdit?.interacting === true,
      pat: contact?.contact === true, feeding: contact?.feeding === true, hover: (contact?.hover ?? 0) > 0, pinch: contact?.pinch?.pinching === true,
      pulled: this.pull.engaged, asleep: this.lively.lastSleep?.performing === true, rps: this.games.rpsActive, give: this.games.giveActive, hands: this.games.hands.active,
      speaking: this.speechOwner.speaking(this.speakingSources.size > 0), preparing: this.face.preparing, thinking: this.face.thinkingActive, view, blocks: this.blocks,
      showing: this.reactions.showing, reacting: this.reactions.reacting, waving: this.reactions.wavingHand, lidsHeld: this.lastLids, blink: this.body?.life.naturalBlink ?? 0,
      mouthOff: this.face.capabilities()?.mouth?.choice === 'off', eyesOff: this.face.capabilities()?.closeEyes?.choice === 'off', music: this.ownLife.music.moving,
      voice: this.body?.mouth?.shownOpen ?? 0,
      sentenceOpen: this.shownSentence.open(Date.now() / 1000), // I-175: read-aloud off, mid-sentence: a closed-mouth shape waits
      ...stillEnv(this.idleHold) }; // C-493: 待机定格 holds her stance: none of her own body motions or chat gestures starts (window-stand-still.ts)
  }
  /** Batch 5 (window-reactions.ts): her reactions to your pose and the show, for this frame of her liveliness. */
  protected reactionFrame(delta: number, body: WindowBody): NonNullable<Parameters<WindowLiveliness['frame']>[3]['reactions']> {
    const env = this.motionEnv(), bounds = this.view.bounds;
    return {
      activity: (base, sleepCue) => {
        // The preview wave is the one cue this call consumes (WindowReactions.view); if the pose reactions skipped it, the preview is told, so the next press can start a fresh one (Codex T-1744).
        const capability = this.tools.capability, wave = capability.now.wave, before = wave ? this.reactions.getState().pose?.skipped ?? 0 : 0;
        const activity = this.reactions.frame(delta, { owner: body.figure.mesh, pose: this.moodView?.pose ?? null, yawn: this.motions.yawnCue, sleepCue,
          gates: this.motions.lifeGates(env), game: env.rps, proxy: this.proxy, fullBody: framesWholeBody(this.settings?.camera, { height: bounds.height, baseY: bounds.baseY }),
          cover: cue => { void this.motions.playHerAction({ ...cue, action: 'cover-yawn' }); }, nowMs: Date.now(), wave }, base);
        if (wave && (this.reactions.getState().pose?.skipped ?? 0) > before) capability.markSkippedWave(wave);
        return activity;
      },
      // The show's own gate (the old stage's): hidden, a window or camera move, a touch; typing never holds it.
      show: this.reactions.preview(), showBlocked: !env.shown || env.behaviorBlocked || env.adjusting || env.pat || env.feeding || env.pinch || env.hover || env.pulled,
      overlay: overlays(this.reactions.overlay(), this.tools.overlay()), // batch 7: a personal pose preview after a pose reaction
    };
  }

  // I-291 捏头发 (Codex T-924; behind HAIR_PINCH_TRIAL, off): the stage's hookups, kept out of window-stage.ts (its size cap).
  /** A model came in: her hair takes the press where it can, else (no head bone) the older press-hair tool does, as before. */
  protected attachHair(figure: Parameters<typeof attachHairPinch>[1], head: Bone | null,
    ...press: Parameters<WindowStageTools['pressHair']['attach']>): void {
    if (!this.hairPinch || !attachHairPinch(this.hairPinch, figure, head, () => this.visible && this.physics.allowsHairPinch)) this.tools.pressHair.attach(...press);
  }
  blocksCheekStart(x: number, y: number): boolean { const view = this.gameView(); return this.hairPinch?.blocks(view, x, y) || this.tools.pressHair.blocks(view, x, y); }
  /** A held strand keeps the frames coming; after the physics, the strand follows the finger. */
  protected hairWake(): void { if (this.hairPinch?.active) this.wakePace('touch'); }
  protected hairAfter(physicsDelta: number): void { if (this.hairPinch?.active) this.hairPinch.afterFrame(this.gameView(), physicsDelta); }
}

type Overlay = ((remember: (bone: Bone) => void) => void) | null;
/** Two figure overlays one after the other (either may be absent). */
const overlays = (a: Overlay, b: Overlay): Overlay => a && b ? remember => { a(remember); b(remember); } : a ?? b;
