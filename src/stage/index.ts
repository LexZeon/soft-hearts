// 舞台：桌宠画面 (part 2), window side: the public page. Other parts and the wiring import this part only through this file (overhaul plan
// section 8). Files inside src/stage/ import each other directly.
// What is here is what was imported from outside on 2026-11-16 (`node scripts/dev/part-surface.mjs --part stage`), less these:
// - PetUI: it imports the brain, voice and senses pages, and files behind those pages import this one; through here it would close runtime import
//   cycles. Only src/main.ts (the wiring) uses it, directly from ./PetUI. (MmdStage, the old stage, was deleted in I-176 step 3.)
// - What only the Unbound window uses (eye-head, keyframe interpolation, model loading and physics, motion layers and transitions, the vmd
//   parser, the procedural blush, StageModelProfile, legacyMorphIndices, relaxedArmRoll): src/unbound/ imports them directly, so the
//   Unbound bundle does not take this page and what it re-exports.
// - vmd.ts and vmd-tracks.ts, which the host's motion track coverage (electron/) reads: imported directly, so the host bundle does not
//   take the window side.
// The stylesheets are imported directly by src/main.ts and src/settings/layout.ts.

// The companion window: popups, pointer pass-through, framing, the recovery signal and the presentation probe.
export { laterPopup } from './pet-popups';
export { recoveryPointer } from './recovery-pointer';
export { installPetPointerPassthrough, PointerPassthrough, type PassthroughState, type PointTarget } from './pointer-passthrough';
export { PetFramingController } from './PetFraming';
export { ImmersiveNotice, type NoticeFrom } from './ImmersiveNotice';
export { modelLoadWords, modelSummary, pickModel, stageCaption } from './model-load-words';
export { stageWork } from './stage-work'; // the page tells the host when its stage is there
export { latchSignal } from './latched-signal';
export { tellPageHidden } from './page-hidden'; // other windows cover all of her window: the page says so
export { checkPetPresentation } from './pet-presentation-probe';
export { PetWindowDiagnosticsPanel } from './PetWindowDiagnosticsPanel';
// Model capabilities, personalising body and look, the expression preview, the single-emoji controls, procedural life.
export { ModelCapabilityPanel } from './ModelCapabilityPanel';
export { bindCapabilityPreview, ModelCapabilitySync } from './model-capability-sync';
export { PersonalizeBodyControls } from './PersonalizeBodyControls';
export { PersonalizeVisualControls } from './PersonalizeVisualControls';
export { bindPreviewCardButtons, ExpressionPreviewButtons } from './ExpressionPreviewButtons';
export { SingleEmojiControls } from './SingleEmojiControls';
export { ProceduralLifeToggle } from './procedural-life-toggle';
export { onStageModelProfile } from './model-profile';
export { applyBehaviorGates } from './behavior-gates';
// Small stage helpers other parts' stage layers use: easing, noise, pointer keys, rotation paths, the pillow, blush anchors, life states.
export { clamp, damp, dampCritical, gazeTargets } from './procedural';
export { hashSeed, SeededRandom } from './life-noise';
export { PointerKeys } from './pointer-keys';
export { RotationPath } from './rotation-path';
export { pillowGeometry } from './sleep-props';
export type { BlushAnchors, BlushPoint } from './procedural-blush';
export type { LifeActivity } from './procedural-life';
export type { HerLifeStageGates } from './her-life-stage';
export type { StageOptions, StageStatusPhase } from './stage-options';
// I-154 (docs/claude/2026-11-19-unbound-in-window.md): what Unbound's engine in the companion window (src/unbound/window-mode/) uses of the
// companion's stage: the stage surface both engines answer for, the camera and its framing, the click-through probe, the head contact, the
// lights and the model profile. The Unbound window itself still imports its few stage files directly (it does not take this page).
export { STAGE_SURFACE_MEMBERS } from './stage-surface';
export type { StageSurface, StageSurfaceMember } from './stage-surface';
export { CameraController, cameraBasis, normalizeCamera } from './CameraController';
export { requestCameraEdit } from './camera-edit-entry';
export { framingCamera, framingTopBand, isUnframedCamera } from './stage-framing';
export { LOADED_MODEL_PRESET, announceLoadFraming, followLoadFraming, type LoadFraming, type LoadFramingNote, type LoadNotFramed } from './load-framing';
export { StagePixelProbe, type StageAlpha } from './pixel-probe';
export { CONTEXT_RECOVERY, StageContextRecovery, type ContextRecoveryPorts, type ContextRecoveryTarget } from './context-recovery';
export { probeHeadContact, projectHeadContact } from './head-contact';
export { addStageLights } from './model-loading';
import { createModelLoadingManager } from './model-loading';
export { StageModelProfile, cheekAnchorsFrom, requestModelProfileCache } from './model-profile';
// 2026-11-27 (docs/claude/2026-11-27-model-checkup-not-saved.md): the check-up's one save after a model loads (the window engine's load step).
export { saveBuiltProfile, type ProfileSaveOutcome, type ProfileSavePort } from './model-profile-save';
// I-152 step 2 (docs/claude/2026-11-19-vrm-motion-step2.md): a VRM for Unbound's engine, as it is (its arms not lowered: the engine's
// standard body does that), in its own chunk like the old stage's (the glTF loader and MToon load only for a VRM).
// I-284: ProfileSource is how a model on Unbound's standard skeleton hands its rest data to StageModelProfile (src/unbound/model/standard-profile.ts).
export type { LoadedModel, MorphBind, ProfileSource } from './model-adapter/types';
export async function loadVrmForEngine(url: string): Promise<import('./model-adapter/types').LoadedModel> {
  const { loadVrmModel } = await import('./model-adapter/vrm');
  return loadVrmModel(url, { manager: createModelLoadingManager(), relaxArms: false });
}
// I-154 batch 1: the window engine's frame pace (P1 舞台少画, the old stage's own clock and tracker) and the hair and chest physics with its
// lazily loaded Ammo (only when a part is switched on).
export { acceptStageFrame, FrameHeartbeat } from './frame-clock';
export { AWAY_FPS, PACE_BODY_SPEED, PACE_PHYSICS_SPEED, StagePaceTracker, readStageFlags, stageDiagnosticsForced, type PaceReason } from './stage-pace';
export { PaceMotionProbe } from './pace-motion-probe';
export { boxFace, buildPhysicsRigPlan, composePuff, facePuff, LocalModelPhysics, probeModelPhysicsSupport, puffPlan, puffShapes, type BoxFace } from './model-physics';
// I-152 step 3 (docs/claude/2026-11-21-vrm-physics.md): a VRM's own spring bones (hair, coat, skirt), run after the pose transfer.
export { VrmSpringPhysics } from './vrm-spring/vrm-springs';
export { guessSprings, type MmdSprings } from './mmd-spring/mmd-springs';
// I-238 + I-256 软层: which model a standard body draws, and when it is posed (src/stage/deform/models.ts).
export { setSoftModel, softModelOf, softModelPosed } from './deform/models';
export { applyPartPicks, partPicksOn, readBoneName, pickBones } from './part-picks';
// what her stage tells the soft layer's settings page, and 试一下 back (src/stage/deform/soft-report.ts).
export { SoftReporter, type SoftReportFigure, type SoftSnapshot } from './deform/soft-report';
export type { AmmoModule } from './ammo-runtime';
// I-154 batch 2: her face on the window engine: the blush (painted on her face, or the model's own morph) and how a flush comes and goes,
// the tired lids and the drowsy face (the same layers and gates as the companion's own stage).
export { BlushFollow } from './blush-follow';
export { BlushSeen } from './blush-seen';
export type { BlushStageState } from './blush-seen';
export { selectBlushChannel } from './blush-channel';
export { ProceduralBlush, probeBlushAnchors } from './procedural-blush';
export { cheekCovers } from './blush-cover'; // a patch the model draws over its cheeks: the blush goes on it too
export { faceFrame, faceForward, orderEyes, type FaceFrame } from './face-frame';
export { eyeMaterialPriority } from './blush-eye-names'; // I-164: a VRM's eye surface is named the same way (src/unbound/her/vrm-blush.ts)
export { CALM_TEMPER, HeadRhythm, headTemper, turnBack, type HeadPlace, type HeadRhythmBusy, type HeadRhythmInput, type HeadRhythmOut, type HeadRhythmState } from './head-rhythm'; // I-269: the head's rhythm, for Unbound's layer (src/unbound/window-mode/window-head-rhythm.ts)
export { EYE_HEAD_DEFAULTS, HOLD_REACH_MIN, eyeLimitsAlong, type EyeHeadParams, type HoldReach } from './eye-head'; // I-164: the eye-head coordinator's soft limits, for a VRM's eye room (src/unbound/model/vrm-eye-room.ts)
export { FatiguePresentation, NEUTRAL_FATIGUE_FRAME } from './fatigue-presentation';
export type { FatigueFrame } from './fatigue-presentation';
export { DROWSY_PHASES, DrowsyExpression, drowsyFaceGapNote, profileDrowsyTargets, resolveDrowsyTargets } from './drowsy-expression';
export async function loadAmmoForEngine(): Promise<import('./ammo-runtime').AmmoModule> { return (await import('./ammo-runtime')).loadAmmo(); }
// I-154 batch 3: daily touch and liveliness on the window engine: the brow rule and the sleep pose (no other part behind them), and,
// loaded on demand, procedural life and the sleep body. Those two import the mood and initiative pages, whose files import this page:
// a static export here would close a runtime import cycle (continuous-expression.ts reads a mood constant while it loads).
export { composeBrows, composeMouth } from './channel-compositors';
export { NEUTRAL_SLEEP_FRAME, SleepPose } from './sleep-pose';
export { wornBy, type Worn } from './worn';
export { clothFrontOf, type ClothFront, type DrawnHand } from './cloth-front'; // where her clothes stand before her: src/unbound/hands-on-cloth.ts
export { besideAt, besideOf, inTheWay, inTheWayOf, wornBeside, type Beside, type InTheWay } from './worn-beside';
export type { SleepPoseFrame } from './sleep-pose';
export type { LifeParameters, LifeRig, ProceduralLife } from './procedural-life';
export type { SleepBody, SleepMurmur } from './sleep-body';
export type { DriftOff } from './drift-off'; // I-078 step 4
export type { SleepyBody } from './sleepy-body'; // I-308
export type { SleepGround } from './sleep-ground';
// I-154 batch 5: her own motions on the window engine: the chat gesture, her actions' face shapes, automatic body motions and behaviour
// faces (the same players and controller as the companion's own stage), their hand-off bridge, the clip loader's interpolation, and the
// 惊喜 / 害羞 show's clock and support rules. None of these imports another part's page.
export { ChatGesturePlayer, isChatGestureTrack, type ChatGestureState } from './chat-gesture';
export { MotionTransition, handoffDurationMs, type MotionPoseSnapshot, type PoseRates } from './motion-transition';
export { ShownRates } from './shown-rates';
export { BehaviorBodyPlayer } from './behavior-body';
export { BodyMotionController, type BodyStageGates } from './body-motion-controller';
export { BehaviorMotionPlayer } from './behavior-motion';
export { bodyMotionTarget, universalTarget } from './universal-target';
export { withKeyframeInterpolation } from './keyframe-interpolation';
export { isDefaultPoseCandidateName, isReviewedDefaultPose } from './default-pose';
export { askRestStand, layersWithRestStand, settingsLayersWithRestStand, type RestStandPort } from './rest-stand';
export { FACE_EXCLUSIVE_START_WAIT_S, FaceExclusive, faceTracksByName, faceWriteTracks, resolveFaceMorphs } from './face-exclusive';
export { SHOW_CLIP, SHOW_MS, showSupport, type ShowCapabilities } from './expression-show';
export { ShowClock } from './show-clock';
export { clampStrength, showRequest } from './show-blend';
// I-154 batch 7: the developer's diagnostics (动作跳变记录, 色块哨兵), 试一下 (capability previews) and the personal pose preview on the
// window engine. None of these imports another part's page.
export { MotionGlitchWatch, type MotionGlitchReport } from './motion-glitch';
export { StrayPixelWatch, boneReach, inspectModel, resendModel, skinnedBones, type StrayBox, type StrayReport } from './stray-pixels';
export { CapabilityPreviews, NO_CAPABILITY_PREVIEW, isModelCapabilityId, type CapabilityPreviewFrame } from './capability-preview';
export { personalizePose } from './universal-pose';
export type { PersonalizeStaticPose } from './personalize-static-pose';
export interface LivelinessLib {
  ProceduralLife: typeof import('./procedural-life').ProceduralLife;
  lifeRig: typeof import('./procedural-life').lifeRig;
  SleepBody: typeof import('./sleep-body').SleepBody;
  sleepBodyInput: typeof import('./sleep-body').sleepBodyInput;
  /** I-078 step 4: how she goes under and comes round (window-sleep.ts makes one only while its switch is on). */
  DriftOff?: typeof import('./drift-off').DriftOff;
  /** I-308: being sleepy in her body on the way to bed (window-sleep.ts, full screen). */
  SleepyBody?: typeof import('./sleepy-body').SleepyBody;
  SleepGround?: typeof import('./sleep-ground').SleepGround;
  /** I-154 batch 6 (row 33 她自己的生活): the companion's own-life performer (it reads procedural life's look-up lift, hence on demand too). */
  HerLifeStage: typeof import('./her-life-stage').HerLifeStage;
  readScreenPlace: typeof import('./her-life-stage').readScreenPlace;
}
export async function loadLivelinessForEngine(): Promise<LivelinessLib> {
  const [life, sleep, herLife, drift, sleepy, ground] = await Promise.all([import('./procedural-life'), import('./sleep-body'), import('./her-life-stage'), import('./drift-off'), import('./sleepy-body'), import('./sleep-ground')]);
  return { DriftOff: drift.DriftOff, SleepyBody: sleepy.SleepyBody, SleepGround: ground.SleepGround, ProceduralLife: life.ProceduralLife, lifeRig: life.lifeRig, SleepBody: sleep.SleepBody, sleepBodyInput: sleep.sleepBodyInput,
    HerLifeStage: herLife.HerLifeStage, readScreenPlace: herLife.readScreenPlace };
}
export type { HerLifeClipLoader, HerLifeMotionPort, HerLifeStage, HerLifeStageInput } from './her-life-stage';
/**
 * I-154 batch 6 (row 37): the companion's music performers for the window engine (what she hears, her choice, the dance and the nod, the
 * listening look, the song reactions), on demand: the song reactions read the voice page, whose files import this page.
 */
