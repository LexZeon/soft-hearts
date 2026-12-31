/**
 * A model going on the stage and coming off it: the load (the old one stays on screen until the next is ready, ../old-stays.ts), everything
 * of hers attached to the new body, the clearing of the old one, and the loads a 闭眼修整 flip asks for. Moved out of window-stage.ts
 * unchanged; the stage keeps the fields and the frame, this reads and writes them (as the other window-stage-*.ts members do).
 */
import { probeHeadContact, type StageOptions } from '../../stage';
import { standardHeadContact } from '../model/standard-contact';
import { standardFaceOf, standardSleepBones } from '../model/standard-face';
import { LidShapeFollow, lidsViewOf } from '../model/lid-shape-choice';
import { uiText } from '../../foundation/ui-language';
import { PRESENCE_FADE_OUT_MS } from '../../../shared/stage';
import type { VmdDataTransform } from '../../foundation/vmd';
import { prepareSwap } from './window-handover';
import { whileOldStays } from '../old-stays';
import { NO_FACE_BLOCKS, NO_MOTION_BLOCKS, windowFaceRig } from './window-face-rig';
import { defaultPoseChecks, eyeBones, hasNeck, loadWindowModel } from './window-model';
import { loadAgain } from './load-again';
import { armAbilityReport } from '../arm-ability';
import { WindowStageListening } from './window-stage-listening';
import type { Bone, PerspectiveCamera } from 'three';
import type { BlushAnchors } from '../../stage';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { BundledIdle } from '../motion/bundled-idle';
import type { WindowStageHost } from './host-ports';
import type { HeadContact } from './window-view';
const FREE_MS = 100;
const SHOW_ANYWAY_MS = 12_000; // past her stand's 5 s wait (rest-stand.ts)

export abstract class WindowStageModel extends WindowStageListening {
  protected abstract readonly host: WindowStageHost;
  protected abstract readonly idle: Promise<BundledIdle | null>;
  protected abstract readonly random: () => number;
  protected abstract readonly camera: PerspectiveCamera;
  protected abstract styleValue: number;
  protected abstract cheekFallback: BlushAnchors | null;
  protected abstract eyes: Bone[];
  protected abstract contact: HeadContact | null;
  protected abstract contactHead: Bone | null;
  abstract applySettings(settings: AppSettings): Promise<void>;
  protected readonly defaultPose = defaultPoseChecks();
  /** I-281 step 2: the 闭眼修整 choice the shown model's lids were made with, and a flip heard while she loads (C-472 item 5). */
  protected readonly lidFollow = new LidShapeFollow();
  /** The user flipped 闭眼修整 for the shown model: it loads again (through the settings, so her motions come back with it). */
  modelChoicesChanged(update: unknown): void {
    if (this.disposed || !this.settings || !this.lidFollow.heard(update)) return;
    this.reloadModel();
  }
  protected reloadModel(): void { if (this.settings) { this.modelUrl = ''; void this.applySettings(this.settings); } }
  protected transform?: VmdDataTransform;

