// 舞台：桌宠画面 (part 2), shared half: the public page. Other parts, the wiring and the contract import this part only through this file
// (overhaul plan section 8). Files inside shared/stage/ import each other directly.
// What is here is exactly what was imported from outside on 2026-11-16 (`node scripts/dev/part-surface.mjs --part stage`).
// The part's behaviour folder shared/behaviors/idle-gesture/ stays with the other behaviour folders; its names used outside are here.
// Not here (their types are): the values of three modules that import other parts' pages which come back to this one, so through this
// page they would close runtime import cycles: audio-dance (the senses part's since the wiring rewrite step 1),
// personalize-visual (the cards page; emptyVisualBehavior, validateVisualBehavior, VISUAL_GENE_SHA), behaviors/idle-gesture/choose (the
// brain and mood pages; IdleGestureDirector, idleGestureNow). Their users import them directly: electron/main.ts,
// electron/mood/mood.ts, electron/senses/audio-capture-host.ts, electron/senses/visual-behavior-store.ts, src/voice/AudioReadingClient.ts.
// Also direct: IdleGesturePerformer (window only, src/mood/mood-feedback.ts; through here the host bundle took it) and
// normalizeModelPhysicsSettings in the Unbound window (src/unbound/main.ts, showcase/page.ts; through here rollup moved this page and
// the modules it keeps into the chunk the companion and Unbound windows share).

