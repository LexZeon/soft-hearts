// 大脑's chat turn, what follows a reply that finished (docs/claude/2026-12-29-split-wiring.md; moved from brain-chat-wiring.ts, nothing
// changed): her hidden marks, the lines and offers that hang on a finished reply, the profile, the voice history, the vision support, the
// reply's emoji and voice. Called only after turn.finish('complete'); a stopped or failed turn never comes here.
// No module-level side effects: nothing here runs on import.
import { characterTtsConfig } from '../../shared/voice';
import { lookOfferTarget } from '../../shared/senses';
import { lookOfferFor } from '../../shared/brain/perception-rule';
import { DraftOnlyReplyError, chatAvailability } from '../brain';
import { memoryProviderScope, type CompanionTurn } from '../brain/companion';
import { offerSetting } from '../brain/she-hears/offer';
import { UserProfileReplyCollector } from '../memory';
import { faceTurnFor } from '../senses';
import { completeReading } from '../mood';
import { characterSpeechPersona, giveTypedReplyToVoice } from '../voice';
import { send } from './shell-wiring';
import { ambientAudio, listenTogether, setVisionStatus, setVisionSupported } from './senses-wiring';
import { herFolder, momentsReplyDone, r20ProactiveOffers, rps, senseRouter, specialDay, takeMeThere } from './initiative-wiring';
import { textMemorialHost, upcoming, userProfileManagement } from './memory-wiring';
import { handReplyMarks } from './brain-reply-marks-wiring';
import { singleEmojiContext, singleEmojiCues } from './stage-wiring';
import { realLookSpoke } from './real-looking-wiring'; // I-107
import { chatSettings, companion, replyLatency } from './brain-wiring';
import type { ChatRequest } from '../../shared/contracts';
import type { AppSettings } from '../../shared/foundation/settings';
import type { PerceptionTurn } from '../../shared/brain/perception-rule';
import type { SpeechBeatsHost } from '../brain/speech-beats/host';
import type { SpeechBeatTurn } from '../brain/speech-beats/turn';
import type { HerUser } from '../brain/turn-owner/her-user';
import type { UnheardTurn } from '../brain/turn-owner/unheard';
import type { ChatSettingTurn } from '../brain/chat-settings';
import type { BrainNeeds } from './brain-wiring';
import { switchedOff } from './switched-off-wiring';

/** The finished turn, as the chat turn read it (nothing is read again here). */
export interface FinishedReply {
  sender: number; request: ChatRequest; signal: AbortSignal; turn: CompanionTurn; settings: AppSettings;
  owner: string | undefined; ownerCard: () => ReturnType<BrainNeeds['characterCards']['getCard']>; ownerScopeNow: () => string; acceptedSpeechScope: string;
  acceptedEmojiContext: string | undefined; faceTurn: Awaited<ReturnType<typeof faceTurnFor>>; said: string | undefined; herUser: HerUser | undefined;
  beatTurn: SpeechBeatTurn; speechBeats: SpeechBeatsHost; unheard: UnheardTurn; planAsk: ReturnType<NonNullable<NonNullable<typeof upcoming>['ask']>['askTurn']> | null; facts: { text: string; done(): void } | null;
  sight: PerceptionTurn; sightScope: string; hearing: ReturnType<BrainNeeds['herState']['chatTurn']>; turnFrames: ReturnType<BrainNeeds['lookAttachments']['admit']>;
  audioSession: ReturnType<NonNullable<typeof ambientAudio>['currentSession']> | undefined; listenAsk: ReturnType<NonNullable<typeof listenTogether>['askTurn']>;
  specialHint: ReturnType<typeof specialDay.beginHint> | null; folderTurn: Awaited<ReturnType<typeof herFolder.beginTurn>>; folderHint: ReturnType<typeof herFolder.beginHint>; goTurn: ReturnType<typeof takeMeThere.beginTurn>;
  settingTurn: ChatSettingTurn; memorialTurn: ReturnType<NonNullable<typeof textMemorialHost>['accept']> | null; profileCollector: UserProfileReplyCollector | null; profileSourceEligible: boolean;
  shortWindow: ChatRequest['messages']; voiceContextBody: string; completedSpeechText: string; speechCommitFence: object | null;
  spokenAs: ReturnType<typeof characterTtsConfig> | undefined;
  store: BrainNeeds['store']; media: BrainNeeds['media']; voiceHost: BrainNeeds['voiceHost']; lookTurns: BrainNeeds['lookTurns'];
  lookScope: BrainNeeds['lookScope']; visionSupport: BrainNeeds['visionSupport']; publishVisionState: BrainNeeds['publishVisionState'];
  completedReplySpeech: BrainNeeds['completedReplySpeech']; replySpeechStyles: BrainNeeds['replySpeechStyles']; journalExtras: BrainNeeds['journalExtras'];
  voiceCall: BrainNeeds['voiceCall']; completedFatigueFeeling: BrainNeeds['completedFatigueFeeling']; suspendAmbientSpeech: BrainNeeds['suspendAmbientSpeech'];
}