  /** The leaving state (leaveModel) opens and closes here, however the load ends; a newer load closes it for the one it overtook. */
  protected async loadModel(url: string): Promise<void> {
    const generation = ++this.modelGeneration;
    if (this.body) this.leaveModel(true); // T-1952: her beats let go now
    try { await this.loadAs(generation, url); } finally { if (generation === this.modelGeneration) this.leaveModel(false); }
  }
  private async loadAs(generation: number, url: string): Promise<void> {
    const current = () => !this.disposed && generation === this.modelGeneration;
    this.lidFollow.loading(); // before loadWindowModel reads the host's 闭眼修整
    // A model on screen stays until the next one is ready (../old-stays.ts); one who already left for a slow one still being waited for, too.
    const held = !!url && !!this.body && (this.presence > 0 || this.holding > 0);
    this.holding = held ? generation : 0; this.heldCard = null;
    const fadeOut = () => this.fade(0);
    if (held && !this.presenceTarget) this.fade(1); // was leaving for a dropped one
    if (held) this.options.onMotionFit?.(null); // before the next profile is built
    else {
      if (this.body) { fadeOut(); await new Promise(resolve => setTimeout(resolve, PRESENCE_FADE_OUT_MS + 30)); }
      if (this.disposed || generation !== this.modelGeneration) return;
      this.clearModel();
    }
    if (!url) { this.options.onStatus?.(uiText('请选择 PMX / PMD / VRM 模型')); return; }
    this.options.onStatus?.(uiText('正在加载模型与纹理…'), 'loading');
    try {
      const grants = this.tools.preview?.grants; // batch 7: the control window's preview runs the fit check (null model below: stale)
      const fits = grants ? { save: grants.saveMotionFits, changed: (view: Parameters<NonNullable<StageOptions['onMotionFit']>>[0]) => { if (current()) this.options.onMotionFit?.(view); } } : null;
      const load = () => loadWindowModel(url, { host: this.host, current, idle: this.idle, random: this.random, breath: this.settings?.pet.breath ?? 0.5, fits }); // no-pet-ok: settings key
      const next = held ? await whileOldStays(fadeOut, PRESENCE_FADE_OUT_MS + 30, current, async () => {
        const loaded = await load();
        return loaded && prepareSwap(loaded, this.settings!, this.host, this.defaultPose);
      }) : null;
      const model = held ? next?.model : await loadAgain(load, current, () => this.lidFollow.loading());
      if (!model) return;
      if (held) {
        if (!current()) { model.body.dispose(); return; }
        this.clearModel(true); this.holding = 0;
        await new Promise(resolve => setTimeout(resolve, FREE_MS)); // the old textures are let go before the next go up
        if (!current()) { model.body.dispose(); return; }
        this.takeCamera(false);
      }
      const { mesh, textures, standard, reviewed, bounds, transform, retarget, profile, painter, figure, body, rest } = model;
      this.loaded = { generation, url, mesh, reviewed, retarget, rest }; // batch 7: what the control window's previews read
      // I-281 step 2: the row hears what this load did, unless a flip came meanwhile (then she loads again once this load is done).
      const flippedMeanwhile = this.lidFollow.loaded(model.lidShape);
      this.view.bounds = bounds; this.transform = transform; this.cheekFallback = profile?.cheekAnchors ?? null; this.proxy = profile?.profile?.collision ?? null;
      body.setStyle(this.styleValue);
      body.setSpeaking(this.speakingSources.size > 0);
      this.idleHold.attach(body.idle); // 「测试：待机定格」 (developer mode) carries to a new model
      this.body = body;
      // Her face on this model: its slots (the profile's, or a VRM's standard face), the card from the host comes again for it.
      this.face.setCard(null); this.face.setBlocks(NO_FACE_BLOCKS);
      this.faceRig = windowFaceRig(figure.mesh, standard ? null : profile, reviewed && !standard, figure.head, standard); // I-164: a VRM's own card (I-284: its face by the standard names, as before)
      // T-705: told once her face's slots are known, so the row can say when the trial has no combined blink to play (a pair of winks alone cannot start it).
      if (!flippedMeanwhile) this.options.onModelLids?.(lidsViewOf(model.lids, model.lidShape, this.faceRig.slots));
      this.options.onModelArms?.(armAbilityReport(figure.hands, url)); // 2026-12-15: per side and gesture pose, for the check-up page and her turn's line
      this.face.attach(this.faceRig);
      this.blush.attach(painter);
      if (this.heldCard) super.setModelCapabilities(this.heldCard);
      this.refreshBlush();
      this.pull.forget();
      void this.physics.attach(figure, standard?.springs ?? null); // the saved switches and the lab's values, on this figure (window-physics.ts; a VRM's own springs)
      this.view.lift = figure.floorUnits;
      this.head = figure.head;
      this.eyes = eyeBones(mesh);
      this.lively.sleep.attach({ mesh: figure.mesh, profile: standard ? standardSleepBones(standard) : profile, baseY: bounds.baseY, hasNeck: hasNeck(figure.mesh, figure.head) }); // row 35 on this model (I-164: a VRM on its standard skeleton)
      this.face.beats.canDraw = (side, pose) => figure.hands.can(side, pose); // finger ownership round 3 (T-1921): a V goes to a hand that can make it
      this.motions.attach({ figure, mesh: figure.mesh, reviewed, retarget, transform, profile, standard: !!standard, standardFace: standard ? standardFaceOf(standard) : null }); // batch 5: her own motions (I-164: a VRM's face shapes)
      this.reactions.reset();
      this.ownLife.attachModel(figure, this.motions.clips, this.host, () => this.moodView?.token ?? null, transform, retarget); // batch 6: held pose, dance
      if (standard) {
        body.settle(); // her arms come down on the first frame: the framing and the scalp are measured standing
        this.view.bounds = standard.measureShown();
        ({ contact: this.contact, head: this.contactHead } = standardHeadContact(standard, this.view.bounds.height));
      } else {
        this.contactHead = this.head;
        this.contact = this.head ? probeHeadContact(mesh, this.head, this.eyes, this.view.bounds.height) : null;
      }
      this.scene.add(mesh);
      this.tools.preview?.placeGrid(this.view.bounds.baseY + this.view.lift);
      if (retarget) this.tools.preview?.scanFits(retarget, () => current() && this.loaded?.retarget === retarget);
      this.view.applyCamera();
      await Promise.race([textures, new Promise(resolve => setTimeout(resolve, 8_000))]);
      if (!current()) return;
      this.attachHair(figure, this.contactHead, mesh, current, () => this.gameView());
      if (next) this.placeMotions(next, body); // her motions are in before her first frame
      body.settle();
      // Not mid-load: a reload from here fades nothing in (she is revealed by applySettings, which this one's generation now skips).
      if (flippedMeanwhile) { this.reloadModel(); return; }
      this.renderer.compile(this.scene, this.camera); // every program is handed to the driver first, so they build side by side
      this.renderer.render(this.scene, this.camera); // shaders compiled before she fades in
      this.options.onStatus?.(uiText('模型已就绪'), 'ready');
      // applySettings reveals her with her motions; this is for motions that never arrive.
      if (next?.tooSlow) this.reveal();
      setTimeout(() => { if (current()) this.reveal(); }, SHOW_ANYWAY_MS);
    } catch (error) {
      if (generation !== this.modelGeneration) return;
      // The next settings pass tries again. There is no next one: the one on screen stays, whole. Nobody was: nothing half-made does.
      if (this.swapping) { this.holding = 0; this.modelUrl = this.loaded?.url ?? ''; this.lidFollow.stays(); this.fade(1); this.options.onStatus?.(uiText('模型已就绪'), 'ready'); }
      else if (!this.body?.figure.mesh.parent) { this.clearModel(); this.modelUrl = ''; this.options.onStatus?.(uiText('尚未载入模型'), 'empty'); }
      this.options.onError?.(uiText('模型载入失败：{0}', error instanceof Error ? error.message : String(error)), 'model');
    }
  }

