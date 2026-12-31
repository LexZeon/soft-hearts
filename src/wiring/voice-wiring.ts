// Renderer wiring, 声音: this window's voice output, the feeding and thinking cues, the reply-speech queue, Drama 3's month and the reply-speech events (both windows).
// Moved out of src/main.ts as it was (overhaul step 5: docs/claude/2026-11-16-src-main-split.md); src/main.ts calls the steps in order.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { earlyOn } from '../../shared/foundation/early-features';
import type { VoicePlan } from "../../shared/foundation/tts-config";
import { currentUiLanguage, uiText } from '../foundation/ui-language';
import { EMOTIONAL_VOICE_PREVIEW, VoiceOutput } from "../voice";
import { FishVoiceFallback } from "../voice";
import { BUBBLE_FOLLOW_KNOBS, FISH_BUDGET_NOTICE, FISH_UNREADABLE_NOTICE, type EarCue, type SpeechFaceCue } from "../../shared/voice";
import { DeviceSlow } from "../voice/device-slow"; // 2026-12-01: a slow sound device (docs/claude/2026-12-01-voice-device-slow.md)
import { SharedAudioOutput, callOutputPresent, chooseCallOutput } from "../voice";
import { CompletedReplySpeechQueue, ReadingStops, TalkHeldElsewhere, type PausableSpeech } from "../voice";
import { boundVoiceInUse, planNoticeText, cardWithOwed, characterTtsConfig, DEFAULT_TTS_CONFIG, inheritedPace, effectiveTtsConfig, isCloudTtsProvider, isPlayerTtsProvider, newCharacterVoice, neverHadPaidKey, ttsProviderReady, type BoundVoiceReading, type ReadingCancelBy, type TtsConfig } from "../../shared/voice";
import { setSystemVoiceWishSource, systemWishOf, type SystemVoiceWish } from "../voice";
import { readingVoices } from '../voice'; // I-209 stage voice: someone else on stage reads in her own voice
import { shouldPrewarmShadow } from '../voice'; // I286-S4: the shadow's own knob also governs the warm-up
import { warmsAtStart } from '../voice'; // 2026-12-09: which windows build their audio context at startup
import { lineVoice } from '../../shared/mood'; // 2026-12-22: a soft line at night
import { HeldLines } from '../brain'; // read-aloud while she is out in Unbound (docs/claude/2026-11-15-unbound-read-aloud.md)
import { ReplyThinkingPresenter, systemSpeechBusy } from '../brain';
import { THINK_CUE_KINDS } from '../../shared/initiative';
import { sanitizeFillerShape } from '../../shared/behaviors/voice-call/mouth';
import { FeedSpeechPause } from '../initiative';
import { flashTarget, takeMeThereLeaf } from '../initiative';
import { FeedCuePlayer } from '../initiative';
import { FeedCuePrefetch } from '../initiative';
import { ChosenFeedCues } from '../initiative';
import { isPet, notify, notifyLink, windowKind } from './shell-wiring';
import { REFUSED_KEY_SAID, RefusedKeyNotice } from '../voice/refused-key-line';
import { controlNavigation, populateVoices, settings } from './settings-wiring';
import { stage } from './stage-wiring';
import { ambientAudioController, callControls, mediaInput, voiceReplyIds } from './voice-chat-wiring';
import { activeChat, activeUser, chatOwner, finishReplySpeechPresentation, hostVisible, ordinaryReplyPresentation, shown, ordinaryVoiceConfig, rememberAmbientComment, rememberInitiative, setSpeechPlaybackErrorShown, setVoiceSpeechReady, speechPlaybackErrorShown, voiceSpeechReady } from './chat-wiring';
import { endReplySpeech, replyPresentation, replySpeechContext, reportReplySpeechError } from './chat-view-wiring';
import { characterState } from './cards-wiring';
import { LateReading, reportReadingDropped, speechDropWhy } from '../voice'; // 2026-12-21
import { boundVoiceHub } from '../voice/bound-voice-hub';
import { petUI } from './pet-window-wiring';
import { emotionalVoiceControls } from './control-window-wiring';
import { awayReadPause, startAwayReadPause, wantAttentionPoll } from './user-attention-wiring'; // I-189 #1
import { speechBeats } from './speech-beats-wiring'; // 边说边演: a beat plays when the reading reaches it
import { listenHold } from './listening-wiring'; // I-250
import { bubbleFollow } from './bubble-follow-wiring'; // I-165: her bubble follows her voice
import { outputOpened, outputSlow, outputUsed, standInListed, standInOutput, standInPresent, startOutputHold } from './output-hold-wiring'; // 2026-12-22
import { ownLineConfig } from '../voice/own-line-voice';
import { createStandInElement, StandIn } from '../voice/stand-in/stand-in';
import { startSoundInTurn } from '../voice/stand-in/turn';
import { defaultAudioTimers } from '../voice/output-parts';
import { heardStandIn } from '../voice/stand-in/place';
import { OtherWindowSpeech } from '../voice/other-window-speech'; // 2026-12-21: what the other window said ends when that window is gone
export let speechChannel: BroadcastChannel;
let refusedKey: RefusedKeyNotice;
export let voicePlaybackActive = false;
export let speechPreparing = false;
export let windowAudio: SharedAudioOutput;
// I-070: Drama 3's month used up → this window reads in the system voice (switching only between readings).
export const fishFallback = new FishVoiceFallback();
export let speechOutput: VoiceOutput;
export let deviceSlow: DeviceSlow;
export let feedPauseChannel: BroadcastChannel;
export let feedCues: FeedCuePlayer;
export let chosenFeedCues: ChosenFeedCues;
export let thinkingCues: FeedCuePlayer;
export let feedCuePrefetch: FeedCuePrefetch;
export let feedPause: FeedSpeechPause;
export let replyThinking: ReplyThinkingPresenter;
export let replySpeechQueue: CompletedReplySpeechQueue;
/** I-286 step 4: start the system voice's shadow (her vowels) while she thinks; the host starts it on the first sentence anyway. */
function prepareShadow(): void { try { if (shouldPrewarmShadow(speakingTtsConfig().provider)) void window.desktop.prepareSystemVoiceShadow?.().catch(() => {}); } catch { /* Config errors surface on speak. */ } }
export const speech = {
  readings: 0, // moves with every reading started or stopped through here: a line that waited for the host sees what came first
  voices: () => speechOutput.voices(),
  turn: (): number => speech.readings,
  speak: (...args: Parameters<VoiceOutput['speak']>) => { speech.readings++; awayReadPause?.cancel(); replySpeechQueue.cancel('superseded'); const id = args[2]?.replyId, done = speechOutput.speak(...args); return readingStops.readWhole(id, deviceSlow.whole(id, done)); }, // 2026-12-22: a line read whole is watched too (after speak: it ends the one before, whose record asks the watch first)
  preview: (...args: Parameters<VoiceOutput['preview']>) => { speech.readings++; awayReadPause?.cancel(); replySpeechQueue.cancel('superseded'); return speechOutput.preview(...args); },
  previewCharacter: (...args: Parameters<VoiceOutput['previewCharacter']>) => { speech.readings++; awayReadPause?.cancel(); replySpeechQueue.cancel('superseded'); return speechOutput.previewCharacter(...args); },
  stop: (why: ReadingCancelBy) => { speech.readings++; return readingStops.stop(why); }, // L-03: the reason goes to the host and rides on the cancelled record; I-189: a stop ends a pause for you too (src/voice/reading-stops.ts)
  prewarm: () => { if (settings.voice.enabled) { speechOutput.prewarm(); prepareShadow(); } }, // also wakes the output before she speaks (I-150)
  wake: () => { if (settings.voice.enabled) speechOutput.wakeForReply(); }, // I-150: a reply started (typed or in a call)
  typed: () => deviceSlow?.typed(), // 2026-12-01: you began typing: wake the output once (a cooldown)
  dispose: () => { replySpeechQueue.cancel('window'); speechOutput.dispose(); windowAudio.dispose(); },
};
/** I-250: she holds still for you, goes on or was stopped: the companion window shows it, whichever window the call is in. */
export function showHold(state: EarCue): void { listenHold(state); speechChannel.postMessage({ listenHold: state }); }
/** I-250: the same pause, for the call (null before the voice output is made). */
export let listenPause: PausableSpeech | null = null;
/** And for T held while she reads (src/voice/talk-yield.ts): the reading may be in the other window. */
export let talkPause: PausableSpeech | null = null;
export function tellTalkHeld(holding: boolean): void { try { speechChannel?.postMessage({ talkHeld: holding }); } catch { /* the other window is gone */ } }
let talkHeldThere: TalkHeldElsewhere | null = null;
export let heldLines: HeldLines;
let readingStops: ReadingStops;
let lateReading: LateReading;
/** A fact for her face while she speaks (a reply's, and I-286 her short sounds' vowels in a call): this window's stage, the other window and full-screen Unbound. */
export function emitSpeechFace(cue: SpeechFaceCue): void {
  stage?.speechFaceCue(cue); speechBeats().voiced(cue); speechChannel.postMessage({ speechFace: cue }); void window.desktop.relaySpeechFace?.(cue)?.catch(() => {});
}
/** This window's voice output, the feeding and thinking cues and the reply-speech queue, made in this order (both windows). */
export function startVoiceOutput(): void {
setSystemVoiceWishSource(systemVoiceWish); // I-162: every system-voice pick (replies, previews, calls, cues) follows her gender and her own voice
speechChannel = new BroadcastChannel("mmd-desk-speaking");
// 2026-11-05 freeze: building an AudioContext can block this window for seconds, so reading aloud, the feeding cues and
// the waiting hum share one output, whose context is built once, early (warmAudioOutput), and resumed after that.
windowAudio = new SharedAudioOutput({ sink: { choose: () => chooseCallOutput(undefined, undefined, callControls?.inCall === true), present: id => callOutputPresent(id) }, used: outputUsed, opened: outputOpened, slow: outputSlow,
  standIn: new StandIn({ choose: standInOutput, listed: standInListed, present: standInPresent, create: createStandInElement, opened: outputOpened, now: () => performance.now(), timers: defaultAudioTimers }) }); // 2026-12-22: the next output of that list while the first one opens // I-177 batch 2: her cloud voice on the first plugged-in entry of the 「听」 list
// 2026-12-22: an output that is slow to open stays open while she is wanted (src/voice/output-hold/)
startOutputHold(windowAudio, { companion: isPet, reading: () => settings.voice.volume > 0 && warmsAtStart(settings.voice, speakingTtsConfig().provider), out: () => hostVisible, call: () => callControls?.callOpen === true }); // no-pet-ok: the companion window flag
// 2026-12-01: the sound device can need 10-28 s to open after it slept: watch its clock for each reply read in a cloud voice, wake it when you type.
deviceSlow = new DeviceSlow({ now: () => performance.now(), timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
  probe: () => windowAudio.clockProbe(), where: () => windowAudio.where, cloud: () => isPlayerTtsProvider(speakingTtsConfig().provider), overdueMs: BUBBLE_FOLLOW_KNOBS.firstStallMs,
  slow: id => { bubbleFollow().slow(id); speechChannel.postMessage({ deviceSlow: id }); void window.desktop.noteReplySpeechHeard(id, -1, 'slow').catch(() => {}); },
  asleep: id => readingStops.asleep(id), // 2026-12-22: the device did not wake in time: the line stays unread, with that reason
  wake: () => { if (settings.voice.enabled) speechOutput.wakeForReply(); } });
refusedKey = new RefusedKeyNotice({ on: REFUSED_KEY_SAID || earlyOn('refused-key-said'), controls: () => !isPet, say: line => notify(line), send: message => speechChannel.postMessage(message), page: typeof document === 'undefined' ? undefined : document }); // no-pet-ok: the companion window flag
speechOutput = new VoiceOutput({
  annotate: (record, replyId) => deviceSlow.annotate(record, replyId),
  getTtsConfig: speakingTtsConfig,
  getVoiceConfig: () => settings.voice,
  api: window.desktop,
  audio: windowAudio,
  onSpeaking: active => {
    voicePlaybackActive = active;
    if (active) callControls?.replySound(true); // I-091: her real first sound ends her short "嗯"
    stage?.setSpeaking(active);
    mediaInput?.setSpeaking(active);
    ambientAudioController?.setSpeaking(active);
    void window.desktop.setAmbientAudioSpeaking(active).catch(() => {});
    speechChannel.postMessage({ standIn: active && windowAudio.standsIn }); // before the line below: the window with the microphone knows where she is as she starts
    speechChannel.postMessage(active);
  },
  onState: state => {
    // T-215: "about to speak" (loading: synthesis or the device, before the first sound) lets a mouth face shape start
    // handing back now; a flag and a message only, so the sound itself is not delayed. Sent on changes only.
    const preparing = state.phase === 'loading' ? true : state.phase === 'idle' || state.phase === 'error' ? false : speechPreparing;
    if (preparing !== speechPreparing) { speechPreparing = preparing; stage?.setSpeechPreparing(preparing); speechChannel.postMessage({ prepare: preparing }); }
    const ended = fishFallback.playback(state.phase); emotionalVoiceControls?.setPlaybackState(state); if (ended) boundVoiceHub.changed(); // c610 2: the note names the voice that reads; it moves when the reading ends
    feedCuePrefetch.playback(state);
  },
  onError: message => { setSpeechPlaybackErrorShown(true); refusedKey.failed(message) || notify(message, true); },
  onSpeechFace: emitSpeechFace, // I-073 part 3: her face while she speaks (batch A: and her full-screen face while she is out)
  // I-165: a sentence of hers became audible / ended / had nothing to say: her bubble (this window, the other one, full-screen Unbound) shows it.
  onSegmentHeard: fact => { if (fact.phase === 'start') refusedKey.sounded(); deviceSlow.heard(fact); if (fact.phase === 'start') lateReading?.heard(fact.replyId); bubbleFollow().heard(fact); speechChannel.postMessage({ segmentHeard: fact }); void window.desktop.noteReplySpeechHeard(fact.replyId, fact.segmentIndex, fact.phase).catch(() => {}); awayReadPause?.segment(fact); },
  onWholeHeard: id => { deviceSlow.over(id); lateReading?.heard(id); void window.desktop.noteReplySpeechHeard(id, -1, 'start').catch(() => {}); }, // 2026-12-21: read whole: the host knows it sounds
  // I-189 #1: a sentence ended: the place to pause if you are away
});
// B06: a snack at her mouth pauses speech and the paced bubble, with a "啊"/"嗯" cue; the companion sees the snack, either window may speak.
feedPauseChannel = new BroadcastChannel('soft-hearts-feed-pause');
feedCues = new FeedCuePlayer({ api: window.desktop, getTtsConfig: currentTtsConfig, getVoiceConfig: () => settings.voice, audio: windowAudio, speechFace: emitSpeechFace });
// #32: the sound she picked for this snack (the host's pick in the mood view, shared/behaviors/feed-cue/), on the same cue player.
chosenFeedCues = new ChosenFeedCues({ player: feedCues, onMood: listener => window.desktop.onMood(listener) });
// B06: once a reply plays aloud in the Bailian voice, both cues are fetched ahead of the first feed (feed-cue-prefetch.ts).
// X1: the waiting "嗯…" — same cue path, its own player (own cache and playback), warmed together with the feeding cues.
thinkingCues = new FeedCuePlayer({ api: window.desktop, getTtsConfig: currentTtsConfig, getVoiceConfig: () => settings.voice, kinds: THINK_CUE_KINDS, audio: windowAudio, speechFace: emitSpeechFace });
feedCuePrefetch = new FeedCuePrefetch({ prefetch: () => { feedCues.prefetch(); thinkingCues.prefetch(); }, getTtsConfig: currentTtsConfig, voiceOn: () => settings.voice.enabled });
// I-189 #1: her reading also pauses while you are turned away or gone; the two owners share one pause (src/wiring/user-attention-wiring.ts).
const sharedPause = startAwayReadPause({ targets: [speechOutput, replyPresentation, bubbleFollow()], reading: () => replySpeechQueue?.replyId ?? null, end: endAwayReading });
listenPause = sharedPause.as('listen'); // I-250: she falls silent when you speak over her in a call (src/voice/voice-call/call-yield.ts)
talkPause = sharedPause.as('talk');
talkHeldThere = new TalkHeldElsewhere(() => talkPause, { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) });
wantAttentionPoll(() => voicePlaybackActive || speechPreparing || !!mediaInput?.inCall);
feedPause = new FeedSpeechPause({ targets: [sharedPause.as('feed')], // I-165: her bubble's stall clocks wait while she eats
  broadcast: message => feedPauseChannel.postMessage(message), voiceOn: () => settings.voice.enabled,
  cues: chosenFeedCues });
