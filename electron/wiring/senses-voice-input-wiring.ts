// 感知's wiring, 语音输入 (docs/claude/2026-11-17-split-senses-wiring.md; moved from electron/wiring/senses-wiring.ts, which keeps
// wireSenses, the needs and the register entry; before that from electron/main.ts, docs/claude/2026-11-16-wiring-step-4c.md). The
// statements are the ones senses-wiring.ts had.
// 语音输入: the recognizer route (VoiceRoute), the foreground recognizer and asrTask, R33's continuous voice (VoiceChatHost) and its four
//   capture handlers, the microphone's chat slot following voice input (syncAudioCapture, readingInputSpeech), and 听's sync and save
//   steps. Its gates (only the window that turned voice input on opens a capture or asks for words) are here.
// - wireVoiceInput runs after wireListen inside wireSenses; everything it makes only stores its ports on construction.
// - asrTask and readingInputSpeech are module-level here and exported (senses-wiring.ts exports them again).
// - The sync step and save steps are top-level functions (electron/main.ts's step lists name them; the wiring golden expands their bodies
//   in place); they call the part's functions through the bindings below, set by wireVoiceInput.
// No module-level side effects: nothing here runs before electron/main.ts has set the profile folder (app.setPath('userData')).
import { app, powerMonitor } from 'electron';
import { exiting } from './quit-wiring';
import { memoryConnectionChanged } from '../../shared/foundation/memory-connection';
import path from 'node:path';
import type { AppSettings } from '../../shared/contracts';
import type { RuntimeState } from '../../shared/foundation/runtime-state';
import { characterTtsConfig, speechRecognitionNote, VOICE_OPEN_AFTER_REPLY, type VoiceCancelReason } from '../../shared/voice';
import { cardLanguageOf } from '../../shared/foundation/character-card';
import { DEFAULT_SETTINGS } from '../../shared/settings';
import { ForegroundAsr, transcribeWav, voiceLegLook, voiceSegmentSenses, voiceSpeakerFor, VoiceRoute, type LookAttachments } from '../senses';
import { momentsReplyDone, momentsSpokenTurn, senseRouter, spokenNotTaken, spokenWordsTaken } from './initiative-wiring';
import { byEarCallTold } from './reminder-ear-wiring'; // I-317
import { spokenTurn } from './said-words-wiring'; // I-040's router (read when called; made by 主动's wiring)
import { callFrameNote, callPastGlancesNote } from '../../shared/brain';
import { MediaRuntime, type MediaOwner } from '../senses/media-runtime';
import { CallOffers, elsewhereInCall, callWindowSignal, characterSpeechPersona, herVoiceFrom, micHeard, spokenToStage, StageReading, justSaid, stageOrder, TalkOver, voiceChatSlot } from '../voice';
import { completeReading } from '../mood';
import { resolveVoiceInputKey, type SettingsStore } from '../settings';
import { PROFILE_FOLDER } from '../profile';
import { chatAvailability, chatFailureEvent, herReply, recordReplyCut, sayToStage, speechBeatsFor, stageTurn, turnOwnerFor, voicedLineOnTheWay } from '../brain'; // 边说边演
import type { SeeAndSayPart } from './see-and-say-wiring'; // I-166 her closer look
import { gateEnabled } from './channel-gates-wiring';
import { chatIncidents } from './brain-wiring';
import type { PartIpc } from './ipc-wiring';
import { broadcast, ownerFor, windows } from './shell-wiring';
import { noteVoiceEvent } from './page-life-wiring';
import { VoiceChatHost, type VoiceAppCapture } from './voice-wiring';
import type { SensesNeeds } from './senses-wiring';
import { callHangUpMs } from '../../shared/foundation/call-hang-up';
import type { VoiceCallEndReason } from '../../shared/voice';
import { faceCheck, localAsr } from './senses-wiring';
import { ambientAudio, ambientComments, audioCapture, audioReading, keepVoiceForListen, type ListenPart } from './senses-listen-wiring';
import { fromOpenCapture, wireCallEarly } from './call-early-wiring';
import { wireCallListen } from './call-listen-wiring'; // I-250
import { wireCallLocked } from './call-locked-wiring'; // the screen locked while the microphone is on
import { voiceprint, voiceprintGate } from './senses-voiceprint-wiring';
import { registerVoiceprintControls } from '../senses/voiceprint/electron-wiring';

// 语音输入's state (other parts read it; senses-wiring.ts exports it again).
export let readingInputSpeech = false;
export let asrTask: { owner: MediaOwner; controller: AbortController } | null = null;

