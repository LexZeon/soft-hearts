// 大脑's chat turn, the part that hands it to her chat process (docs/claude/2026-12-29-split-wiring.md; moved from brain-chat-wiring.ts,
// nothing changed): the archive window, the task (kind 'chat', writable false, no tools), asking once more, and the reply streamed back
// into the turn. Returns the short window her voice history keeps.
// No module-level side effects: nothing here runs on import.
import path from 'node:path';
import { app } from 'electron';
import { perceptionTurnState } from '../../shared/brain/perception-rule';
import { PROFILE_FOLDER } from '../profile';
import { buildCodexChatPrompt, herReply, stageTurn, type OnceLine } from '../brain';
import { type CompanionTurn } from '../brain/companion';
import { longChatMessages } from '../brain/long-chat/host';
import { faceTurnFor, type VisualSelfLease } from '../senses';
import { listenTogether, seeAndSay } from './senses-wiring';
import { textInvitationMemory } from './memory-wiring';
import { LONG_CHAT, chatIncidents, claudeChat, companion, i139Chat, longChatNote } from './brain-wiring';
import type { ChatRequest } from '../../shared/contracts';
import type { AppSettings } from '../../shared/foundation/settings';
import type { PerceptionTurn } from '../../shared/brain/perception-rule';
import type { SpeechBeatsHost } from '../brain/speech-beats/host';
import type { SpeechBeatTurn } from '../brain/speech-beats/turn';
import type { RelaxedChat } from '../brain/i139-chat';
import type { TextFirstTurn } from '../brain/text-first-turn';
import type { BrainNeeds } from './brain-wiring';

/** What the chat turn has ready when it hands the message over (all read by the turn before this; `replied`: what she has said so far, read later). */
export interface ChatToSend {
  request: ChatRequest; signal: AbortSignal; turn: CompanionTurn; settings: AppSettings; basePersona: string;
  owner: string | undefined; currentId: string | undefined; ownerCard: () => ReturnType<BrainNeeds['characterCards']['getCard']>; faceTurn: Awaited<ReturnType<typeof faceTurnFor>>;
  speechBeats: SpeechBeatsHost; beatTurn: SpeechBeatTurn; listenAsk: ReturnType<NonNullable<typeof listenTogether>['askTurn']>; turnFrames: ReturnType<BrainNeeds['lookAttachments']['admit']>;
  sightAgain: (left: ChatRequest['attachments']) => string; profileContextLease: string | null; visualSelfLease: VisualSelfLease | null;
  acceptedSpeechScope: string; ownerScopeNow: () => string; relaxedTurn: RelaxedChat | null; interconnectLine: string; sight: PerceptionTurn;
  rough: ReturnType<BrainNeeds['roughForTurn']>; firstTurn: TextFirstTurn; hearing: ReturnType<BrainNeeds['herState']['chatTurn']>; replied: () => string;
  personalizeLanguage: BrainNeeds['personalizeLanguage']; appJournal: BrainNeeds['appJournal']; store: BrainNeeds['store'];
  chatContextData: BrainNeeds['chatContextData']; media: BrainNeeds['media'];
}

