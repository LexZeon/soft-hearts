// 大脑's chat turn (docs/claude/2026-11-17-wiring-step-4h.md): one typed message from a window to her reply, and its cancel.
// electron/wiring/brain-wiring.ts's register calls registerChatTurn inside the agent channel's recorder.
// - The reply runs as one task (launchTask, brain-wiring.ts): one chat at a time; a stopped reply finishes 'stopped', never 'complete'.
// - Her Claude Code chat process gets a chat task: kind 'chat', writable false, no tools (electron/brain/claude-session.ts refuses anything
//   else; electron/brain/claude.ts starts it without tools). A result is written (voice history, the reply's voice and emoji, R20, the
//   vision support) only while its scope, its provider and its task are still current.
// - Handing the turn to her chat process is brain-chat-send-wiring.ts; what follows a finished reply is brain-chat-done-wiring.ts.
// - What the turn reads from the rest of the app: the other parts' live bindings (imported from their wiring files) and BrainNeeds
//   (`const { … } = needs; // read when called`, at the start of each message).
// No module-level side effects: nothing here runs on import.
import { scanBreathRequest } from '../../shared/actions';
import { scanFramingRequest } from '../../shared/stage';
import { characterTtsConfig, scanStopReadoutRequest } from '../../shared/voice';
import { perceptionTurnLine, perceptionTurnState } from '../../shared/brain/perception-rule';
import { admitHandedLine, handedLineUnanswered, handedLineVoiced, interconnectTurnLine, leaveDoor, sharedSight, stageTurn, stoppedReplyEnding, voicedLineOnTheWay, textFirstTurn } from '../brain';
import { stageIds } from './brain-stage-chat-wiring';
import { cancelTask } from '../brain/chat-cancel';
import { byEarHear, byEarWant } from './reminder-ear-wiring';
import { type CompanionTurn } from '../brain/companion';
import { validateChatRequest, type CommandTurn } from '../settings';
import { admitChatCommand, answerChatCommand } from './brain-command-turn-wiring';
import { UserProfileReplyCollector, joinHintLines, textMemorialReplyContext, type TextMemorialHumanTurn, type TextMemorialTurn, type UserProfileAcceptance } from '../memory';
import { NO_LISTEN_ASK, ambientContextText, faceTurnFor, type VisualSelfLease } from '../senses';
import { carryCare, freezeTurnSpeechStyle } from '../mood';
import { characterSpeechPersona } from '../voice';
import type { PartIpc } from './ipc-wiring';
import { flushSettled } from './quiet-wiring';
import { broadcast, ownerFor, send, windows } from './shell-wiring';
import { tellChatStarted } from './page-life-wiring';
import { gateEnabled } from './channel-gates-wiring';
import { speechBeatsFor } from '../brain/speech-beats/host'; // 边说边演 (docs/claude/2026-11-20-speech-beats-2-4.md)
import { ambientAudio, ambientComments, ambientStore, faceCheck, listenTogether, seeAndSay, watchTogether } from './senses-wiring';
import { moodJudge, reactions } from './mood-wiring';
import { herFolder, proactiveSpeechGate, r20ProactiveOffers, rps, selfLook, senseRouter, specialDay, takeMeThere } from './initiative-wiring';
import { nodTurn } from './senses-pose-uses-wiring';
import { acceptProfileMessage, currentProfileMessage, textMemorialHost, upcoming, userProfileContext, userProfileSource, userProfiles } from './memory-wiring';
import { turnFactLines } from './brain-turn-facts-wiring';
import { fishMonth } from './voice-wiring';
import { speaksNow } from '../safety';
import { singleEmojiContext, singleEmojiCues } from './stage-wiring';
import { realLookHeard } from './real-looking-wiring'; // I-107
import { beatTurnSpeaking, unboundHeardCut, unboundNoticedLine, unboundOutsideTurnLine } from './unbound-wiring';
import { chatSettings, companion, i139Chat, launchTask, moduleRouter, pauseTalk, pending, replyLatency, replyRhythm, type BrainNeeds } from './brain-wiring';
import { sendToHerProcess } from './brain-chat-send-wiring';
import { afterHerReply } from './brain-chat-done-wiring';

