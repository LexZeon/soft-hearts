// Renderer wiring, 感知: the input and sharing switches, the privacy lines, screen sharing options, the look buttons and offer, her look-lines, system audio and her comments (both windows).
// Moved out of src/main.ts as it was (overhaul step 5: docs/claude/2026-11-16-src-main-split.md); src/main.ts calls the steps in order.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { uiText, uiTemplate } from '../foundation/ui-language';
import { sayInitiative } from '../voice/say-initiative'; // 2026-12-22: a soft line at night
import { uiOriginLabels } from '../foundation/host-line';
import { cameraRefusalAction, NOTICE_ACTIONS, voiceRefusalAction } from '../settings';
import type { RuntimeState, RuntimePatch } from "../../shared/contracts";
import { ScreenSharingOptions, DEFAULT_SCREEN_SHARING_OPTIONS } from '../senses';
import { LookButton, lookButtonContent, whatIsOnWords } from '../senses';
import { LookOfferPrompt, lookOfferContent } from '../senses';
import { formatVisionPresentation, type VisionRuntimeState, type WhatIsOnFacts } from '../../shared/senses';
import { prepareVisionDelivery } from '../senses';
import { SystemAudioInput, switchWatchTogether } from '../senses';
import { $, isPet, notify, text } from './shell-wiring';
import { settings } from './settings-wiring';
import { cameraEditing, composing } from './stage-wiring';
import { heldLines, replySpeechQueue, speech } from './voice-wiring';
import { ambientAudioController, mediaInput } from './voice-chat-wiring';
import { activeChat, activeVisionSpeechId, clearChat, hostVisible, initiativeGeneration, provisionalInitiative, rememberAmbientComment, rememberInitiative, retractInitiative, sendChat, setActiveVisionSpeechId, setProvisionalInitiative, shownInitiatives } from './chat-wiring';
import { addMessage, endReplySpeech } from './chat-view-wiring';
import { characterName } from './cards-wiring';
import { petUI } from './pet-window-wiring';
import { boxHoldsDraft, clearAfterReply } from '../brain';
import { wireSources } from './sources-wiring';
export let screenSharingOptions: ScreenSharingOptions | null = null;
export let lookButton: LookButton | null = null, lookMeButton: LookButton | null = null; // I-084: 「让她看看我」
export let visionRuntime: VisionRuntimeState = { ...DEFAULT_SCREEN_SHARING_OPTIONS, supported: false, status: '' };
export let systemAudioInput: SystemAudioInput | null = null;
export const ambientDisplayedComments = new Set<string>();
export const ambientOfferedComments = new Set<string>();
export let runtime: RuntimeState = { voiceInput: false, screenSharing: false, cameraSharing: false, voiceOwner: null, cameraOwner: null };
/** System audio (companion) and her comments on what you listen to (offers on the companion, rows in the control window). */
export function wireAmbientComments(): void {
  if (isPet) systemAudioInput = new SystemAudioInput({
    onSample: sample => ambientAudioController?.captureSystemSample(sample),
    onState: state => { petUI?.setSystemAudioState(state); ambientAudioController?.captureState(state); },
    onStatus: status => petUI?.setSystemAudioState({ active: systemAudioInput?.active ?? false }, status),
    onError: message => notify(message, true),
  });
  if (isPet) window.desktop.onAmbientCommentOffer(offer => { if (!heldLines.ambient(offer)) void presentAmbientComment(offer); });

  window.desktop.onAmbientCommentCommitted(comment => {
    if (isPet || activeChat || ambientDisplayedComments.has(comment.id)) return;
    rememberAmbientComment(comment);
  });
  window.desktop.onAmbientCommentCancelled(event => {
    heldLines.cancel(event.id);
    if (isPet) petUI?.hideAnswerFor(event.id);
  });
}
/** Screen sharing options, the look buttons, the look offer (companion), the vision state and her look-lines. */
export async function wireVision(): Promise<void> {
  const sharingMount = document.createElement('div');
  sharingMount.className = isPet ? 'pet-sharing-options' : 'control-sharing-options';
  sharingMount.dataset.moodUi = 'true';
  // I-259 step 4: the options are a slim panel of their own (above the talk bar), so they leave the toolbar and no longer stretch the senses strip.
  (isPet ? document.body : $('runtime-screen').closest('.settings-section')!).append(sharingMount);
  screenSharingOptions = new ScreenSharingOptions(sharingMount, patch => {
    void window.desktop.setVisionOptions(patch).then(applyVisionRuntime, error => {
      notify(String(error), true); screenSharingOptions?.update({ ...visionRuntime, ...runtime });
    });
  }, isPet); // no-pet-ok: the existing flag name; the small window's is a panel over her: titled, closable, and only the user's own press opens it
  // 识图第 1 步: "给她看看屏幕", only while screen sharing is on: sends what is typed (or "你看看我的屏幕。") with the screen (src/senses/LookButton.ts).
  const lookHost = isPet ? document.getElementById('chat-form') : document.querySelector<HTMLElement>('.composer-tools > div');
  if (lookHost) lookButton = new LookButton(lookHost, isPet ? document.getElementById('send-chat') : null, isPet, () => {
    const input = $<HTMLTextAreaElement>('chat-input'); input.value = lookButtonContent(input.value); void sendChat(true, true);
  });
  // I-084 「让她看看我」, only while 「发图片」 is on: what is typed (or "你看看我。") with one clear camera picture, like saying "看看我".
  if (lookHost) lookMeButton = new LookButton(lookHost, isPet ? document.getElementById('send-chat') : null, isPet, () => {
    const input = $<HTMLTextAreaElement>('chat-input'); input.value = lookButtonContent(input.value, 'me'); void sendChat(true, 'me');
  }, 'me');
  lookButton?.update(runtime); lookMeButton?.update(runtime);
  // 屏幕只读大概: her "要我凑近看看吗" shows "让她看清楚屏幕吗？ 看吧 / 不用" in the companion's chat (src/senses/LookOfferPrompt.ts); 看吧 sends like the
  // button above, 不用 closes her offer without a frame.
  if (isPet) {
    const lookOffer = new LookOfferPrompt({
      container: () => document.querySelector<HTMLElement>('.pet-chat'),
      look: () => { const input = $<HTMLTextAreaElement>('chat-input'); input.value = lookOfferContent(input.value); void sendChat(true, true); },
      decline: id => { void window.desktop.declineLookOffer(id).catch(() => {}); },
    });
    window.desktop.onLookOffer(offer => lookOffer.present(offer));
  }
  const visionStatus = document.createElement('output'); visionStatus.id = 'vision-runtime-status';
  visionStatus.setAttribute('role', 'status'); sharingMount.append(visionStatus);
  let visionTold = false; // a change told while the first read is on its way is the newer of the two
  window.desktop.onVisionRuntime(state => { visionTold = true; applyVisionRuntime(state); });
  const vision = await window.desktop.getVisionRuntime();
  if (!visionTold) applyVisionRuntime(vision);
  window.desktop.onVisionContextCleared(value => { clearAfterReply(value, { active: () => activeChat ?? replySpeechQueue.replyId, clear: () => { clearChat(false, false, true); setProvisionalInitiative(null); }, keep: () => setProvisionalInitiative(null) }); }); // the user's own draft snapshots stay (src/senses/look-send.ts draftAfterClear); I-174: a step away keeps her reply; I-221: a sense off keeps the page
  window.desktop.onVisionInitiative(event => {
    if (isPet && heldLines.vision(event)) return;
    if (event.type === 'cancel') {
      if (activeVisionSpeechId === event.id) { setActiveVisionSpeechId(null); speech.stop('superseded'); petUI?.hideAnswer(); }
      retractInitiative(event.id); return;
    }
    if (!isPet) return;
    const message = event.message, silent = event.silent === true; // I-066: in a meeting her own line is never read aloud
    if (!petUI || !hostVisible || activeChat || boxHoldsDraft($<HTMLTextAreaElement>('chat-input')) || shownInitiatives.has(message.id)) {
      void window.desktop.cancelVisionInitiative(); return;
    }
    speech.stop('new-reply');
    const generation = initiativeGeneration;
    const displayText = formatVisionPresentation(message);
    // Keep the real reply pending while its separate window confirms display.
    // A hidden companion DOM proxy is not evidence that the user saw this body.
    const body = petUI.showAnswer(displayText, true, message.id);
    setProvisionalInitiative({ id: message.id, body });
    void prepareVisionDelivery({
      publish: () => window.desktop.updatePetReply({ text: displayText, state: 'streaming' }),
      ack: () => window.desktop.ackVisionInitiative(message.id),
      current: () => generation === initiativeGeneration && provisionalInitiative?.id === message.id
        && hostVisible && !activeChat && !boxHoldsDraft($<HTMLTextAreaElement>('chat-input'))
        && !shownInitiatives.has(message.id),
      retract: () => retractInitiative(message.id),
      commit: () => {
        setProvisionalInitiative(null);
        rememberInitiative(message);
        setActiveVisionSpeechId(message.id);
        petUI?.finishAnswer(displayText, message.id, settings.voice.enabled && !silent, true);
        if (settings.voice.enabled && !silent) {
          const ended = () => { if (activeVisionSpeechId === message.id) setActiveVisionSpeechId(null); endReplySpeech(message.id); };
          void sayInitiative(speech, settings.voice, event).then(ended, ended);
        }
      },
    });
  });
  window.desktop.onVisionInitiativeDelivered(message => {
    if (isPet || shownInitiatives.has(message.id)) return;
    const body = addMessage('assistant', message.text);
    const label = body.parentElement?.querySelector('.message-label');
    if (label) label.textContent = uiTemplate`${characterName} · 主动 · ${uiOriginLabels(message.origin.labels)}`;
    rememberInitiative(message);
  });
}
/** The input and sharing switches as the host has them. */
export async function wireRuntimeState(): Promise<void> {
  let told = false; // the same as for the vision state above: the privacy lines must not go back to what was
  window.desktop.onRuntimeState(state => { told = true; applyRuntime(state); });
  const first = await window.desktop.getRuntimeState();
  if (!told) applyRuntime(first);
  wireSources(); // I-190: the source menus and the device lists (src/wiring/sources-wiring.ts)
}
/** A refused camera request says why, in the window where it was clicked (2026-11-03: the companion button looked dead). */
export function explainRuntimeReply(reply: RuntimeState): void { if (reply.cameraRefused || (!reply.screenSharing && !reply.cameraSharing)) screenSharingOptions?.expect(false); const action = cameraRefusalAction(reply) ?? voiceRefusalAction(reply); if (action) notify(uiText(NOTICE_ACTIONS[action]), false, action); }
/** I-187 和她一起看 (the companion toolbar), one switch: the screen and the dialogue on together, or both off (src/senses/watch-together-toggle.ts). */
export async function toggleWatchTogether(): Promise<void> {
  const dialogue = ambientAudioController?.readingView?.sources['system-audio'].movie.intent === true;
  screenSharingOptions?.expect(!runtime.screenSharing);
  try { await switchWatchTogether(window.desktop, { screen: runtime.screenSharing, dialogue }, explainRuntimeReply); }
  catch (error) { notify(String(error), true); }
}
export async function toggleRuntime(feature: keyof RuntimePatch): Promise<void> {
  if (feature === 'screenSharing') screenSharingOptions?.expect(!runtime.screenSharing);
  try { explainRuntimeReply(await window.desktop.setRuntimeState({ [feature]: !runtime[feature] })); }
  catch (error) { notify(String(error), true); }
}
/** I-221 (2026-11-26): a sharing switch going off no longer clears or stops anything here (it cut her reply and emptied the page); the host drops what she was shown at once and tells the page (desk:vision-context-cleared { keepConversation }). */
export function applyRuntime(next: RuntimeState): void {
  runtime = next;
  screenSharingOptions?.update({ ...visionRuntime, ...next });
  lookButton?.update(next); lookMeButton?.update(next);
  petUI?.applyRuntime(next);
  void mediaInput?.applyRuntime(next);
  if (isPet) return;
  for (const [id, feature] of [['runtime-voice','voiceInput'],['runtime-screen','screenSharing'],['runtime-camera','cameraLocal'],['runtime-camera-images','cameraImages']] as const) {
    const input = $<HTMLInputElement>(id); if (input) input.checked = next[feature] === true;
  }
  showWhatIsOn();
}
/** What is on now, from the host's own words (nothing is kept here): the runtime switches and the audio capture both count (2026-12-30). */
export function whatIsOnFacts(): WhatIsOnFacts { return { runtime, ...ambientAudioController?.facts }; }
const followers = new Set<() => void>();
/** Called whenever either of them changes; `callback` runs then. */
export function onWhatIsOn(callback: () => void): void { followers.add(callback); }
/** The control window's lines of what is on: the header's dot, the 「…」 menu and the privacy card. */
export function showWhatIsOn(): void {
  if (isPet) return; // no-pet-ok: the existing flag name
  const words = whatIsOnWords(whatIsOnFacts()), senseDot = $<HTMLElement>('header-sense-dot'); // I-264: a small dot in the header while anything is shared; the words are in the 「…」 menu and on the home 感知 card
  text('privacy-indicator', words.line); text('privacy-state', words.card);
  if (senseDot) { senseDot.hidden = words.on.length === 0; senseDot.title = words.line; senseDot.ariaLabel = words.line; }
  for (const callback of followers) callback();
}
export function applyVisionRuntime(state: VisionRuntimeState): void {
  visionRuntime = state;
  screenSharingOptions?.update({ ...state, ...runtime });
  text('vision-runtime-status', state.status);
}
export async function presentAmbientComment(offer: { id: string; sessionId: string; text: string }): Promise<void> {
  if (!isPet || !ambientAudioController?.active || ambientAudioController.sessionId !== offer.sessionId
    || activeChat || !hostVisible || document.hidden || composing || cameraEditing || petUI?.windowInteractionBlocked || $('chat-input').textContent?.trim()
    || ($('chat-input') as HTMLTextAreaElement).value.trim() || ambientDisplayedComments.has(offer.id) || ambientOfferedComments.has(offer.id)) return;
  ambientOfferedComments.add(offer.id);
  const body = petUI!.showAnswer(offer.text, true, offer.id);
  try {
    const accepted = await window.desktop.acknowledgeAmbientComment(offer.id);
    if (!accepted || activeChat || ambientAudioController.sessionId !== offer.sessionId || body.textContent !== offer.text) {
      petUI?.hideAnswerFor(offer.id);
      return;
    }
    rememberAmbientComment(accepted.comment);
    const expectsSpeech = settings.voice.enabled;
    petUI?.finishAnswer(offer.text, offer.id, expectsSpeech, true);
    if (expectsSpeech) {
      await speech.speak(offer.text, settings.voice, accepted.context).catch(() => {});
      petUI?.endAnswerSpeech(offer.id);
    }
  } catch (error) {
    petUI?.hideAnswerFor(offer.id);
    notify(String(error), true);
  } finally { ambientOfferedComments.delete(offer.id); }
}


// Writers for the other renderer wiring files (an ES module binding is written only where it is declared).
export function setLookButton(value: typeof lookButton): void { lookButton = value; }
export function setLookMeButton(value: typeof lookMeButton): void { lookMeButton = value; }