// 听's sync step and save steps call these (set by wireVoiceInput).
let voiceHost!: VoiceChatHost;
let voiceCurrent!: (capture: VoiceAppCapture) => boolean;
let revokeVoice!: (reason: VoiceCancelReason, preserveConsent?: boolean, ends?: VoiceCallEndReason) => void;
let stopSystemAudio!: () => void;
let speechScope!: () => string;
let memoryProviderScope!: (provider: AppSettings['provider']) => string;
function keepForHearingSteps(host: VoiceChatHost, current: typeof voiceCurrent, revoke: typeof revokeVoice, stop: () => void, scope: () => string,
  providerScope: typeof memoryProviderScope): void {
  voiceHost = host; voiceCurrent = current; revokeVoice = revoke; stopSystemAudio = stop; speechScope = scope; memoryProviderScope = providerScope;
}

/** Sync step (声音): a voice turn that belongs to another conversation or provider ends. */
export function syncVoiceScope(s: AppSettings): void {
  if (voiceHost.history) {
    try { if (voiceHost.history.scope !== speechScope() || voiceHost.history.providerScope !== memoryProviderScope(s.provider)) voiceHost.history = null; }
    catch { voiceHost.history = null; }
  }
  if (voiceHost.capture && !voiceCurrent(voiceHost.capture)) revokeVoice('voice-off', false, 'settings');
}
/** Save step (感知): another connection stops the computer's sound (I-222: another chat model alone does not; memory-connection.ts). */
export function saveProviderStopsAudio(next: AppSettings, _baseline: unknown, store: SettingsStore): void {
  if (memoryConnectionChanged(store.current.provider, next.provider)) stopSystemAudio();
}
/** Save step (感知): voice input keeps its key; another voice input setting stops what was being heard. */
export function saveVoiceInputKey(next: AppSettings, _baseline: unknown, store: SettingsStore): void {
  next.voiceInput = resolveVoiceInputKey(
    next.voiceInput!,
    store.current.voiceInput!,
  );
  if (
    JSON.stringify(next.voiceInput) !==
    JSON.stringify(store.current.voiceInput)
  ) {
    asrTask?.controller.abort(); stopSystemAudio();
  }
}

// 看's switches, which the lines below read when they are called (set by wireLook, which runs right after wireVoiceInput).
let media!: MediaRuntime;
let mediaChanged!: (previous: RuntimeState) => void;
/** I-161: the typed chat's look (decision first, then the capture, tickets and admit), which voice segments use too. */
let lookAttachments: LookAttachments | undefined;
/** I-166: her own closer look around her chat stream, and her paragraph about what she sees (electron/wiring/see-and-say-wiring.ts). */
let seeAndSay: SeeAndSayPart | null = null;
export function keepLookForVoice(look: { media: MediaRuntime; mediaChanged: (previous: RuntimeState) => void; lookAttachments?: LookAttachments; seeAndSay?: typeof seeAndSay }): void {
  media = look.media; mediaChanged = look.mediaChanged; lookAttachments = look.lookAttachments; seeAndSay = look.seeAndSay ?? null;
}