// Her own life: the activities, how each one looks, offers to switch.
export { HER_LIFE_ACTIVITIES, HER_LIFE_NEUTRAL_PRESENTATION, HER_LIFE_TABLE, isHerLifeActivity } from './her-life';
export type { HerLifeActivity, HerLifeLogEntry, HerLifeMotionResource, HerLifePresentation, HerLifeSwitchOffer, HerLifeView, HerLifeWatchKind } from './her-life';
// How long she fades out and in when the model changes (both engines of the companion window).
export { PRESENCE_FADE_IN_MS, PRESENCE_FADE_OUT_MS } from './presence-times';
// The model: profile, capabilities and their check, physics.
export { acceptCachedProfile, calibratedWeight, profileBoneState, profileFingerCount, profileFingerNames } from './model-profile';
export type { ModelProfile, ModelProfileCacheView, ModelProfileInput, ProfileBone, ProfileIdentity, ProfileMorphOffsets, StandardBone, Vec3 } from './model-profile';
export { capabilityEnabled, deriveModelCapabilities, MODEL_CAPABILITY_IDS } from './model-capability';
export type { ModelLidsView } from './model-capability';
export type { CapabilityChoice, HaikuMatches, ModelCapabilities, ModelCapabilityId } from './model-capability';
export { CAPABILITY_LABELS } from './model-capability-check';
export type { CapabilityPreviewRequest, CapabilityPreviewResult, ModelCapabilityRecord, ModelCapabilityUpdate, ModelCapabilityView, ModelCheckAskResult, ModelCheckRequest } from './model-capability-check';
// The soft layer (I-238 + I-256): its settings, the tool list, and the settings page's data (2026-12-01, docs/claude/2026-12-01-deform-page.md; the layer itself is src/stage/deform/).
export { DEFORM_TOOLS } from './deform-tuning';
export type { DeformToolName } from './deform-tuning';
export { defaultDeformSettings, normalizeDeformSettings } from './deform-settings';
export { DEFAULT_MODEL_PHYSICS } from './model-physics';
export type { DeformReason, DeformSettings, DeformToolStatus } from './deform-settings';
export {
  NO_SOFT_REPORT, SOFT_FEELS, SOFT_FEEL_TEXT, SOFT_REASON_TEXT, SOFT_TOOL_TEXT, SOFT_TRY_TEXT, isSoftSettingId, parseSoftReport, parseSoftTryRequest, softAmountPercents, softCostMs,
  softFeelOf, softFeelPatch, softMasterPatch, softPageState, softPercent, softRows, softSceneKey, softSettingBack, softSettingPatch, softSettingValue, softToolPatch,
} from './deform-page';
export type { DeformPatch, SoftReport, SoftRow, SoftSettingId, SoftTry, SoftTryResult, SoftTryTool } from './deform-page';
export { normalizeModelPhysicsSettings } from './model-physics';
export type { GuessedSwing, ModelPhysicsSettings, ModelPhysicsState, PhysicsQuality } from './model-physics';
// Personalising her body and look; the expression preview.
export { bodyPoseBinding, bodyPoseChoices } from './personalize-body-bindings';
export { selectBodyPosePresentation } from './personalize-body-presentation';
export type { BodyPosePresentation } from './personalize-body-presentation';
export type { BodyAdviceFill, BodyPoseBinding, BodyPoseChangeRequest, BodyPosePreview, BodyPoseReceipt, BodyPoseSaveRequest, BodyPoseSelection, BodyVisualResearchRequest, BodyVisualState } from './personalize-body';
export type { VisualAuthoringState, VisualBehaviorProfile, VisualChangeRequest, VisualPreview, VisualPreviewReceipt, VisualResearchRequest, VisualSaveRequest, VisualSelection } from './personalize-visual';
export { isExpressionRecipe } from './expression-preview';
export type { ExpressionPreviewResult, ExpressionRecipe, ExpressionSupport } from './expression-preview';
// Framing the companion window: the request in chat and the camera presets.
export { scanFramingRequest } from './framing-request';
export { sameFramingCamera } from './pet-framing';
export type { PetFramingPreset, PetFramingReport, PetFramingRequest, PetFramingState } from './pet-framing';
// Dancing to audio: the frames and intents.
// The colour-block check (stray coloured blocks on the stage).
export { COLOR_BLOCK_FRAME_COLUMNS, COLOR_BLOCK_GAP_MS, COLOR_BLOCK_IMAGE_BYTES, COLOR_BLOCK_IMAGE_PREFIX, COLOR_BLOCK_MAX_FRAMES, COLOR_BLOCK_MAX_RUNS, COLOR_BLOCK_MAX_STRIPS, COLOR_BLOCK_NEAR_GAP_MS } from './color-block';
export type { ColorBlockEnv, ColorBlockEvent, ColorBlockFrames, ColorBlockInspect, ColorBlockNearMiss, ColorBlockReport, ColorBlockSample, ColorBlockWatchStats } from './color-block';
// The single-emoji catalog.
export { EMOJI_CATALOG, EMOJI_DENSITIES, emojiFieldSentence, getEmoji, PLAIN_EMOJI_MANNER, pickedEmoji } from './single-emoji';
export type { EmojiChoice, EmojiDensity, EmojiId, EmojiManner, EmojiPreviewResult, EmojiSettings } from './single-emoji';
export { EMOJI_SIZE, emojiSize, headFromLips, placeEmoji } from './emoji-place';
export type { EmojiBox, EmojiHead, EmojiSpot } from './emoji-place';
// Idle gestures (shared/behaviors/idle-gesture/).
export type { IdleGestureHost, IdleGestureStage, IdleGestureView, IdleGestureWhy } from '../behaviors/idle-gesture/interface';
// 体验记录 (the experience journal): this part's entry types, their closed words, builder, reason and panel line (shared/memory/journal.ts joins the slices).
export { MOTION_ACTIVITIES, MOTION_GLITCH_KINDS, MOUTH_READING_MAX, MOUTH_READING_WORDS, STAGE_JOURNAL_TYPES, TOPMOST_FIX_OUTCOMES, buildStageJournalEntry, describeStageJournalEntry, stageJournalReason } from './journal-entries';
export type { MotionActivity, MotionGlitchKind, MouthReadingSentence, MouthReadingWord, StageJournalInput, TopmostFixOutcome } from './journal-entries';
// The companion window's diagnostics view (the mood part's companion panel draws it).
export type { PetWindowDiagnosticsView } from './desktop-api';
// 聊天时头别乱晃 (I-170, shared/behaviors/talk-calm/): the eased calm of the idle's own head and the talk signal (the stage and Unbound use them).
export { TalkCalm, talkSignal, type TalkSignals } from '../behaviors/talk-calm/talk-calm';
export { TALK_CALM_KNOBS } from '../behaviors/talk-calm/knobs';
// 待着时头的节奏 (I-269, shared/behaviors/head-rhythm/): its knobs (src/stage/head-rhythm.ts has the rules; Unbound's window layer reads them too).
export { HEAD_RHYTHM_KNOBS, type HeadRhythmKnobs } from '../behaviors/head-rhythm/knobs';
// “看”是真的看 (I-107, shared/behaviors/real-looking/): the host, the wiring and the engine read it here.
export { REAL_LOOKING, RealLook, aimAt, fillsScreen, lookTemper, lookedAtSpot, meantWindow, MOST_SIGHTS, parseSightsReading, placeSaid, realLookingOn, seenSpot, THEIRS, toUnits, windowSaid, WindowSwitch } from '../behaviors/real-looking';
export type { Aim, LookCharacter, LookEvent, LookKind, LookMood, LookOut, Offset, ScreenPlace, Seen, Sight, SightsReading, WindowMeant } from '../behaviors/real-looking';
// 她的眨眼 (I-301, shared/behaviors/blink-rhythm/): one rhythm for the companion window and full screen (procedural life gives its tempo).
export { BLINK_RHYTHM_KNOBS, type BlinkRhythmKnobs } from '../behaviors/blink-rhythm/knobs';
export { BLINK_CALM_TEMPO, BLINK_MOOD, BlinkRhythm, blinkTempoWithBase, PAUSE_MARKS, ShownPauses, SlowBlinks, blinkCueOfListen, blinkShapeAt, blinkShapeLength, blinkTempoOf, forkRandom, slowBlinkAt,
  type BlinkCue, type BlinkCuePort, type BlinkHold, type BlinkMood, type BlinkRhythmInput, type BlinkShape, type BlinkStyle, type BlinkTempo } from '../behaviors/blink-rhythm/blink-rhythm';