/** Hands this turn to her chat process and streams her reply into it. */
export async function sendToHerProcess(ready: ChatToSend): Promise<ChatRequest['messages']> {
  const { request, signal, turn, settings, basePersona, owner, currentId, ownerCard, faceTurn, speechBeats, beatTurn, listenAsk, turnFrames, sightAgain, profileContextLease, visualSelfLease, acceptedSpeechScope, ownerScopeNow, relaxedTurn, interconnectLine, sight, rough, firstTurn, hearing, personalizeLanguage, appJournal, store, chatContextData, media, replied } = ready;
  let shortWindow: ChatRequest['messages'];
  const languageProfile = personalizeLanguage?.effectiveProfile(turn.scope.characterId);
  const { messages: chatMessages, short } = stageTurn.window({ longChat: LONG_CHAT.enabled, owner, current: currentId, onStage: companion.onStage?.bind(companion), list: request.messages, read: () => longChatMessages({ knobs: { ...LONG_CHAT, enabled: true }, archives: [speechBeats.longChatArchive(companion.memory, beatTurn.on), textInvitationMemory], scope: turn!.scope, turnId: request.id, labels: i139Chat.labels(ownerCard()), language: i139Chat.cardLanguage(ownerCard()), current: stageTurn.said(request.messages, faceTurn.visitor, () => companion.memory.turnStartedAt(turn!.scope, request.id)) }) }); shortWindow = short; // I-134: her archive's window (off or unreadable: the renderer's 24); hers, never the mixed list
  const prompt = buildCodexChatPrompt(settings.persona, chatMessages, undefined, languageProfile);
  await herReply(claudeChat, seeAndSay ? seeAndSay.stream(claudeChat, faceTurn.visitor) : claudeChat.stream.bind(claudeChat), // 2026-12-23: not surely her reply: asked once more, quietly
    { characterId: turn.scope.characterId, beats: beatTurn.on, tail: turn.speakOnly !== 'judge', userText: request.messages.at(-1)?.content ?? '', persona: basePersona, language: turn.cardLanguage }, entry => appJournal.record(entry))( // I-166: her closer look continues this same reply (one bubble, archived once)
  {
    kind: "chat",
    model: settings.provider.model,
    workingDirectory: path.join(store.directory, "chat"),
    writable: false,
    // The adapter reads this only at stdin dispatch, after async preparation; a frame dropped by then leaves the perception line too.
    // I-021: and a note deleted while the message waited is not in it (turn.withCurrentRecall, Codex T-222 E04), nor a 一起听 note or raw text (listenAsk.current).
    get prompt() { const data = chatContextData(profileContextLease, visualSelfLease), persona = listenAsk.current(turn!.withCurrentRecall(turnFrames.recompose(request.attachments, settings.persona, sightAgain)));
      return data || persona !== settings.persona ? buildCodexChatPrompt(persona, chatMessages, data, languageProfile) : prompt; },
    // 关掉之后的旧帧: read again where the adapter writes the message.
    get imageDataUrls() { return turnFrames.current().map(attachment => attachment.dataUrl); },
    // I-166: small frames stay in her warm process like a call's (electron/brain/call-glances.ts); any other picture still retires it.
    ...(seeAndSay ? { callGlance: seeAndSay.glanceMark(turnFrames) } : {}),
    imageTemporaryRoot: path.join(
      app.getPath("temp"),
      PROFILE_FOLDER,
      "chat",
    ),
    replyId: request.id, session: { key: acceptedSpeechScope ?? '', owner: turn.scope.characterId, basePersona, get persona() { return listenAsk.current(turn!.withCurrentRecall(turnFrames.recompose(request.attachments, settings.persona, sightAgain))); }, openingContext: turn.relationshipOpening, openingKey: turn.relationshipTag, messages: chatMessages, cardLanguage: turn.cardLanguage, ...(LONG_CHAT.enabled ? { openingNote: longChatNote(turn.scope) } : {}), ...(relaxedTurn ? { relaxed: relaxedTurn, openingMemory: LONG_CHAT.enabled ? i139Chat.openingMemory(turn.scope) : null, onceLines: (): OnceLine[] => { const left = turnFrames.current(); return [{ key: 'interconnect', text: interconnectLine }, i139Chat.perceptionOnce(left.length === request.attachments.length ? sight : perceptionTurnState(media.state, left, request.messages.at(-1)?.content, { rough, cameraGlance: turnFrames.cameraGlance(), screenSmall: turnFrames.screenGlance(), ...firstTurn.glance }), hearing, !!listenAsk.block)]; } } : {}), // I-139: layers 1 and 2, the new headers, the lines said once per Claude process
      language: languageProfile, data: () => chatContextData(profileContextLease, visualSelfLease),
      // 首字: the session records her reply as shown (a cut draft too), so the next message stays on this process.
      shown: () => beatTurn.historyText(turn?.shownReply?.() ?? null) }, // 边说边演: with the switch on, her reply as she wrote it
    // I-134 step 4: refused or empty with nothing shown: once more at once with the short window (no note); something shown: kept.
    ...(LONG_CHAT.enabled ? { refusalFallback: { prompt: () => buildCodexChatPrompt(listenAsk.current(turn!.withCurrentRecall(turnFrames.recompose(request.attachments, settings.persona, sightAgain))), short, chatContextData(profileContextLease, visualSelfLease), languageProfile),
      visible: () => !!replied().trim(), current: () => !signal.aborted && acceptedSpeechScope === ownerScopeNow(), noted: (kind: 'refusal-fallback' | 'refusal-kept') => { chatIncidents.record(kind); } } } : {}),
  },
  signal,
    beatTurn.input(turn.push, signal), // 边说边演: the earliest point; the protocol, bubble, voice, archive and memory see clean text only
  );
  if (!signal.aborted) await beatTurn.end(turn.push); // 2026-11-23: her words after a kiss / hug come once it is done
  return shortWindow;
}
