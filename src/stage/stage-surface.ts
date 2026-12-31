/**
 * I-154 / I-176 (docs/claude/2026-11-19-unbound-in-window.md, docs/claude/2026-11-23-i176-delete.md): what the windows' wiring uses of a
 * stage, and nothing else. One engine stands behind it since I-176 step 3: Unbound's engine in window mode (src/unbound/window-mode/
 * window-stage.ts; the old stage src/stage/MmdStage.ts is deleted). The type used to be derived from that old class; it is written out here
 * now, member by member. Every member is a feature the wiring reaches; a wiring change that needs a new stage member adds its name AND its
 * signature here, and the window stage is made to answer for it (it `implements StageSurface`).
 */
import type { PointerPosition } from '../../shared/stage/desktop-api';
import type { SoftTry } from '../../shared/stage/deform-page';
import type { AppSettings, CameraConfig } from '../../shared/foundation/settings';
import type { StickerCapture } from '../../shared/cards';
import type { AuthoringPreview } from '../../shared/actions';
import type { BodyPosePreview } from '../../shared/stage/personalize-body';
import type { BlushCalibration, MoodView } from '../../shared/mood';
import type { ExpressionRecipe, ExpressionSupport, ModelCapabilities, ModelCapabilityId, ModelPhysicsSettings } from '../../shared/stage';
import type { MusicSettings } from '../../shared/senses';
import type { HandsStageCommand, RpsView } from '../../shared/initiative';
import type { SpeechBeatRelease } from '../../shared/behaviors/speech-beats/interface';
import type { PullMoodReading } from '../../shared/behaviors/pull/attitude';
import type { CheekRegion, MoodContact, ReactionStageResult } from '../mood';
import type { SpeakingSource } from '../voice';
import type { GiveStageCue, GiveStageOutcome, HandReachCue, HandReachState, RpsHandShown } from '../initiative';
import type { HandInput } from '../senses';
import type { StagePullHit } from './pull/stage-pull';
import type { PullStance } from './pull/pull-layer';
import type { MusicEnergySample } from './music-dance';
import type { musicPresence } from './music-presence';
import type { StagePixelProbe } from './pixel-probe';

export const STAGE_SURFACE_MEMBERS = [
  // settings, model, camera, visibility and framing
  'applySettings', 'whenSwapped', 'setVisible', 'dispose', 'setCameraEditMode', 'frame', 'expectFraming', 'getFramingView', 'getInteractionRegion', 'blocksCheekStart', 'hairStart', 'pixelProbe',
  'setUserAway',
  // where she looks, speaking, typing and the gates
  'setPointer', 'setUserGaze', 'setSights', 'setSpeaking', 'setSpeechPreparing', 'speechFaceCue', 'setReplyThinking', 'setTyping', 'setBehaviorBlocked',
  'setBodyInputBlocked', 'speechBeat', 'speechBeatsRelease',
  // mood: her face, touch (pat, pinch, feeding), blush and tears, degradation
  'setMood', 'setMoodContact', 'getPinchStrength', 'invalidateMoodScope', 'getMoodDegradation', 'setBlushCalibration', 'getBlushSupport', 'previewBlush',
  'clearBlushPreview', 'expressionSupport', 'playExpression', 'playReaction', 'setProceduralLife', 'setSleepHabit', 'setMotionStyle',
  // pulling her
  'tapHit', 'tapAnswer', 'pullHit', 'pullStart', 'pullTo', 'pullEnd', 'setPullStance', 'pullStillAllowed', 'pullMood', 'softPress', 'softSpan', 'softHand', 'softLetGo',
  // her actions, gestures, rock-paper-scissors, give, hands
  'playHerAction', 'setRps', 'rpsHand', 'startGive', 'takeGive', 'withdrawGive', 'giveAnchor', 'captureGivePicture', 'handInput', 'startHands',
  'handsCommand', 'handsState', 'handsAnchor', 'handsNear',
  // music
  'setMusicEnabled', 'setMusicSample', 'setMusicSettings', 'getMusicPresence', 'getMusicChoiceLine', 'setListenKindLine', 'rejudgeMusicNow',
  // developer test commands
  'holdIdle', 'stealLook',
  // physics, capabilities, previews and pictures
  'setPhysicsSettings', 'softTry', 'setModelCapabilities', 'modelChoicesChanged', 'previewCapability', 'previewVisual', 'cancelVisualPreview', 'previewBody',
  'inspectPreview', 'cancelBodyPreview', 'cancelSurprisePreview', 'captureCharacterAvatar', 'captureCharacterStickerReference',
] as const;