feedPauseChannel.onmessage = event => feedPause.receive(event.data);
replyThinking = new ReplyThinkingPresenter({ stage: () => stage, cue: thinkingCues, voiceOn: () => settings.voice.enabled,
  // The window that reads this typed reply aloud (a voice conversation's open microphone never hears it).
  speaks: id => activeChat === id && chatOwner === windowKind && !!activeUser && !voiceReplyIds.has(id) && (!isPet || shown()),
  busy: () => feedPause.active || feedPause.state !== 'idle' || voicePlaybackActive || systemSpeechBusy() });
replySpeechQueue = new CompletedReplySpeechQueue(window.desktop,
  segment => speechOutput.speak(segment.text, { ...(ordinaryVoiceConfig ?? settings.voice) }, segment.context),
  () => settings.voice.enabled && (!isPet || shown() || (!!ordinaryReplyPresentation?.call && !!callControls?.readsOut)), // I-174: covered (minimized, the snip) she reads on // Unbound v1 step 3: a call reply while she is out
  replyId => { deviceSlow.asked(replyId); return speechOutput.openReply({ ...(ordinaryVoiceConfig ?? settings.voice) }, replyId); }); // R02: one Bailian playback per reply
readingStops = new ReadingStops({ queue: replySpeechQueue, output: speechOutput, waiting: () => voiceSpeechReady?.replyId ?? ordinaryReplyPresentation?.id ?? null,
  endPause: () => awayReadPause?.cancel(), cancelCues: () => feedPause.cancelCues(), tellHost: (id, by) => { void window.desktop.cancelReplySpeech(id, by).catch(() => {}); } });
