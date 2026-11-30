// The chat socket's public page (I-246 step 2; README.md in this folder). The contract, the board's checks, where the program starts,
// and the Claude Code block. Which block is plugged in: electron/wiring/chat-slot-wiring.ts (the edition file's slots.chat).
export type { ChatConversation, ChatFailure, ChatFailureKind, ChatLine, ChatOpenOptions, ChatSlot, ChatSlotHelp, ChatSlotWords, ChatStartReport, ChatTurnEnd, ChatTurnInput, ChatTurnSink } from './contract';
export { BOARD_DEADLINE_GRACE_MS, ChatBoardGuard, ChatTurnWatch, boardFailure, checkedEnd, cleanStartReport, guardLine, unsafeStop, type BoardStop, type BoardTimers, type ChatFacts } from './board';
export { chatLaunch, chatLaunchOr, launchEnvironmentProblem, launchEnvOption, leadingArguments, provideChatLaunch, withLaunchEnvironment, type ChatLaunch } from './launch';
export { CLAUDE_CODE_AGENT, CLAUDE_CODE_FIRST_RESPONSE_MS, CLAUDE_CODE_HELP } from './claude-code/descriptor';
export { claudeStreamFacts } from './claude-code/facts';
export { claudeChatFailure, claudeChatSlot, createClaudeChatSlot, type ClaudeChatSlotSeams } from './claude-code/slot';
// I-246 step 4: her chat as the host drives it (engine.ts), one turn on any block with the board around it (one-turn.ts), usage.
export { slotChatEngine, type ChatEngine, type ChatEngineControl, type ChatEngineOptions, type ChatEngineOutcome, type ChatEngineTask } from './engine';
export { ChatSlotFailureError, runOneTurn, type OneTurnLimits, type OneTurnResult } from './one-turn';
export { cleanUsage } from './board';
export type { ChatUsage } from './contract';
export { chatUsageFromClaude, claudeUsageFromChat } from './claude-code/usage';