// 她的动法 (I-302 round 1, shared/behaviors/motion-style/): her character's size, speed and how-often over each model's own proportions
// joinedMoodView: the layers that already read the card (expression, posture, chat gesture, idle gesture) take only what was dragged.
export { MOTION_STYLE_KNOBS, type MotionStyleKnobs } from '../behaviors/motion-style/knobs';
export { NEUTRAL_FACTORS, NEUTRAL_STYLE, isNeutral, motionJoinOn, motionStyleOf, motionStyleOn, setMotionJoinOn, setMotionStyleOn, storedFor, styleOwn,
  type MotionFactors, type MotionStyle, type MotionStyleInput } from '../behaviors/motion-style/style';
export { joinedIntensity, joinedMoodView, styleForMood } from '../behaviors/motion-style/join';
export { BeatsOften } from '../behaviors/motion-style/beats';
// How she stands (I-292, shared/behaviors/stance/): every move of her weight with a reason; the small window turns it on by the setting easyStand, everywhere else it is off
export { Glide, NO_STANCE, Stance, setStanceOn, stanceOn, type StanceBody, type StanceFrame, type StanceMood, type StancePhase, type StanceRot } from '../behaviors/stance';
// 拉她 (I-136 step 5, shared/behaviors/pull/): the session, its knobs and gates (the companion input and Unbound use them).
export { PullSession, PULL_GROUP_OF } from '../behaviors/pull/session';
export type { PullGrab, PullGroup, PullPhase, PullReport } from '../behaviors/pull/session';
export { PULL_BOUNDS, PULL_KNOBS, normalizePullKnobs } from '../behaviors/pull/knobs';
export type { PullKnobs } from '../behaviors/pull/knobs';
export { PULL_ASLEEP_PHASES, pullGatesOf, pullRefusal } from '../behaviors/pull/gates';
export type { PullGates } from '../behaviors/pull/gates';
export { PULL_ATTITUDE_KNOBS, pullAttitudeNow, pullGiveNow, pullStanceOf } from '../behaviors/pull/attitude';
export type { PullAttitude, PullMoodReading, PullStance as PullStanceOf } from '../behaviors/pull/attitude';
// 2026-11-24 三人同框别卡 (docs/claude/2026-11-24-stage-smooth.md): the frame-time journal row's checked fields (the host's stage coordinator builds one from a page's numbers).
export { frameTimeFrom, FRAME_TIERS } from './smooth-journal';
// The small window's page storage (the talk bar's 「第一次用」 marker); the old interface switches are gone (I-264 C cleanup).
export { windowUiStorage } from './window-ui-storage';
export type { WindowUiStorage } from './window-ui-storage';
export type { FrameTimeRow, FrameTier } from './smooth-journal';
export { RECOVERY_STEPS, recoverySentence, type RecoveryStep } from './recovery'; // 2026-12-21: 一键恢复桌宠 says what it did
// 几样同时想要她时谁先（2026-12-24 试验合并）。
export { moodLooksAway, moodRoom, realLookMay, stolenLookHeld, type MoodNeighbours, type OverHerMood } from './who-first';
export { EYES_SPREAD } from './vrm/face-shapes';