// 2026-12-21: a finished reply the host found unread (electron/voice/reading-ledger.ts): read here, once.
lateReading = new LateReading({ obstacle: () => speechDropWhy({ chatBusy: !!activeChat, shown: !isPet || shown() || !!callControls?.readsOut, voiceOn: settings.voice.enabled }), // no-pet-ok: the companion window flag
  readingOther: id => replySpeechQueue.replyId !== null && replySpeechQueue.replyId !== id, cut: id => replySpeechQueue.wasCut(id),
  read: id => { if (voiceSpeechReady?.replyId === id) setVoiceSpeechReady(null); return replySpeechQueue.speak(id); },
  over: id => endReplySpeech(id), failed: reportReplySpeechError, report: (why, id) => reportReadingDropped(window.desktop, why, id) });
// Read-aloud while she is out: her own lines, already in her Unbound bubble, are acknowledged and read here, never shown on the hidden companion.
heldLines = new HeldLines({ ackVision: id => window.desktop.ackVisionInitiative(id), ackAmbient: id => window.desktop.acknowledgeAmbientComment(id), free: () => isPet && !activeChat,
  voiceOn: () => settings.voice.enabled, speak: (text, context, soft) => speech.speak(text, lineVoice(settings.voice, soft === true), context), stop: () => speech.stop('superseded'), ended: (id, kind) => { if (kind === 'vision') endReplySpeech(id); else petUI?.endAnswerSpeech(id); },
  rememberVision: message => rememberInitiative(message), rememberAmbient: comment => rememberAmbientComment(comment), rememberSense: message => rememberInitiative(message), voiceOf: (id, characterId) => readingVoices.own(id, characterId) });
}
/** I-189 #1: you stayed away while her reading was paused: it ends quietly, like a cancelled reading (the rest of her bubble shows, unread). */
function endAwayReading(id: string): void {
  speechBeats().cancel(id); bubbleFollow().over(id, 'cancelled'); speech.stop('away');
  if (ordinaryReplyPresentation?.id === id) finishReplySpeechPresentation(id);
  void window.desktop.noteReplySpeechHeard?.(id, -1, 'over')?.catch(() => {}); // full-screen Unbound's bubble shows the rest
}
/** one of her short sounds in a call sounds (its mouth scale) or stopped (null): this window's stage, the other window's and the Unbound page follow. A source of its own: a reply's speaking is never touched. */
export function fillerMouth(shape: number | null): void {
  stage?.setSpeaking(shape !== null, 'filler', shape ?? undefined);
  try { speechChannel?.postMessage({ fillerMouth: shape }); } catch { /* the other window is gone */ }
  void window.desktop.setAmbientAudioSpeaking(shape !== null, shape).catch(() => {});
}
/**
 * Wakes the sound device in the background and builds this window's audio context once it answers, when she reads aloud (2026-11-05, 12-09), then
 * lets go of it. 2026-12-22: asked as soon as the settings are here, before her model and everything else of the page's start: a cold device needs
 * 13 s from this call, and nothing she says is heard before (docs/claude/2026-12-22-sound-device-wait.md). The page does not wait for it.
 */