/** 语音输入, made after 她听 (it pauses her listening while the user speaks and stops the computer's sound on a settings change). */
export function wireVoiceInput(needs: SensesNeeds, listen: ListenPart) {
  // The other parts' functions the moved lines call (electron/main.ts's wrappers read its own functions when called).
  const { syncFatigueActivity, journalCharacterId, speechScope, clearReplySpeech, completedFatigueFeeling, memoryProviderScope, agentInterconnected,
    longChatHistory } = needs;
  // Made before wireSenses runs and never replaced.
  const { appJournal, proactiveSpeechGate, voiceCall, callStreamingSpeech, replySpeechStyles, speechRuntime, journalExtras, moodJudge, reactions,
    claudeChat, takeMeThere, chatSettings, i139Chat, LONG_CHAT } = needs;
  // 她听's (electron/wiring/senses-listen-wiring.ts).
  const { suspendAmbientSpeech, stopSystemAudio, ambientSpeakingOwners } = listen.provides;
  const { journalStuck } = listen;
  const voiceRoute = new VoiceRoute({ config: () => needs.store.current.voiceInput ?? DEFAULT_SETTINGS.voiceInput!, local: () => localAsr,
    compatible: transcribeWav, journal: input => { appJournal.record(input); }, characterId: () => journalCharacterId() });
  // This promise covers pause/drain, the real recognizer and finally cleanup.
  // An ignored abort does not release it; legacy and grouped input share it.
  const foregroundAsr = new ForegroundAsr({
    pauseAndDrain: () => ambientAudio?.pauseAndDrain(),
    transcribe: async (wav, signal) => {
      const capture = voiceHost.capture;
      try { return await voiceRoute.transcribe(wav, signal); } // 识别方式: the local recognizer or the compatible address
      catch (error) {
        // Its closed category (both windows say it) and the compatible path's validated message stay with this exact capture
        // through its async fault; one journal line, never audio or words (electron/senses/asr/voice-route.ts).
        if (capture && voiceCurrent(capture) && !signal.aborted) voiceRoute.failed(capture, error);
        throw error;
      }
    },
    entered: (owner, controller) => { asrTask = { owner, controller }; suspendAmbientSpeech(); },
    exited: controller => { if (asrTask?.controller === controller) asrTask = null; suspendAmbientSpeech(); },
  });
  // R33 continuous voice: capture scope, per-sentence dispatch over the conversation-scoped
  // Claude process, merging an addition into a reply still being generated, and one
  // archive / appraisal / reading per utterance (electron/voice/voice-chat-host.ts).
  // Unbound v1 step 3: 只认你的声音 before a clip is recognized, and listening for her name after (electron/senses/voiceprint/gate.ts).
  const voiceprintChecks = voiceprintGate({ needs, media: () => media, voiceCall, localRecognition: () => voiceRoute.engine === 'local' && !!localAsr?.ready });
  const callEarly = wireCallEarly({ needs, media: () => media.state, voiceHost: () => voiceHost, voiceRoute, foregroundAsr, localReady: () => !!localAsr?.ready, mine: wav => voiceprintChecks.mine(wav),
    visitor: () => !!voiceSpeakerFor(faceCheck), toOther: () => !!turnOwnerFor(undefined), journal: row => voiceCall.noteEarly(row) }); // I-257 停顿时先想
  const stageReading = new StageReading({ reading: () => needs.store?.current.voice.enabled ? needs.completedReplySpeech.readingNow() : null, ownerOf: id => replySpeechStyles.ownerOf(id), playing: () => needs.speechPlaybackActivity.busy,
    range: (id, index) => needs.completedReplySpeech.segmentRange(id, index), now: () => Date.now() }); // 2026-12-27: someone else on stage is read aloud (docs/claude/2026-12-27-voice-walk.md, 5)
  voiceCall.onStage({ talkedTo: () => !!turnOwnerFor(undefined), reading: () => stageReading.id() });
  const onStage = stageOrder({ call: () => voiceCall.on, wake: () => voiceCall.wakeOwner(), addOn: voiceCall.addOn, reading: stageReading, callReading: () => callStreamingSpeech.reading() }), stageSlot = voiceChatSlot(() => needs.pending, voicedLineOnTheWay, stageReading);
  const herVoiceSounds = () => onStage.herVoice(() => herVoiceFrom(ambientSpeakingOwners, speechRuntime, callStreamingSpeech), () => ambientSpeakingOwners.size > 0), herWords = () => talkOver.over() ? talkOver.text() : stageReading.text() ?? voiceCall.herText(callStreamingSpeech.readingText());
  const callListen = wireCallListen({ voiceCall, voiceRoute, foregroundAsr, localReady: () => !!localAsr?.ready, locked: () => media.state.locked === true, mine: wav => voiceprintChecks.mine(wav), herVoice: herVoiceSounds, herText: herWords,
    quiet: () => voiceHost.quiet(), notYours: owner => voiceHost.notYours(owner), mood: () => voiceCall.moodNow() }); // I-250 打电话时更会听
  const talkOver: TalkOver = new TalkOver({ capture: () => voiceHost.capture?.binding.captureSessionId ?? null, text: () => justSaid(needs.completedReplySpeech.readingNow(), (id, index) => needs.completedReplySpeech.segmentRange(id, index)),
    reading: () => herVoiceSounds() || needs.replySpeechBusy() || needs.speechPlaybackActivity.busy }); // 2026-12-27: T held while she reads
  const voiceHost = new VoiceChatHost({
    get early() { return typeof callEarly === 'undefined' ? undefined : callEarly; }, // (typeof: as below)
    // (typeof: tests that evaluate this object alone have no voiceprint checks; then every clip passes as before.)
    screen: (owner, wav) => typeof voiceprintChecks === 'undefined' ? Promise.resolve('pass' as const) : voiceprintChecks.screen(owner, wav),
    wake: (owner, text) => typeof voiceprintChecks === 'undefined' ? Promise.resolve(true) : voiceprintChecks.wake(owner, text),
    // I-204: three recognized characters interrupt her; her echo is judged against what she is reading now (electron/voice/utterance-gate.ts)
    // I-197: from handing her a line until her voice starts she is silent (only her filler keeps the echo guard), and a clear line is added on
    get addOn() { return voiceCall.addOn; }, // read when used, like the other ports
    call: { on: owner => voiceCall.on && voiceCall.controller.owner === owner, moved: () => voiceCall.moved() }, // I-298: a character switch keeps this call
    gate: { herVoice: () => callListen.over.holds() || talkOver.over() || herVoiceSounds(), herText: () => herWords(), herLines: () => stageReading.text() ?? voiceCall.herText(callStreamingSpeech.readingText(), 12), unanswered: () => onStage.unanswered(),
      fragment: (_owner, text, without, went) => { needs.safety.overheard(text, !!voiceSpeakerFor(faceCheck), without, went); }, // I-117: a word or two held over her voice, for the help card's local reading only
      attentive: owner => !!callListen.live().listen && voiceCall.on && voiceCall.controller.owner === owner, stoppedBy: (owner, text) => callListen.over.finished(owner, text), cutLine: text => voiceCall.interruption.line(text), // I-250
      continuous: owner => (voiceCall.on && voiceCall.controller.owner === owner) || voiceCall.wakeOwner() === owner,
      held: (kind, overHer, owner, numbers) => voiceCall.held(kind, overHer, owner, numbers), interrupted: (owner, by, overHer, heard) => { voiceCall.heardOverHer(owner, by, overHer, heard); } },
    broadcast: event => { if (event.type === 'speech') voiceCall.noteSpeech(event.replyId); noteVoiceEvent(event); broadcast('desk:voice-conversation', event); },
    memoryChanged: () => broadcast('desk:memory-changed', undefined),
    windowVisible: sender => {
      const win = windows().find(value => value.webContents.id === sender);
      return !!win && needs.onScreen(win); // Unbound v1 step 3: her companion window hidden only because she is out still hears (as her other senses do)
    },
    media: () => media.state,
    turnOffVoiceInput: (owner, ends) => voiceCall.because(ends, () => { const previous = { ...media.state }; media.update({ voiceInput: false }, owner); mediaChanged(previous); }),
    speechScope: () => speechScope(), longChatHistory: groupId => { try { const { companion, textInvitationMemory } = needs; return longChatHistory({ knobs: LONG_CHAT, archives: [companion.cutMarkedWindow?.() ?? companion.memory, textInvitationMemory], scope: companion.currentScope(), turnId: groupId, labels: i139Chat.labels(), language: i139Chat.cardLanguage() }); } catch { return null; } }, // I-134: a voice utterance starts from her archive's window (off: null)
    longChatCurrent: (groupId, text, speaker) => { try { const { companion, textInvitationMemory } = needs, scope = companion.currentScope(); return longChatHistory({ knobs: LONG_CHAT, archives: [companion.cutMarkedWindow?.() ?? companion.memory, textInvitationMemory], scope, turnId: groupId, labels: i139Chat.labels(), language: i139Chat.cardLanguage(), current: { content: text, createdAt: companion.memory.turnStartedAt(scope, groupId), ...(speaker ? { speaker } : {}) } })?.at(-1)?.content ?? null; } catch { return null; } }, // 2026-12-01: how her later windows write this utterance's words (marker, speaker label), so the next utterance stays warm
    settings: () => needs.store.current,
    // I-027: a spoken sentence is the user's message too (the same text that goes to her chat). The router: a name said aloud.
    quitting: () => exiting,
    companion: () => ({ keepSealedVoice: said => needs.companion.keepSealedVoice(said),
      previewVoiceLeg: (text, persona) => needs.companion.previewVoiceLeg(text, persona), beginVoiceGroup: (id, text, persona, options) => { moodJudge.host.userText(id, text, true); reactions.userTurn(id, text); options = { ...options, words: said => spokenWordsTaken(id, said, !!options?.speaker) }; needs.companion.relationship?.hearsWith(needs.moduleRouter); return needs.companion.beginVoiceGroup(id, text, persona, options); } }),
    speaker: () => voiceSpeakerFor(faceCheck), // I-135: clearly someone else at the computer: the line is archived and read as theirs, and counts for nothing between her and the user
    ambient: () => ambientComments,
    toStage: spokenToStage({ forName: onStage.forName, addressee: () => turnOwnerFor(undefined), name: id => needs.characterCards.publicState().cards.find(card => card.id === id)?.name, say: sayToStage, stop: () => onStage.stopWord(() => voiceHost.quiet()), others: to => stageReading.others(to), unread: () => stageReading.id() === null && stageSlot.replyElsewhere(), quiet: (to, afterOther) => onStage.quiet(() => voiceHost.quiet(), to, afterOther),
      replying: (to, afterOther) => onStage.replying([...needs.pending.values()].some(task => task.kind === 'chat' && task.voice === true), to, (afterOther || stageReading.others(to)) && stageSlot.replyElsewhere()), wait: ms => new Promise(resolve => { setTimeout(resolve, ms); }) }),
    ...stageSlot, otherComing: () => stageReading.coming(), // 2026-12-26: someone else's reply is waited for
    userTurn: () => { needs.companionCommands?.invalidate(); syncFatigueActivity(); voiceCall.turn(); },
    turnNote: () => stageTurn.unheard(needs.companion).spoken({ scope: speechScope(), visitor: stageTurn.guest(faceCheck), note: callLocked.note(cardLanguageOf(needs.characterCards.getActive())) + voiceCall.turnNote(cardLanguageOf(needs.characterCards.getActive())) }), // on a visitor's line it waits for the user's next one; I-091 / I-204: she was cut mid-reading in a call: where, what she said and meant to say, your line (once, private)
    replyFailed: (id, error) => chatFailureEvent({ id, kind: 'chat', error, aborted: false, availability: chatAvailability, incidents: chatIncidents }),
    speechNote: () => speechRecognitionNote(cardLanguageOf(needs.characterCards.getActive())), // I-158: this turn's words came from speech recognition (private, per turn)
    // I-161 (A 像视频通话): each segment's frames by the typed chat's own rules (electron/senses/voice-look.ts)
    look: text => { const look = lookAttachments; return look ? voiceLegLook({ request: (hint, options) => look.request(hint, options), admit: frames => look.admit(frames),
      note: frames => callFrameNote(frames, cardLanguageOf(needs.characterCards.getActive())), looked: ms => journalExtras.callLook.note(ms),
      past: now => callPastGlancesNote(now, cardLanguageOf(needs.characterCards.getActive())), seeAndSay: () => seeAndSay?.line() ?? '' }, text) : null; }, // I-161 A: earlier small frames are past; I-166: her paragraph
    // I-161 semantic look: typed chat's I-040 judgment, riding on the reaction call above; in a call its facts go into her next words
    senses: voiceSegmentSenses({ router: () => stageTurn.guest(faceCheck) ? null : senseRouter?.host ?? null, // c639-12: a visitor's words ask for no look
      asking: id => reactions.host.asking(id), reactionFirstChar: id => reactions.firstChar(id), journal: fields => journalExtras.callLookLine(fields),
      inCall: owner => (voiceCall.on && voiceCall.controller.owner === owner) || voiceCall.wakeOwner() === owner, language: () => cardLanguageOf(needs.characterCards.getActive()) }),
    callStyle: () => voiceCall.callStyle(), // I-091 step 4: short spoken sentences, every call turn
    callOffers: new CallOffers({ takeMeThere, chatSettings, visitor: () => stageTurn.guest(faceCheck), elsewhere: () => elsewhereInCall(media.state, ambientAudio?.currentSession()), call: () => voiceCall.view().since, interconnected: agentInterconnected, relaxed: () => i139Chat.relaxed() }), relaxedChat: () => i139Chat.relaxed(), // I-139: the call's 三方互通 line and its session's opening layers // take-me-there and setting cards in a call: same host modules as typed chat
    callSpeech: { reads: owner => callStreamingSpeech.reads(owner), begin: input => callStreamingSpeech.begin({ ...input, owner: input.owner }), delta: (id, text) => callStreamingSpeech.delta(id, text),
      complete: id => callStreamingSpeech.complete(id), cancel: id => callStreamingSpeech.cancel(id),
      refine: (capture, replyId, mood) => { const { store, characterCards, companion } = needs; const card = characterCards.getActive(); completeReading(replySpeechStyles, companion.mood, { owner: capture.sender, replyId, scope: capture.scope,
        characterId: card.id, mood, config: characterTtsConfig(store.current, card), persona: characterSpeechPersona(card), fatigue: completedFatigueFeeling(capture.scope, card.id) }); } },
    // 边说边演 in a call (electron/voice/voice-call/beats.ts): the same turn, switch and file as typed chat; the call's own reading gives the progress
    speechBeats: { begin: (on, send) => speechBeatsFor(needs.store.directory).begin(on, send), enabled: () => gateEnabled('speechBeats'),
      record: (scope, replyId, outcome) => { void speechBeatsFor(needs.store.directory).archive.record(scope as never, replyId, outcome); },
      agreements: reply => momentsSpokenTurn(spokenTurn(reply, () => !!voiceSpeakerFor(faceCheck), () => needs.companion.currentScope().characterId)),
      notTaken: (said, reply) => spokenNotTaken(said, reply?.id),
      told: () => { byEarCallTold(); stageTurn.unheard(needs.companion).heard(); },
      marked: (bodies, reply) => momentsReplyDone(bodies, null, reply, false), unmarked: bodies => stageTurn.unheard(needs.companion).dropped(speechScope(), bodies) },
    cut: (scope, turnId, cut) => { void recordReplyCut(needs.store.directory, scope, turnId, cut); needs.safety?.chat.unheard(turnId); }, // 2026-11-23: her voice was cut: where and why, filed beside the reply (archived once, whole)
    activityChanged: () => syncFatigueActivity(),
    cancelProactive: () => proactiveSpeechGate.cancel('user'),
    claude: { stream: (task, signal, emit, control) => herReply(claudeChat, seeAndSay ? seeAndSay.stream(claudeChat) : claudeChat.stream.bind(claudeChat), // I-166: her closer look continues the same reply; 2026-12-23: not surely her reply: asked once more
        { characterId: journalCharacterId(), beats: false, tail: true, userText: task.session?.messages.at(-1)?.content ?? '', persona: task.session?.basePersona ?? '', language: task.session?.cardLanguage }, entry => appJournal.record(entry))(task, signal, emit, control), // every spoken leg asks for the tail
      regroup: (replyIds, shown) => claudeChat.regroup(replyIds, shown), thinkAhead: (task, unsaid) => claudeChat.thinkAhead?.(task, unsaid) ?? false }, // I-257: only the warm process
    cardLanguage: () => cardLanguageOf(needs.characterCards.getActive()),
    languageProfile: () => needs.personalizeLanguage?.effectiveProfile(needs.characterCards.getActive().id),
    chatDirectory: () => path.join(needs.store.directory, 'chat'),
    tempDirectory: () => path.join(app.getPath('temp'), PROFILE_FOLDER, 'chat'),
    transcribe: (owner, wav, signal, current) => journalExtras.voiceTime.measure(wav, () => foregroundAsr.run(owner, wav, signal, current)), // 语音输入时间 (journal only)
    toneOf: wav => { const tone = voiceRoute.toneOf(wav); if (!voiceSpeakerFor(faceCheck)) needs.companion?.dayRead.noteTone(tone); return tone; }, // I-089 item 5: also one input to the day's read // I-100: how the user's voice sounded (closed value), a private hint for her turn
    unheard: (failure, peakDb) => voiceRoute.heard(failure, peakDb), // 在听但不出字: a clip with no words is journaled by category and level (2026-11-06)
    stopReading: mode => {
      if (mode === 'sentence') { broadcast('desk:voice-reading-stop', 'sentence'); return; } // the reading window finishes its sentence
      if (needs.replySpeechBusy() || needs.speechPlaybackActivity.busy || ambientSpeakingOwners.size > 0) try { journalExtras.readCancel.note('stop'); } catch { /* journal only */ } // the user's own words cut the reading (journal: who); nothing being read: no word that would name a later cut
      speechRuntime.stop(); clearReplySpeech('newer-line'); broadcast('desk:voice-reading-stop', undefined);
    },
    reading: { expect: (replyId, job, noted) => journalExtras.readingLedger.expect(replyId, { ...job, inCall: voiceCall.on }, noted), notHanded: (by, replyId) => journalExtras.readingLedger.notHanded(by, replyId), cancelled: (replyId, by) => journalExtras.readingLedger.cancelled(replyId, by) }, // 2026-11-24: a reply handed to her voice is expected to be asked for; one not handed over says why (electron/voice/reading-ledger.ts)
    prepareSpeech: (capture, replyId, mood) => {
      const { store, characterCards, companion } = needs; // read when called
      const card = characterCards.getActive(), config = characterTtsConfig(store.current, card);
      replySpeechStyles.begin(capture.sender, replyId, capture.scope);
      completeReading(replySpeechStyles, companion.mood, { owner: capture.sender, replyId, scope: capture.scope, characterId: card.id, mood, config, persona: characterSpeechPersona(card), fatigue: completedFatigueFeeling(capture.scope, card.id) });
    },
  });
  voiceCall.hangUpAfter(() => callHangUpMs(needs.store?.current.callHangUpMin)); // I-298: the setting, read at every check of a call; switching character is not an end
  const callLocked = wireCallLocked({ media: () => media, mediaChanged: previous => mediaChanged(previous), voiceCall, halfSaid: () => callEarly.goOn() }); // 2026-12-28: the user locks the screen: the microphone and the camera close until it is unlocked, nothing is hung up
  voiceCall.liveFrom(() => ({ ...micHeard(voiceCall, voiceHost.capture, audioCapture?.speakerAsleep('microphone')), ...callLocked.live(), ...(needs.store?.current.callEarlyThink === true && voiceRoute.engine === 'local' ? { early: true as const } : {}), ...callListen.live() })); // I-257, I-250: the window sends its pauses only then
  voiceCall.feltBy({ speaking: () => herVoiceFrom(ambientSpeakingOwners, speechRuntime, callStreamingSpeech), moment: (kind, key) => { needs.companion?.mood.moments.note(kind, undefined, key); if (kind === 'call-dropped') needs.safety?.chat.unheard(); } }); // a call moves her mood; I-117: hung up on in the middle of her question, it was not asked
  voiceCall.onCut((replyId, cut) => voiceHost.fileCut(replyId, cut)); // 2026-11-23: the call's barge-in files its cut record through the voice host (it knows where the reply sits in the archive)
  powerMonitor?.on('suspend', () => voiceCall.suspended()); // a call that ends because the computer slept says so
  powerMonitor?.on('resume', () => voiceCall.resumed());
  const voicePipeline = voiceHost.pipeline;
  function voiceCurrent(capture: VoiceAppCapture): boolean { return voiceHost.current(capture); }
  function revokeVoice(reason: VoiceCancelReason, preserveConsent = false, ends?: VoiceCallEndReason): void { voiceHost.revoke(reason, preserveConsent, ends); }
  function syncAudioCapture(): void {
    callLocked.switched();
    if (!audioCapture) return;
    const reading = audioCapture.rest(media.state.locked === true); // privacy: behind a screen the user locked no microphone is open
    if (reading) audioReading?.sourceLost(reading);
    if (media.state.locked) readingInputSpeech = false; // what was half said counts for nothing
    if (media.state.voiceInput && media.state.voiceOwner) audioCapture.setChat(media.state.voiceOwner);
    else { audioCapture.setChat(null); readingInputSpeech = false; }
    suspendAmbientSpeech();
  }
  keepForHearingSteps(voiceHost, voiceCurrent, revokeVoice, stopSystemAudio, speechScope, memoryProviderScope);
  keepVoiceForListen(foregroundAsr);
  return {
    provides: { voiceRoute, foregroundAsr, voiceHost, voiceCurrent, revokeVoice, syncAudioCapture },
    register(registrar: PartIpc): void {
      const { scopedHost, host } = registrar;
      registerVoiceprintControls(host, () => voiceprint(needs)); voiceprint(needs); // Unbound v1 step 3: 只认你的声音 (control window only); made now so its saved switch is read at start
      // What the handlers read: set before the ready chain registers (registerIPC) and not replaced later.
      const { pending } = needs;
      scopedHost('openVoiceCapture', sender => {
        if (!media.state.voiceInput || media.state.voiceOwner !== ownerFor(sender)) throw Error('此窗口未开启语音输入。');
        if ([...pending.values()].some(task => task.kind === 'chat')) throw Error(VOICE_OPEN_AFTER_REPLY); // the window waits and opens it afterwards
        revokeVoice('voice-off', true);
        asrTask?.controller.abort();
        voiceCall.hearing(false); // the call's window says when this one is heard
        return voiceHost.open(sender, ownerFor(sender));
      }, false);
      scopedHost('submitVoicePcm', (sender, value) => {
        const capture = voiceHost.capture;
        if (!capture || capture.sender !== sender || !voiceCurrent(capture)) throw Error('语音输入上下文已改变。');
        if (!value || typeof value !== 'object' || !['captureSeq,captureSessionId,wav', 'captureSeq,captureSessionId,onWay,wav'].includes(Object.keys(value).sort().join(',')))
          throw Error('语音提交格式不正确。');
        if (voiceHost.handover.isLeft(sender, value.captureSessionId)) return voiceHost.handover.submit(sender, value); // I-298: the sentence going on at a character switch
        return voicePipeline.submit(sender, value);
      }, false);
      scopedHost('signalVoiceCapture', (sender, sessionId, signal) => {
        if (signal && typeof signal === 'object' && 'early' in signal) { // I-257: only the open capture's own window; what comes of it stays in the host
          const open = voiceHost.capture;
          if (!open || !fromOpenCapture(open, sender, sessionId) || !voiceCurrent(open)) return false;
          if (signal.early === null) callEarly.goOn(); else void callEarly.offer(open.owner, signal.early);
          return true;
        }
        if (signal && typeof signal === 'object' && 'over' in signal) { // I-250: likewise
          const open = voiceHost.capture;
          return !!open && fromOpenCapture(open, sender, sessionId) && voiceCurrent(open)
            && (typeof signal.over === 'boolean' && !(voiceCall.on && voiceCall.controller.owner === open.owner) ? talkOver.signal(sessionId, signal.over) : callListen.over.signal(open.owner, talkOver.toCall(signal.over)));
        }
        const said = voiceHost.voiced(sender, sessionId, signal) ?? callWindowSignal(signal, { own: () => { const open = voiceHost.capture; return !!open && fromOpenCapture(open, sender, sessionId) && voiceCurrent(open); }, call: voiceCall });
        if (said !== null) return said;
        if (signal && typeof signal === 'object') return 'say' in signal && voiceHost.say(sender, sessionId, signal.say); // I-298: words a character switch gave back, sent in the call
        const capture = voiceHost.capture;
        // I-298: a message for the capture a character switch left (its last sentence, or sent just before the window knew).
        const left = !!capture && voiceCurrent(capture) && voiceHost.handover.isLeft(sender, sessionId);
        if (!capture || sender !== capture.sender || sessionId !== capture.binding.captureSessionId && !left || !voiceCurrent(capture)) return false;
        if (left && (signal === 'speech-start' || signal === 'endpoint' || signal === 'finish-speaking')) {
          readingInputSpeech = signal === 'speech-start'; suspendAmbientSpeech(); if (readingInputSpeech) voiceCall.heard(); return true;
        }
        if (signal === 'speech-start') {
          const accepted = voicePipeline.speechStarted(sender, sessionId);
          if (accepted) { readingInputSpeech = true; suspendAmbientSpeech(); voiceCall.heard(); } return accepted;
        }
        if (signal === 'endpoint') {
          const accepted = voicePipeline.endpoint(sender, sessionId);
          if (accepted) { readingInputSpeech = false; suspendAmbientSpeech(); journalExtras.voiceTime.endpoint(); } return accepted;
        }
        if (signal === 'finish-speaking') {
          const accepted = voicePipeline.finishSpeaking(sender, sessionId);
          if (accepted) { readingInputSpeech = false; suspendAmbientSpeech(); } return accepted;
        }
        if (signal === 'pause-stuck') { journalStuck('mic-window'); return true; } // the window's "she is speaking" outlasted speaking and was dropped there
        if (signal === 'no-sound') { voiceRoute.heard('no-sound'); journalExtras.voiceTime.noSound(); return true; } // the window found a microphone that gives only silence
        // The window's microphone or recognition failed and it is about to stop listening: the call ends for that, not as "voice off".
        if (signal === 'capture-failed' || signal === 'recognition-failed') { voiceCall.end(signal === 'capture-failed' ? 'capture' : 'recognition'); return true; }
        if (signal === 'cancel') { revokeVoice('voice-off'); return true; } // the window's microphone closed: not her voice
        throw Error('语音控制指令不正确。');
      }, false);
      scopedHost('transcribeAudio', (sender, wav) => {
        const owner = ownerFor(sender);
        if (!media.state.voiceInput || media.state.voiceOwner !== owner) throw Error('此窗口未开启语音输入。');
        if (voiceHost.capture || foregroundAsr.busy) throw Error('已有语音识别正在进行。');
        return foregroundAsr.run(owner, wav, new AbortController().signal,
          () => media.state.voiceInput && media.state.voiceOwner === owner && !voiceHost.capture);
      }, false);
    },
  };
}

export type VoiceInputPart = ReturnType<typeof wireVoiceInput>;
