// 她的大脑：聊天 (part 6), host side: the public page. Other parts, the wiring and the contract import this part only through this file
// (overhaul plan section 8). Files inside electron/brain/ import each other directly.
// What is here is exactly what was imported from outside on 2026-11-16 (`node scripts/dev/part-surface.mjs --part brain`).
// Claude-specific code (process flags, stream-json events, model aliases, error texts) stays inside this part's brain-interface modules
// (handbook/brain-interface.md); this page only re-exports. Companion chat never gets tools: that is enforced in claude.ts and
// claude-session.ts, not here.
// The part's wiring modules (module-router/wiring.ts, pause-talk/wiring.ts, speak-only/wiring.ts) are wiring: electron/main.ts imports
// them directly. reply-preload.ts is its own bundle entry (the reply window's preload) and reply-pieces-dom.ts belongs to it.
// reply-window.ts is not here: it loads electron's BrowserWindow, ipcMain and screen at import time, which the node tests' electron
// stub does not have; only electron/main.ts uses it, directly. Its timing observer is a type only (her full-screen bubble tells the same timing).
export type { ReplySurfaceObserver } from './reply-window';
// Not here (their types are): the values of six modules that reach other parts' pages which come back to this one, so through this
// page they would close runtime import cycles (with the memory, mood, initiative, senses and voice pages): chat-actions-host
// (ChatActionHost), chat-settings (the proposals and applier), claude-session (PersistentClaudeChat, companionHasHistory),
// long-chat/history (isLeakedDraft, markTimes), long-chat/host, speak-only/judge-host (SpeakOnlyJudge). Their users import them
// directly: electron/main.ts, companion.ts, voice/call-offers.ts, voice/voice-chat-host.ts, memory/her-note/writer.ts,
// memory/moving-memory/handoff.ts, and two wiring files. Untangling waits for the core part and the wiring rewrite.