  /** `replaced`: the next model is already measured; what it said of itself (motion fit, capability card) is not taken back. */
  protected clearModel(replaced = false): void {
    this.hairPinch?.clear();
    this.games.clearGive();
    void this.physics.attach(null); this.pull.forget(); this.motions.attach(null); this.face.beats.canDraw = null; this.ownLife.attach(null); this.reactions.reset(); this.blocks = NO_MOTION_BLOCKS;
    this.blush.clear(); this.faceRig = null; this.face.attach(null); this.cheekFallback = null; this.proxy = null; this.lively.sleep.attach(null); this.lively.forget(true);
    this.body?.dispose(); this.body = this.posedBody = null; this.mouthLog.reset(); this.idleHold.attach(null); // C-493: its readout no longer points at the old idle
    this.head = null; this.eyes = []; this.contact = null; this.contactHead = null; this.view.lift = 0;
    this.presence = 0; this.presenceTarget = 0; this.renderer.domElement.style.opacity = '0';
    this.options.onFaceAnchor?.({ x: 0, y: 0, visible: false });
    this.lidFollow.forget(); this.options.onModelLids?.(null); this.options.onModelArms?.(null);
    this.loaded = null; this.tools.modelCleared(); if (!replaced) this.options.onMotionFit?.(null); // batch 7: 试一下 and previews end; the card's model is gone (as the old stage)
  }
}
