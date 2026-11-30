// I-246 step 4: the Claude Code block on the small-call socket. Today's code behind it, unchanged: one call is one `claude -p`
// process with every isolation flag, in an empty folder, through the start gate, its events checked by the reader and then by the
// board's watch (claude.ts streamClaude). It takes pictures (base64 over stdin) and keeps a warm process for the reactions' judge
// (initiative/inner-loop/warm-line.ts).
import { streamClaude } from '../claude';
import { CLAUDE_CODE_AGENT } from '../chat-slot/claude-code/descriptor';
import type { SmallCallBlock } from './contract';

export const claudeSmallCalls: SmallCallBlock = Object.freeze({ agent: CLAUDE_CODE_AGENT, pictures: true, keepsWarm: true, run: streamClaude });