// The Claude brain (docs/claude/brain-interface.md): the chat process, the long-lived session, one-shot calls.
export { CLAUDE_OFFLINE_MESSAGE, CLAUDE_OFFLINE_RETRY_ATTEMPTS, claudeCallsInFlight, claudeEnvironment, claudeFailure, claudeInput, findClaude, noteClaudeCall, streamClaude, terminateClaude } from './claude';
export type { ClaudeCallLimits, ClaudeTask, ClaudeUsage } from './claude';
export { chatModelFallbackSettled, followClaudeCodeAfterRefusal, observeChatModelFallback } from './chat-model-fallback'; // I-222: the implied Opus refused
export { ClaudeChatProcess } from './claude-process';
// I-246 step 2: the chat socket (chat-slot/README.md): where the chat's program starts from, the board's checks, the Claude Code block.
export { chatLaunch, chatLaunchOr, guardLine, launchEnvOption, leadingArguments, type ChatConversation, type ChatLaunch, type ChatSlot } from './chat-slot';
// I-246 shared pieces, item 2: how an agent's program is found and started, by the agent the edition file plugs into a slot (agent-program/).
export { agentEnvironment, agentPrograms, agentRunGate, commandShellLine, findAgentProgram, needsCommandShell, programWordForTerminal, withProgramFolders, type AgentProgramEntry, type AgentProgramFound, type AgentProgramPlace } from './agent-program';
// I-246 shared pieces, item 7: the chat agent's API key for an edition that talks to its interface directly (agent-key/; main process only).
export { chatAgentKey, createChatAgentKey, registerAgentKeyHandlers, type AgentKeyStatus } from './agent-key';
// I-246 step 4: the small-call socket (small-call/README.md): every one-off model call of the app; and the one outlet every turn's usage goes to.
export { SMALL_CALL_NO_PICTURES, pluggedSmallCalls, provideSmallCalls, smallCall, smallCallsKeepWarm, type SmallCallBlock, type SmallCallTask, type SmallCallUsage } from './small-call';
export { subscriptionWindow, type SubscriptionWindow } from './subscription-window'; // I-247 step 2
export { USAGE_CALLS, observeTurnUsage, reportTurnUsage, type TurnUsageReport, type UsageCall } from './turn-usage';
export { MODEL_SWITCH_WHYS, observeChatModelSwitch, reportChatModelSwitch, type ModelSwitchReport, type ModelSwitchWhy } from './model-switch'; // I-246 third batch
export { chatUsageFromClaude } from './chat-slot/claude-code/usage';
export type { ChatUsage } from './chat-slot/contract';
export { PEER_DENIED_TOOLS, claudeSettingsArguments, lockedClaudeSettings } from './claude-settings';
export { noteStreamKind, observeClaudeStreamKinds, unknownStreamKind, type ClaudeStreamKind } from './claude-stream-kinds';
export { lastAnswer, observeRefusedTurns, type RefusedTurn } from './claude-refused-leg';
export { observeClaudeEnvironment } from './claude-env'; // 2026-11-25: a parent session's endpoint and credential names dropped (names only)
export { CLAUDE_LAUNCH_HOOK, claudeLaunchesSettled, launchClaude } from './claude-launch';
export type { ClaudeChild, ClaudeLaunch, ClaudeLaunchHook, ClaudeLaunchOptions } from './claude-launch';
// I-202: the one start gate every Claude Code process goes through (docs/claude/2026-11-23-claude-login-race.md).
export { CLAUDE_START_GATE, ClaudeGateWatch, ClaudeStartGate, ClaudeStartPausedError, apiStreamLine, claudeStartGate, loginLost, type ClaudeGateEvent, type ClaudeGatePass } from './claude-start-gate';
export type { CompanionService } from './companion'; // the value stays direct: only the wiring creates it (wiring rewrite step 2)
export type { ClaudeProcessOptions, ClaudeTurnResult } from './claude-process';
export type { ClaudeTimingInfo, ClaudeTimingObserver } from './claude-session';
export { LookContinuation, lookStream, type ClearLook, type CloserLookEntry, type ContinuableChat, type LookContinuationPorts } from './look-continuation'; // I-166: her own closer look
// I-139 (her own voice in chat).
export { i139ChatEdge } from './i139-chat';
export type { OnceLine, RelaxedChat } from './i139-chat';
// Assembling a turn: the conversation context, the interconnect line, filling a draft, the first turn in text, turn awareness.
export { buildCodexChatPrompt, buildCompanionPersona, companionMemoryBlock, conversationData, replaceMemoryBlock } from './conversation-context';
export { interconnectTurnLine } from './interconnect-line';
export { DraftFillLines } from './draft-fill';
export { textFirstTurn } from './text-first-turn';
export { createTurnAwareness } from './turn-awareness-host';
export { OpeningHost } from './opening-host';
export { KnowsOthersHost, type KnowsOthersPorts, type OthersTurn } from './knows-others/host'; // I-312
export type { OpeningBudget, OpeningHostOptions } from './opening-host';
// Chat actions, settings and availability (outages, failures, incidents).
export type { ChannelActionResult } from './chat-actions-host';
export type { ChatSettingApplier, ChatSettingFacts } from './chat-settings';
export { registerChatAvailabilityIpc } from './chat-availability-host';
export { chatAvailability } from './chat-availability';
export { chatFailureEvent } from './chat-failure-event';
export { ChatIncidentLog, DraftOnlyReplyError } from './chat-incident-log';
export { createChatOutage } from './chat-outage';
// Her reply: the draft guard, input, latency, opening, rhythm and the reply window.
export { asksForEnglish, chatLooksChinese, draftFilterLine, ReplyDraftGuard, speakersFromPersona } from './reply-draft-guard';
export type { DraftDrop, DraftKind } from './reply-draft-guard';
export { MarkedFirst, talkInEnglish } from './talk-language';
export { looksLikeNote } from './note-like';
export { familySuffix, heldTag, withoutBrokenTag, withoutHalfTags } from './broken-tail';
export { ReplyEnvelope } from './reply-envelope';
export { WantMark } from './she-hears/words';
export { offerSetting } from './she-hears/offer';
export { provideLoginAddress, type EnvelopeValues } from './envelope-values';
export { validateReplyUpdate } from './reply-input';
export { appendBounded, firstCharTiming, ReplyLatencyProbe } from './reply-latency';
export { APP_REPLY_OPENING, FIXED_OPENING_MARKER, FIXED_TURN_REMINDER, FIXED_TURN_REMINDER_AT, FIXED_TURN_SENTENCE, OPENING_CLOSING_SLOT, takeClosingSlot, type ReminderPlace, internalWords, OpeningGate, openingMarker, openingSentence } from './reply-opening';
export type { OpeningMode } from './reply-opening';
export { herReply } from './reply-again'; // 2026-12-23: once more when what she wrote is not surely her reply
export { ReplyRhythmHost } from './reply-rhythm-host';
// Long chat: greeting, history, the host and prewarming the next process.
export { GreetingArchive, greetingArchiveWanted } from './long-chat/greeting';
export type { Timed } from './long-chat/history';
export { SessionRestartLog } from './long-chat/prewarm';
// Prompt modules (I-023) and speak-only (I-098).
export { ModuleRouter } from './module-router/router';
export { judgeBookInput, tailBookInput } from './speak-only/book-journal';
export type { SpeakOnlyJudgeOptions, SpeakOnlyOutcome, SpeakOnlyWaitPort } from './speak-only/judge-host';
export type { SpeakOnlyWarmPort } from './speak-only/route';
export { SPEAK_ONLY_REPLY_INSTRUCTION, speakOnlyEnabled } from './speak-only/rules';
export type { EmojiSender } from './speak-only/tail-extras';
export type { SpeakOnlyTurnKind } from './speak-only/rules';
// 边说边演 (docs/claude/2026-11-20-speech-beats-2-4.md): the beats file and the turn, for the chat wiring, the voice wiring and the memory wiring (privacy follows her chat records).
export { speechBeatsFor, SpeechBeatsHost } from './speech-beats/host';
export { followChatDeletions } from './speech-beats/follow-chat';
export { recordReplyCut } from './speech-beats/cuts'; // 2026-11-23/24: the one door for "her words were cut short, and why" (a voice barge-in now, a kiss or hug cut short later)
// I-178: the host reader of the recent-chat block every proactive prompt carries (shared/foundation/proactive-context.ts builds it).
export { proactiveChatReader } from './proactive-chat';
export type { ProactiveChatReaderDeps } from './proactive-chat';
// 2026-11-23: one truth for a line from her full-screen box: the chat handler admits it only while the box's ledger still holds it open.
export { leaveDoor, stoppedReplyEnding } from './reply-ending'; // 2026-12-23: a line sent while the reply it stopped is still ending
export { admitHandedLine, handedLineUnanswered, handedLineVoiced, sayToStage, setHandedLineGate, turnOwnerFor, voicedLineOnTheWay } from './handed-line-gate';
export type { HandedLineGate } from './handed-line-gate';
export { TurnOwners, companionChangeStops, ownHistory, ownerSettings, ownerSpeechScope, stageTurn, switchStops } from './turn-owner'; // I-209 step 2: every brain turn carries which character it belongs to (step 3: her card's persona)
export type { OwnerReader, OwnerSeat, OwnersStopped } from './turn-owner';
export { ChimeIn, ChimeTurns, StageHearing, chimeDecisionWithClaude, chimeLineWithClaude, chimeNumbers, heardId, historyText, sharedSight, waitLineWithClaude } from './stage-chat'; // I-209 step 4: everyone hears, everyone records, the characters decide who answers
export type { ChimeFacts, ChimeRow, HeardEvent, StageLine } from './stage-chat';