/** The chat turn ('chat') and its cancel ('cancel'); `needs` is 大脑's (brain-wiring.ts). */
export function registerChatTurn(ipc: PartIpc, needs: BrainNeeds): void {
  const { scopedHost } = ipc;
  scopedHost(
    "chat",
    function chat(sender: number, value: unknown, held?: () => string | null): unknown {
      // Whom the line was sent to, read as it comes in: a click on someone else while it waits below changes nothing (a function: no page can pass one).
      const to = typeof held === 'function' ? held() : (reactions.came((value as { id?: unknown } | null)?.id), stageTurn.receive(sender, value));
      chatSettings.newWords(); // I-316: what the line before was about is not looked for any more, however long this one waits
      // 2026-12-23: the reply this line stopped may still be ending: the whole line waits at the door for it, then comes in from the top (electron/brain/reply-ending.ts).
      const ending = stageTurn.left(companion, to) ?? stoppedReplyEnding(pending, stageTurn.place(companion, to), (value as { id?: unknown } | null)?.id);
      if (ending) return ending.then(() => chat(sender, value, () => to), error => { if (to && stageTurn.place(companion, to)() === null) stageTurn.refused(sender, value); throw error; });
      const { lookAttachments, lookTurns, noteVisionUserActivity, journalCharacterId, cameraLookJournal, media, store, completedReplySpeech,
        agentInterconnected, roughForTurn, lookState, appJournal, lookScope, herState, turnAwareness, speechScope, replySpeechStyles, characterCards,
        completedFatigueFeeling, personalizeLanguage, chatContextData, voiceHost, visionSupport, publishVisionState, suspendAmbientSpeech, cancelReplyStyle, visualSelfRuntime,
        refreshVisualSelfContext, speechRuntime, clearReplySpeech, journalExtras, voiceCall } = needs; // read when called
      const request = validateChatRequest(value);
      const handed = admitHandedLine(request.line); // 2026-11-23: a full-screen line goes out only while the box still holds it open (refused once taken back); sent below, once accepted
      // 关掉之后的旧帧: a frame the host took for this message is dropped once its sharing was turned off (or off and on again) or the
      // vision context was cleared; the turn then goes out as text without a picture. Asked again right before Claude gets it.
      const turnFrames = lookAttachments.admit(request.attachments); request.attachments = turnFrames.current();
      // I-209 step 2: whose turn this is, read once here and carried to her archive; step 3: the one you clicked on stage, else the desktop companion.
      const currentId = (() => { try { return companion.currentScope().characterId; } catch { return undefined; } })(), owner = to ?? currentId, ownerCard = stageTurn.card(characterCards, owner, currentId);
      const ownerScopeNow = stageTurn.scopeNow(companion, owner, () => speechScope()), other = owner !== currentId ? owner : undefined; // other: someone else on stage
      const moodNow = () => (owner && companion.moodOf?.(owner) || companion.mood.get()).snapshot;
      lookTurns.userTurn(); // Any message answers her "要我凑近看看吗", also a local control that skips sharedAttachments (Codex T-112 round 030).
      // A local readout control is still a trusted human chat turn, but must not
      // inherit ordinary new-chat voice/capture cleanup or media attachment work.
      const readoutControl = turnFrames.asked().length === 0 // I-036: 「发图片」's small frame does not count
        && (scanStopReadoutRequest(request.messages.at(-1)?.content) !== 'none'
          || scanFramingRequest(request.messages.at(-1)?.content) !== 'none'
          || scanBreathRequest(request.messages.at(-1)?.content).kind !== 'none');
      let command: CommandTurn | null = null; // a small control the app answers itself (brain-command-turn-wiring.ts)
      let profileAcceptance: UserProfileAcceptance | null = null;
      let profileCollector: UserProfileReplyCollector | null = null;
      let profileSourceEligible = false;
      let visualSelfLease: VisualSelfLease | null = null;
      let memorialInput: TextMemorialHumanTurn | null = null;
      let memorialIdentity = '';
      let memorialTurn: TextMemorialTurn | null = null;
      if (!readoutControl) { singleEmojiCues?.invalidate(); r20ProactiveOffers?.cancel(); if (!handedLineVoiced(request.line)) voiceHost.typed('message'); noteVisionUserActivity('message'); }
      // G1 猜拳: asking to play gets one private context line (she agrees or puts it off); any other message ends an open game.
      if (!readoutControl) moduleRouter.userTurn(request.id, request.messages.at(-1)?.content); // I-023: haiku in the background, never awaited here
      // F7 停停说说: haiku in the background, never awaited; the line is her earlier reply's unsaid part (only when the user cut in). Off: null, nothing runs.
      const pauseBackground = readoutControl ? null : pauseTalk.userTurn(request.id, request.messages.at(-1)?.content, unboundHeardCut(request.pauseCut, owner), () => owner ?? journalCharacterId() ?? '');
      if (!readoutControl) moodJudge.host.userText(request.id, request.messages.at(-1)?.content); // I-027: kept (cut short) for the next batch, only while on
      if (!readoutControl) reactions.userTurn(request.id, request.messages.at(-1)?.content); // I-037: haiku in the background, only while on
      if (!readoutControl) byEarWant(); // I-317
      const nodded = nodTurn(request.messages.at(-1)?.content); // a nod sent as the answer: none of what was heard lately goes with it, nor to the small model
      if (!readoutControl) { const sensed = stageTurn.guest(faceCheck) || other || nodded ? (senseRouter.cancel(), false) : senseRouter.userTurn(request.id, request.messages.at(-1)?.content, reactions.host.asking(request.id), turnFrames.asked(), request.messages); // I-040: rides on that haiku call
        cameraLookJournal.turn(request.id, { frames: media.sharesCameraFrames(), via: turnFrames.cameraVia(), small: turnFrames.cameraGlance(), held: media.state.cameraHeld === true, screenSharing: media.state.screenSharing === true, miss: turnFrames.cameraMiss(), text: request.messages.at(-1)?.content }, sensed); // I-084; 2026-11-21: why an asked-for picture did not come
      } else senseRouter.cancel();
      const rpsContext = readoutControl ? null : rps.host.chatTurn(request.id, request.messages.at(-1)?.content);
      const settings = stageTurn.settings(structuredClone(store.current), owner, currentId, ownerCard), basePersona = settings.persona; // I-209 step 3: her own card
      let spokenAs: ReturnType<typeof characterTtsConfig> | undefined; // her voice as this turn began: a change meanwhile is for her next reply
      launchTask(request.id, "chat", sender, async (signal, emit) => {
        if (!readoutControl) replyLatency.begin(request.id, settings.provider.kind, request.sentAt, { pauseTalk: settings.voice.pauseTalk === true, carried: !!pauseBackground, ...(request.waits ? { waits: request.waits } : {}), ...(owner !== currentId ? { characterId: owner } : {}) }); // 2026-11-22: where the window spent its send
        await flushSettled(); // 2026-11-25: you cut in; a change that waited for her to finish (a new connection) goes first
        let turn: CompanionTurn | undefined;
        let acceptedSpeechScope: string | undefined;
        let acceptedEmojiContext: string | undefined;
        let voiceContextBody = '';
        let speechCommitFence:object|null=null;
        let completedSpeechText = '';
        let speechTextTooLong = false;
        let profileContextLease: string | null = null, shortWindow = request.messages;
        // 边说边演: her markers leave the stream before anything else sees it (also with the switch off); beats go to the windows only while it is on.
        const speechBeats = speechBeatsFor(store.directory), beatTurn = beatTurnSpeaking(owner !== currentId ? owner : null, () => speechBeats.begin(gateEnabled('speechBeats'), event => send(sender, { id: request.id, kind: 'chat', type: 'beats', text: '', speechBeats: event }), true, owner)); // c598 item 7: someone else on stage: her arms
        try {
          const relaxedTurn = i139Chat.relaxed(ownerCard()), faceTurn = await faceTurnFor(faceCheck, turnFrames.asked().find(frame => frame.source === 'camera')?.dataUrl, i139Chat.stranger(relaxedTurn)); // I-135: a photo is checked on the spot (<= 1.5 s)
          const said = request.messages.at(-1)?.content, asked = faceTurn.own(() => said, ''); // c639-12: a visitor's words ask for no page and no setting
          const goTurn = takeMeThere.beginTurn(asked), settingTurn = chatSettings.beginTurn(asked, other, request.pasted); // A new message makes older cards inert.
          byEarHear(request.id, said, request.pasted, owner ?? null, ear => send(sender, { id: request.id, kind: 'chat', type: 'beats', text: '', speechBeats: { ear } }), { visitor: faceTurn.visitor, readout: readoutControl, command, nodded }, sender); // I-317: the small model hears what may be about a reminder
          if (faceTurn.visitor) senseRouter.cancel(); // nor for a look (the photo told, after it had begun)
          const herUser = await stageTurn.user({ owner, current: currentId, companion, card: ownerCard, profiles: userProfiles }) ?? undefined; // c637 R1: said to someone else on stage: her own profile, plans, days and folder
          const folderTurn = await faceTurn.own(() => herFolder.beginTurn(said, herUser), null), folderHint = faceTurn.own(() => folderTurn ? null : herFolder.beginHint(said, herUser), null), specialHint = faceTurn.own(() => specialDay.beginHint(said, herUser), null); // `own`: what is the user's is not read on a visitor's turn. I-050: only a message about her folder, while it is on. I-056: never turned on: one optional line, a few times at most
          if (faceTurn.visitor) { profileCollector?.cancel(); profileCollector = null; memorialInput = null; beatTurn.dropMarks(); } // I-135: a visitor's words are not the user's facts, and nothing is agreed with them
          turn = await companion.begin(request.id, said ?? '', settings.persona, (type, text) => {
            if (type === 'delta') {
              beatTurn.shown(text); // 边说边演: the beats before these words
              replyLatency.delta(request.id, text);
              pauseTalk.delta(request.id, text); // F7: kept only while the switch is on
              reactions.firstChar(request.id); senseRouter.firstChar(request.id); // I-037, I-040: without a ready warm haiku the judge starts after her first character
              if (speechCommitFence) completedReplySpeech.append(speechCommitFence, text); // R02: speak complete sentences while the rest streams
              if (!speechTextTooLong) {
                completedSpeechText = (completedSpeechText + text).slice(0, 6001);
                speechTextTooLong = completedSpeechText.length > 6000;
              }
              voiceContextBody += text;
              if (voiceContextBody.length > 16000) voiceContextBody = voiceContextBody.slice(0, 4000)
                + '\n[此前回复中段较长，语音上下文已省略]\n' + voiceContextBody.slice(-11000);
            }
            emit(type, text);
          }, {textMemorial:!!memorialInput, settingProposal: settingTurn, herFolder: folderTurn, herFolderHint: joinHintLines(folderHint?.line, specialHint?.line, settingTurn.fact), speaker: faceTurn.visitor ? 'visitor' : undefined, characterId: owner, signal}); // I-059: the special day's line rides in the same one-line hint slot
          if(memorialInput && textMemorialHost) {
            memorialTurn=textMemorialHost.accept(memorialInput,memorialIdentity);
            if(memorialTurn)turn.persona+=textMemorialReplyContext(await memorialTurn.result);
          } else if (!readoutControl) textMemorialHost?.cancel();
          if (command) { await answerChatCommand(needs, { command, requestId: request.id, sender, signal, turn, pending, // its receipt is read like a reply of hers
            voice: readoutControl ? null : { owner: owner !== currentId ? owner ?? undefined : undefined, card: ownerCard, scopeNow: ownerScopeNow, companion, moodNow, claude: settings.provider.kind === 'claude' } }); return; }
          await ambientComments?.acceptUserTurn(request.id, said ?? '');
          proactiveSpeechGate.cancel('user');
          const audioSession = ambientAudio?.currentSession();
          if (audioSession && !nodded) turn.persona += ambientContextText(ambientStore.context(audioSession.scope, { sessionId: audioSession.sessionId }));
          const listenAsk = listenTogether?.askTurn(request.messages.at(-1)?.content, companion?.conversationId ?? '', media.state.screenSharing === true, !nodded) ?? NO_LISTEN_ASK; // I-016: a question about what she heard brings its note
          turn.persona += listenAsk.block; // I-021: checked again where the message is written
          if (rpsContext) turn.persona += '\n\n' + rpsContext;
          const planAsk = readoutControl || typeof upcoming === 'undefined' ? null : faceTurn.own(() => upcoming?.ask?.askTurn(said ?? '', herUser) ?? null, null); // P-001 step 2: one line when a plan's time has come
          if (planAsk) turn.persona += '\n\n' + planAsk.line;
          const facts = readoutControl || typeof turnFactLines !== 'function' ? null : await turnFactLines({ speaker: faceTurn, text: said, owner: owner ?? null, card: ownerCard(), relationship: companion.relationship, startedAt: companion.memory.turnStartedAt(turn.scope, request.id), turn: { id: request.id, scope: turn.scope }, voice: { characterId: ownerCard().id, on: settingTurn.hears === true, fact: settingTurn.fact, voice: settings.voice, speaksWith: () => speaksNow(settings, { activeId: currentId ?? '' }, ownerCard(), fishMonth?.()) }, settingFact: settingTurn.fact }); if (facts?.text) turn.persona += facts.text; // information lines in their order (brain-turn-facts-wiring.ts)
          const unheard = stageTurn.unheard(companion).turn({ scope: ownerScopeNow(), visitor: faceTurn.visitor, half: pauseBackground }); turn.persona += unheard.text; // F7 停停说说: on a visitor's turn it waits for the user's next one, like the marks she writes in it
          // 识图第 1 步: what she can perceive on this turn, one line (shared/brain/perception-rule.ts); sharing on and no frame: she may offer to look.
          if (faceTurn.line) turn.persona += '\n\n' + faceTurn.line; // I-135: clearly not the user: her one private line (also kept when the frames are composed again)
          const interconnectLine = interconnectTurnLine(agentInterconnected, relaxedTurn); turn.persona += '\n\n' + interconnectLine; // I-137: one fact line every turn: is 三方互通 on (I-139: said once per Claude process, onceLines below)
          if (beatTurn.on) turn.persona += '\n\n' + beatTurn.sentence(); // 边说边演: only while on; before sightBase, so a recomposed persona keeps it
          const rough = roughForTurn(); // 屏幕只读大概: roughly what the user does, from memory (no wait)
          request.attachments = turnFrames.current(); // again: nothing waits between here and the call that hands them to Claude
          const selfSeen = other ? '' : faceTurn.own(() => selfLook.hint(said, request.attachments, turnFrames.cameraGlance()), ''), firstTurn = textFirstTurn({ textFirst: lookAttachments.textFirst, watching: lookAttachments.watching, screenHeld: lookTurns.refusedIn(lookState()), // I-085 第 3 步: text instead of a picture
            sight: sharedSight(watchTogether?.session, turn.scope.characterId, currentId, stageIds()), /* I-209 step 4: one description for everyone on stage */ now: Date.now(), frames: turnFrames, cameraOn: media.sharesCameraFrames() && !!media.state.cameraOwner, cameraHeld: media.state.cameraHeld === true, selfSeen, beside: listenAsk.beside });
          if (firstTurn.row) appJournal.record({ type: 'look-turn', characterId: turn.scope.characterId, ...firstTurn.row }); // closed words only
          faceTurn.own(() => selfLook.afterMessage(said, request.attachments, turnFrames.cameraGlance(), lookAttachments.textFirst), undefined); // I-085 第 5 节: no look for 10 minutes → one in the background for her next turn (this one does not wait)
          const sight = perceptionTurnState(media.state, request.attachments, said, { rough, cameraGlance: turnFrames.cameraGlance(), screenSmall: turnFrames.screenGlance(), ...firstTurn.glance }), sightScope = lookScope();
          const sightBase = turn.persona, heard = herState.chatTurn(turn.persona, said, { other: other && ownerScopeNow(), visitor: faceTurn.visitor }), hearing = heard && handedLineVoiced(request.line) ? { ...heard, spoken: true as const } : heard; // I-017: and what she hears, does, was just done to her
          const aware = turnAwareness.line({ visitor: faceTurn.visitor, other, text: said, listening: !!hearing?.hearing.source || !!hearing?.hearing.transcript, screenSharing: media.state.screenSharing === true, scope: sightScope }) + senseRouter.hint(request.id, !!listenAsk.block) + selfSeen + unboundOutsideTurnLine() + unboundNoticedLine(i139Chat.cardLanguage(ownerCard()), owner, faceTurn.visitor) + (seeAndSay?.line() ?? ''); // I-159 B: out in Unbound, the senses are all on; I-040: one sentence while a sense is on; Unbound step 4: what she noticed of you while out
          turn.persona += '\n\n' + perceptionTurnLine(sight, hearing) + (relaxedTurn && aware ? '\n' : '') + aware;
          const sightAgain = (left: typeof request.attachments) => sightBase + '\n\n' + perceptionTurnLine(perceptionTurnState(media.state, left, said, { rough, cameraGlance: turnFrames.cameraGlance(), screenSmall: turnFrames.screenGlance(), ...firstTurn.glance }), hearing) + (relaxedTurn && aware ? '\n' : '') + aware;
          signal.throwIfAborted();
          acceptedSpeechScope = ownerScopeNow();
          acceptedEmojiContext = singleEmojiContext();
          replySpeechStyles.begin(sender, request.id, acceptedSpeechScope, owner !== currentId ? owner : undefined); // I-209 stage voice: her reading, her voice
          if(settings.provider.kind==='claude'){speechCommitFence=completedReplySpeech.beginCommit(sender,request.id,acceptedSpeechScope,{mode:settings.voice.firstChunk==='comma'?'comma':'sentence',voice:settings.tts?.provider}); // I-029
            const fence = speechCommitFence; beatTurn.onHold = () => completedReplySpeech.breakHere(fence); // 2026-11-23: words before a kiss / hug are read before it
            const cutScope = turn.scope; beatTurn.onCut = (cut, event, text) => speechBeats.fileCut(cutScope, request.id, cut, event, text); // I-203: an interrupted kiss / hug: its cut record (archived once, whole) and her one immediate turn's facts
            // R02: freeze this turn's voice now (persona + current mood) so the first sentence can speak during streaming.
            const card=ownerCard();freezeTurnSpeechStyle(replySpeechStyles,{owner:sender,replyId:request.id,scope:acceptedSpeechScope,mood:carryCare(companion.mood,card.id,moodNow()),persona:characterSpeechPersona(card),
              fatigue:completedFatigueFeeling(acceptedSpeechScope,card.id),config:spokenAs=characterTtsConfig(settings, card)});
            // F7: this reply's pace, from the same frozen mood and fatigue as its voice; the first bubble is never delayed.
            replyRhythm.freeze(()=>({replyId:request.id,characterId:card.id,snapshot:moodNow(),fatigue:completedFatigueFeeling(acceptedSpeechScope??'',card.id)?.phase??null,
              userText:request.messages.at(-1)?.content??'',userState:companion.userState.current(card.id)?.state??null,developerMode:companion.mood.isDeveloperMode()}));}
          settings.persona = turn.persona;
          const profileOwner = pending.get(request.id);
          if (profileSourceEligible && currentProfileMessage(request.profile) && profileOwner?.controller.signal === signal) {
            const stop = () => {
              if (pending.get(request.id)?.controller !== profileOwner.controller) return false;
              profileOwner.controller.abort(); return profileOwner.controller.signal.aborted;
            }, memes = turn.relationshipMemes !== false, query = request.messages.at(-1)?.content ?? '';
            profileContextLease = (owner === currentId ? userProfileContext?.begin(query, stop, request.messages, { memes, finishes: true })
              : herUser?.beside && userProfileContext?.beginBeside(herUser.beside, query, stop, { opening: turn.userFirst === true, memes })) ?? null;
          }
          emit("status", "正在连接模型…");
          if (settings.provider.kind === "claude") {
            shortWindow = await sendToHerProcess({ request, signal, turn, settings, basePersona, owner, currentId, ownerCard, faceTurn, speechBeats, beatTurn, listenAsk, turnFrames,
              sightAgain, profileContextLease, visualSelfLease, acceptedSpeechScope, ownerScopeNow, relaxedTurn, interconnectLine, sight, rough, firstTurn, hearing, personalizeLanguage,
              appJournal, store, chatContextData, media, replied: () => voiceContextBody });
          }
          signal.throwIfAborted();
          await turn.finish('complete');
          signal.throwIfAborted(); // stopped while archiving: kept as stopped, and nothing of what follows a finished reply (no grey line, beats, offers, voice)
          await afterHerReply({ sender, request, signal, turn, settings, owner, ownerCard, ownerScopeNow, acceptedSpeechScope, acceptedEmojiContext, faceTurn, said, herUser, beatTurn,
            speechBeats, unheard, planAsk, facts, sight, sightScope, hearing, turnFrames, audioSession, listenAsk, specialHint, folderTurn, folderHint, goTurn, settingTurn, memorialTurn,
            profileCollector, profileSourceEligible, shortWindow, voiceContextBody, completedSpeechText, speechCommitFence, spokenAs, store, media, voiceHost, lookTurns, lookScope,
            visionSupport, publishVisionState, completedReplySpeech, replySpeechStyles, journalExtras, voiceCall, completedFatigueFeeling, suspendAmbientSpeech });
        } catch (error) {
          beatTurn.cancel(); // 边说边演: no more beats
          profileCollector?.cancel();
          cancelReplyStyle(request.id, signal.aborted ? 'stop' : 'error');
          pauseTalk.cancel(request.id); // F7: a stopped or failed reply's plan is dropped
          await turn?.finish(signal.aborted ? 'stopped' : 'error');
          if (!voiceContextBody.trim() && (!signal.aborted || !turn)) handedLineUnanswered(request.line); // back to the full-screen box
          throw error;
        } finally {
          rps.host.chatDone(request.id, false);
          replyLatency.end(request.id, signal.aborted);
          senseRouter.replyDone(request.id, false, ''); // I-040: a stopped or failed reply ends its look
          memorialTurn?.cancel();
          profileCollector?.cancel();
          userProfileContext?.release(profileContextLease);
          visualSelfRuntime.cancel(visualSelfLease);
          if (profileAcceptance) userProfiles?.releaseAcceptance(profileAcceptance);
          broadcast('desk:memory-changed', undefined);
        }
      }, () => {
        const task = pending.get(request.id); if (task) task.characterId = owner; // I-209 step 2: a switch away from someone else stops only hers
        handed?.(); // the turn is accepted: the box's line is sent (electron/brain/handed-line-gate.ts)
        const user = request.messages.at(-1);
        command = admitChatCommand(needs, { requestId: request.id, sender, window: ownerFor(sender), text: user?.content ?? '' });
        if (readoutControl) {
          for (const win of windows()) win.webContents.send('desk:chat-started', {
            id: request.id, messages: request.messages, owner: ownerFor(sender), readoutControl: true,
          });
          return;
        }
        let profileScope: string | null = null;
        const others = owner !== currentId; // c637 R1: said to someone else on stage: nothing of it goes to the desktop companion's profile or invitation
        try { profileScope = others ? ownerScopeNow() : companion.currentSpeechScope(); } catch { /* Transition is not a literal-source certificate. */ }
        profileSourceEligible = userProfileSource.observe(profileScope, request.messages) && (!others || currentProfileMessage(request.profile));
        if(user?.role==='user' && !others && profileSourceEligible && user.content.trim() && user.content.length<=3000 && turnFrames.asked().length===0) {
          memorialInput={requestId:request.id,messageId:request.id,text:user.content,acceptedAt:Date.now(),source:'text'};
          try{memorialIdentity=speechScope();}catch{memorialInput=null;}
        }
        if (user?.role === 'user' && !others) profileAcceptance = acceptProfileMessage(request.id, user.content, 'text', request.profile);
        if (user?.role === 'user') realLookHeard(user.content); // I-107: a place of the screen named in it (not kept)
        if (profileAcceptance && userProfiles) {
          if (!profileSourceEligible) userProfiles.releaseAcceptance(profileAcceptance);
          else {
            try { profileCollector = UserProfileReplyCollector.create({ store: userProfiles, acceptance: profileAcceptance,
              requestId: request.id, userText: user!.content }); }
            catch { userProfiles.releaseAcceptance(profileAcceptance); }
          }
        }
        noteVisionUserActivity('message'); // a line of hers ends (I-174 item 3)
        refreshVisualSelfContext();
        visualSelfLease = visualSelfRuntime.accept('user-message', request.id, request.attachments, Date.now() + 60_000);
        speechRuntime.stop();
        clearReplySpeech('newer-line');
        tellChatStarted({
          id: request.id, messages: request.messages, owner: ownerFor(sender), ...(owner && owner !== currentId ? { speaker: ownerCard().name, speakerId: owner } : {}), // I-209 step 4: her name in the chat list
        });
      });
    },
    false,
  );
  scopedHost(
    "cancel",
    (sender, id: unknown) => {
      const { companionCommands, voiceHost, revokeVoice, cancelReplyStyle, speechRuntime } = needs; // read when called
      cancelTask({ pending, leaveDoor, voicedLineOnTheWay, companionCommands, voiceHost, revokeVoice, cancelReplyStyle, speechRuntime, mood: companion.mood }, sender, id);
    },
    false,
  );
}
