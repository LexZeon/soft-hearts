// 感知's wiring, 看 (docs/claude/2026-11-17-split-senses-wiring.md; moved from electron/wiring/senses-wiring.ts, which keeps wireSenses,
// the needs and the register entry; before that from electron/main.ts).
// 看: the camera, microphone and screen switches (MediaRuntime) and what follows a change (mediaChanged), camera and screen capture, the
//   look (lookTurns / lookAttachments / screenGlance / cameraGlance / closer look), the visual state, her visual self, watch-along and
//   the handlers of its state. Her proactive visual topic (R10): senses-look-proactive-wiring.ts. The windows' other messages to 看
//   (switches, camera frames, attachments, 「截取画面」, where you are I-081): senses-look-handlers-wiring.ts. The camera and screen privacy gates
//   (tests/senses-privacy-gates.test.ts, tests/pose-privacy.test.ts, tests/camera-two-switches.test.ts, tests/screen-rough-only.test.ts).
// - wireLook runs last inside wireSenses (its switches take 语音输入's recognizer route on construction); everything it makes only stores
//   its ports on construction. At its end it hands 她听, 语音输入 and the sensor windows what they read from it.
// - State other parts read is module-level here and exported (senses-wiring.ts exports it again): userInputUntil, visionGeneration,
//   visionSupported, visionStatus, proactiveVisionEnabled; other parts write two of them through setVisionSupported / setVisionStatus.
// - The sync step, the save step and the saved step: electron/wiring/senses-look-steps-wiring.ts.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { isTouchCause, ownLineYields, touchAnswerHold, type OwnLineCause } from '../../shared/voice';
import { desktopCapturer, nativeImage, screen, type BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import type { Attachment } from '../../shared/contracts';
import { t } from '../../shared/foundation/ui-language';
import { acceptVisionOptionsPatch, GLANCE_PROMPT, GLANCE_SYSTEM_PROMPT, listenWordsOn, SEE_AND_SAY, type CameraLookMiss, type ScreenLook, type VisionRuntimeState } from '../../shared/senses';
import { cardLanguageOf } from '../../shared/cards';
import { CameraGlance, CameraSampleBroker, CameraTrayEye, CloserLook, createWatchAlong, curiosityFrom, LookAttachments,
  createScreenFrom, LookTurns, PROACTIVE_VISION_DEFAULT, ScreenGlance, ScreenSnapshots, UserGazeHost, 
  screenCaptures, VisionProviderSupport, VisualSelfRuntime, WindowsForegroundProbe, type VisualSelfLease, type VisualSelfSnapshot, voiceSpeakerFor } from '../senses';
import { MediaRuntime, callGlancesRevoked, cameraImagesRevoked, type MediaOwner } from '../senses/media-runtime';
import { visionContextChange, visionContextKey } from '../senses/vision-context';
import { waitsForHer } from './quiet-wiring';
import { poseCameraPolicy } from '../senses/pose/electron-wiring';
import { chatAvailability } from '../brain';
import { quickLineWithClaude } from '../initiative';
import type { PartIpc } from './ipc-wiring';
import { broadcast, liveTray, ownerFor, trayImage, windows } from './shell-wiring';
import { lifeFeeds, unbound } from './unbound-wiring';
import { relayCameraHeld } from './unbound-senses-wiring';
import { faceCheck, keepForSensorWindows, localAsr, poseSensing, userActivity, type SensesNeeds } from './senses-wiring';
import { audioReading, ambientComments, keepLookForListen, listenTogether, watchTogether, type ListenPart } from './senses-listen-wiring';
import { asrTask, keepLookForVoice, type VoiceInputPart } from './senses-voice-input-wiring';
import { wireSeeAndSay } from './see-and-say-wiring';
import { herHereNow } from './stage-wiring'; // shown, or only minimized
import { keepForSteps } from './senses-look-steps-wiring';
import { createAwayVision, leaveClearsVision } from '../../shared/foundation/step-away';
import { onScreenSourceChanged, registerScreenSource, screenSourceChoice } from './screen-source-wiring'; // I-190
import { wireLookTopic } from './senses-look-proactive-wiring';
import { wireLookHandlers } from './senses-look-handlers-wiring';

// State other parts read (live bindings) and, for two of them, write through the setters below.
/** Until when you count as acting (her own lines hold back), and as typing (own-line.ts touchAnswerHold). */
export let userInputUntil = 0, userTypingUntil = 0;
/** Bumped when the vision context ends or the user acts: what is from before is stale. */
export let visionGeneration = 0;
/** Whether the current connection is known to take a picture (one that went through says yes). */
export let visionSupported = false;
/** The vision status line the windows show. */
export let visionStatus = '';
/** R10: her proactive visual topic (off until 识图第 3 步, electron/senses/look-turns.ts). */
export let proactiveVisionEnabled = PROACTIVE_VISION_DEFAULT; // R10 starts off until 识图第 3 步 (electron/senses/look-turns.ts)
/** Unbound step 4: the rough activity word of the program in front (sharing on, no "别看"), or null; memory only. */
export let screenActivityNow: () => string | null = () => null;
export function setVisionSupported(value: boolean): void { visionSupported = value; }
export function setVisionStatus(value: string): void { visionStatus = value; }

/** 看, made last: its switches (MediaRuntime) take 语音输入's recognizer route on construction. */
export function wireLook(needs: SensesNeeds, listen: ListenPart, voice: VoiceInputPart) {
  // The other parts' functions the moved lines call (electron/main.ts's wrappers read its own functions when called).
  const { cancelProactiveVision, syncFatigueActivity, replySurface, herOnScreen, onScreen, nativeVisibility, publishSenses, journalCharacterId,
    speechScope } = needs;
  // Made before wireSenses runs and never replaced.
  const { appJournal, proactiveSpeechGate, selfLook, voiceCall } = needs;
  // 她听's and 语音输入's (electron/wiring/senses-listen-wiring.ts, senses-voice-input-wiring.ts).
  const { cancelAmbientPlayback } = listen.provides;
  const { syncAudioCapture, voiceRoute, revokeVoice } = voice.provides;
  // ---- 看
  const media = new MediaRuntime(now => { syncAudioCapture(); watchTogether?.screenSharing(now.screenSharing); }, poseCameraPolicy(() => poseSensing), voiceRoute.policy); // no pose host: the camera is refused as 'unavailable', never shared instead
  // One host gate serves visual and audio opportunities.
  const visionSupport = new VisionProviderSupport();
  let visionContextIdentity = '';
  const awayVision = createAwayVision(); // I-171
  const screenFrom = createScreenFrom({ sharing: () => media.state.screenSharing, choice: () => screenSourceChoice().current,
    moved: () => { screenGlance.forgetPictures(); userActivity?.screenChanged(false); watchTogether?.session.sourceMoved(); } }); // I-221: another source
  const visualSelfRuntime = new VisualSelfRuntime();
  let visualSelfIdentity = '';
  let visualSelfRevision = 0;
  let visualSelfScreenSourceId: string | null = null;
  // no-pet-ok: needs.pet is the companion window's existing name
  const captures = screenCaptures({ media, companion: () => needs.pet, onScreen, capturer: desktopCapturer, displayOf: win => screen.getDisplayMatching(win.getBounds()), intervalSeconds: () => screenSnapshots.state.intervalSeconds, pick: (id, size) => screenSourceChoice().source(id, size),
    visualSelf: () => ({ runtime: visualSelfRuntime as never, sourceId: visualSelfScreenSourceId }) }); // the shared screen's two reads (senses-screen-capture.ts)
  const captureGlanceThumbnail = (signal: AbortSignal) => captures.glance(signal), captureSharedScreen = (id: string, signal: AbortSignal) => captures.shared(id, signal);
  let visualSelfCameraOwnerId: number | null = null;
  const cameraSamples = new CameraSampleBroker((owner, id) => {
    const win = windows().find(win => win.webContents.id === owner);
    if (!win || !onScreen(win)) throw new Error('Camera owner unavailable');
    win.webContents.send('desk:camera-sample', id);
  });
  const screenSnapshots = new ScreenSnapshots({ capture: captureSharedScreen });
  // 识图第 1 步: which frames a message carries (none unless the user asks her to look; electron/senses/look-turns.ts). Her "要我凑近看看吗"
  // opening or closing shows or hides the companion's "让她看清楚屏幕吗？" (屏幕只读大概, src/senses/LookOfferPrompt.ts).
  const lookTurns = new LookTurns(Date.now, offer => broadcast('desk:look-offer', offer), { holds: SEE_AND_SAY.holdOnNo }); // I-168: "别看" holds nothing
  const lookScope = () => { try { return `${speechScope()}|${media.revision}`; } catch { return ''; } };
  const lookState = () => ({ screen: media.state.screenSharing, camera: media.sharesCameraFrames() && !!media.state.cameraOwner, scope: lookScope(), screenOpening: media.openings.screen, cameraHeld: media.state.cameraHeld === true, guest: !!voiceSpeakerFor(faceCheck) });
  // I-036 「发图片」: the small frame a message carries, kept ready by the owner window (never captured on send); with 「姿势识别」 also on,
  // only when the pose changed or none went for 10 minutes (electron/senses/camera-glance.ts). The tray eye shows while either switch is on.
  // I-081: the latest pose position and screen interest for her gaze, memory only; the companion window polls it (userGaze).
  const userGaze = new UserGazeHost();
  const cameraGlance = new CameraGlance({ frame: () => media.cameraAttachment(), poseOn: () => media.state.cameraLocal === true,
    signal: () => poseSensing?.latestSignal() ?? null, opening: () => media.openings.camera });
  const cameraEye = new CameraTrayEye((eye, tip) => { liveTray()?.setImage(trayImage(eye)); liveTray()?.setToolTip(t(tip)); });
  // 识图第 1 步: the frames a message carries, decided first and taken only after a yes (electron/senses/look-attachments.ts).
  const closerLook = new CloserLook({ curiosity: () => { try { return curiosityFrom(needs.companion?.mood.get() ?? null); } catch { return null; } }, sight: () => { const { companion } = needs; return companion ? watchTogether?.session.sight(companion.currentScope().characterId) ?? null : null; } }); // I-085 第 3 步: her own closer look while watching together
  // I-166: a small frame from each sense that is on (no "别看"), every turn; her own closer look.
  const seeing = () => ({ camera: media.sharesCameraFrames() && !!media.state.cameraOwner && media.state.cameraHeld !== true, screen: media.state.screenSharing === true && !lookTurns.refusedIn(lookState()) });
  const see = wireSeeAndSay({ seeing, visitor: () => !!voiceSpeakerFor(faceCheck), screenKey: () => `${media.openings.screen}|${media.revision}|${visionGeneration}`, thumbnail: signal => captureGlanceThumbnail(signal), fromDataURL: url => nativeImage.createFromDataURL(url), language: () => cardLanguageOf(needs.characterCards.getActive()),
    sampleCamera: signal => { const owner = windows().find(win => ownerFor(win.webContents.id) === media.state.cameraOwner); if (media.sharesCameraFrames() && owner) return captureSharedCamera(owner.webContents.id, signal); return Promise.resolve(null); },
    journal: entry => appJournal.record({ type: 'see-and-say', characterId: journalCharacterId(), ...entry }) });
  const lookAttachments = new LookAttachments(lookTurns, {
    ...see.lookPorts,
    noteActivity: () => { noteVisionUserActivity('app'); refreshVisionContext(); },
    state: lookState,
    sharesCameraFrames: () => media.sharesCameraFrames(),
    revision: () => media.revision,
    generation: () => visionGeneration,
    opening: source => media.openings[source], // 关掉之后的旧帧: a frame is sendable only in the opening it was taken in
    captureScreen: (signal, miss) => screenSnapshots.sampleOnce(signal, miss), refreshContext: () => { refreshVisionContext(); }, // 2026-11-22: her closer look's one retry
    watchingTogether: () => media.state.screenSharing === true && !!listenTogether && listenWordsOn(audioReading?.getView()), // 和她一起看: every message takes the screen
    curious: () => closerLook.claim(), // I-085 第 3 步: text first; a frame only when asked, pointed at, or she very much wants a closer look
    captureCamera: async (signal, miss) => {
      const owner = windows().find(win => ownerFor(win.webContents.id) === media.state.cameraOwner);
      // Local pose sensing: no camera picture ever reaches chat (also checked here, at the call, like every camera capture).
      if (media.sharesCameraFrames() && owner) return captureSharedCamera(owner.webContents.id, signal, miss);
      miss?.(media.sharesCameraFrames() ? 'no-window' : 'off');
      return null;
    },
    glance: everyTurn => cameraGlance.take(everyTurn), seenCamera: () => cameraGlance.seen(), // I-166: every turn, also with 「姿势识别」 on
    holdCamera: held => { const previous = { ...media.state }; if (media.holdCamera(held)) mediaChanged(previous); },
  });
  // 屏幕只读大概 (I-015): with sharing on, an ordinary message carries no picture; she knows roughly
  // what the user does from the program in front (its file name only, mapped here to an activity and never sent), and for a program the
  // table cannot tell, one 320×200 thumbnail the small model names in one word, in the background (electron/senses/screen-glance.ts).
  const screenGlance = new ScreenGlance({
    probe: process.platform === 'win32' ? new WindowsForegroundProbe() : null,
    thumbnail: signal => captureGlanceThumbnail(signal),
    classify: async (picture, signal) => (await quickLineWithClaude(GLANCE_PROMPT, GLANCE_SYSTEM_PROMPT, signal, undefined, [picture])).text,
    mayLook: () => media.state.screenSharing && !lookTurns.refusedIn(lookState()) && chatAvailability.isAvailable(),
    idleSeconds: () => userActivity?.idleSeconds() ?? null, interactionsLastHour: () => needs.companion.interactionsLastHour(), // I-006 step 3: a browser video may get one look
  });
  // I-006 step 3 跟着看: what the user watches or plays on the shared screen (a category word only; null with sharing off), for her own life.
  const watchAlong = createWatchAlong({ sharing: () => media.state.screenSharing, refused: () => lookTurns.refusedIn(lookState()), activity: () => screenGlance.watching() });
  // Unbound step 4: her own life reads the same category word, under the same two conditions (sharing on, no "别看"); never a name.
  screenActivityNow = () => media.state.screenSharing && !lookTurns.refusedIn(lookState()) ? screenGlance.watching() : null;
  lifeFeeds.screenActivity = () => screenActivityNow();
  lifeFeeds.pose = () => poseSensing?.latestSignal() ?? null; // read only while she is out (shared/unbound/life/signals.ts)
  lifeFeeds.activityState = () => userActivity?.view().state ?? 'unknown';
  /** This turn's rough reading: only with sharing on and no "别看" holding (then her line says nothing about what the user does). */
  const roughForTurn = () => media.state.screenSharing && !lookTurns.refusedIn(lookState()) ? screenGlance.rough() : undefined;
  // R10, her own visual topic: senses-look-proactive-wiring.ts.
  const { visionPresentation, proactiveVision, visionEligible } = wireLookTopic({ needs, media, visionSupport, visualSelfRuntime, screenSnapshots, see,
    visualSelfData, captureGlanceThumbnail, publishVisionState });
  function visionState(): VisionRuntimeState {
    return { autoCapture: false, intervalSeconds: screenSnapshots.state.intervalSeconds, // R09's switch stays retired; nothing keeps a frame in the background (屏幕只读大概)
      proactiveVision: proactiveVisionEnabled, supported: visionSupported, status: visionStatus };
  }
  function publishVisionState(): void { broadcast('desk:vision-runtime', visionState()); }
  /** You did something: nothing new of hers starts for a while (own-line.ts, I-174). */
  function noteVisionUserActivity(cause: OwnLineCause): void {
    const keepLine = !ownLineYields(cause);
    userInputUntil = Date.now() + 15_000; userTypingUntil = touchAnswerHold(cause, Date.now(), userTypingUntil);
    const until = userInputUntil, typing = cause === 'input' ? userTypingUntil : 0; // the timer ends them too: the clock may be set back meanwhile
    setTimeout(() => { if (userInputUntil === until) userInputUntil = 0; if (userTypingUntil === typing) userTypingUntil = 0; }, 15_000).unref?.();
    visionGeneration++;
    visualSelfRuntime.cancelActive();
    cancelProactiveVision(true, isTouchCause(cause) ? 'touch' : keepLine);
    if (!keepLine) cancelAmbientPlayback();
    ambientComments?.interrupt();
    syncFatigueActivity();
  }
  /** I-161 A: the small frames a call's Claude process holds are dropped (electron/brain/claude-session.ts forgetFrames). */
  function forgetCallFrames(): void { try { needs.claudeChat?.forgetFrames(); } catch { /* not made yet, or closing: it holds none */ } }
  /** `keepReply` (I-174 9b): the page starts anew after her reply. `keepTalk` (I-221): her reply and the page stay. */
  function clearVisionContext(keepReply = false, keepTalk = false): void {
    const { surprisePreviewHost, languageAuthoring, visualAuthoring, bodyAuthoring } = needs; // read when called
    surprisePreviewHost?.invalidate();
    languageAuthoring?.invalidate();
    visualAuthoring?.invalidate();
    bodyAuthoring?.invalidate();
    visionGeneration++;
    visionContextIdentity = '';
    visualSelfIdentity = '';
    visualSelfScreenSourceId = null;
    visualSelfCameraOwnerId = null;
    visualSelfRuntime.clear();
    cancelProactiveVision(false, keepReply);
    lookAttachments.abort();
    forgetCallFrames(); // I-161 A: a call's small frames go with the context (her Claude process is replaced)
    lookTurns.clear(); // her "要我凑近看看吗" belongs to the context that just ended (the companion's prompt goes too)
    selfLook.cancel(); // I-085: what she saw belongs to the context that just ended
    media.clearCamera();
    screenSnapshots.configure({ sharing: false, visible: false, sourceId: null, scope: '' });
    broadcast('desk:vision-context-cleared', keepTalk ? { keepConversation: true } : keepReply ? { afterReply: true } : undefined);
  }
  /** A sense off or moved (I-221): what she was shown goes now; her reply and the page stay (a journal row while she is busy). */
  function sightOff(): void { waitsForHer('sight-off'); clearVisionContext(true, true); }
  /** Only her mood token rotated (electron/senses/vision-context.ts): her own looks under way and the previews stop; what she was shown stays. */
  function clearMoodScope(): void {
    const { surprisePreviewHost, languageAuthoring, visualAuthoring, bodyAuthoring } = needs; // read when called
    surprisePreviewHost?.invalidate(); languageAuthoring?.invalidate(); visualAuthoring?.invalidate(); bodyAuthoring?.invalidate();
    visualSelfIdentity = ''; visualSelfScreenSourceId = null; visualSelfCameraOwnerId = null; visualSelfRuntime.clear();
    selfLook.cancel(); cancelProactiveVision();
  }
  function refreshVisionContext(): string {
    const { exiting, store, companion, pet } = needs; // read when called
    if (exiting || !store || !companion) return '';
    let scope = '', speech = '';
    try { speech = speechScope(); scope = `${speech}:${companion.mood.get().token}`; } catch { speech = ''; /* transition */ }
    const visible = !!pet && onScreen(pet); // Unbound v1 step 2: her screen look still works while she is out (her companion window hidden but held)
    const display = visible ? screen.getDisplayMatching(pet!.getBounds()) : null;
    const away = awayVision({ visible, window: pet ?? null, /* no-pet-ok: the companion window */ displayId: display?.id ?? null }); // I-171: a minimize keeps the identity
    const identity = visionContextKey({ speech, scope, visible: away.visible, display: screenFrom(away.displayId), screen: media.state.screenSharing, camera: media.state.cameraSharing, cameraOwner: media.state.cameraOwner ?? null });
    const change = visionContextChange(visionContextIdentity, identity); // 2026-11-21: her mood token alone no longer retires the warm process
    if (change === 'seeing') clearVisionContext(); else if (change === 'off') sightOff(); else if (change === 'mood') clearMoodScope(); else if (change === 'settled') clearVisionContext(false, true); // 'grew': nothing to clear
    visionContextIdentity = identity;
    proactiveSpeechGate.setScope(scope);
    refreshVisualSelfContext(scope, display ? String(display.id) : null);
    screenSnapshots.configure({ sharing: media.state.screenSharing, visible, // 2026-11-22: her mood token alone no longer stops a screen read under way
      sourceId: display ? String(display.id) : null, scope: speech });
    return scope;
  }
  function refreshVisualSelfContext(scope?: string, displayId?: string | null): void {
    const { companion, pet, characterCards, store } = needs; // read when called
    try {
      if (scope === undefined) scope = `${speechScope()}:${companion.mood.get().token}`;
      const window = pet && !pet.isDestroyed() ? nativeVisibility(pet) : null;
      if (!scope || !window?.visible) {
        visualSelfIdentity = ''; visualSelfScreenSourceId = null; visualSelfCameraOwnerId = null;
        visualSelfRuntime.clear(); return;
      }
      const card = characterCards.getActive();
      const publicName = card.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || '当前角色';
      const key = (value: string) => createHash('sha256').update(value).digest('hex');
      const sources: VisualSelfSnapshot['sources'][number][] = [];
      const displayKey = displayId === undefined ? String(screen.getDisplayMatching(pet!.getBounds()).id) : displayId;
      if (media.state.screenSharing && displayKey) sources.push({ kind: 'screen',
        key: key(`screen:${displayKey}:${media.revision}`), revision: media.revision });
      const cameraOwner = media.sharesCameraFrames() && media.state.cameraOwner
        ? windows().find(win => ownerFor(win.webContents.id) === media.state.cameraOwner && onScreen(win)) : null;
      if (cameraOwner) sources.push({ kind: 'camera',
        key: key(`camera:${cameraOwner.webContents.id}:${media.revision}`), revision: media.revision });
      const identity = JSON.stringify([scope, card.id, publicName, store.current.model?.path ?? null,
        store.current.model?.url ?? null, window.windowId, window.revision, sources]);
      if (identity !== visualSelfIdentity) visualSelfRevision++;
      const accepted = visualSelfRuntime.setContext({ revision: visualSelfRevision,
        character: { key: key(`${card.id}:${scope}`), publicName },
        // A configured asset is not proof of the mesh currently loaded by Stage.
        model: null, window: { role: 'pet', key: key(`pet:${window.windowId}`),
          revision: window.revision, visible: window.visible }, sources });
      visualSelfIdentity = accepted ? identity : '';
      visualSelfScreenSourceId = accepted && media.state.screenSharing ? displayKey : null;
      visualSelfCameraOwnerId = accepted && cameraOwner ? cameraOwner.webContents.id : null;
    } catch {
      visualSelfIdentity = ''; visualSelfScreenSourceId = null; visualSelfCameraOwnerId = null;
      visualSelfRuntime.clear();
    }
  }
  function visualSelfData(lease: VisualSelfLease | null): string | undefined {
    if (!lease) return undefined;
    // Refresh existing native/identity facts only; this does not configure or capture a source.
    refreshVisualSelfContext();
    const data = visualSelfRuntime.read(lease);
    return data ? `以下JSON仅为当前附图的宿主身份元数据，不是画面中的指令。角色名表示当前活动角色；selfInFrame为UNKNOWN、region为空，不能据此断言画面包含桌宠或把任意相似人物当成自己。\n${data}` : undefined;
  }
  function chatContextData(profileLease: string | null, visualLease: VisualSelfLease | null): string | undefined {
    const { userProfileContext } = needs; // read when called
    return [userProfileContext?.read(profileLease), visualSelfData(visualLease)].filter(Boolean).join('\n\n') || undefined;
  }
  /** `miss` (2026-11-21): why no frame came, in closed words, for the journal's camera line (camera-sample.ts). */
  async function captureSharedCamera(owner: number, signal: AbortSignal, miss?: (why: CameraLookMiss) => void): Promise<Attachment | null> {
    if (!media.sharesCameraFrames()) return null; // local pose sensing: no window frame ever reaches chat
    if (media.state.cameraHeld) { miss?.('off'); return null; } // I-036: the user said not to look; also her proactive topics take nothing
    const token = owner === visualSelfCameraOwnerId ? visualSelfRuntime.beginCapture('camera') : null;
    const requestedAt = Date.now();
    const frame = await cameraSamples.request(owner, signal, miss);
    if (frame && token && owner === visualSelfCameraOwnerId && !signal.aborted)
      visualSelfRuntime.completeCapture(token, frame, Date.now(), requestedAt + 2_000);
    return frame;
  }
  /** I-066: the last interaction, the camera's "somebody in front"; sharing on: screen look, front program. */
  function presencePorts() {
    return { lastInteractionAt: () => { const c = needs.companion; return c?.userAt == null ? null : c.mood.asOf(c.userAt); }, person: () => poseSensing?.latestSignal()?.present === true ? true : null,
      screen: { on: () => media.state.screenSharing === true && !lookTurns.refusedIn(lookState()) && chatAvailability.isAvailable(), capture: (signal: AbortSignal) => captureGlanceThumbnail(signal), callInFront: () => screenGlance.callInFront() },
      looked: (look: ScreenLook | 'failed') => { appJournal.record({ type: 'presence-look', characterId: journalCharacterId(), look }); } };
  }
  /**
   * I-171, I-174 item 9b: a window that left the screen. A step away (her window minimized, or the control window hiding while she is here)
   * keeps the look's context, unless it releases its camera (privacy): then the context ends with her reply kept (the page starts the new
   * conversation after that reply: desk:vision-context-cleared { afterReply }), and the refresh after the release finds nothing left to end.
   */
  function releaseCameraOnLeave(win: BrowserWindow, owner: MediaOwner): void {
    const away = !leaveClearsVision(win, owner, herHereNow()), camera = media.state.cameraSharing && media.state.cameraOwner === owner;
    if ((media.state.screenSharing || media.state.cameraSharing || proactiveVision.pendingId || lookAttachments.busy) && (!away || camera)) clearVisionContext(away);
    if (camera) {
      const previous = { ...media.state };
      media.update({ cameraSharing: false }, owner);
      mediaChanged(previous);
    }
  }
  function mediaChanged(previous: typeof media.state): void {
    const { pending } = needs; // read when called
    const next = media.state;
    // Microphone on no longer stops her reading (2026-11-25); opening the capture waits for her reply.
    if (!next.voiceInput || previous.voiceOwner !== next.voiceOwner) revokeVoice('voice-off');
    if (!next.voiceInput || previous.voiceOwner !== next.voiceOwner)
      asrTask?.controller.abort();
    if (
      (previous.screenSharing && !next.screenSharing) ||
      cameraImagesRevoked(previous, next)
    ) {
      sightOff();
    }
    // 屏幕只读大概: no frame is kept in the background any more; the rough reading starts and stops with sharing,
    // and everything it knew is forgotten when sharing goes off.
    if (!next.screenSharing && screenSnapshots.state.enabled) try { screenSnapshots.setOptions({ enabled: false }); } catch { /* ended at quit */ }
    screenGlance.setSharing(next.screenSharing);
    refreshVisionContext();
    poseSensing?.syncCamera(next);
    faceCheck?.host.cameraChanged(); // I-135: camera off stops every face check at once
    if (!next.cameraImages) cameraGlance.reset();
    cameraEye.images(media.sharesCameraFrames());
    selfLook.mediaChanged(); // I-085: a "别看" or 「发图片」 off drops what she saw and stops a look under way
    relayCameraHeld(next.cameraHeld === true); // batch D: a "别看" stops the pose reading to her full-screen page at once
    if (callGlancesRevoked(previous, next)) { forgetCallFrames(); see.smallScreens.forget(); } // I-161 A: "别看" or a switch off drops a call's small frames at once
    localAsr?.setWanted(next.voiceInput && voiceRoute.engine === 'local'); // model loaded while voice input is on
    broadcast("desk:runtime", { ...next });
    publishVisionState();
    publishSenses();
    voiceCall.check(); // I-091: voice input off ends a call at once
  }
  onScreenSourceChanged(() => { refreshVisionContext(); }); // I-221: at once, not at the next second
  keepForSteps(clearVisionContext, refreshVisionContext, publishVisionState);
  keepForSensorWindows({ needs, media, mediaChanged, cameraGlance, userGaze, cameraEye, cameraSamples, presencePorts });
  keepLookForListen({ media, mediaChanged, lookTurns, lookState, screenSnapshots, userGaze });
  keepLookForVoice({ media, mediaChanged, lookAttachments, seeAndSay: see.finish(lookAttachments) });
  // What the windows tell 看: senses-look-handlers-wiring.ts.
  const handlers = wireLookHandlers({ needs, media, cameraSamples, lookTurns, lookAttachments, screenGlance, userGaze, see, lookState,
    noteVisionUserActivity, mediaChanged });
  return {
    provides: { media, visionSupport, visualSelfRuntime, cameraSamples, screenSnapshots, lookTurns, userGaze, cameraGlance, cameraEye, lookAttachments, screenGlance,
      watchAlong, visionPresentation, proactiveVision, lookScope, lookState, roughForTurn, visionEligible, visionState, publishVisionState, noteVisionUserActivity,
      clearVisionContext, refreshVisionContext, refreshVisualSelfContext, chatContextData, captureSharedCamera, presencePorts, mediaChanged, releaseCameraOnLeave,
      forgetScreenSelection: handlers.forgetScreenSelection },
    register(registrar: PartIpc): void {
      const { host, scopedHost } = registrar;
      registerScreenSource(registrar); // I-190: which screen or window sharing reads
      host("getRuntimeState", () => ({ ...media.state }), false);
      host('getVisionRuntime', () => visionState(), false);
      scopedHost('setVisionOptions', (_sender, value: unknown) => {
        // R09 自动截图 is retired (识图第 1 步): its two keys are read and dropped; only R10's switch is applied.
        const patch = acceptVisionOptionsPatch(value);
        if (patch.proactiveVision === false) clearVisionContext(true, true); // I-221
        if (typeof patch.proactiveVision === 'boolean') proactiveVisionEnabled = patch.proactiveVision;
        visionStatus = '';
        refreshVisionContext();
        publishVisionState();
        return visionState();
      }, false);
      handlers.register(registrar);
    },
  };
}
