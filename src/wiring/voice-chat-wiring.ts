// Renderer wiring, 声音 · 语音对话: the microphone, push-to-talk, calls, listening together and the voice conversation's rows in the chat (both windows).
// Moved out of src/main.ts as it was (overhaul step 5: docs/claude/2026-11-16-src-main-split.md); src/main.ts calls the steps in order.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { browserCameraStoppedNotice, browserMicStoppedNotice, cameraGone, micGone } from '../senses/mic-stopped-line';
import { uiText } from '../foundation/ui-language';
import { NOTICE_ACTIONS, readingRefusalAction, sayUnheard, voiceFailureAction } from '../settings';
import type { VoiceConversationEvent } from '../../shared/voice';
import { sayGivenBack, unsentSentenceNotice, VoiceDraftInput } from '../voice';
import { VoiceContinuationStatus } from '../voice';
import type { ChatMessage } from "../../shared/contracts";
import { SEND_DROP_HINT } from '../../shared/brain';
import { MediaInput } from '../senses';
import type { StageSurface } from '../stage';
import { hearingReceiver } from '../senses'; // 2026-11-22: a frame stall is not a capture stop (docs/claude/2026-11-22-music-cut-every-10s.md)
import { CallControls } from '../voice/voice-call/call-controls'; // I-091 像打语音电话一样和她聊天
import { mountCallDevicesPanel } from '../settings/call-devices-panel'; // I-177: 通话用的声音设备
import { CallVadStream } from '../voice'; // I-099: the call's Silero VAD (local, offline)
import { CallTurnStream } from '../voice'; // I-099/I-100: Smart Turn in a call
import { TalkYield, wirePushToTalk } from '../voice';
import { sinkSupported } from '../voice'; // I-177 batch 2: the 「听」 list routes her voice where the window can
import { AudioReadingClient } from '../voice/AudioReadingClient';
import { beatsStreamEvent, chatRefill, trimReplyHistory, voiceTerminalStreamEvent } from '../brain';
import { $, isPet, notify, notifyCallEnd, text, windowKind, immersiveNotice } from './shell-wiring';
import { settings } from './settings-wiring';
import { stage } from './stage-wiring';
import { currentTtsConfig, emitSpeechFace, fillerMouth, listenPause, replySpeechQueue, showHold, speech, talkPause, tellTalkHeld, speechPreparing, voicePlaybackActive, windowAudio } from './voice-wiring';
import { instrumentSpecOf } from '../voice'; // I-288 batch 2
import { dropUnvoicedReply, reportReadingDropped, speechDropWhy, type ReadingDropWhy } from '../voice'; // I-197; 2026-11-24: a reading dropped before it began says why
import { activeChat, assistantNode, beginChat, history, hostVisible, onStream, reply, ordinaryReplyPresentation, sendChat, setHistory, setVoiceSpeechReady, shown, voiceSpeechReady } from './chat-wiring';
import { addMessage, endReplySpeech, replyPresentation } from './chat-view-wiring';
import { runtime, showWhatIsOn, systemAudioInput } from './senses-wiring';
import { petUI } from './pet-window-wiring';
import { bubbleFollow } from './bubble-follow-wiring'; // I-165
import { hearsHerself } from '../voice/stand-in/place';
import { overHerHeld } from './user-attention-wiring'; // I-189 #2
import { callBarState } from './window-controls-wiring'; // I-259 step 1
import { listenCallEvent } from './listening-wiring'; // T-790 分级倾听 (on by default since 2026-12-14)
export const voiceUiGroups = new Map<string, { epoch: string; seq: number; message: ChatMessage; node: HTMLElement }>();
export let voiceContinuationStatus: VoiceContinuationStatus | null = null;
export const voiceReplyIds = new Set<string>();
export const voiceDraftInput = new VoiceDraftInput();
export const voiceDraftRecords = new Map<string, { root: HTMLElement; text: HTMLTextAreaElement }>();
/** The user sends the box (send, Enter): words a character switch gave back are said in the call (I-298), anything else is a message. */
export async function sendBox(): Promise<void> {
  const said = await sayGivenBack($<HTMLTextAreaElement>('chat-input'), voiceDraftInput, { inCall: () => !!callControls?.inCall, refused: () => notify(uiText(SEND_DROP_HINT)),
    say: text => mediaInput?.captureId ? window.desktop.signalVoiceCapture(mediaInput.captureId, { say: text }) : Promise.resolve(false) });
  if (!said) await sendChat();
}
/** The chat is cleared: the voice drafts of the old one go; what was said before a character switch stays in the box (I-298: it went to nobody yet). */
export function clearVoiceDrafts(): void {
  for (const record of voiceDraftRecords.values()) record.root.remove();
  voiceDraftRecords.clear();
  voiceDraftInput.clear($<HTMLTextAreaElement>('chat-input'));
}
export let mediaInput: MediaInput | null = null;
/** T held while she reads: she falls silent, and goes on when it was not for stopping her. */
export let talkYield: TalkYield | null = null;
export let callControls: CallControls | null = null;
export let ambientAudioController: AudioReadingClient | null = null;
/** Microphone, push-to-talk, calls, voice conversation events, listening together and the continuation status (both windows). */
export async function startVoiceInput(): Promise<void> {
  talkYield = new TalkYield({ on: () => settings.voice.enabled, pause: () => talkPause, tell: holding => { void mediaInput?.tellOver(holding).catch(() => { /* she is judged by her sound alone */ }); },
    others: tellTalkHeld, shown: showHold, delayMs: () => windowAudio.delayMs, timers: { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) } });
  let cameraLine = '';
  const cameraStopped = browserCameraStoppedNotice(isPet ? null : $('camera-sharing-group'), line => notify(line, true, undefined, 'camera'), callback => { window.desktop.onRuntimeState(callback); }, () => immersiveNotice?.settle('camera'));
  mediaInput = new MediaInput({
    windowKind,
    pushToTalk: true, talkYield, // hold T to talk: the microphone counts only while T is held in this window
    onCallEvent: event => { callControls?.heard(event); listenCallEvent(event); }, // I-091: a call listens without T (src/voice/voice-call/)
    callVad: new CallVadStream(() => window.desktop), // I-099: in a call, a neural voice detector decides start, end and talking over her
    callTurn: new CallTurnStream(() => window.desktop), // I-099/I-100: in a call, Smart Turn says whether you have finished or only paused
    herHold: () => callControls?.herHold ?? null, listensOver: () => callControls?.listensOver === true, holdEndMs: (voicedMs, usual) => callControls?.endMs(voicedMs, usual) ?? usual, // I-250: she fell silent for you
    overHerHeld: () => hearsHerself(windowAudio, overHerHeld), // while her line plays on the stand-in output; I-189 #2: your face turned from the screen (sure): what you say is not talking over her (src/wiring/user-attention-wiring.ts)
    onUnheard: failure => sayUnheard(failure, line => notify(uiText(line))), // 在听但不出字: say it, voice input stays on
    onTranscript: transcript => {
      if (!runtime.voiceInput || runtime.voiceOwner !== windowKind || !transcript.trim()) return;
      $<HTMLTextAreaElement>('chat-input').value = transcript;
      if (activeChat) notify(uiText('已识别，当前回复结束后可发送')); else void sendChat();
    },
    onError: (message, feature, explained) => {
      if (!explained) notify(message, true, undefined, cameraGone(message)); // a recognition failure was already said in her words, in both windows
      cameraStopped(message); // the companion window says nothing: the control window is told
      const owner = feature === 'voiceInput' ? runtime.voiceOwner : runtime.cameraOwner;
      if (owner === windowKind) void window.desktop.setRuntimeState({ [feature]: false, by: explained ? 'page' : 'page-failed' }).catch(() => {});
    },
    // The camera's line under the box; closed, the usual line comes back, unless another one (「正在生成回复…」) stands there by then.
    onStatus: message => { if (message || $('chat-state')?.textContent === cameraLine) text('chat-state', message || uiText('Enter 发送 · Shift + Enter 换行')); cameraLine = message; },
    onVoiceStatus: heard => {
      const message = callControls?.voiceLine(heard) ?? heard; // I-258: in a call the line beside the button says it, this one stays quiet
      text(isPet ? 'pet-voice-state' : 'voice-input-state', message);
      $(isPet ? 'pet-voice-state' : 'voice-input-state')?.classList.toggle('hidden', !message);
    },
  });
  wirePushToTalk(window, () => mediaInput);
  callControls = new CallControls({ windowKind, hold: () => listenPause, holdShown: showHold, // I-250
    api: window.desktop, audio: windowAudio, voice: () => settings.voice, media: () => mediaInput,
    replyBusy: () => voicePlaybackActive || speechPreparing, mouth: shape => fillerMouth(shape), speechFace: emitSpeechFace, notify, endLine: notifyCallEnd,
    askDevices: devices => window.desktop.callDevicesAsk(devices), onBarState: callBarState,
    instrumentVoice: () => instrumentSpecOf(currentTtsConfig()) }); // I-288 batch 2: her short sounds in her instrument voice (asked only when the host says the call is in it: also while the month's limit holds Drama 3) // I-259: the new talk bar // I-177 batch 2: Claude's judgement of a new device set (host: electron/voice/call-device-judge.ts)
  void callControls.init($('voice-action-slot'));
  if (!isPet) mountCallDevicesPanel(document.getElementById('providers-voice'), callControls.advisor, message => notify(message), sinkSupported()); // I-177: the two priority lists (batch 2: the output one routes her voice) // no-pet-ok: isPet is the window-kind flag
  window.desktop.onVoiceConversation(event => {
    if (event.type === 'revoked') { mediaInput?.receiveVoiceMove(event); callControls?.voiceMoved(event); } // I-298: at once, whatever the chat is doing
    chatRefill.run(() => receiveVoiceConversation(event)); // and her conversation is filled in first
  });
  window.desktop.onAudioReadingRefused(reason => { const action = readingRefusalAction(reason); if (action) notify(uiText(NOTICE_ACTIONS[action]), false, action); }); // why a listening/watching switch stayed off
  window.desktop.onVoiceReadingStop(mode => {
    dropHeld('voice-input'); callControls?.readingStopped(); // I-177 batch 2: a ducked voice that was stopped
    // Microphone on mid-reading: this sentence plays out, the rest of the reply is not read; its bubbles still show.
    if (mode === 'sentence') replySpeechQueue.finishCurrent(ordinaryReplyPresentation?.id); else speech.stop('voice-input');
    bubbleFollow().over(ordinaryReplyPresentation?.id, 'interrupted'); // I-165: interrupted: the rest of her bubble shows now
    if (mode !== 'sentence') talkYield?.stopped();
  });
  // Her hearing holds through a frame stall while 「和她一起听」 is on; the switch off or a lost capture still ends it at once.
  const heard = hearingReceiver<Parameters<StageSurface['setMusicSample']>[0]>({ setMusicEnabled: on => stage.setMusicEnabled(on), setMusicSample: sample => stage.setMusicSample(sample) }, // the stage read when called (it can be remade)
    () => ambientAudioController?.listening === true);
  const micStopped = browserMicStoppedNotice(isPet ? null : $('voice-input-state'), line => notify(line, true, undefined, 'mic'), callback => { window.desktop.onRuntimeState(callback); }, () => immersiveNotice?.settle('mic'));
  ambientAudioController = new AudioReadingClient(isPet ? $('ambient-audio-controls') : null, {
    api: window.desktop, owner: windowKind, media: mediaInput, system: systemAudioInput,
    onMusicEnabled: enabled => { if (isPet) heard.enabled(enabled); },
    onMusicSample: sample => { if (isPet) heard.sample(sample); },
    micChoice: () => callControls?.micChoice() ?? Promise.resolve({ deviceId: null, labelsKnown: true }), // I-177: a call's microphone from the user's priority list
    speakerClock: () => windowAudio.speakerClock,
    onDanceStatus: (active, status) => { if (isPet) petUI?.setAudioDanceState(active, status); },
    onError: message => { notify(message, true, undefined, micGone(message)); micStopped(message); },
    onVoiceStartFailed: line => { if (isPet && !callControls?.inCall) petUI?.bar.voiceStartFailed(line); }, // no-pet-ok: existing names
    onExpanded: expanded => { if(isPet)petUI?.setSystemAudioExpanded(expanded); },
    onView: view => { if (isPet) petUI?.watchButton.setView(view); }, onFacts: () => { showWhatIsOn(); if (isPet) petUI?.setListenState(ambientAudioController!.listenLook); }, keepDialogue: () => petUI?.watchButton.look.seeing === true, // I-187: the eye button; 一起听 off keeps 一起看's dialogue // no-pet-ok: existing element ids and names
  });
  await ambientAudioController.init();
  const voiceStatus = $(isPet ? 'pet-voice-state' : 'voice-input-state');
  if (voiceStatus) {
    const output = document.createElement('small');
    output.style.flexBasis = '100%';
    $('voice-action-slot').append(output);
    voiceContinuationStatus = new VoiceContinuationStatus(output, () => voiceDraftInput.holds($<HTMLTextAreaElement>('chat-input')));
  }
}
/** A finished reply this window held for its bubble is not read here after all; the host hears why. */
export function dropHeld(why: ReadingDropWhy): void {
  if (voiceSpeechReady) reportReadingDropped(window.desktop, why, voiceSpeechReady.replyId);
  setVoiceSpeechReady(null);
}
export function receiveVoiceConversation(event: VoiceConversationEvent): void {
  voiceContinuationStatus?.receive(event);
  if (event.owner === windowKind) { if (event.type === 'row') callControls?.text(); else if (event.type === 'delta') callControls?.firstChar(); else if (event.type === 'terminal') callControls?.replyDone(); } // I-091 turn timing
  if (event.owner === windowKind && (event.type === 'held' || event.type === 'unheard' || event.type === 'fault')) callControls?.overHerHeld(event.type !== 'held' || event.echo === true, event.type === 'held' && event.other === true); // I-250: nothing recognized, or her own voice // I-177 batch 2: not a sentence: her voice comes back
  if (event.owner === windowKind && event.type === 'held' && !event.other) mediaInput?.onWayHeld(event.echo === true, event.hers === true); // her voice came through, or nothing of the user's did
  if (event.owner === windowKind && (event.type === 'row' || event.type === 'held' || event.type === 'unheard' || event.type === 'fault')) {
    if (event.type === 'held' && !event.echo && !event.other && !event.taken && talkYield?.holding) mediaInput?.noteShort();
    talkYield?.verdict(event.type === 'row');
  }
  const key = event.epoch + '\0' + ('groupId' in event ? event.groupId : '');
  if (event.type === 'row') {
    mediaInput?.nextIsReply();
    dropHeld('chat-busy'); // a newer line of yours arrived before her reading began
    let group = voiceUiGroups.get(key);
    if (group && event.seq <= group.seq) return;
    if (!group) {
      const message: ChatMessage = { role: 'user', content: event.text };
      group = { epoch: event.epoch, seq: event.seq, message, node: addMessage('user', event.text) };
      voiceUiGroups.set(key, group); setHistory(trimReplyHistory([...history, message]));
      if (voiceUiGroups.size > 128) voiceUiGroups.delete(voiceUiGroups.keys().next().value!);
    } else { group.seq = event.seq; group.message.content = event.text; group.node.textContent = event.text; }
    text('chat-state', event.seq === 1 ? uiText('这段话已收到，仍可继续说') : uiText('补充已收到，仍可继续说'));
    return;
  }
  if (event.type === 'start') {
    dropHeld('chat-busy'); // a new turn began before her reading did
    if (!voiceUiGroups.has(key)) return;
    voiceReplyIds.add(event.replyId); if (voiceReplyIds.size > 128) voiceReplyIds.delete(voiceReplyIds.values().next().value!);
    beginChat({ id: event.replyId, owner: event.owner, messages: [] }, true); return;
  }
  if (event.type === 'beats') { const stream = beatsStreamEvent(event); if (stream && voiceReplyIds.has(event.replyId)) onStream(stream); return; } // 边说边演 in a call: the same receive as typed chat
  if (event.type === 'failed') { if (voiceReplyIds.has(event.replyId)) onStream(event.stream); return; } // the leg lost Claude: the same receive as a typed line
  if (event.type === 'delta') { if (voiceReplyIds.has(event.replyId)) onStream({ id: event.replyId, kind: 'chat', type: 'delta', text: event.text }); return; }
  if (event.type === 'terminal') {
    const readyNow = event.complete && activeChat === event.replyId && shown() && replyPresentation.canPresent(event.replyId);
    setVoiceSpeechReady(readyNow ? { replyId: event.replyId, epoch: event.epoch, presentationReady: false } : null);
    if (!readyNow && event.complete && voiceReplyIds.has(event.replyId)) reportReadingDropped(window.desktop, shown() ? 'not-ready' : 'not-shown', event.replyId); // 2026-11-24: the reading cannot begin; the host files the word if the voice is never asked
    // R33: a reply stopped to merge the user's addition keeps what it showed (or disappears if it showed nothing); it is not a failure (voiceTerminalStreamEvent).
    // I-197: in a call, one dropped before her voice started was never heard: its row and its place in the history go too.
    const unvoiced = event.dropped && voiceReplyIds.has(event.replyId) && activeChat === event.replyId ? { node: assistantNode, text: reply } : null;
    if (voiceReplyIds.has(event.replyId)) onStream(voiceTerminalStreamEvent({ replyId: event.replyId, complete: event.complete, superseded: event.superseded }, uiText('本次续接未完成，已保留原文。'))); // T-1069: superseded = done, marked interrupted
    if (unvoiced) { unvoiced.node?.closest('.message')?.remove(); setHistory(dropUnvoicedReply(history, unvoiced.text)); petUI?.hideAnswer(); } // no-pet-ok: petUI is the companion window UI's existing name
    return;
  }
  if (event.type === 'speech') {
    if (event.owner === windowKind && voiceUiGroups.has(key) && voiceReplyIds.has(event.replyId)
      && voiceSpeechReady?.replyId === event.replyId && voiceSpeechReady.epoch === event.epoch) {
      const ready = voiceSpeechReady;
      const dropWhy = speechDropWhy({ chatBusy: !!activeChat, shown: shown(), voiceOn: settings.voice.enabled });
      if (dropWhy) { setVoiceSpeechReady(null); reportReadingDropped(window.desktop, dropWhy, event.replyId); return; }
      void window.desktop.noteReplySpeechHeard(event.replyId, -1, 'held').catch(() => {}); // 2026-12-21: this window has it and will read it: the host waits
      // This completed event cannot replace an earlier paced prefix with the full
      // body. Retain it once until that same reply's existing readout drains.
      if (!ready.presentationReady) { ready.pendingSpeech ??= { ...event }; return; }
      setVoiceSpeechReady(null);
      petUI?.finishAnswer(event.text, event.replyId, true, false, true);
      void speech.speak(event.text, settings.voice, { replyId: event.replyId }).then(() => endReplySpeech(event.replyId), () => endReplySpeech(event.replyId));
    }
    return;
  }
  if (event.type === 'cancelled') {
    dropHeld('chat-busy');
    // 2026-12-24: only the microphone closed: the sentence being heard plays out; nothing after it (the reply stopped being written).
    if (event.micClosed && (replySpeechQueue.replyId ?? event.replyId) === event.replyId) replySpeechQueue.finishCurrent(event.replyId);
    if (event.replyId && activeChat === event.replyId) onStream({ id: event.replyId, kind: 'chat', type: 'error', text: uiText('已停止。'), stopped: true });
    if (!event.micClosed) speech.stop('superseded'); return;
  }
  if (event.type === 'draft' && event.owner === windowKind) {
    const input = $<HTMLTextAreaElement>('chat-input');
    if (event.left) {
      voiceDraftInput.giveBack(input, key, event.text, event.pasted);
      if (event.epoch === 'full-screen-box' && event.groupId) void window.desktop.tookHalfLine?.(event.groupId)?.catch(() => {});
      voiceContinuationStatus?.wordsGivenBack();
      notifyCallEnd(event.unsent ? unsentSentenceNotice(event.meant) : uiText(callControls?.inCall && voiceDraftInput.returned(input) ? '这句话是换角色之前说的，没有发出去，放在输入框里了。原样发送就是在通话里对她说。' : '这句话是换角色之前说的，没有发出去，放在输入框里了。'));
    } else if (voiceDraftInput.place(input, key, event.text)) {
      voiceContinuationStatus?.wordsGivenBack();
      notify(uiText('部分语音未完成处理，原文已保留在输入框。'), event.owner !== 'controls' || !event.callEnded);
    } else if (!isPet && event.groupId && voiceUiGroups.get(key)?.message.content === event.text) {
      const original = voiceUiGroups.get(key)!;
      const label = original.node.parentElement?.querySelector('.message-label');
      if (label) label.textContent = uiText('你 · 语音未完成处理');
      notify(uiText('输入框已有草稿；语音原文保留在本轮用户消息中。'), true);
    } else {
      // A copy stays until the user closes it (or the chat is cleared). It never stands in the way of the next call, so none is dropped.
      let record = voiceDraftRecords.get(key);
      if (!record) {
        const root = document.createElement('details'); root.className = 'voice-original'; root.open = !isPet; // the small window: one line until it is opened (no-pet-ok: the existing name)
        const title = document.createElement('summary'); title.textContent = uiText('未完成处理的语音原文');
        const text = document.createElement('textarea'); text.readOnly = true; text.rows = 3; text.setAttribute('aria-label', uiText('保留的语音原文'));
        const select = document.createElement('button'); select.type = 'button'; select.textContent = uiText('选中原文'); select.onclick = () => { text.focus(); text.select(); };
        const dismiss = document.createElement('button'); dismiss.type = 'button'; dismiss.textContent = uiText('已处理，关闭');
        dismiss.onclick = () => { root.remove(); voiceDraftRecords.delete(key); };
        root.append(title, text, select, dismiss);
        const place = input.parentElement?.querySelector('.voice-originals') ?? document.createElement('div'); place.className = 'voice-originals'; if (!place.isConnected) input.after(place);
        place.append(root);
        record = { root, text }; voiceDraftRecords.set(key, record);
      }
      record.text.value = event.text;
      notify(uiText('输入框已有草稿；语音原文保留在聊天区的语音原文栏中。'), true);
    }
  } else if (event.type === 'unheard') {
    if (event.owner === windowKind) mediaInput?.noteUnheard(event.failure);
  } else if (event.type === 'fault') {
    // Recognition failed: every window says why, in her words (never a silent switch-off).
    const action = voiceFailureAction(event.failure);
    if (action) notify(uiText(NOTICE_ACTIONS[action]), false, action);
    if (event.owner === windowKind) mediaInput?.receiveVoiceFault(event, !!action);
  }
}