export interface MusicLib {
  MusicChoice: typeof import('./music-choice').MusicChoice;
  MusicDance: typeof import('./music-dance').MusicDance;
  MusicNod: typeof import('./music-nod').MusicNod;
  MusicListenCue: typeof import('./music-listen').MusicListenCue;
  MusicLikeness: typeof import('./music-likeness').MusicLikeness;
  likenessLine: typeof import('./music-likeness').likenessLine;
  MusicReactStage: typeof import('./music-react/stage').MusicReactStage;
  /** Her body, face and look in the song (early feature music-body; src/stage/music-body/). */
  MusicBody: typeof import('./music-body/music-body').MusicBody;
  musicPresence: typeof import('./music-presence').musicPresence;
  MUSIC_AUDIBLE_RMS: number;
}
export async function loadMusicForEngine(): Promise<MusicLib> {
  const [choice, dance, nod, listen, likeness, react, presence, body] = await Promise.all([import('./music-choice'), import('./music-dance'), import('./music-nod'),
    import('./music-listen'), import('./music-likeness'), import('./music-react/stage'), import('./music-presence'), import('./music-body/music-body')]);
  return { MusicChoice: choice.MusicChoice, MusicDance: dance.MusicDance, MusicNod: nod.MusicNod, MusicListenCue: listen.MusicListenCue,
    MusicLikeness: likeness.MusicLikeness, likenessLine: likeness.likenessLine, MusicReactStage: react.MusicReactStage, MusicBody: body.MusicBody, musicPresence: presence.musicPresence,
    MUSIC_AUDIBLE_RMS: presence.MUSIC_AUDIBLE_RMS };
}
export type { MusicEnergySample, MusicDancePose } from './music-dance';
export type { MusicNodOffsets } from './music-nod';
export type { MusicFace } from './music-body/face';
export type { MusicBodyOwner } from './music-body/knobs';
export type { MusicPresence } from './music-presence';
export type { MusicChoiceContext } from './music-choice';
export type { MusicVerdictFlip } from './music-likeness';
export type { SongMemoryPort } from './music-react/stage';
// T-770 (2026-12-13): whether opaque hair covers the cheek at a press, its hair alpha read ahead (src/stage/cheek-occlusion.ts).
export { hairAtPress, warmHairPress } from './cheek-occlusion';
// T-777 / T-760: what the action library's preview says when the picked layer has no track (src/stage/preview-notice.ts).
export { previewNotice, type PreviewNotice } from './preview-notice';
export type { MotionLayerChannel } from './motion-layers';
export { PRESS_FOG, PressFog, type FogDraw, type FogInput, type FogSpot } from './deform/press/press-fog'; // 贴 v2: the glass fog's numbers, drawn by the windows (src/unbound/press-fog-view.ts)
export { wholeRenderer } from './deform/draw-whole'; // no part of a model disappears because of what we add to it (2026-12-28)
export { HairPinch, HAIR_PINCH_TRIAL, hairPinchTrialOn } from './hair-pinch';
