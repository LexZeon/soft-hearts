// 大脑's conversation (docs/claude/2026-12-29-split-wiring.md; moved from brain-wiring.ts, nothing changed): her CompanionService, made in
// the ready chain (startCompanion) with the sources it is handed, the saved step that gives it the new provider and persona
// (savedCompanionContext), and the moments her chat process follows her windows (attachChatWindows). brain-wiring.ts hands these on, so
// the rest of the app imports them from there as before.
// No module-level side effects: nothing here runs on import.
import { app, type BrowserWindow } from 'electron';
import { cardLanguageOf, effectiveCharacterMood } from '../../shared/cards';
import { APP_REPLY_OPENING, chatAvailability } from '../brain';
import { chatLaunch } from '../brain/chat-slot/launch';
import { noteMissingProgram } from '../brain/missing-program';
import { speakOnlyAppJudge } from '../brain/speak-only/wiring';
import { herDayJudgePort } from './her-day-handle-wiring';
import { CompanionService } from '../brain/companion';
import type { ChatActionHost } from '../brain/chat-actions-host';
import { createNicknameRoute, relationshipCardOf, type AppJournal } from '../memory';
import { quickLineWithClaude } from '../initiative';
import type { CharacterCardStore, CharacterResponseStore } from '../cards';
import type { SettingsStore } from '../settings';
import { settleWhenQuiet } from './quiet-wiring';
import { noteContextChatModel } from '../brain/chat-model-fallback';
import { broadcast, showControls } from './shell-wiring';
import { userActivity, type SensesProvides } from './senses-wiring';
import { attachMood, publishMood, reactions, touchBrain } from './mood-wiring';
import { feeding, takeMeThere, waitNotePort } from './initiative-wiring';
import { startSaidWords } from './said-words-start-wiring';
import { onReadGone, onRecordingOff, userProfileManagement } from './memory-wiring';
import { VISUAL_GENE_SHA, bodyModelGeneration, emojiForJudge, visualBehaviors, visualGeneReceipt } from './stage-wiring';
import type { ActionsProvides } from './actions-wiring';
import type { SafetyProvides } from './safety-wiring';
import { connectLoginAddress } from './chat-slot-wiring';
import { stageLine } from './brain-stage-chat-wiring';
import { hearsLow } from './wants-you-wiring';
import { watchChatSeen } from '../brain/chat-seen';
import { wireConversationKey } from './conversation-key-wiring';
import { onUnboundModeChanged } from './unbound-wiring';
import { SPEAK_ONLY_ON, chatSettings, claudeChat, moduleRouter, needs, pauseTalk, replyRhythm } from './brain-wiring';

/** Her conversation (electron/brain/companion.ts): the chat archive, her relationship and the mood host. Made in the ready chain (startCompanion). */
export let companion!: CompanionService;

/** 2026-11-28: the companion window, for the greeting archive rule (only it archives her first greeting while it is alive). */
let companionWindow: BrowserWindow | null = null;
export const companionWindowAlive = (): boolean => !!companionWindow && !companionWindow.isDestroyed() && !companionWindow.webContents.isCrashed();