/** What follows her finished reply, in the turn's own order. */
export async function afterHerReply(finished: FinishedReply): Promise<void> {
  const { sender, request, signal, turn, settings, owner, ownerCard, ownerScopeNow, acceptedSpeechScope, acceptedEmojiContext, faceTurn, said, herUser, beatTurn, speechBeats, unheard, planAsk, facts, sight, sightScope, hearing, turnFrames, audioSession, listenAsk, specialHint, folderTurn, folderHint, goTurn, settingTurn, memorialTurn, profileCollector, profileSourceEligible, shortWindow, voiceContextBody, completedSpeechText, speechCommitFence, spokenAs, store, media, voiceHost, lookTurns, lookScope, visionSupport, publishVisionState, completedReplySpeech, replySpeechStyles, journalExtras, voiceCall, completedFatigueFeeling, suspendAmbientSpeech } = finished;
  // Only an internal draft, all of it filtered out: fails like any other chat error, never an empty bubble.
  if (turn.emptyReply?.()) throw chatAvailability.quietFailure(new DraftOnlyReplyError());
  const beatOutcome = beatTurn.complete(turn.shownReply?.() ?? voiceContextBody); // once, after the one archive: the grey line, her history
  if (beatOutcome.beats.length || beatOutcome.line) void speechBeats.archive.record(turn.scope, request.id, beatOutcome);
  const alarmNote = signal.aborted || acceptedSpeechScope !== ownerScopeNow() || typeof momentsReplyDone !== 'function' ? null : momentsReplyDone(beatTurn.alarmMarkers(), owner ?? null, { id: request.id, scope: turn.scope }); if (alarmNote) send(sender, { id: request.id, kind: 'chat', type: 'beats', text: '', speechBeats: { note: alarmNote } }); // I-195: her own alarm marker is read; the grey line only, never what she wrote
  if (!signal.aborted && acceptedSpeechScope === ownerScopeNow() && typeof handReplyMarks === 'function') handReplyMarks({ markers: beatTurn.alarmMarkers(), card: ownerCard(), relationship: companion.relationship, owner }); // her other hidden marks, each to whoever keeps it
  unheard.replied(beatTurn.droppedMarkers());
  planAsk?.done(); // P-001 step 2: her reply is complete, so the plan counts as asked
  senseRouter.replyDone(request.id, true, voiceContextBody); // I-040: her short line may follow now
  realLookSpoke(voiceContextBody); // in her own line: she looks at it too
  const offerTo = turn.lookOffer?.() ? lookOfferFor(sight, lookOfferTarget(voiceContextBody)) : null; // she asked "要我凑近看看吗" (I-084: or "要我看看你吗？" with 「发图片」 on)
  if (offerTo) lookTurns.noteOffer(sightScope, lookScope(), offerTo);
  rps.host.chatDone(request.id, true); // G1: an accepted request starts the match right after her reply
  replyLatency.complete(request.id);
  specialDay.hintDone(specialHint, voiceContextBody); // I-059: her shown reply touched the day, or the chances ran out
  const folderTaken = herFolder.offer(folderTurn, sender, turn.herFileProposal?.()); // I-050: her one file block of this turn, checked and written by the host
  if (!signal.aborted) facts?.done(); // I-247 step 2: what was new to her was told on a turn that completed, once
  if (!signal.aborted && request.attachments.some(frame => frame.source === 'screen')) switchedOff.sawScreen(owner ?? ownerCard().id); // I-303: she did see it, also when sharing is off later
  const goOffer = herFolder.hintDone(folderHint, voiceContextBody, sender) && !goTurn.destination ? { ...goTurn, destination: 'her-folder' as const } : goTurn;
  offerSetting(chatSettings, { ticket: settingTurn.ticket, owner: sender, replyId: request.id, raw: turn.settingProposal?.(), wanted: turn.wantsSetting?.(), reply: voiceContextBody, elsewhere: [sight.screen, sight.camera === 'frames', media.state.screenSharing, media.state.cameraSharing, turnFrames.asked().length, audioSession, listenAsk.block, hearing?.hearing.source, hearing?.hearing.transcript, folderTurn], still: () => acceptedSpeechScope === ownerScopeNow() }, shown => { takeMeThere.offer(goOffer, sender, shown || folderTaken); });
  memorialTurn?.complete(turn.profileReplyAccepted?.()===true,turn.textMemorialProposal?.());
  if (!faceTurn.visitor && !turnFrames.asked().length && settings.provider.kind === 'claude' && acceptedSpeechScope === ownerScopeNow()
    && JSON.stringify(settings.provider) === JSON.stringify(store.current.provider))
    r20ProactiveOffers?.noteCompleted(request.id, request.messages.at(-1)?.content ?? '', voiceContextBody);
  if (profileCollector) {
    const outcome = await profileCollector.finish(turn, 'complete');
    if (outcome.status === 'saved') userProfileManagement?.publishCurrent();
  } else if (!faceTurn.visitor && profileSourceEligible && herUser?.beside && turn.profileReplyAccepted?.()) await herUser.beside.remember({ requestId: request.id, text: said ?? '' }).catch(() => 0); // a profile that cannot be written never fails her reply
  signal.throwIfAborted();
  if (acceptedSpeechScope === ownerScopeNow() && JSON.stringify(settings.provider) === JSON.stringify(store.current.provider))
    voiceHost.history = { scope: acceptedSpeechScope, providerScope: memoryProviderScope(settings.provider),
      messages: [...shortWindow, { role: 'assistant', content: beatTurn.historyText(voiceContextBody) ?? '' }] }; // 边说边演: as in her chat process
  if (request.attachments.length && JSON.stringify(settings.provider) === JSON.stringify(store.current.provider)) {
    visionSupport.noteImageSuccess(settings.provider);
    setVisionSupported(true);
    setVisionStatus('');
    publishVisionState();
  }
  const mood = turn.speechMood(), scopeSame = acceptedSpeechScope === ownerScopeNow();
  if (mood && scopeSame && !turn.speakOnly && acceptedEmojiContext === singleEmojiContext()) // I-265: whoever keeps this turn's mood book decides; by her mood's name only without speak-only
    singleEmojiCues?.offerReply('reply-' + request.id, mood, acceptedEmojiContext);
  const card = ownerCard(); // 2026-12-21: read, or one reason why not (electron/voice/typed-reply-voice.ts)
  if (giveTypedReplyToVoice({ plan: completedReplySpeech, styles: replySpeechStyles, ledger: journalExtras?.readingLedger }, { sender, id: request.id, scope: acceptedSpeechScope, text: completedSpeechText,
    fence: speechCommitFence, voiceOn: store.current.voice.enabled, performanceOnly: beatOutcome.performanceOnly, scopeSame, mood, inCall: voiceCall?.on === true,
    complete: own => completeReading(replySpeechStyles, companion.mood, {owner:sender,replyId:request.id,scope:acceptedSpeechScope!,characterId:card.id,mood:own,
      config:spokenAs??characterTtsConfig(settings,card),persona:characterSpeechPersona(card),fatigue:completedFatigueFeeling(acceptedSpeechScope!,card.id)})})) suspendAmbientSpeech();
}