export type StageSurfaceMember = (typeof STAGE_SURFACE_MEMBERS)[number];

/** The stage as the wiring sees it (both windows): Unbound's window engine, src/unbound/window-mode/window-stage.ts. */
export interface StageSurface {
  // settings, model, camera, visibility and framing
  inspectPreview(url: string, layer: import('./motion-layers').MotionLayerChannel): Promise<import('./preview-notice').PreviewNotice | null>;
  applySettings(settings: AppSettings): Promise<void>;
  /** While the next model is prepared with the old one still on screen: resolves once it has taken its place. null: nothing is waiting. */
  whenSwapped(): Promise<void> | null;
  setVisible(visible: boolean): void;
  dispose(): void;
  setCameraEditMode(enabled: boolean): void;
  frame(preset: 'full' | 'portrait'): CameraConfig | null;
  /** 「载入」 in the control window (load-framing.ts): how it is about to frame the picked model; taken before her first frame of it. */
  expectFraming(note: import('./load-framing').LoadFramingNote): void;
  getFramingView(): { modelGeneration: number; cameraRevision: number; modelUrl: string; ready: boolean; camera: CameraConfig };
  getInteractionRegion(): { x: number; y: number; radius: number; mouthX: number; mouthY: number; referenceWidth: number; mouthRadius: number; axisXX: number; axisXY: number; axisYX: number; axisYY: number; cheeks: CheekRegion[] } | null;
  /** A press at this point (px, in the drawing surface) lands on a strand of hair over her cheek: the pinch does not start (src/stage/cheek-occlusion.ts). */
  blocksCheekStart(x: number, y: number): boolean;
  hairStart?(x: number, y: number): import('../mood').HairHold | null;
  readonly pixelProbe: StagePixelProbe;
  setUserAway(away: boolean): void;
  // where she looks, speaking, typing and the gates
  setPointer(pointer: PointerPosition): void;
  setUserGaze(value: unknown): void;
  /** I-107: the places she may look at now (checked: shared/behaviors/real-looking/sights.ts); nothing while the feature is off. */
  setSights(value: unknown): void;
  setSpeaking(active: boolean, source?: SpeakingSource, shape?: number): void;
  setSpeechPreparing(active: boolean, source?: SpeakingSource): void;
  speechFaceCue(cue: unknown): void;
  setReplyThinking(key: string | null): void;
  setTyping(active: boolean): void;
  setBehaviorBlocked(blocked: boolean): void;
  setBodyInputBlocked(blocked: boolean): void;
  /** `turn`: the reply this beat belongs to (its request id; one owner per wrist within it, window-turn-hands.ts). */
  speechBeat(word: string, span?: boolean | 'line', turn?: string): boolean;
  /** `turn` with 'new': the reply that begins (window-turn-order.ts). */
  speechBeatsRelease(reason?: SpeechBeatRelease, turn?: string): void;
  // mood: her face, touch (pat, pinch, feeding), blush and tears, degradation
  setMood(view: MoodView): void;
  setMoodContact(contact: MoodContact): void;
  /** I-256: how far the held cheek went in the pinch that just ended (0–1), read once for its release report; null: no soft pinch. */
  getPinchStrength(): number | null;
  invalidateMoodScope(): void;
  getMoodDegradation(): string;
  setBlushCalibration(value: BlushCalibration, modelUrl: string): void;
  getBlushSupport(): string;
  previewBlush(value: BlushCalibration): void;
  clearBlushPreview(): void;
  expressionSupport(recipe: ExpressionRecipe): ExpressionSupport;
  playExpression(recipe: unknown, strength?: number): ExpressionSupport | null;
  playReaction(cue: unknown): ReactionStageResult;
  setProceduralLife(enabled: boolean): void;
  setSleepHabit(value: unknown): void;
  /** I-302: her six dispositions as the host keeps them (getReactionDispositions, desk:reactions): her way of moving. */
  setMotionStyle(view: import('../../shared/mood').ReactionDispositionsView | null): void;
  // pulling her
  /** What of her a tap at this point lands on (her left / right), or null. Unlike pullHit no gate refuses it: a tap on her asleep is still a tap. */
  tapHit(x: number, y: number): Pick<StagePullHit, 'part' | 'side'> | null;
  /** She answers a tap there with her eyes, head and body at once (the picked face comes from the host a moment later). Looks only. */
  tapAnswer(x: number, y: number, hit: Pick<StagePullHit, 'part' | 'side'>): void;
  pullHit(x: number, y: number): StagePullHit | null;
  pullStart(hit: StagePullHit): boolean;
  pullTo(x: number, y: number): void;
  pullEnd(): void;
  setPullStance(stance: PullStance | null): void;
  pullStillAllowed(group: StagePullHit['group']): boolean;
  pullMood(): PullMoodReading | null;
  softPress(hit: StagePullHit, x: number, y: number): void;
  /** The soft stretch (CSS px) of the press softPress just took, how far the hand goes before the soft piece is at its limit; null: none (pull strength counts only past it). */
  softSpan(): number | null;
  softHand(x: number, y: number): void;
  softLetGo(): void;
  // her actions, gestures, rock-paper-scissors, give, hands
  playHerAction(value: unknown): Promise<void>;
  setRps(view: RpsView | null): void;
  /** Which hand the game shows on the body shown now; 'none': her arms stay down and the buttons show her throw; 'later': not known yet (src/initiative/rps-hand.ts). */
  rpsHand(): RpsHandShown;
  /** False: no hand of this body can hold the offer out; nothing shows and the caller answers the host. */
  startGive(cue: GiveStageCue, onOutcome?: (id: string, outcome: GiveStageOutcome) => void): boolean;
  takeGive(): boolean;
  withdrawGive(outcome?: 'not-taken' | 'interrupted'): void;
  giveAnchor(): { x: number; y: number; r: number } | null;
  captureGivePicture(maxChars?: number): string | null;
  readonly handInput: HandInput;
  startHands(cue: HandReachCue): boolean;
  handsCommand(command: HandsStageCommand): void;
  handsState(): HandReachState | null;
  handsAnchor(): { x: number; y: number; r: number } | null;
  handsNear(): boolean;
  // music
  setMusicEnabled(enabled: boolean): void;
  setMusicSample(sample: MusicEnergySample): void;
  setMusicSettings(settings: Partial<MusicSettings>): void;
  getMusicPresence(): ReturnType<typeof musicPresence>;
  getMusicChoiceLine(): string;
  setListenKindLine(line: string): void;
  rejudgeMusicNow(): boolean;
  // developer test commands
  /** 「测试：待机定格」/「测试：恢复待机」: her idle held on one start pose (the same on every model; developer mode only). True: as asked. */
  holdIdle(on: boolean): boolean;
  /** 「测试：偷看我一眼」: she steals a look at you as soon as she is free (developer mode only; needs the feature on). True: as asked. */
  stealLook(): boolean;
  // physics, capabilities, previews and pictures
  setPhysicsSettings(settings: ModelPhysicsSettings): void;
  /** 「软软的」 page's 「试一下」: she does the soft layer's tool by herself once and the host is told (no event, no reward). */
  softTry(request: SoftTry): void;
  setModelCapabilities(card: ModelCapabilities | null): void;
  /** I-281 step 2: a host broadcast of a model's record (desk:model-capabilities): a flipped 闭眼修整 loads that model again. */
  modelChoicesChanged(update: unknown): void;
  previewCapability(id: ModelCapabilityId): boolean;
  previewVisual(view: AuthoringPreview): Promise<boolean>;
  cancelVisualPreview(id?: string, token?: string, notify?: boolean): void;
  previewBody(view: BodyPosePreview): Promise<boolean>;
  cancelBodyPreview(id?: string, token?: string, notify?: boolean, inFrame?: boolean): void;
  cancelSurprisePreview(id?: string, inFrame?: boolean): void;
  captureCharacterAvatar(expectedUrl: string, side?: number): Promise<string>;
  captureCharacterStickerReference(expectedUrl: string): Promise<StickerCapture>;
}

/** The member list and the interface name the same members (one added to only one of them fails to compile). */
type Assert<T extends true> = T;
export type StageSurfaceListMatchesInterface = Assert<[Exclude<StageSurfaceMember, keyof StageSurface>, Exclude<keyof StageSurface, StageSurfaceMember>] extends [never, never] ? true : false>;