/** Ready-chain step (大脑): her conversation (the brain's core) and the sources it is handed, in the order the ready chain had them. */
export async function startCompanion(store: SettingsStore, characterCards: CharacterCardStore, appJournal: AppJournal,
  appSession: { begin(): Parameters<CompanionService['mood']['noteLastStop']>[0] }, characterResponses: CharacterResponseStore,
  safety: SafetyProvides['crisisCard'], watchAlong: SensesProvides['watchAlong'], herActions: ActionsProvides['herActions'], chatActions: ChatActionHost): Promise<void> {
  // The mood publish (electron/wiring/mood-wiring.ts publishMood): its steps in the order the old callback ran them (wireMoodPublish in electron/main.ts).
  companion = new CompanionService(store.directory, view => publishMood(view), { journal: appJournal });
  await companion.load();
  startSaidWords({ directory: store.directory, companion, characterCards, journal: row => appJournal.record({ type: 'said-words', ...row }) }); // I-309
  wireConversationKey(companion, () => userProfileManagement?.publishCurrent()); // round 3D: the windows learn the conversation she is in (electron/wiring/conversation-key-wiring.ts)
  companion.mood.setTouchPort(touchBrain.moodPort); // I-136: her face for a pinch, and what to remember of each contact
  companion.mood.noteLastStop(appSession.begin()); // I-022: before she wakes, so her rest and the journal's 应用启动 line use one closed time
  companion.mood.setReplyRhythmSource(id => replyRhythm.view(id)); // F7: the developer panel's pace line
  companion.mood.setModuleRouterSource(() => moduleRouter.recent()); // I-023: the developer panel's 调度台 line
  companion.mood.setPauseTalkSource(() => pauseTalk.view()); // F7: the developer panel's 停停说说 lines
  companion.setWatchSource(() => watchAlong.kind()); // I-006 step 3
  companion.mood.setProactiveTalkSource(() => store?.current.proactiveTalk); // I-039: 少一点 = no busy-chat boost
  companion.setUserActivitySource(() => userActivity?.view() ?? null); // I-006: her boredom rises slower and her own life weighs by it while the user is absorbed
  companion.pose.setCoverYawn(() => herActions.issue('cover-yawn')); // I-006 第 2 步: a breather's sleepy yawn behind her hand (whole-body framing only, the stage decides)
  companion.setChatActions(chatActions); // skeleton step 5: the small actions this model can do join her reply's gesture words; the stage decides
  companion.setDraftFill(true); // F4: a reply the draft filter emptied gets one short line of her own (electron/brain/draft-fill.ts)
  connectLoginAddress(app.getPath('userData')); // the one e-mail address that is never her own words (electron/brain/reply-envelope.ts)
  companion.setSpeakOnly(speakOnlyAppJudge(SPEAK_ONLY_ON, async (prompt, system, signal) => (await quickLineWithClaude(prompt, system, signal)).text, () => reactions.speakOnlyWarm(), emojiForJudge, herDayJudgePort, waitNotePort)); // I-098 speak-only (rules.ts): the mood book rides on the reactions' warm haiku; I-287: her day's field; I-304: her wait's
  companion.setReplyOpening(APP_REPLY_OPENING); // I-046: only what she writes after the turn's opening marker is shown, read aloud and archived (electron/brain/reply-opening.ts)
  attachMood(companion); // 心情 (electron/wiring/mood-wiring.ts): I-027 the mood judge's developer line and observer, I-037 the reactions' port
  // 熟悉度: the active card decides whether she gets familiar slowly and how fast (its reaction tendencies).
  companion.setNicknameRoute(createNicknameRoute({ verdict: (requestId, moduleId) => moduleRouter.verdict(requestId, moduleId), relationship: companion.relationship, changed: () => broadcast('desk:memory-changed', undefined), cardName: id => characterCards.publicState().cards.find(item => item.id === id)?.name ?? null })); // nicknames on the I-023 router
  companion.setLanguageSource(owner => cardLanguageOf(owner ? characterCards.getCard(owner) : characterCards.getActive())); // I-209 step 2: a turn's own card // I-071 v2: an English card adds one line to the session opening and is English chat to the draft guard
  companion.memory.setSpeakerSource(id => { try { return { characterId: id, name: characterCards.getCard(id).name }; } catch { return undefined; } }); // I-209 step 2: every line she says is archived as hers
  companion.memory.onStageLine(event => stageLine(event)); // I-209 step 4: on stage every said line is heard by the others and may be answered
  companion.stageMoods.setTemplateSource(id => effectiveCharacterMood(characterCards.getCard(id))); // I-209 step 2: someone on stage without a mood yet starts from her card
  companion.relationship.setCardSource(id => relationshipCardOf(characterCards.publicState().cards.find(item => item.id === id))); // on unless the card saved an explicit off
  // F6 "更真实的情绪": the card decides whether its paragraph joins the chat's opening block (electron/brain/companion.ts).
  companion.setRealerEmotionsSource(id => characterCards.publicState().cards.find(item => item.id === id)?.realerEmotions === true);
  companion.setSafety(hearsLow(safety.chat, companion.mood, () => needs.replySpeechStyles.withoutLean())); // I-117: danger signals (none kept); I-312
  companion.mood.setVisualBehaviorSource((id,semantic,_original,strength)=>{
    const model=store.current.model,receipt=visualGeneReceipt,profile=visualBehaviors?.effectiveProfile(id);
    if(!model||!receipt||receipt.generation!==bodyModelGeneration||receipt.path!==model.path||receipt.url!==model.url
      ||!profile?.enabled||profile.targetModelSha!==VISUAL_GENE_SHA||profile.semantic!==semantic||!profile.bindingId)return undefined;
    return {bindingId:profile.bindingId,strength:Math.min(strength,profile.strength)};
  });
  companion.mood.setResponseProfileSource(id => characterResponses.effectiveProfile(id));
  companion.mood.setFeedLineSource(() => feeding.host.lineMayFollow()); // #32: her I-019 line follows this bite: the sound after it stays a sound
  if (companion.mood.canMigrateTemplates()) await characterCards.ensureMoodTemplates(id => companion.mood.getSavedParameters(id));
  noteContextChatModel(store.current.provider.model); // I-222: what savedCompanionContext compares a saved chat model with
  await companion.context(characterCards.getActive().id, store.current.provider, store.current.persona, effectiveCharacterMood(characterCards.getActive()));
}

