// I-246 step 4: the Claude Code block's own engine: today's whole engine unchanged: one warm process per character (session-pool/), its
// spares, prewarm and replacements, the start gate and the first-line path. Every turn of it goes through the board's watch inside
// claude-process.ts and streamClaude (tests/chat-engine-contract.test.ts plays the board's scenes through it).
// A module of its own, picked by the wiring by agent (electron/wiring/chat-slot-wiring.ts chatEngines) rather than hung on slot.ts's
// block: the session pool loads the session prompt, which reads the chat settings when it loads, and the chat settings load the
// brain's page, which loads slot.ts.
import { ClaudeSessionPool } from '../../session-pool/pool';
import type { ChatEngine, ChatEngineOptions } from '../engine';
import { CLAUDE_LEAD_ON } from '../../claude-lead';

export function claudeChatEngine(options: ChatEngineOptions): ChatEngine {
  return new ClaudeSessionPool(CLAUDE_LEAD_ON ? { ...options, lead: true } : options);
}