export function warmAudioOutput(): void {
  let provider: string | null = null;
  try { provider = speakingTtsConfig().provider; } catch { /* Config errors surface on speak. */ }
  // 2026-12-09: the free system voice too, so the wake before she speaks reaches a sleeping sound device (output-wake/warm-at-start.ts).
  if (warmsAtStart(settings.voice, provider)) startSoundInTurn(windowAudio, isPet, defaultAudioTimers); // no-pet-ok: the companion window flag
}
/** Reply-speech segments and cancels from the host, and the other window speaking (both windows). */
export function wireSpeechEvents(): void {
window.desktop.onReplySpeechSegment(segment => {
  bubbleFollow().segment(segment); // I-165: where this sentence ends, for her bubble (only the reply it follows counts)
  const accepted = ordinaryReplyPresentation;
  if (!accepted || accepted.ended || segment.replyId !== accepted.id || accepted.context !== replySpeechContext()
    || segment.index !== accepted.index + 1 || !accepted.text.startsWith(segment.visibleText)
    || !shown()) return; // I-174: covered, the segment still counts
  accepted.index = segment.index;
  // Streamed text is already visible. Speech progress must never replace the
  // full reply with an earlier prefix; the host verifies the current native
  // full-body receipt together with this segment's own lease.
  if (segment.index === 0) {
    if(accepted.early)petUI?.expectAnswerSpeech(segment.replyId);
    else petUI?.finishAnswer(accepted.text, segment.replyId, true, true);
  }
  petUI?.refreshAnswerReader(accepted.text, false);
});
window.desktop.onReplyReadLate(id => { lateReading.receive(id); });
window.desktop.onReplySpeechCancelled(id => {
  mediaInput?.nextIsReply(); // what she says next is another reply, however soon
  speechBeats().cancel(id); // 边说边演: her reading of this reply was cancelled (talked over in a call, stopped, hung up): what was not played is dropped, never made up for later
  bubbleFollow().over(id, 'cancelled'); // I-165: the voice will not follow: the rest of her bubble shows now
  if (voiceSpeechReady?.replyId === id) setVoiceSpeechReady(null);
  readingStops.hostEnded(id); // 2026-12-21: the host knows why: nothing is said back to it
  if (ordinaryReplyPresentation?.id === id) finishReplySpeechPresentation(id);
});
const otherWindow = new OtherWindowSpeech(windowKind, message => { heardFromOther({ data: message }); if (message === false) bubbleFollow().over(ordinaryReplyPresentation?.id, 'interrupted'); });
speechChannel.onmessage = event => { refusedKey.heard(event.data); if (event.data?.segmentHeard?.phase === 'start') refusedKey.sounded(); otherWindow.heard(event.data); heardFromOther(event); };
}
/** One message of the window that reads her aloud (or, that window gone, the end it could not send: src/voice/other-window-speech.ts). */
function heardFromOther(event: { data: any }): void { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (event.data === false) heardStandIn(false); // also when the reading window is gone
  if (typeof event.data === 'boolean') { stage?.setSpeaking(event.data, 'remote'); mediaInput?.setSpeaking(event.data); ambientAudioController?.setSpeaking(event.data); }
  else if (event.data && typeof event.data === 'object' && 'standIn' in event.data) heardStandIn(event.data.standIn);
  else if (event.data && typeof event.data === 'object' && 'fillerMouth' in event.data) { const shape = sanitizeFillerShape(event.data.fillerMouth); stage?.setSpeaking(shape !== null, 'filler', shape ?? undefined); } // 2026-11-20: the other window's short sound
  else if (event.data && typeof event.data === 'object' && typeof event.data.prepare === 'boolean') stage?.setSpeechPreparing(event.data.prepare, 'remote');
  else if (event.data && typeof event.data === 'object' && 'speechFace' in event.data) { stage?.speechFaceCue(event.data.speechFace); speechBeats().voiced(event.data.speechFace); } // 边说边演: the reading reached a sentence
  else if (event.data && typeof event.data === 'object' && 'segmentHeard' in event.data) bubbleFollow().heard(event.data.segmentHeard); // I-165: the other window's voice reached a sentence
  else if (event.data && typeof event.data === 'object' && 'listenHold' in event.data) listenHold(event.data.listenHold); // I-250: a call taken in the other window: her stage is here
  else if (event.data && typeof event.data === 'object' && 'talkHeld' in event.data) talkHeldThere?.receive(event.data.talkHeld);
  else if (event.data && typeof event.data === 'object' && 'deviceSlow' in event.data) bubbleFollow().slow(event.data.deviceSlow); // 2026-12-01: the other window's sound device did not open in time: the words stop waiting
}
export function voiceContext(): { characterId: string; modelPath: string } {
  return { characterId: characterState?.activeId ?? '', modelPath: settings.model?.path ?? '' };
}
/** T-1806/T-1807: the Drama 3 id her model binding supplies while her card names none, as the resolver reads her now (card as it will be once the host has written what it owes). */
export function boundVoiceIdInUse(): string | undefined {
  const context = voiceContext(), card = cardWithOwed(characterState?.cards.find(item => item.id === context.characterId), characterState?.voiceOwed);
  return boundVoiceInUse(settings, card ?? (context.characterId ? { id: context.characterId } : null), context.modelPath)?.id;
}
/** T-1836/T-1839: the same, with what plays now while a voice write is owed: the card as the host holds it against the card as it will be once written (both through the resolver). */
export function boundVoiceReadingNow(): BoundVoiceReading | undefined {
  const context = voiceContext(), held = characterState?.cards.find(item => item.id === context.characterId), subject = (card: typeof held) => card ?? (context.characterId ? { id: context.characterId } : null);
  return fishFallback.boundReading(settings, subject(held), subject(cardWithOwed(held, characterState?.voiceOwed)), context.modelPath);
}
/** I-162: the active character's voice through the one resolver (shared/voice/character-voice-resolver.ts), as the host resolves it. */
export function currentTtsConfig(): TtsConfig {
  const context = voiceContext(), card = characterState?.cards.find(item => item.id === context.characterId);
  return characterTtsConfig(settings, card ?? (context.characterId ? { id: context.characterId } : null), context.modelPath);
}
/**
 * What the voice panel shows: the default provider (the old global 输出方案), her own provider when it is not that one (ownProvider), and her
 * voice ids. Her Bailian and Drama 3 ids are her own when her default voice is on that provider (step 1 keeps the old panel working).
 */