/** Saved step (大脑): the conversation takes the saved provider and persona (wireSaveSettings in electron/main.ts gives the order). */
export async function savedCompanionContext(): Promise<void> {
  const { store, characterCards } = needs; // read when called
  const change = companion.contextChange(characterCards.getActive().id, store.current.provider, store.current.persona);
  const restart = () => companion.context(characterCards.getActive().id, needs.store.current.provider, needs.store.current.persona);
  // 2026-11-25 (only the user cutting in interrupts her): a new connection or card text restarts her chat process, so it waits until her reply and its voice are done.
  if (change === 'connection' || change === 'persona') await settleWhenQuiet(change, restart); else await restart();
  // I-222: another chat model keeps her memory and conversation (not a context change); her process restarts with it once she is done.
  if (noteContextChatModel(store.current.provider.model) && change === 'same') await settleWhenQuiet('connection', () => claudeChat.close('context'));
}

/** Ready-chain step (大脑): her chat process follows a context change and her windows (closed on a new context, kept warm while she is seen). */
export function attachChatWindows(pet: BrowserWindow, controls: BrowserWindow): void {
  companion.onContextChange(() => { claudeChat.close('context'); chatSettings.invalidate(); takeMeThere.invalidate(); }); // I-186: closes only what the change concerns (session-pool/pool.ts close)
  companion.memory.onTurnsRemoved(scope => { const id = companion.memory.characterOfScope(scope); claudeChat.forgetCharacter(id); chatSettings.chatGone(id); });
  onRecordingOff(() => void settleWhenQuiet('recording-off', () => claudeChat.forgetCharacter(null))); // what she read under it goes too
  onReadGone(id => { claudeChat.forgetSoon(id); void settleWhenQuiet('read-gone', () => claudeChat.forgetNow()); }); // deleted or rewritten
  const petForChat = companionWindow = pet; // for the greeting archive rule
  watchChatSeen(petForChat, seen => claudeChat.noteVisible(seen)); // I-171: a minimize counts as seen (the 10-minute idle rule); a tray hide stays the 3-minute one
  controls.on('show', () => claudeChat.prewarm('visible'));
  onUnboundModeChanged(state => { if (state !== 'normal') claudeChat.prewarm('fullscreen'); }); // 2026-11-22: out in full-screen: a spare is ready for her first line there
  claudeChat.prewarm('start'); // 2026-11-22: the ready chain runs once the active card is known: a spare for her first line, with no chat yet in this run
  // 2026-12-30: no Claude Code here at all is known now, with no question to Claude: the panel that says what to install comes up at once.
  if (needs.store.current.provider.kind === 'claude') void noteMissingProgram(() => chatLaunch(), chatAvailability).then(gone => { if (gone) showControls(); });
}