export function panelTtsConfig(): TtsConfig {
  const context = voiceContext(), config = currentTtsConfig(), own = cardWithOwed(characterState?.cards.find(card => card.id === context.characterId), characterState?.voiceOwed)?.voice; // c605: what the form shows is what she will hold once the host has written it
  // The style fields are hers as saved, never what a fallback filled in (her description as an instruction or acting style).
  const style = effectiveTtsConfig(settings.tts ?? structuredClone(DEFAULT_TTS_CONFIG), context.characterId, context.modelPath);
  return { ...config, provider: settings.tts?.provider ?? DEFAULT_TTS_CONFIG.provider, instruction: style.instruction, emotion: style.emotion, fishActingStyle: style.fishActingStyle,
    ...(own?.provider === 'bailian' && own.voiceId ? { voice: own.voiceId } : {}), ...(own?.provider === 'fish' ? { fishVoiceId: own.voiceId } : {}) };
}
/**
 * I-209 stage voice: the voice of the line this window reads now. Someone else's on the full-screen stage (her reply to you, her chime-in):
 * her own card's (her binding by her id, as the host resolves it); anything else: the active character's (currentTtsConfig), as before.
 */
export function readingTtsConfig(): TtsConfig {
  const owner = readingVoices.speaking(heldLines?.active, replySpeechQueue?.replyId), card = owner && owner !== characterState?.activeId ? characterState?.cards.find(item => item.id === owner) : undefined;
  return card ? characterTtsConfig(settings, card, '') : currentTtsConfig();
}
/** I-162: the system voice this window should pick for her (her gender; her own voiceURI when the system voice is her choice). I-209: the one reading now. */
function systemVoiceWish(): SystemVoiceWish | null {
  return systemWishOf(readingTtsConfig().voicePlan);
}
let lastVoiceNotice = '';
/** I-162: the control window says once, in one line, when she cannot speak with her own voice (and which voice she uses instead). */
/** I-288 batch 3: the one-time instrument line may take the notice's place (as one merged sentence) the first time; set by src/wiring/instrument-intro-wiring.ts. */
let noticeMerger: ((plan: VoicePlan | undefined, notice: string) => string | null) | null = null;
export function setVoiceNoticeMerger(next: typeof noticeMerger): void { noticeMerger = next; }
export function noteVoicePlan(force = false): void {
  if (isPet) return; // no-pet-ok: isPet is the existing window flag (shell-wiring), not a name for her
  try { if (speechOutput) populateVoices(); } catch { /* the list is filled again when the settings form syncs */ } // the system voice list shows her own voice
  const plan = currentTtsConfig().voicePlan;
  const notice = planNoticeText(plan, currentUiLanguage()); // step 2: the English line with an English interface
  // Step 2: one click on the line takes the user to her voice settings (the 带我去 place 'character-voice').
  // 2026-12-30: whoever never filled a paid key hears one plain line, once (instrument-intro-wiring.ts), not this for each of them.
  if (notice && (force || notice !== lastVoiceNotice) && !neverHadPaidKey(plan, settings.tts)) notifyLink(noticeMerger?.(plan, notice) ?? `${notice} ${uiText('（点这里去她的声音设置）')}`, goToHerVoice);
  lastVoiceNotice = notice;
}
/** I-162 step 2: opens 「她的声音」 on the character page and flashes it (the same destination 带我去 uses; it only shows the page). */
export function goToHerVoice(): void {
  const leaf = takeMeThereLeaf('character-voice');
  if (!leaf) return;
  controlNavigation?.navigate(leaf.page, leaf.target);
  flashTarget(document.getElementById(leaf.target));
}
/** What the character page's 「她的声音」 reads from this window: the default voice, the system voices, whether a provider's key is saved, the preview. */
export function characterVoicePorts() {
  const sample = uiText(EMOTIONAL_VOICE_PREVIEW);
  const modelOf = (id: string) => characterState?.activeId === id ? settings.model?.path ?? '' : '';
  return {
    newDefault: () => newCharacterVoice(settings),
    inheritedPace: (id: string) => inheritedPace(settings, id, modelOf(id)),
    systemVoices: () => speech.voices(),
    providerReady: (provider: TtsConfig['provider']) => ttsProviderReady(settings.tts ?? DEFAULT_TTS_CONFIG, provider),
    isActive: (id: string) => characterState?.activeId === id,
    boundVoice: (id: string) => characterState?.activeId === id ? boundVoiceReadingNow() : undefined,
    keptClips: (id: string, clear: boolean) => window.desktop.keptCallFillers(id, clear),
    // The saved voice, through the same preview as the voice panel: a paid one keeps its own notice and consent (prepareCharacterSpeechPreview).
    preview: async (): Promise<void> => { await tryVoice(sample); },
    // I-164 读法 试听: the shown texts of her reading list, through the same preview (the map is applied at the voice, so what is heard is the spoken form).
    previewText: async (text: string): Promise<void> => { await tryVoice(text); },
    openSetup: (provider: 'bailian' | 'fish') => {
      const leaf = takeMeThereLeaf(provider === 'fish' ? 'fish-key' : 'bailian-key');
      if (leaf) { controlNavigation?.navigate(leaf.page, leaf.target); flashTarget(document.getElementById(leaf.target)); }
    },
  };
}
/** What this window reads with: the user's choice, or her instrument voice while Drama 3's month is used up (settings stay as chosen). */
export function speakingTtsConfig(): TtsConfig { return ownLineConfig(fishFallback.speaking(readingTtsConfig())); }
/** A try-out in the voice `provider` names. I-288 batch 2: only a cloud voice goes through the host (its notice and consent); the system voice and her instrument voice are made in this window. */
export function tryVoice(text: string, provider: TtsConfig['provider'] = currentTtsConfig().provider): Promise<void> {
  return isCloudTtsProvider(provider) ? speech.previewCharacter(text, () => window.desktop.prepareCharacterSpeechPreview()) : speech.preview(text);
}
/** I-070: this month's Drama 3 spending (both windows). */
export function wireTtsBudget(): void {
  // I-070: this month's Drama 3 spending. The host puts the one line about the limit on the push to the window the user can see (electron/voice/fish-limit.ts).
  window.desktop.onTtsBudget(view => {
    const accepted = fishFallback.update(view);
    if (!accepted) return;
    boundVoiceHub.changed(); // T-1907: the voice page's usage line and both pages' notes
    if (accepted.notice) notify(uiText(accepted.unreadable ? FISH_UNREADABLE_NOTICE : FISH_BUDGET_NOTICE));
  });
  void window.desktop.getTtsBudget().then(view => { fishFallback.update(view); boundVoiceHub.changed(); }).catch(() => {});
}
